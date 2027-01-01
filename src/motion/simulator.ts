import { axisAngle, cross, qconj, qlog, qmul, qnorm, rotate, scale, sub, add, type Quat, type V3 } from './math.ts';
import { TIP, UP } from './fusion.ts';
import type { RawSample } from './types.ts';

/** SYNTHETIC sensor data for development and automated tests. Not a substitute for real phones. */
export type GestureName = 'forehand' | 'backhand' | 'smash' | 'lob' | 'serve' | 'idle' | 'fidget' | 'shake' | 'walk' | 'slow-reposition' | 'knock' | 'roll' | 'lift';
export interface SimOptions {
  rate: number; /** 1 = ordinary swing */ strength: number; hand: 'left' | 'right'; noise: number; bias: V3;
  /** emulate the inverted accelerometer sign */ inverted: boolean; /** emulate alpha=z naming */ legacyAxes: boolean;
  /** constant roll of the phone in the hand, rad */ roll: number; /** compass heading of the player, rad */ yaw: number;
  jitter: number; seed: number;
}
export const SIM_DEFAULTS: SimOptions = {
  rate: 60, strength: 1, hand: 'right', noise: 0.04, bias: [0.015, -0.01, 0.02], inverted: false, legacyAxes: false, roll: 0, yaw: 0.8, jitter: 0.1, seed: 1,
};

/** Keyframes: time (s), heading (rad, + = player's right), elevation (rad). Right-handed; mirrored for left. */
type Key = [t: number, heading: number, elevation: number];
const d = (deg: number) => (deg * Math.PI) / 180;
const KEYS: Record<GestureName, (v: number) => Key[]> = {
  forehand: (v) => [[0, 0, 0], [0.45, d(65), d(-8)], [0.55, d(68), d(-10)], [0.55 + 0.26 / v, d(-75), d(18)], [0.9 + 0.26 / v, d(-60), d(20)], [1.7 + 0.26 / v, 0, 0]],
  backhand: (v) => [[0, 0, 0], [0.45, d(-65), d(-8)], [0.55, d(-68), d(-10)], [0.55 + 0.26 / v, d(75), d(18)], [0.9 + 0.26 / v, d(60), d(20)], [1.7 + 0.26 / v, 0, 0]],
  smash: (v) => [[0, 0, 0], [0.5, d(5), d(85)], [0.62, d(5), d(95)], [0.62 + 0.24 / v, d(-8), d(-35)], [1 + 0.24 / v, d(-8), d(-35)], [1.8 + 0.24 / v, 0, 0]],
  lob: (v) => [[0, 0, 0], [0.45, 0, d(-60)], [0.55, 0, d(-65)], [0.55 + 0.26 / v, d(-5), d(65)], [0.9 + 0.26 / v, d(-5), d(65)], [1.8 + 0.26 / v, 0, 0]],
  serve: (v) => [[0, 0, 0], [0.45, d(4), d(80)], [1.25, d(4), d(92)], [1.25 + 0.24 / v, d(-12), d(-30)], [1.6 + 0.24 / v, d(-12), d(-30)], [2.4 + 0.24 / v, 0, 0]],
  idle: () => [[0, 0, 0], [2, 0, 0]],
  fidget: () => [[0, 0, 0], [0.4, d(14), d(10)], [0.9, d(-12), d(-6)], [1.3, d(10), d(12)], [1.9, d(-4), 0], [2.4, 0, 0]],
  shake: () => [[0, 0, 0], ...Array.from({ length: 16 }, (_, i): Key => [0.3 + i * 0.07, d(i % 2 ? 11 : -11), 0]), [1.9, 0, 0]],
  walk: () => [[0, 0, 0], ...Array.from({ length: 8 }, (_, i): Key => [0.3 + i * 0.45, d(i % 2 ? 9 : -9), d(i % 2 ? -14 : 8)]), [4.2, 0, 0]],
  'slow-reposition': () => [[0, 0, 0], [0.9, d(80), d(20)], [1.6, d(80), d(20)], [2.6, d(-40), d(-30)], [3.4, 0, 0]],
  knock: () => [[0, 0, 0], [0.5, 0, 0], [0.52, d(6), d(3)], [0.54, d(-2), 0], [0.58, 0, 0], [1.2, 0, 0]],
  roll: () => [[0, 0, 0], [2, 0, 0]],
  lift: () => [[0, 0, 0], [2, 0, 0]],
};

/** Monotone cubic (Fritsch-Carlson) so keyframes never overshoot into spurious counter-rotations. */
function curve(keys: Key[], idx: 1 | 2, t: number) {
  const n = keys.length;
  if (t <= keys[0]![0]) return keys[0]![idx];
  if (t >= keys[n - 1]![0]) return keys[n - 1]![idx];
  let i = 0; while (t > keys[i + 1]![0]) i++;
  const slope = (j: number) => (keys[j + 1]![idx] - keys[j]![idx]) / (keys[j + 1]![0] - keys[j]![0]);
  const tan = (j: number) => {
    if (j === 0 || j === n - 1) return 0;
    const a = slope(j - 1), b = slope(j);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  const h = keys[i + 1]![0] - keys[i]![0], u = (t - keys[i]![0]) / h;
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * keys[i]![idx] + (u3 - 2 * u2 + u) * h * tan(i) + (3 * u2 - 2 * u3) * keys[i + 1]![idx] + (u3 - u2) * h * tan(i + 1);
}

export function simulate(gesture: GestureName, options: Partial<SimOptions> = {}, t0 = 1000, lead = 1.3): { samples: RawSample[]; /** ms of peak tip speed */ peakAt: number } {
  const o = { ...SIM_DEFAULTS, ...options };
  let seed = o.seed >>> 0 || 1;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.73;
  const keys = KEYS[gesture](o.strength);
  const mirror = o.hand === 'left' ? -1 : 1;
  const pose = (t: number): Quat => {
    const g = t - lead;
    const heading = curve(keys, 1, g) * mirror, elev = curve(keys, 2, g);
    const wobble = 0.006 * Math.sin(t * 9) + 0.004 * Math.sin(t * 23);
    const roll = o.roll + (gesture === 'roll' ? 2.2 * Math.sin(Math.max(0, g) * 5) : 0);
    // +heading = to the right = clockwise from above = negative about up.
    const yaw = axisAngle(UP, -(heading + wobble) + o.yaw);
    return qnorm(qmul(qmul(yaw, axisAngle([1, 0, 0], elev + wobble)), axisAngle(TIP, roll)));
  };
  const ARM = 0.55; // m from shoulder/elbow pivot to the phone
  /** 'lift' raises the whole hand 45 cm in half a second. */
  const height = (t: number) => { if (gesture !== 'lift') return 0; const u = Math.max(0, Math.min(1, (t - lead - 0.3) / 0.5)); return 0.45 * u * u * u * (10 - 15 * u + 6 * u * u); };
  const pos = (t: number) => add(scale(rotate(pose(t), TIP), ARM), [0, 0, height(t)]);
  const end = lead + keys[keys.length - 1]![0] + 0.5;
  const samples: RawSample[] = [];
  let peak = 0, peakAt = 0;
  for (let t = 0; t < end; t += (1 / o.rate) * (1 + o.jitter * (rnd() - 0.5))) {
    const h = 0.002;
    const q = pose(t);
    const w = scale(qlog(qmul(qconj(pose(t - h)), pose(t + h))), 1 / (2 * h)); // body rate
    const acc = scale(add(sub(pos(t + h), scale(pos(t), 2)), pos(t - h)), 1 / (h * h));
    const f = rotate(qconj(q), add(acc, [0, 0, 9.81]));
    const tipSpeed = Math.hypot(...cross(w, TIP));
    if (tipSpeed > peak) { peak = tipSpeed; peakAt = t0 + t * 1000; }
    const n = () => gauss() * o.noise;
    const g: V3 = [w[0] + o.bias[0] + n(), w[1] + o.bias[1] + n(), w[2] + o.bias[2] + n()];
    const deg = g.map((v) => Math.max(-2000, Math.min(2000, (v * 180) / Math.PI))) as V3;
    const s = o.inverted ? -1 : 1;
    const a = f.map((v) => s * (v + gauss() * o.noise * 2)) as V3;
    const up = rotate(qconj(q), UP);
    const ob = Math.atan2(up[1], Math.hypot(up[0], up[2])), og = Math.atan2(-up[0], up[2]);
    samples.push({
      t: t0 + t * 1000,
      alpha: o.legacyAxes ? deg[2] : deg[0], beta: o.legacyAxes ? deg[0] : deg[1], gamma: o.legacyAxes ? deg[1] : deg[2],
      ax: a[0], ay: a[1], az: a[2],
      ob: (ob * 180) / Math.PI, og: (og * 180) / Math.PI,
    });
  }
  return { samples, peakAt };
}
