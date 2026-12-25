/**
 * Keeps the browser's idea of the server's clock. The sun, ice and weather all
 * come from that clock, so everyone sees the same sunset.
 */
export class TimeSync {
  private offset = 0;
  private best = Infinity;
  private bestAt = 0;
  known = false;
  /** Round trip in milliseconds, smoothed. */
  ping = 0;

  constructor(private readonly now: () => number = Date.now) {}

  /** `sentAt` is our own clock when we asked. `serverTime` is what came back. */
  pong(sentAt: number, serverTime: number): void {
    const now = this.now();
    const trip = Math.max(0, now - sentAt);
    this.ping = this.known ? this.ping + (trip - this.ping) * 0.2 : trip;
    // The quickest round trip gives the most accurate answer. Let it age, in case the route changes.
    if (trip <= this.best || now - this.bestAt > 60_000) {
      this.best = trip;
      this.bestAt = now;
      this.offset = serverTime + trip / 2 - now;
    }
    this.known = true;
  }

  /** A rough first guess from the welcome message, before any ping. */
  guess(serverTime: number): void {
    if (this.known) return;
    this.offset = serverTime - this.now();
  }

  /** The server's time right now, in milliseconds. */
  serverTime(): number {
    return this.now() + this.offset;
  }
}
