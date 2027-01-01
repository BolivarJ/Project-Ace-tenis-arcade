import type { Match } from '../engine/match.ts';
import { SERVE_IDEAL } from '../engine/match.ts';

/**
 * A swing made on time over a slow link arrives after the ball has gone by. Instead of letting it pass, the match runs
 * in brief slow motion from the ideal moment until the swing could have arrived. Nothing happens on fast links.
 */
export class LagHold {
  private used = new Map<string, number>();
  /** How much of real time the match should advance this frame. `delays` is the one-way delay per player in seconds, 0 if local. */
  scale(m: Match, delays: readonly number[], dt: number): number {
    let scale = 1;
    for (const p of m.players) {
      const delay = Math.min(MAX_HOLD, (delays[p.index] ?? 0) + DETECTION);
      if (delay < WORTH_IT || p.swing) continue;
      const ideal = m.phase === 'toss' && p === m.server ? m.phaseAt + SERVE_IDEAL
        : m.phase === 'rally' && p.plan && m.lastHitter !== null && m.players[m.lastHitter]!.team !== p.team ? p.plan.t : null;
      if (ideal === null || m.time < ideal) continue;
      const key = `${p.index}:${m.phase}:${m.phaseAt}:${m.rally}`, used = this.used.get(key) ?? 0;
      if (used >= delay) continue;
      if (this.used.size > 20) this.used.clear();
      this.used.set(key, used + dt);
      scale = SLOW;
    }
    return scale;
  }
}
const SLOW = 0.2, DETECTION = 0.015, WORTH_IT = 0.04, MAX_HOLD = 0.13;

/** Remembers which match time was on screen at each real moment, so a swing is judged by what its player was seeing. */
export class SeenClock {
  private log: { at: number; time: number }[] = [];
  mark(at: number, time: number) { this.log.push({ at, time }); if (this.log.length > 90) this.log.shift(); }
  clear() { this.log.length = 0; }
  /** Match seconds elapsed since the real moment `ageMs` ago. */
  age(now: number, ageMs: number): number {
    const last = this.log.at(-1);
    if (!last) return ageMs / 1000;
    const t = now - ageMs;
    for (let i = this.log.length - 1; i > 0; i--) {
      const a = this.log[i - 1]!, b = this.log[i]!;
      if (t >= a.at) return last.time - (a.time + (b.time - a.time) * Math.min(1, (t - a.at) / Math.max(0.001, b.at - a.at)));
    }
    return ageMs / 1000;
  }
}
