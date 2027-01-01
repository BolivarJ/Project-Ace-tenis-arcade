import { describe, expect, it } from 'vitest';
import { Swing } from '../shared/protocol.ts';
import { CHARACTERS } from '../src/engine/characters.ts';
import { DIFFICULTY, Match } from '../src/engine/match.ts';
import { FORMATS } from '../src/engine/score.ts';

/** A player who swings exactly when they see the ball arrive, over a link with this one-way delay (s). */
function play(delay: number) {
  let hits = 0, perfect = 0, whiffs = 0, depth = 0, jump = 0;
  for (let seed = 1; seed <= 25; seed++) {
    const stats = CHARACTERS[0]!.stats;
    const m = new Match({ players: [{ name: 'a', team: 0, hand: 'right', stats, cpu: null }, { name: 'b', team: 1, hand: 'right', stats, cpu: DIFFICULTY.medium }], format: FORMATS.short, surface: 'hard', seed, firstServer: 1 });
    const way: { at: number; made: number }[] = []; let answered = '', last = m.ball.z;
    for (let i = 0; i < 120 * 25; i++) {
      m.step();
      const p = m.players[0]!, k = `${m.phaseAt}:${m.rally}`;
      if (m.phase === 'rally' && m.lastHitter === 1 && p.plan && answered !== k && m.time >= p.plan.t) { answered = k; way.push({ at: m.time + delay, made: m.time }); }
      while (way[0] && way[0].at <= m.time) m.swing(0, { type: Swing.FOREHAND, power: 0.6, direction: 0, age: m.time - way.shift()!.made });
      for (const e of m.drain()) { if (e.type === 'hit' && e.player === 0) { hits++; depth += e.z - p.z; if (e.quality === 'perfect') perfect++; } if (e.type === 'whiff' && e.player === 0) whiffs++; }
      const shown = m.ball.z + m.warp.z; if (m.phase === 'rally') jump = Math.max(jump, Math.abs(shown - last)); last = shown;
    }
  }
  return { hits, perfect: perfect / hits, whiffs, depth: depth / hits, jump };
}
describe('a slow link plays like a fast one', () => {
  const fast = play(0), slow = play(0.09);
  if (process.env.VERBOSE) console.table({ fast, slow });
  it('the ball is struck at the same place', () => { expect(Math.abs(slow.depth - fast.depth)).toBeLessThan(0.25); });
  it('good timing stays good', () => { expect(slow.perfect).toBeGreaterThan(0.95); expect(slow.whiffs).toBeLessThanOrEqual(fast.whiffs + 1); });
  it('the ball is never shown jumping', () => { expect(slow.jump).toBeLessThan(0.9); });
});
