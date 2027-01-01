/** All input here is SYNTHETIC. Passing says the maths is right, not that real phones feel right. */
import { describe, expect, it } from 'vitest';
import { Swing, SWING_NAMES } from '../shared/protocol.ts';
import type { DetectedSwing, DetectorConfig } from '../src/motion/detector.ts';
import { MotionPipeline } from '../src/motion/pipeline.ts';
import { simulate, type GestureName, type SimOptions } from '../src/motion/simulator.ts';

function detect(g: GestureName, o: Partial<SimOptions> = {}, mode: 'rally' | 'serve' = 'rally', cfg: Partial<DetectorConfig> = {}) {
  const p = new MotionPipeline(cfg, o.hand ?? 'right');
  p.detector.mode = mode;
  p.startCalibration();
  const { samples, peakAt } = simulate(g, o);
  const found = samples.map((s) => p.push(s)).filter((x): x is DetectedSwing => !!x);
  return { found, names: found.map((f) => SWING_NAMES[f.type]), peakAt, p };
}
const EXPECT = { forehand: Swing.FOREHAND, backhand: Swing.BACKHAND, smash: Swing.SMASH, lob: Swing.LOB } as const;
const gestures = Object.keys(EXPECT) as (keyof typeof EXPECT)[];

describe('swing recognition (synthetic sensors)', () => {
  for (const g of gestures)
    it(`${g}: exactly one correct swing across hands, rates, grips, headings and platforms`, () => {
      const wrong: string[] = [];
      let n = 0;
      for (const hand of ['right', 'left'] as const)
        for (const rate of [50, 60, 100])
          for (const roll of [0, -1.57, 1.2])
            for (const strength of [0.75, 1, 1.6])
              for (const platform of [{}, { inverted: true }]) {
                n++;
                const o = { hand, rate, roll, strength, ...platform, yaw: n * 0.7, seed: n };
                const r = detect(g, o);
                if (r.found.length !== 1 || r.found[0]!.type !== EXPECT[g]) wrong.push(JSON.stringify(o) + ' -> ' + (r.names.join() || r.p.detector.state.lastReject));
              }
      expect(wrong.slice(0, 6), `${wrong.length}/${n} wrong`).toEqual([]);
    });

  for (const g of ['idle', 'fidget', 'shake', 'walk', 'slow-reposition', 'knock', 'roll'] as const)
    it(`${g}: never fires`, () => {
      for (let seed = 1; seed <= 8; seed++) expect(detect(g, { seed, rate: seed % 2 ? 60 : 100, roll: seed }).names).toEqual([]);
    });

  it('serve mode: raise = toss, then swing down = serve', () => {
    for (let seed = 1; seed <= 8; seed++) expect(detect('serve', { seed, hand: seed % 2 ? 'right' : 'left', roll: seed * 0.5 }, 'serve').names).toEqual(['TOSS', 'SERVE']);
  });

  it('power grows with swing speed', () => {
    const p = [0.75, 1, 1.4, 2].map((strength) => detect('forehand', { strength }).found[0]!.power);
    for (let i = 1; i < p.length; i++) expect(p[i]!).toBeGreaterThan(p[i - 1]!);
    expect(p[0]!).toBeLessThan(0.55); expect(p[3]!).toBeGreaterThan(0.75);
  });

  it('fires within two sensor samples of the physical peak', () => {
    for (const rate of [50, 60, 100]) {
      const r = detect('forehand', { rate, strength: 1.2 });
      expect(r.found[0]!.detectedAt - r.peakAt).toBeLessThan((1000 / rate) * 2.6);
    }
  });

  it('survives a browser that names rotation axes the old way', () => {
    const p = new MotionPipeline();
    p.startCalibration();
    let t = 1000;
    for (const g of ['fidget', 'slow-reposition', 'lob'] as const)
      for (const s of simulate(g, { legacyAxes: true }, t).samples) { p.push(s); t = s.t + 16; }
    expect(p.normalizer.mapping).toBe(1);
  });
  it('keeps the standard axes on a standard browser', () => {
    const p = new MotionPipeline();
    let t = 1000;
    for (let seed = 1; seed < 6; seed++)
      for (const g of ['fidget', 'walk', 'slow-reposition', 'forehand', 'smash', 'lob', 'roll'] as const)
        for (const s of simulate(g, { seed, roll: seed }, t).samples) { p.push(s); t = s.t + 16; }
    expect(p.normalizer.mapping).toBe(0);
  });
  it('infers an inverted accelerometer', () => {
    expect(detect('idle', { inverted: true }).p.normalizer.sign).toBe(-1);
    expect(detect('idle').p.normalizer.sign).toBe(1);
  });
  it('ignores samples without gyroscope data', () => {
    const p = new MotionPipeline();
    expect(p.push({ t: 1, alpha: null, beta: null, gamma: null, ax: 0, ay: 0, az: 9.8 })).toBeNull();
    expect(p.last).toBeNull();
  });
  it('calibration waits for stillness', () => {
    const p = new MotionPipeline();
    p.startCalibration();
    for (const s of simulate('shake', {}, 1000, 0).samples.filter((s) => s.t < 2200)) p.push(s);
    expect(p.calibrated).toBe(false);
  });
});
