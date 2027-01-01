import { axisAngle, dot, len, norm, qconj, qmul, qnorm, rotate, type Quat, type V3 } from './math.ts';
import type { MotionSample, RawSample } from './types.ts';

const RAD = Math.PI / 180;
const MAPPINGS: ((a: number, b: number, g: number) => V3)[] = [
  (a, b, g) => [a, b, g], // current W3C: alpha=x, beta=y, gamma=z
  (a, b, g) => [b, g, a], // older implementations followed the Euler naming: alpha=z, beta=x, gamma=y
];

/**
 * Turns browser readings into canonical samples without trusting the user agent string.
 *
 * Browsers have disagreed on the sign of accelerationIncludingGravity and on which axis each rotationRate
 * field means, so both are inferred from physics:
 *  - sign: compared with the "up" vector implied by DeviceOrientation (falls back to a UA hint);
 *  - axes: between two calm moments, integrating the gyroscope must predict where gravity ended up.
 */
export class Normalizer {
  sign = 1;
  mapping = 0;
  private signVotes = 0;
  /** Accumulated prediction error (rad) of each axis mapping. */
  private error = [0, 0];
  private turn: Quat[] = [[0, 0, 0, 1], [0, 0, 0, 1]];
  private anchor: { t: number; up: V3 } | null = null;
  private prevT = 0;

  constructor(hintInverted = false) { this.sign = hintInverted ? -1 : 1; }

  push(r: RawSample): MotionSample | null {
    if (r.ax === null || r.ay === null || r.az === null || r.alpha === null || r.beta === null || r.gamma === null) return null;
    const raw: V3 = [r.ax, r.ay, r.az];
    this.resolveSign(raw, r);
    const accel: V3 = [raw[0] * this.sign, raw[1] * this.sign, raw[2] * this.sign];
    const a = r.alpha * RAD, b = r.beta * RAD, g = r.gamma * RAD;
    this.resolveAxes(r.t, accel, a, b, g);
    return { t: r.t, gyro: MAPPINGS[this.mapping]!(a, b, g), accel };
  }

  private resolveSign(raw: V3, r: RawSample) {
    if (r.ob == null || r.og == null || Math.abs(this.signVotes) > 40) return;
    const mag = len(raw);
    if (mag < 8.5 || mag > 11) return;
    const b = r.ob * RAD, g = r.og * RAD;
    const up: V3 = [-Math.cos(b) * Math.sin(g), Math.sin(b), Math.cos(b) * Math.cos(g)];
    const c = dot(norm(raw), up);
    if (Math.abs(c) < 0.8) return;
    this.signVotes += Math.sign(c);
    if (Math.abs(this.signVotes) >= 5) this.sign = Math.sign(this.signVotes);
  }

  private resolveAxes(t: number, a: V3, al: number, be: number, ga: number) {
    const dt = (t - this.prevT) / 1000;
    this.prevT = t;
    if (dt <= 0 || dt > 0.1) { this.anchor = null; return; }
    MAPPINGS.forEach((m, i) => {
      const w = m(al, be, ga), angle = len(w) * dt;
      if (angle > 1e-7) this.turn[i] = qnorm(qmul(this.turn[i]!, axisAngle(w, angle)));
    });
    const calm = Math.hypot(al, be, ga) < 0.5 && Math.abs(len(a) - 9.81) < 0.4;
    if (!calm) return;
    const up = norm(a);
    if (this.anchor && t - this.anchor.t < 4000 && dot(up, this.anchor.up) < 0.97) {
      const from = this.anchor.up;
      this.turn.forEach((q, i) => {
        const predicted = rotate(qconj(q), from);
        this.error[i] = this.error[i]! + Math.acos(Math.max(-1, Math.min(1, dot(predicted, up))));
      });
      if (this.error[1 - this.mapping]! < this.error[this.mapping]! - 0.6) this.mapping = 1 - this.mapping;
      this.anchor = null;
    }
    if (!this.anchor || dot(up, this.anchor.up) >= 0.97) {
      this.anchor = { t, up };
      this.turn = [[0, 0, 0, 1], [0, 0, 0, 1]];
    }
  }
}
