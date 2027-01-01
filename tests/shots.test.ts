import { describe, expect, it } from 'vitest';
import { Swing, type SwingType } from '../shared/protocol.ts';
import { CHARACTERS } from '../src/engine/characters.ts';
import { DIFFICULTY, Match } from '../src/engine/match.ts';
import { FORMATS } from '../src/engine/score.ts';

/** Player 0 answers a computer that only serves with the same gesture every time, well timed, as a phone does. */
function answer(type: SwingType, direction: number, hand: 'left' | 'right' = 'right') {
  const land: number[] = [], speed: number[] = []; let inside = 0, apex = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const stats = CHARACTERS[0]!.stats;
    const m = new Match({ players: [{ name: 'a', team: 0, hand, stats, cpu: null }, { name: 'b', team: 1, hand: 'right', stats, cpu: { ...DIFFICULTY.hard, miss: 1 } }], format: FORMATS.quick, surface: 'hard', seed, firstServer: 1 });
    let hit = false, top = 0;
    for (let i = 0; i < 120 * 12; i++) {
      m.update(1 / 120);
      const p = m.players[0]!;
      if (!hit && p.plan && m.lastHitter === 1 && m.time >= p.plan.t - 0.01 && !p.swing) m.swing(0, { type, power: 0.6, direction, age: 0 });
      let done = false;
      for (const e of m.drain()) {
        if (e.type === 'hit' && e.player === 0) { hit = true; speed.push(e.speed); }
        else if (hit && e.type === 'bounce') { land.push(m.ball.x); if (Math.abs(m.ball.x) < 4.2 && m.ball.z < 0 && m.ball.z > -11.95) inside++; done = true; }
        else if (hit && (e.type === 'hit' || e.type === 'net')) done = true;
      }
      if (hit) top = Math.max(top, m.ball.y);
      if (done) break;
    }
    apex += top / 60;
  }
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  return { x: avg(land), speed: avg(speed), apex, n: land.length, inside: inside / land.length };
}
describe('each gesture is a different shot', () => {
  const swipe = 0.44; // what the phone sends for a level swipe
  const r = { fh: answer(Swing.FOREHAND, -swipe), bh: answer(Swing.BACKHAND, swipe), fh0: answer(Swing.FOREHAND, 0), bh0: answer(Swing.BACKHAND, 0), lob: answer(Swing.LOB, 0), smash: answer(Swing.SMASH, 0), lefty: answer(Swing.FOREHAND, swipe, 'left') };
  if (process.env.VERBOSE) console.table(r);
  it('forehand and backhand go to opposite sides, mirrored for left-handers', () => {
    expect(r.fh.x).toBeLessThan(-1.5); expect(r.bh.x).toBeGreaterThan(1.5); expect(r.lefty.x).toBeGreaterThan(1.5);
    expect(r.fh0.x).toBeLessThan(-0.6); expect(r.bh0.x).toBeGreaterThan(0.6);
  });
  it('a smash is clearly the fastest and a lob clearly the highest', () => {
    expect(r.smash.speed).toBeGreaterThan(r.fh.speed * 1.12); expect(r.lob.apex).toBeGreaterThan(r.fh.apex * 1.6);
  });
  it('well timed shots land in', () => { for (const s of Object.values(r)) { expect(s.n).toBeGreaterThan(25); expect(s.inside).toBeGreaterThan(0.85); } });
});
