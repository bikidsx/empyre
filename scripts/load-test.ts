/**
 * Fills planets with real connections and measures what it costs.
 *
 *   MAX_PER_ADDRESS=5000 JOINS_PER_MINUTE=5000 bun server/index.ts
 *   bun scripts/load-test.ts [people] [seconds] [planet]
 */
import { decodeSnapshot, encodeInputs } from "../shared/net/codec";
import { PROTOCOL_VERSION } from "../shared/net/messages";
import { Button } from "../shared/sim/constants";

const [people = 50, seconds = 20] = process.argv.slice(2, 4).map(Number);
const planet = process.argv[4] ?? "halfdark";
const host = process.env.GAME_SERVER ?? "127.0.0.1:4100";

interface Client {
  socket: WebSocket;
  bytes: number;
  snapshots: number;
  landed: boolean;
  orbit: boolean;
  gaps: number[];
  last: number;
}

const clients: Client[] = Array.from({ length: people }, (_, i) => {
  const client: Client = {
    socket: new WebSocket(`ws://${host}/play`), bytes: 0, snapshots: 0, landed: false, orbit: false, gaps: [], last: 0,
  };
  client.socket.binaryType = "arraybuffer";
  client.socket.onopen = () => client.socket.send(JSON.stringify({
    t: "join", version: PROTOCOL_VERSION, planet, name: `Load ${i}`, look: i, token: `load-test-token-${i}`, adult: true,
  }));
  client.socket.onmessage = ({ data }) => {
    if (typeof data === "string") {
      client.bytes += data.length;
      const { t } = JSON.parse(data);
      if (t === "welcome") client.landed = true;
      if (t === "orbit") client.orbit = true;
      return;
    }
    client.bytes += (data as ArrayBuffer).byteLength;
    client.snapshots++;
    const now = performance.now();
    if (client.last) client.gaps.push(now - client.last);
    client.last = now;
    if (!decodeSnapshot(data as ArrayBuffer)) throw new Error("Bad snapshot");
  };
  return client;
});

await Bun.sleep(1500);
for (const c of clients) {
  c.bytes = c.snapshots = 0;
  c.gaps.length = 0;
}

// Everyone runs about and shoots, 40 steps a second, two to a message.
let seq = 0;
const started = performance.now();
const timer = setInterval(() => {
  seq += 2;
  clients.forEach((c, i) => {
    if (!c.landed || c.socket.readyState !== WebSocket.OPEN) return;
    const angle = seq * 0.01 + i;
    const aim = { x: Math.cos(angle), y: Math.sin(angle) * 0.8, z: Math.sin(angle) * 0.6 };
    const input = { aim, moveAngle: 0, moveAmount: 1, buttons: Button.Sprint | (seq % 80 < 40 ? Button.Fire : 0) | (seq % 200 < 20 ? Button.Jump : 0) };
    c.socket.send(encodeInputs(0, [{ ...input, seq: seq - 1 }, { ...input, seq }]));
  });
}, 50);
await Bun.sleep(seconds * 1000);
clearInterval(timer);

const elapsed = (performance.now() - started) / 1000;
const landed = clients.filter((c) => c.landed);
const kbits = landed.map((c) => (c.bytes * 8) / elapsed / 1000).sort((a, b) => a - b);
const gaps = landed.flatMap((c) => c.gaps).sort((a, b) => a - b);
const at = (list: number[], share: number) => list[Math.min(list.length - 1, Math.floor(list.length * share))]?.toFixed(1);
const health = (await (await fetch(`http://${host}/health`)).json()) as { stepMs: { typical: number; slowest: number } };

console.log(`${landed.length} landed, ${clients.filter((c) => c.orbit && !c.landed).length} waiting in orbit, ${elapsed.toFixed(0)} s on ${planet}`);
console.log(`Download per person: typical ${at(kbits, 0.5)} kbit/s, highest ${at(kbits, 1)} kbit/s`);
console.log(`Time between updates: typical ${at(gaps, 0.5)} ms, 99% under ${at(gaps, 0.99)} ms`);
console.log(`Server work per step: typical ${health.stepMs.typical} ms, slowest ${health.stepMs.slowest} ms (limit 5 ms)`);
clients.forEach((c) => c.socket.close());
await Bun.sleep(100);
process.exit(0);
