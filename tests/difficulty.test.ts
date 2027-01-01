import { describe, expect, it } from 'vitest';
import { humanVsCpu } from './support/human.ts';

describe('the computer against a human-like player', () => {
  const levels = ['easy', 'medium', 'hard'] as const;
  const regular = levels.map((l) => humanVsCpu(l, { timing: 0.07 })), sharp = humanVsCpu('hard', { timing: 0.05 });
  if (process.env.VERBOSE) console.table([...regular, sharp]);
  it('each level is clearly harder than the last', () => { expect(regular[0]!.human - regular[1]!.human).toBeGreaterThan(0.08); expect(regular[1]!.human - regular[2]!.human).toBeGreaterThan(0.15); });
  it('easy is winnable; hard beats a regular player but not a sharp one every time', () => {
    expect(regular[0]!.human).toBeGreaterThan(0.7); expect(regular[2]!.human).toBeLessThan(0.48); expect(regular[2]!.human).toBeGreaterThan(0.18); expect(sharp.human).toBeGreaterThan(0.38); expect(sharp.human).toBeLessThan(0.8);
  });
});
