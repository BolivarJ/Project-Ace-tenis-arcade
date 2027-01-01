import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { CHARACTERS } from '../src/engine/characters.ts';
import { DIFFICULTY, Match } from '../src/engine/match.ts';
import { FORMATS } from '../src/engine/score.ts';
import { Rig } from '../src/render/rig.ts';

it('the string bed is on the ball when the simulation says it was hit', () => {
  const miss: number[] = [];
  for (const hand of ['right', 'left'] as const) for (let seed = 1; seed <= 3; seed++) {
    const m = new Match({ players: ([0, 1] as const).map((team) => ({ name: '', team, hand, stats: CHARACTERS[seed]!.stats, cpu: DIFFICULTY.medium })), format: FORMATS.quick, surface: 'hard', seed });
    const rigs = [new Rig(CHARACTERS[seed]!.id, 0), new Rig(CHARACTERS[0]!.id, 1)], ball = new Vector3();
    for (let f = 0; f < 60 * 50 && m.phase !== 'match-over'; f++) {
      m.step(); m.step(); // 60 fps
      ball.set(m.ball.x, m.ball.y, m.ball.z);
      rigs.forEach((r, i) => r.update(m.players[i]!, m, 1 / 60, ball, null));
      for (const e of m.drain()) if (e.type === 'hit') {
        const r = rigs[e.player]!; r.mesh.updateMatrixWorld(true);
        const head = r.mesh.skeleton.bones[5]!.localToWorld(new Vector3(0, 0.5, 0));
        miss.push(head.distanceTo(new Vector3(e.x, e.y, e.z)));
        for (const b of r.mesh.skeleton.bones) expect(Number.isFinite(b.position.x + b.quaternion.w)).toBe(true);
      }
    }
  }
  miss.sort((a, b) => a - b);
  const p = (q: number) => miss[Math.floor(miss.length * q)]!;
  if (process.env.VERBOSE) process.stderr.write(`${miss.length} hits, racket-to-ball median ${p(0.5).toFixed(3)} m, p95 ${p(0.95).toFixed(3)} m\n`);
  expect(miss.length).toBeGreaterThan(40);
  expect(p(0.5)).toBeLessThan(0.15);
  expect(p(0.95)).toBeLessThan(0.4);
});
