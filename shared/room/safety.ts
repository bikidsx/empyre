/**
 * Who has blocked, reported and been muted. One book is shared by every planet
 * on a server, so none of it is undone by leaving and coming back.
 *
 * It's kept in memory and by token, because there are no accounts yet. Someone
 * determined can get a new token by clearing their browser, but then they've
 * lost their name's history too, and every report still reaches a person.
 */

/** Reports from this many different people quiet someone until a moderator can look. */
const REPORTS_TO_MUTE = 3;
const REPORT_WINDOW_MS = 15 * 60_000;
export const MUTE_MS = 15 * 60_000;
/** Reports one place can send in a while. */
const REPORTS_ALLOWED = 5;
const REPORTS_ALLOWED_MS = 10 * 60_000;
/** Limits on memory. The oldest go first. */
const BLOCKS_EACH = 200;
const PEOPLE_KEPT = 20_000;
const TIDY_EVERY_MS = 5 * 60_000;

export class SafetyBook {
  private readonly blocks = new Map<string, Set<string>>();
  private readonly mutes = new Map<string, number>();
  private readonly reports = new Map<string, { by: string; source: string; time: number }[]>();
  /** When each address or person last sent reports. */
  private readonly sent = new Map<string, number[]>();
  private tidiedAt = 0;

  // --- Blocking ---

  block(by: string, who: string, on: boolean): void {
    const list = this.blocks.get(by) ?? new Set();
    // Move them to the end, so the people who still use their list keep it longest.
    this.blocks.delete(by);
    list.delete(who);
    if (on) list.add(who);
    if (list.size > BLOCKS_EACH) list.delete(first(list));
    if (list.size > 0) this.blocks.set(by, list);
    if (this.blocks.size > PEOPLE_KEPT) this.blocks.delete(first(this.blocks.keys()));
  }

  hasBlocked(by: string, who: string): boolean {
    return this.blocks.get(by)?.has(who) ?? false;
  }

  /** True if either has blocked the other. */
  apart(a: string, b: string): boolean {
    return this.hasBlocked(a, b) || this.hasBlocked(b, a);
  }

  // --- Reporting ---

  /** Counts a report against the limit for where it came from. False when there have been too many. */
  mayReport(source: string, now: number): boolean {
    this.tidy(now);
    const times = (this.sent.get(source) ?? []).filter((time) => now - time < REPORTS_ALLOWED_MS);
    if (times.length >= REPORTS_ALLOWED) return false;
    times.push(now);
    this.sent.set(source, times);
    return true;
  }

  /**
   * Notes that someone was reported. When enough different people in different
   * places have done so, they can't chat for a while. `source` is an address, so
   * one person with three tabs counts once.
   */
  reported(who: string, by: string, source: string, now: number): void {
    const recent = (this.reports.get(who) ?? []).filter((r) => now - r.time < REPORT_WINDOW_MS && r.by !== by && r.source !== source);
    recent.push({ by, source, time: now });
    this.reports.set(who, recent);
    if (recent.length >= REPORTS_TO_MUTE) this.mutes.set(who, now + MUTE_MS);
  }

  mutedUntil(who: string): number {
    return this.mutes.get(who) ?? 0;
  }

  private tidy(now: number): void {
    if (now - this.tidiedAt < TIDY_EVERY_MS) return;
    this.tidiedAt = now;
    for (const [who, until] of this.mutes) if (until < now) this.mutes.delete(who);
    for (const [who, list] of this.reports) if (list.every((r) => now - r.time >= REPORT_WINDOW_MS)) this.reports.delete(who);
    for (const [source, times] of this.sent) if (times.every((time) => now - time >= REPORTS_ALLOWED_MS)) this.sent.delete(source);
  }
}

const first = <T>(items: Iterable<T>): T => items[Symbol.iterator]().next().value as T;
