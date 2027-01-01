import { add, axisAngle, cross, fromTo, len, norm, qconj, qmul, qnorm, rotate, scale, type Quat, type V3 } from './math.ts';
import type { MotionSample } from './types.ts';

/** World frame after calibration: x = player's right, y = forward (towards the screen), z = up. */
export const UP: V3 = [0, 0, 1];
/** The phone's long axis is the racket: handle at the bottom edge, head beyond the top edge. */
export const TIP: V3 = [0, 1, 0];

/** Mahony-style complementary filter: gyro for fast motion, gravity to cancel tilt drift. */
export class Orientation {
  q: Quat = [0, 0, 0, 1];
  bias: V3 = [0, 0, 0];
  private started = false;

  /** Align tilt with gravity and set the current heading of the racket as "forward". */
  reset(accel: V3, bias: V3) {
    this.bias = bias;
    const q = fromTo(norm(accel), UP);
    const tip = rotate(q, TIP);
    // With the phone held upright the tip has no heading; fall back to the back of the phone facing the screen.
    const h = Math.hypot(tip[0], tip[1]) > 0.35 ? tip : rotate(q, [0, 0, -1]);
    this.q = qnorm(qmul(axisAngle(UP, Math.atan2(h[0], h[1])), q));
    this.started = true;
  }

  update(s: MotionSample, dt: number): { world: V3; gyro: V3 } {
    const gyro: V3 = [s.gyro[0] - this.bias[0], s.gyro[1] - this.bias[1], s.gyro[2] - this.bias[2]];
    if (!this.started) { this.reset(s.accel, this.bias); return { world: rotate(this.q, gyro), gyro }; }
    let w = gyro;
    const g = len(s.accel), speed = len(gyro);
    // Trust gravity only when the phone is not being accelerated by the arm.
    const trust = Math.max(0, 1 - Math.abs(g - 9.81) / 1.5) * (speed < 3 ? 1 : 0.1);
    if (trust > 0) {
      const upDev = rotate(qconj(this.q), UP);
      w = add(w, scale(cross(norm(s.accel), upDev), 1.6 * trust));
    }
    const a = len(w) * dt;
    if (a > 1e-7) this.q = qnorm(qmul(this.q, axisAngle(w, a)));
    return { world: rotate(this.q, gyro), gyro };
  }
  tip(): V3 { return rotate(this.q, TIP); }
}

export interface CalibrationResult { ok: boolean; reason?: 'moving' | 'no-data'; bias: V3; accel: V3; noise: number }

/** Collects a short still period: gyro bias, sensor noise and the neutral pose. */
export class Calibrator {
  private s: MotionSample[] = [];
  readonly duration: number;
  constructor(duration = 1000) { this.duration = duration; }
  /** 0..1. Any real movement restarts the window, so holding still is the only way through. */
  push(s: MotionSample): number {
    if (len(s.gyro) > 0.6) { this.s.length = 0; return 0; }
    this.s.push(s);
    return Math.min(1, (s.t - this.s[0]!.t) / this.duration);
  }
  result(): CalibrationResult {
    const n = this.s.length;
    if (n < 8) return { ok: false, reason: 'no-data', bias: [0, 0, 0], accel: [0, 0, 9.81], noise: 0 };
    const mean = (f: (s: MotionSample) => V3) => scale(this.s.reduce<V3>((a, x) => add(a, f(x)), [0, 0, 0]), 1 / n);
    const bias = mean((x) => x.gyro), accel = mean((x) => x.accel);
    const noise = Math.sqrt(this.s.reduce((a, x) => a + (x.gyro[0] - bias[0]) ** 2 + (x.gyro[1] - bias[1]) ** 2 + (x.gyro[2] - bias[2]) ** 2, 0) / n);
    return noise > 0.25 ? { ok: false, reason: 'moving', bias, accel, noise } : { ok: true, bias, accel, noise };
  }
}
