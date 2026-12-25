import { mkdirSync } from "node:fs";
import { appendFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Server, ServerWebSocket } from "bun";
import { MAX_MESSAGE_LENGTH, parseClientMessage } from "../shared/net/messages";
import { RateLimit } from "../shared/room/moderation";
import type { Link } from "../shared/room/resident";
import type { PlanetRoom } from "../shared/room/room";
import type { Report } from "../shared/room/social";
import type { Config } from "./config";
import { Galaxy } from "./galaxy";

interface Visitor {
  address: string;
  room: PlanetRoom | null;
  link: Link;
  /** Messages allowed right now. Refills over time. */
  budget: number;
  budgetAt: number;
}

/** Inputs arrive 20 to 40 times a second. Anything far beyond that is an attack. */
const MESSAGES_PER_SECOND = 90;
const BURST = 180;

export interface GameServer {
  server: Server<Visitor>;
  galaxy: Galaxy;
  stop(): Promise<void>;
}

/** Starts the game server: planets over WebSockets, plus two small pages of JSON. */
export function startServer(config: Config): GameServer {
  const galaxy = new Galaxy({ maxPlanets: config.maxPlanets, onReport: (report) => void saveReport(config.reportFile, report) });
  const perAddress = new Map<string, number>();
  const joins = new Map<string, RateLimit>();
  const forgetJoins = setInterval(() => joins.clear(), 10 * 60_000);
  mkdirSync(dirname(config.reportFile), { recursive: true });

  const server = Bun.serve<Visitor>({
    port: config.port,
    hostname: config.hostname,

    fetch(request, bun) {
      const url = new URL(request.url);
      const origin = request.headers.get("origin");
      const allowed = config.origins.length === 0 || (origin !== null && config.origins.includes(origin));

      if (url.pathname === "/play") {
        if (!allowed) return new Response("This site isn’t allowed to connect.", { status: 403 });
        const address = addressOf(request, bun, config);
        if ((perAddress.get(address) ?? 0) >= config.maxPerAddress) {
          return new Response("Too many connections from this address.", { status: 429 });
        }
        const recent = joins.get(address) ?? new RateLimit(config.joinsPerMinute, 60_000);
        joins.set(address, recent);
        if (!recent.allow(Date.now())) return new Response("Too many new connections. Wait a minute.", { status: 429 });
        const data: Visitor = { address, room: null, link: NO_LINK, budget: BURST, budgetAt: performance.now() };
        return bun.upgrade(request, { data }) ? undefined : new Response("Expected a WebSocket.", { status: 426 });
      }

      const headers = allowed && origin ? { "access-control-allow-origin": origin, vary: "origin" } : undefined;
      if (url.pathname === "/planets") return Response.json({ planets: galaxy.directory() }, { headers });
      if (url.pathname === "/health") {
        const times = [...galaxy.stepTimes].sort((a, b) => a - b);
        return Response.json({
          ok: true, planets: galaxy.size, people: galaxy.people,
          stepMs: { typical: round(times[times.length >> 1] ?? 0), slowest: round(times.at(-1) ?? 0) },
        }, { headers });
      }
      return new Response("Not found", { status: 404 });
    },

    websocket: {
      maxPayloadLength: MAX_MESSAGE_LENGTH * 4,
      // Drop a phone that has silently gone away.
      idleTimeout: 30,
      backpressureLimit: 512 * 1024,
      closeOnBackpressureLimit: true,
      perMessageDeflate: false,

      open(socket) {
        const { address } = socket.data;
        perAddress.set(address, (perAddress.get(address) ?? 0) + 1);
        socket.data.link = linkTo(socket);
      },

      message(socket, data) {
        const visitor = socket.data;
        if (!spend(visitor)) {
          socket.close(4008, "too many messages");
          return;
        }
        if (!visitor.room) {
          // The first message picks the planet.
          const message = typeof data === "string" ? parseClientMessage(data) : null;
          if (message?.t !== "join") return;
          visitor.room = galaxy.visit(message.planet);
          if (!visitor.room) {
            visitor.link.send(JSON.stringify({ t: "error", code: "planet", text: "We can’t find that planet. Check the link." }));
            socket.close(4004, "planet");
            return;
          }
        }
        visitor.room.receive(visitor.link, data);
      },

      close(socket) {
        const { address, room, link } = socket.data;
        const left = (perAddress.get(address) ?? 1) - 1;
        if (left > 0) perAddress.set(address, left);
        else perAddress.delete(address);
        room?.drop(link);
      },
    },
  });

  galaxy.start();
  return {
    server, galaxy,
    async stop() {
      clearInterval(forgetJoins);
      galaxy.stop();
      await server.stop(true);
    },
  };
}

const NO_LINK: Link = { send() {}, close() {}, backlog: () => 0 };

const linkTo = (socket: ServerWebSocket<Visitor>): Link => ({
  send: (data) => void socket.send(data),
  close: (code, reason) => socket.close(code, reason),
  backlog: () => socket.getBufferedAmount(),
});

function spend(visitor: Visitor): boolean {
  const now = performance.now();
  visitor.budget = Math.min(BURST, visitor.budget + ((now - visitor.budgetAt) / 1000) * MESSAGES_PER_SECOND);
  visitor.budgetAt = now;
  return --visitor.budget >= 0;
}

function addressOf(request: Request, server: Server<Visitor>, config: Config): string {
  const forwarded = config.trustProxy ? request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() : undefined;
  return forwarded || server.requestIP(request)?.address || "unknown";
}

async function saveReport(file: string, report: Report): Promise<void> {
  try {
    await appendFile(file, `${JSON.stringify(report)}\n`);
  } catch (error) {
    console.error("Couldn’t save a report:", error);
  }
}

const round = (value: number): number => Math.round(value * 100) / 100;
