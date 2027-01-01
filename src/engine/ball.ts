import { BALL_RADIUS, COURT, DRAG, GRAVITY, netHeight, type Surface } from './constants.ts';

export interface Ball {
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  /** Magnus coefficient (1/s). Positive = topspin (dips, kicks forward), negative = backspin (floats). */
  spin: number;
}
export type BallEvent = 'bounce' | 'net' | 'netcord' | null;

export const makeBall = (): Ball => ({ x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 0, spin: 0 });
export const copyBall = (from: Ball, to: Ball) => Object.assign(to, from);

/** Semi-implicit Euler with swept net test. Mutates b. */
export function stepBall(b: Ball, dt: number, s: Surface): BallEvent {
  const speed = Math.hypot(b.vx, b.vy, b.vz);
  const h = Math.hypot(b.vx, b.vz);
  const d = DRAG * speed;
  let ax = -d * b.vx, ay = -GRAVITY - d * b.vy, az = -d * b.vz;
  if (h > 0.01) {
    // Magnus force: perpendicular to velocity, inside its vertical plane.
    ax += (b.spin * b.vy * b.vx) / h;
    az += (b.spin * b.vy * b.vz) / h;
    ay -= b.spin * h;
  }
  b.vx += ax * dt; b.vy += ay * dt; b.vz += az * dt;
  const pz = b.z, px = b.x, py = b.y;
  b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;

  let event: BallEvent = null;
  if (pz !== 0 && pz > 0 !== b.z > 0) {
    const t = pz / (pz - b.z);
    const cx = px + (b.x - px) * t, cy = py + (b.y - py) * t;
    const top = netHeight(cx);
    if (Math.abs(cx) <= COURT.postX + BALL_RADIUS && cy < top + BALL_RADIUS) {
      if (cy > top - 0.045) {
        b.y = top + BALL_RADIUS; b.vz *= 0.55; b.vx *= 0.7; b.vy = Math.abs(b.vy) * 0.3 + 1.4; b.spin = 0;
        event = 'netcord';
      } else {
        const from = pz > 0 ? 1 : -1;
        b.x = cx; b.y = Math.max(cy, BALL_RADIUS); b.z = from * (BALL_RADIUS + 0.01);
        b.vz *= -0.12; b.vx *= 0.25; b.vy *= 0.25; b.spin = 0;
        event = 'net';
      }
    }
  }
  if (b.y < BALL_RADIUS && b.vy < 0) {
    b.y = BALL_RADIUS;
    b.vy = -b.vy * s.restitution;
    const keep = Math.max(0.35, 1 - s.grip + b.spin * 0.35);
    b.vx *= keep; b.vz *= keep;
    b.spin *= 0.3;
    event = event ?? 'bounce';
  }
  return event;
}

export interface PathPoint { t: number; x: number; y: number; z: number; vy: number; bounces: number }

/** Predicts the flight, sampled every `dt`, until the second bounce, a net hit or `tMax`. */
export function predict(ball: Ball, s: Surface, tMax = 4, dt = 1 / 60): PathPoint[] {
  const b = { ...ball };
  const out: PathPoint[] = [];
  let bounces = 0;
  for (let t = dt; t <= tMax; t += dt) {
    const e = stepBall(b, dt, s);
    if (e === 'net') break;
    if (e === 'bounce') bounces++;
    out.push({ t, x: b.x, y: b.y, z: b.z, vy: b.vy, bounces });
    if (bounces >= 2) break;
  }
  return out;
}

const NO_BOUNCE: Surface = { restitution: 0, grip: 0 };

/**
 * Shooting-method solver: the launch velocity whose first bounce is at (tx, tz).
 * `speed` is the desired mean ground speed; flight time is stretched until the net is cleared by `clearance`.
 * A negative clearance deliberately allows netted balls (mistimed shots).
 */
export function solveShot(
  from: { x: number; y: number; z: number }, tx: number, tz: number, speed: number, spin: number, clearance: number,
): { vx: number; vy: number; vz: number; time: number } {
  const dist = Math.hypot(tx - from.x, tz - from.z);
  let T = Math.max(0.25, dist / speed);
  const crosses = from.z > 0 !== tz > 0;
  const dt = 1 / 120;
  let v = { vx: 0, vy: 0, vz: 0 };
  for (let attempt = 0; attempt < 24; attempt++) {
    v = { vx: (tx - from.x) / T, vz: (tz - from.z) / T, vy: (BALL_RADIUS - from.y) / T + 0.5 * GRAVITY * T };
    let clear = Infinity;
    for (let i = 0; i < 9; i++) {
      const b: Ball = { ...from, ...v, spin };
      const steps = Math.round(T / dt);
      const h = T / steps;
      clear = Infinity;
      for (let k = 0; k < steps; k++) {
        const pz = b.z, py = b.y;
        stepFree(b, h);
        if (pz > 0 !== b.z > 0) clear = py + (b.y - py) * (pz / (pz - b.z)) - netHeight(b.x) - BALL_RADIUS;
      }
      const ex = tx - b.x, ey = BALL_RADIUS - b.y, ez = tz - b.z;
      v.vx += ex / T; v.vy += ey / T; v.vz += ez / T;
      if (Math.abs(ex) + Math.abs(ey) + Math.abs(ez) < 0.01) break;
    }
    if (!crosses || clear >= clearance) break;
    T *= 1.07;
  }
  return { ...v, time: T };
}

/** Flight only: no ground, no net. Same integrator as stepBall. */
function stepFree(b: Ball, dt: number) {
  const y = b.y, z = b.z;
  b.y += 1000; // lift clear of ground and net so only the aerodynamics apply
  b.z += 1000;
  stepBall(b, dt, NO_BOUNCE);
  b.y = y + b.vy * dt;
  b.z = z + b.vz * dt;
}

/** Ball centre within half a ball of the line counts as in. */
export const inSingles = (x: number, z: number) =>
  Math.abs(x) <= COURT.singlesHalf + BALL_RADIUS && Math.abs(z) <= COURT.halfLength + BALL_RADIUS;

/** side: +1/-1 of the SERVER. deuce: serving from the server's right. */
export function inServiceBox(x: number, z: number, side: number, deuce: boolean) {
  const sx = -side * (deuce ? 1 : -1);
  return z * -side > 0 && Math.abs(z) <= COURT.service + BALL_RADIUS &&
    x * sx >= -BALL_RADIUS && Math.abs(x) <= COURT.singlesHalf + BALL_RADIUS;
}
