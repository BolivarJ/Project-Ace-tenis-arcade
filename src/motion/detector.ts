import { Swing, type SwingType } from '../../shared/protocol.ts';
import type { Hand } from '../../shared/room.ts';
import { Orientation, UP } from './fusion.ts';
import { clamp01, cross, dot, len, rotate, type V3 } from './math.ts';
import type { MotionSample } from './types.ts';

export interface DetectorConfig {
  /** 0.5 (needs big swings) .. 2 (reacts to small ones) */ sensitivity: number;
  /** rad/s at which a movement starts being tracked */ onset: number;
  /** rad/s a swing must reach */ minPeak: number;
  /** rad/s mapped to 100 % power */ maxPeak: number;
  /** rad swept before a swing can count */ minAngle: number;
  /** net rotation / total rotation: rejects shaking */ minStraightness: number;
  /** s; shorter bursts are knocks, longer ones are repositioning */ minDuration: number; maxDuration: number;
  /** s after a swing during which the follow-through is ignored */ cooldown: number;
  /** minPeak multiplier for a move that starts at rest near neutral (probably a backswing) */ backswingGuard: number;
  /** how horizontal the rotation axis must be (0..1) for an upward swing to be a lob / a downward one a smash */ liftRatio: number; dropRatio: number;
  /** m/s^2 of arm acceleration that must accompany the rotation; wrist flicks fall below */ minAccel: number;
}
export const DEFAULT_CONFIG: DetectorConfig = {
  sensitivity: 1, onset: 3, minPeak: 7.5, maxPeak: 24, minAngle: 0.55, minStraightness: 0.6, minDuration: 0.05, maxDuration: 0.9,
  cooldown: 0.28, backswingGuard: 1.3, liftRatio: 0.82, dropRatio: 0.76, minAccel: 4,
};

export interface DetectedSwing {
  type: SwingType; power: number; direction: number; confidence: number;
  /** ms, sample clock, when the racket moved fastest */ peakAt: number; detectedAt: number;
  features: SwingFeatures;
}
export interface SwingFeatures {
  peakOmega: number; peakAccel: number; angle: number; straightness: number; duration: number;
  yaw: number; lift: number; startElevation: number; endElevation: number; heading: number; prepared: boolean;
}
export type RejectReason = 'weak' | 'short' | 'shake' | 'slow' | 'twist' | 'no-accel' | 'cooldown';

export interface DetectorState {
  omega: number; accel: number; elevation: number; heading: number; tracking: boolean;
  gyro: V3; worldGyro: V3; lastReject: RejectReason | null;
}

interface Track {
  t0: number; samples: number; path: number; net: V3; peak: number; peakT: number; peakHeading: number; peakElev: number;
  peakAccel: number; yaw: number; pitch: V3; up: number; down: number; tipPath: number; startElev: number; prepared: boolean; fired: boolean;
}

/**
 * Racket swing recogniser. Everything is measured from the world-frame velocity of the racket tip, so the
 * result does not depend on how the phone is rolled in the hand, on screen rotation or on compass heading:
 *   sideways tip motion, counter-clockwise seen from above = a right-hander's forehand; clockwise = backhand;
 *   mostly rising = lob; mostly falling from above the shoulder = smash (or serve, in serve mode).
 * A swing fires on the first sample after its angular-velocity peak, not when the movement ends.
 */
export class SwingDetector {
  config: DetectorConfig;
  hand: Hand = 'right';
  mode: 'rally' | 'serve' = 'rally';
  readonly orientation = new Orientation();
  readonly state: DetectorState = {
    omega: 0, accel: 0, elevation: 0, heading: 0, tracking: false, gyro: [0, 0, 0], worldGyro: [0, 0, 0], lastReject: null,
  };
  private prevT = 0;
  private track: Track | null = null;
  private lastSwing = { t: -1e9, peak: 0 };
  /** Signed yaw accumulated by slow movement over roughly the last half second: reveals the backswing. */
  private prep = 0;
  private raisedSince: number | null = null;
  private tossed = false;
  private hostTossed = false;
  private tossedAt = 0;
  /** Lowest elevation since a toss became possible: raising is measured from there, whatever the calibrated pose. */
  private low = Infinity;
  /** m/s, upward speed of the hand, leaking so that drift fades. */
  private rise = 0;
  private risePeak = 0;
  private lastOmega = 0;

  constructor(config: Partial<DetectorConfig> = {}) { this.config = { ...DEFAULT_CONFIG, ...config }; }

  calibrate(accel: V3, bias: V3) {
    this.orientation.reset(accel, bias);
    this.track = null; this.prep = 0; this.tossed = false; this.rearm(); this.lastSwing = { t: -1e9, peak: 0 };
  }
  /** The game says what this phone is doing. Called on every change, including a toss that came down unused. */
  setMode(m: 'rally' | 'serve', tossed = false) {
    if (m === this.mode && tossed === this.hostTossed) return;
    this.mode = m; this.tossed = this.hostTossed = tossed; this.rearm();
  }
  private rearm() { this.raisedSince = null; this.low = Infinity; this.rise = this.risePeak = 0; }

  push(s: MotionSample): DetectedSwing | null {
    const dt = Math.min(0.1, (s.t - this.prevT) / 1000);
    const first = this.prevT === 0;
    this.prevT = s.t;
    if (first || dt <= 0) return null;
    const c = this.config, st = this.state;
    const { world, gyro } = this.orientation.update(s, dt);
    const tip = this.orientation.tip();
    const omega = len(world);
    const linear = Math.abs(len(s.accel) - 9.81);
    const tipV = cross(world, tip); // unit racket: rad/s == m/s at 1 m
    const tipSpeed = len(tipV);
    const elevation = Math.asin(Math.max(-1, Math.min(1, tip[2])));
    const heading = Math.atan2(tip[0], tip[1]);
    // Yaw as seen by the tip: ignores rolling the phone about its own long axis.
    const axis = cross(tip, tipV);
    const yawRate = dot(axis, UP);
    Object.assign(st, { omega, accel: linear, elevation, heading, gyro, worldGyro: world, tracking: !!this.track });
    const prevOmega = this.lastOmega;
    this.lastOmega = omega;

    const k = 1 / c.sensitivity;
    let out: DetectedSwing | null = null;

    // If the game never confirmed a toss, allow another one.
    if (this.mode === 'serve' && this.tossed && !this.hostTossed && s.t - this.tossedAt > 1500) { this.tossed = false; this.rearm(); }
    if (this.mode === 'serve' && !this.tossed) out = this.detectToss(s.t, elevation, omega, rotate(this.orientation.q, s.accel)[2] - 9.81, dt);

    if (!this.track) {
      this.prep = this.prep * Math.exp(-dt / 0.5) + yawRate * dt;
      if (omega > c.onset * k) {
        this.track = {
          t0: s.t - dt * 1000, samples: 0, path: 0, net: [0, 0, 0], peak: 0, peakT: s.t, peakHeading: heading, peakElev: elevation,
          peakAccel: 0, yaw: 0, pitch: [0, 0, 0], up: 0, down: 0, tipPath: 0, startElev: elevation, prepared: false, fired: false,
        };
      }
    }
    const tr = this.track;
    if (!tr) return out;

    // A backswing flowing straight into the swing: the sense of rotation flips without ever slowing below onset.
    if (!tr.fired && tr.samples > 2 && Math.abs(tr.yaw) > 0.25 && Math.abs(yawRate) > c.onset * k && Math.sign(yawRate) !== Math.sign(tr.yaw)) {
      this.prep = tr.yaw;
      Object.assign(tr, { t0: s.t - dt * 1000, samples: 0, path: 0, net: [0, 0, 0], peak: 0, peakAccel: 0, yaw: 0, pitch: [0, 0, 0], up: 0, down: 0, tipPath: 0, startElev: elevation });
    }

    tr.samples++;
    tr.path += omega * dt;
    for (let i = 0; i < 3; i++) tr.net[i] = tr.net[i]! + world[i]! * dt;
    tr.yaw += yawRate * dt;
    for (let i = 0; i < 3; i++) tr.pitch[i] = tr.pitch[i]! + axis[i]! * dt;
    tr.tipPath += tipSpeed * dt;
    if (tipV[2] > 0) tr.up += tipV[2] * dt; else tr.down -= tipV[2] * dt;
    tr.peakAccel = Math.max(tr.peakAccel, linear);
    if (omega > tr.peak) { tr.peak = omega; tr.peakT = s.t; tr.peakHeading = heading; tr.peakElev = elevation; }

    if (!tr.fired && omega < prevOmega && tr.peak >= c.minPeak * k) {
      const hit = this.evaluate(tr, s.t, elevation, k);
      if (hit) { tr.fired = true; out = hit; }
    }
    if (omega < c.onset * k * 0.7 || (s.t - tr.t0) / 1000 > 1.5) {
      if (!tr.fired) {
        this.prep = tr.yaw;
        if (tr.peak < c.minPeak * k && tr.path > 0.3) st.lastReject = 'weak';
      } else this.prep = 0;
      this.track = null;
    }
    return out;
  }

  /** Service preparation: either the racket tilts up by 25 degrees and settles, or the whole hand is lifted. */
  private detectToss(t: number, elevation: number, omega: number, upward: number, dt: number): DetectedSwing | null {
    this.low = Math.min(this.low, elevation);
    this.rise = (this.rise + upward * dt) * Math.exp(-dt / 0.5);
    this.risePeak = Math.max(this.risePeak * Math.exp(-dt / 0.6), this.rise);
    const lifted = this.risePeak > 0.7 && this.rise < this.risePeak * 0.5 && omega < 6;
    if (lifted || (elevation - this.low > 0.44 && elevation > 0.25 && omega < 6)) {
      this.raisedSince ??= t;
      if (t - this.raisedSince > (lifted ? 30 : 90)) {
        this.tossed = true; this.tossedAt = t;
        return {
          type: Swing.TOSS, power: 0.5, direction: 0, confidence: 1, peakAt: t, detectedAt: t,
          features: { peakOmega: omega, peakAccel: 0, angle: 0, straightness: 1, duration: 0, yaw: 0, lift: 1, startElevation: elevation, endElevation: elevation, heading: 0, prepared: true },
        };
      }
    } else this.raisedSince = null;
    return null;
  }

  private reject(r: RejectReason) { this.state.lastReject = r; return null; }

  private evaluate(tr: Track, t: number, elevation: number, k: number): DetectedSwing | null {
    const c = this.config;
    const duration = (t - tr.t0) / 1000;
    const since = (tr.t0 - this.lastSwing.t) / 1000;
    const straightness = len(tr.net) / (tr.path || 1);
    if (duration < c.minDuration || tr.samples < 3) return this.reject('short');
    if (duration > c.maxDuration) return this.reject('slow');
    if (tr.path < c.minAngle * k) return null; // still growing; not a verdict yet
    if (straightness < c.minStraightness) return this.reject('shake');
    if (tr.tipPath < tr.path * 0.45) return this.reject('twist');
    if (tr.peakAccel < c.minAccel * k) return this.reject('no-accel');
    // Follow-through and recovery: ignored outright, then only a clearly stronger swing gets through.
    if (since < c.cooldown) return this.reject('cooldown');
    if (since < 0.75 && tr.peak < this.lastSwing.peak * 0.6) return this.reject('cooldown');

    // Swinging over the shoulder turns the racket about a horizontal axis; ground strokes about a vertical one.
    // (Tip height alone misleads: a vertical racket starts a smash by moving horizontally.)
    const lift = Math.sign(tr.up - tr.down) * Math.hypot(tr.pitch[0], tr.pitch[1]) / (len(tr.pitch) || 1);
    let type: SwingType;
    let margin: number;
    if (lift > c.liftRatio) { type = Swing.LOB; margin = (lift - c.liftRatio) / (1 - c.liftRatio); }
    else if (-lift > c.dropRatio && tr.startElev > 0.35) { type = Swing.SMASH; margin = (-lift - c.dropRatio) / (1 - c.dropRatio); }
    else {
      const ccw = tr.yaw > 0;
      type = ccw === (this.hand === 'right') ? Swing.FOREHAND : Swing.BACKHAND;
      margin = clamp01(Math.abs(tr.yaw) / (tr.tipPath || 1) - 0.2);
    }
    const prepared = Math.abs(this.prep) > 0.2 && Math.sign(this.prep) !== Math.sign(tr.yaw);
    // From rest and without a backswing, this may itself BE the backswing: ask for more speed.
    if (this.mode === 'rally' && (type === Swing.FOREHAND || type === Swing.BACKHAND) && !prepared && tr.peak < c.minPeak * k * c.backswingGuard) return this.reject('weak');

    if (this.mode === 'serve') {
      // Any committed swing serves; raising the racket quickly is still preparation.
      if (type === Swing.LOB) return null;
      type = Swing.SERVE;
      // The arm coming back up afterwards is not another toss.
      this.tossed = true; this.tossedAt = t; this.rearm();
    }
    const omegaPower = clamp01((tr.peak - c.minPeak * k) / ((c.maxPeak - c.minPeak) * k));
    const accelPower = clamp01((tr.peakAccel - 6) / 45);
    const power = clamp01(0.12 + 0.88 * (omegaPower * 0.8 + accelPower * 0.2));
    // Where the racket points at peak speed, relative to the calibrated line to the screen.
    const direction = type === Swing.SMASH || type === Swing.SERVE || type === Swing.LOB || Math.abs(tr.peakElev) < 1.1
      ? Math.max(-1, Math.min(1, (Math.cos(tr.peakElev) > 0.35 ? tr.peakHeading : 0) / 1.2)) : 0;
    const confidence = clamp01(0.45 + 0.25 * margin + 0.2 * (straightness - c.minStraightness) / (1 - c.minStraightness) + (prepared ? 0.15 : 0));
    this.lastSwing = { t, peak: tr.peak };
    return {
      type, power, direction, confidence, peakAt: tr.peakT, detectedAt: t,
      features: {
        peakOmega: tr.peak, peakAccel: tr.peakAccel, angle: tr.path, straightness, duration, yaw: tr.yaw, lift,
        startElevation: tr.startElev, endElevation: elevation, heading: tr.peakHeading, prepared,
      },
    };
  }
}
