import type { Link } from "../../shared/room/resident";
import type { PlanetRoom } from "../../shared/room/room";
import { TICK_MS } from "../../shared/sim/constants";

/** How the game talks to a planet, wherever that planet is running. */
export interface Transport {
  send(data: string | ArrayBuffer): void;
  close(): void;
  onMessage: (data: string | ArrayBuffer) => void;
  onOpen: () => void;
  /** `code` is 4000 or above when the server ended things on purpose. */
  onClose: (code: number) => void;
}

const nothing = () => {};

export class SocketTransport implements Transport {
  onMessage: Transport["onMessage"] = nothing;
  onOpen = nothing;
  onClose: Transport["onClose"] = nothing;
  private readonly socket: WebSocket;

  constructor(url: string) {
    this.socket = new WebSocket(url);
    this.socket.binaryType = "arraybuffer";
    this.socket.onopen = () => this.onOpen();
    this.socket.onmessage = (event) => this.onMessage(event.data as string | ArrayBuffer);
    this.socket.onclose = (event) => this.onClose(event.code);
  }

  send(data: string | ArrayBuffer): void {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(data);
  }

  close(): void {
    this.onClose = nothing;
    this.onMessage = nothing;
    this.socket.close();
  }
}

/**
 * Practice mode: the very same planet room, running in this browser with bots.
 * Messages still go through the real encoding, so practice behaves like the
 * live game.
 */
export class LocalTransport implements Transport {
  onMessage: Transport["onMessage"] = nothing;
  onOpen = nothing;
  onClose: Transport["onClose"] = nothing;
  private readonly link: Link;
  private readonly timer: ReturnType<typeof setInterval>;
  private due: number;
  private closed = false;

  constructor(private readonly room: PlanetRoom, private readonly clock: () => number = () => performance.now()) {
    this.link = {
      send: (data) => {
        // Arrive a moment later, like a real message, so nothing re-enters.
        queueMicrotask(() => {
          if (!this.closed) this.onMessage(data);
        });
      },
      close: (code) => {
        queueMicrotask(() => {
          if (!this.closed) this.onClose(code);
        });
      },
      backlog: () => 0,
    };
    this.due = clock();
    this.timer = setInterval(() => this.step(), TICK_MS / 2);
    queueMicrotask(() => {
      if (!this.closed) this.onOpen();
    });
  }

  private step(): void {
    const now = this.clock();
    // A hidden tab pauses timers. Don't try to replay the missing minutes.
    if (now - this.due > 400) this.due = now - 400;
    while (now >= this.due) {
      this.due += TICK_MS;
      this.room.advance();
    }
  }

  send(data: string | ArrayBuffer): void {
    this.room.receive(this.link, data);
  }

  close(): void {
    this.closed = true;
    clearInterval(this.timer);
    this.room.drop(this.link);
  }
}
