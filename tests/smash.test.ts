import { describe, expect, it } from 'vitest';
import { Swing } from '../shared/protocol.ts';
import { CHARACTERS } from '../src/engine/characters.ts';
import { Match, type GameEvent } from '../src/engine/match.ts';
import { FORMATS } from '../src/engine/score.ts';

const player = (i: 0 | 1) => ({ name: `p${i}`, team: i, hand: 'right' as const, stats: CHARACTERS[0]!.stats, cpu: null });
type Answer = 'smash' | 'bounce';
/** Player 1 serves and then only lobs. Player 0 smashes the lob or lets it bounce. Returns player 0's answers to lobs. */
function lobs(answer: Answer, late = 0) {
  const hits: Extract<GameEvent, { type: 'hit' }>[] = []; let chances = 0, won = 0, lost = 0;
  for (let seed = 1; seed <= 24; seed++) {
    const m = new Match({ players: [player(0), player(1)], format: FORMATS.quick, surface: (['hard', 'clay', 'grass'] as const)[seed % 3]!, seed, firstServer: 1 });
    let lobbed = false, done = false;
    for (let i = 0; i < 120 * 14 && !done; i++) {
      m.update(1 / 120);
      const [a, b] = m.players as [typeof m.players[0], typeof m.players[0]];
      if (m.phase === 'serve' && m.time - m.phaseAt > 1) m.swing(1, { type: Swing.TOSS, power: 0.5, direction: 0, age: 0 });
      if (m.phase === 'toss' && !b.swing && m.time - m.phaseAt > 0.88) m.swing(1, { type: Swing.SERVE, power: 0.4, direction: 0, age: 0 });
      if (m.phase === 'rally') for (const p of [a, b]) {
        if (!p.plan || p.swing || m.lastHitter === p.index || m.time < p.plan.t + (p === a && lobbed ? late : 0)) continue;
        if (p === a && p.plan.smash && answer === 'bounce') continue;
        m.swing(p.index, { type: p === b ? Swing.LOB : p.plan.smash ? Swing.SMASH : Swing.FOREHAND, power: 0.7, direction: 0, age: 0 });
      }
      for (const e of m.drain()) {
        if (e.type === 'smash-chance' && e.player === 0) chances++;
        if (e.type === 'hit') { if (e.player === 1 && e.swing === Swing.LOB) lobbed = true; else if (e.player === 0 && lobbed) { hits.push(e); done = true; } }
        if (e.type === 'point') { if (e.team === 0) won++; else lost++; done = true; }
      }
    }
  }
  return { hits, chances, won, lost };
}
describe('answering a lob', () => {
  const smash = lobs('smash'), late = lobs('smash', 0.12), bounce = lobs('bounce');
  it('is a real overhead, well above the head and clearly faster than a groundstroke', () => {
    expect(smash.chances).toBeGreaterThanOrEqual(20); expect(smash.hits.length).toBeGreaterThanOrEqual(20);
    for (const h of smash.hits) { expect(h.stroke).toBe('overhead'); expect(h.y).toBeGreaterThan(1.85); expect(h.speed).toBeGreaterThan(30); }
  });
  it('still connects when swung a little late', () => { expect(late.hits.length).toBeGreaterThanOrEqual(20); });
  it('can also be played after the bounce', () => { expect(bounce.hits.length).toBeGreaterThanOrEqual(20); });
});
