import { describe, expect, it } from 'vitest';
import { Swing } from '../shared/protocol.ts';
import { CHARACTERS } from '../src/engine/characters.ts';
import { DIFFICULTY, Match } from '../src/engine/match.ts';
import { FORMATS } from '../src/engine/score.ts';
import { LagHold, SeenClock } from '../src/game/latency.ts';

/** A player who swings exactly when they SEE the ball arrive, over a link with this one-way delay. */
function play(delay: number, hold: boolean) {
  let behind = 0, hits = 0, perfect = 0, missed = 0, slowed = 0, real = 0;
  for (let seed = 1; seed <= 25; seed++) {
    const stats = CHARACTERS[0]!.stats;
    const m = new Match({ players: [{ name: 'a', team: 0, hand: 'right', stats, cpu: null }, { name: 'b', team: 1, hand: 'right', stats, cpu: DIFFICULTY.medium }], format: FORMATS.short, surface: 'hard', seed, firstServer: 1 });
    const lag = new LagHold(), seen = new SeenClock(), flying: { at: number; made: number }[] = []; let now = 0, answered = -1;
    for (let f = 0; f < 60 * 25; f++) {
      now += 1000 / 60; const scale = hold ? lag.scale(m, [delay, 0], 1 / 60) : 1;
      real++; if (scale < 1) slowed++;
      m.update(scale / 60); seen.mark(now, m.time);
      const p = m.players[0]!;
      if (m.phase === 'rally' && m.lastHitter === 1 && p.plan && answered !== m.rally && m.time >= p.plan.t - 0.008) { answered = m.rally; flying.push({ at: now + delay * 1000, made: now }); }
      while (flying[0] && flying[0].at <= now) { const s = flying.shift()!; m.swing(0, { type: Swing.FOREHAND, power: 0.6, direction: 0, age: hold ? seen.age(now, now - s.made) : (now - s.made) / 1000 }); behind += Math.max(0, m.ball.z - (p.plan?.z ?? m.ball.z)); hits++; }
      for (const e of m.drain()) { if (e.type === 'hit' && e.player === 0 && e.quality === 'perfect') perfect++; if (e.type === 'whiff' && e.player === 0) missed++; }
    }
  }
  return { behind: behind / hits, perfect: perfect / hits, missed: missed / hits, slowed: slowed / real, hits };
}
describe('playing over a slow link', () => {
  const r = { fast: play(0.004, true), before: play(0.08, false), after: play(0.08, true) };
  if (process.env.VERBOSE) console.table(r);
  it('the ball is struck near where the player saw it', () => { expect(r.before.behind).toBeGreaterThan(0.8); expect(r.after.behind).toBeLessThan(r.before.behind * 0.45); });
  it('well timed swings stay perfect and are not missed', () => { expect(r.after.perfect).toBeGreaterThan(0.9); expect(r.after.missed).toBeLessThan(0.03); });
  it('never slows a fast link, and hardly slows a slow one', () => { expect(r.fast.slowed).toBe(0); expect(r.after.slowed).toBeLessThan(0.08); });
});
