import { Swing } from '../../shared/protocol.ts';
import { CHARACTERS } from '../../src/engine/characters.ts';
import { DIFFICULTY, Match, type Difficulty } from '../../src/engine/match.ts';
import { FORMATS } from '../../src/engine/score.ts';

/** A model of a person with a phone: imperfect timing, real power, and shots sent to the open side. */
export function humanVsCpu(cpu: Difficulty | keyof typeof DIFFICULTY, o: { timing?: number; seeds?: number } = {}) {
  const d = typeof cpu === 'string' ? DIFFICULTY[cpu] : cpu, spread = o.timing ?? 0.08, why: Record<string, number> = {};
  let won = 0, points = 0, rally = 0, whiffs = 0;
  for (let seed = 1; seed <= (o.seeds ?? 14); seed++) {
    const stats = CHARACTERS[0]!.stats;
    const m = new Match({ players: [{ name: 'h', team: 0, hand: 'right', stats, cpu: null }, { name: 'c', team: 1, hand: 'right', stats, cpu: d }], format: FORMATS.short, surface: 'hard', seed, firstServer: (seed % 2) as 0 | 1 });
    let r = seed * 7919; const rnd = () => (r = (r * 48271) % 2147483647) / 2147483647;
    const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(6.283 * rnd());
    let key = '', err = 0;
    for (let i = 0; i < 120 * 500 && m.phase !== 'match-over'; i++) {
      m.update(1 / 120);
      const p = m.players[0]!, foe = m.players[1]!;
      if (m.phase === 'serve' && m.server === p && m.time - m.phaseAt > 1) m.swing(0, { type: Swing.TOSS, power: 0.5, direction: 0, age: 0 });
      else if (m.phase === 'toss' && m.server === p && !p.swing) { if (key !== 's' + m.phaseAt) { key = 's' + m.phaseAt; err = gauss() * spread; } if (m.time - m.phaseAt > 0.89 + err) m.swing(0, { type: Swing.SERVE, power: 0.75, direction: rnd() * 1.6 - 0.8, age: 0 }); }
      else if (m.phase === 'rally' && p.plan && m.lastHitter === 1 && !p.swing) {
        const k = `r${m.rally}:${m.phaseAt}`; if (key !== k) { key = k; err = gauss() * spread; }
        if (m.time >= p.plan.t + err) { const right = rnd() < 0.75 ? foe.x < 0 : foe.x >= 0; m.swing(0, { type: right ? Swing.BACKHAND : Swing.FOREHAND, power: 0.6 + rnd() * 0.3, direction: (right ? 1 : -1) * 0.44 * rnd(), age: 0 }); key = k; err = 99; }
      }
      for (const e of m.drain()) { if (e.type === 'point') { points++; rally += e.rally; if (e.team === 0) won++; const w = (e.team === 0 ? 'h:' : 'c:') + e.reason; why[w] = (why[w] ?? 0) + 1; } if (e.type === 'whiff' && e.player === 1) whiffs++; }
    }
  }
  return { human: won / points, points, rally: rally / points, whiffs, why: JSON.stringify(why) };
}
