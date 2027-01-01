import { describe, expect, it } from 'vitest';
import { Swing, SWING_NAMES } from '../shared/protocol.ts';
import { CHARACTERS } from '../src/engine/characters.ts';
import { Match } from '../src/engine/match.ts';
import { FORMATS } from '../src/engine/score.ts';
import { MotionPipeline } from '../src/motion/pipeline.ts';
import { simulate, type GestureName } from '../src/motion/simulator.ts';

/** Plays gestures one after another, as on one phone. */
function phone() {
  const p = new MotionPipeline(); let t0 = 1000; const seen: string[] = []; p.startCalibration();
  const run = (g: GestureName, until = Infinity, seed = 1) => { const from = seen.length, s = simulate(g, { seed }, t0).samples.filter((x) => x.t < t0 + until); for (const x of s) { const d = p.push(x); if (d) seen.push(SWING_NAMES[d.type]); } t0 = s.at(-1)!.t + 17; return seen.slice(from); };
  return { p, run };
}
describe('serving with a phone', () => {
  it('a toss that came down unused can be repeated', () => {
    const { p, run } = phone(); run('idle'); p.detector.setMode('serve');
    for (let k = 1; k <= 3; k++) { expect(run('serve', 2450, k)).toEqual(['TOSS']); p.detector.setMode('serve', true); run('idle'); p.detector.setMode('serve', false); run('idle'); }
  });
  it('lifting the hand without tilting the phone also tosses', () => { for (let seed = 1; seed <= 6; seed++) { const { p, run } = phone(); run('idle'); p.detector.setMode('serve'); expect(run('lift', Infinity, seed)).toEqual(['TOSS']); } });
  it('resting, walking and fidgeting do not toss', () => { for (const g of ['idle', 'walk', 'fidget', 'roll'] as const) for (let seed = 1; seed <= 5; seed++) { const { p, run } = phone(); run('idle'); p.detector.setMode('serve'); expect(run(g, Infinity, seed), g).toEqual([]); } });
  it('once the rally starts every stroke is itself again', () => {
    const { p, run } = phone(); run('idle'); p.detector.setMode('serve'); expect(run('serve')).toEqual(['TOSS', 'SERVE']); p.detector.setMode('rally'); run('idle');
    for (const [g, n] of [['forehand', 'FOREHAND'], ['lob', 'LOB'], ['backhand', 'BACKHAND'], ['smash', 'SMASH']] as const) expect(run(g)).toEqual([n]);
  });
  const match = () => { const pl = (team: 0 | 1) => ({ name: '', team, hand: 'right' as const, stats: CHARACTERS[0]!.stats, cpu: null }); const m = new Match({ players: [pl(0), pl(1)], format: FORMATS.quick, surface: 'hard', seed: 3 }); while (m.phase !== 'serve') m.step(); return m; };
  const go = (m: Match, s: number) => { for (let i = 0; i < s * 120; i++) m.step(); };
  it('a toss asked for too early happens when the server is ready', () => { const m = match(); m.swing(0, { type: Swing.TOSS, power: 0.5, direction: 0, age: 0 }); expect(m.phase).toBe('serve'); let tossed = false; for (let i = 0; i < 360; i++) { m.step(); tossed ||= m.phase === 'toss'; } expect(tossed).toBe(true); });
  it('tossing and swinging in one motion still serves', () => { for (const gap of [0.05, 0.2, 0.4, 0.8]) { const m = match(); go(m, 1.5); m.swing(0, { type: Swing.TOSS, power: 0.5, direction: 0, age: 0 }); go(m, gap); m.swing(0, { type: Swing.SERVE, power: 0.6, direction: 0, age: 0 }); go(m, 1); expect(m.drain().some((e) => e.type === 'hit'), `gap ${gap}`).toBe(true); } });
});
