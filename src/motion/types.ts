import type { V3 } from './math.ts';
/**
 * Canonical sample, W3C device frame: x right, y towards the top edge, z out of the screen.
 * The frame is fixed to the phone: it does NOT turn when the page rotates to landscape.
 */
export interface MotionSample {
  /** ms, monotonic */ t: number;
  /** rad/s, right-handed about x, y, z */ gyro: V3;
  /** m/s^2 including gravity; reads +g along "up" at rest */ accel: V3;
}
/** What the browser handed us, before any interpretation. This is what recordings store. */
export interface RawSample {
  t: number;
  /** rotationRate, deg/s */ alpha: number | null; beta: number | null; gamma: number | null;
  /** accelerationIncludingGravity */ ax: number | null; ay: number | null; az: number | null;
  /** DeviceOrientation beta/gamma in degrees, when available. Used only to resolve sign conventions. */
  ob?: number | null; og?: number | null;
}
export interface Recording { version: 1; label: string; userAgent: string; hand: 'left' | 'right'; createdAt: string; samples: RawSample[] }
