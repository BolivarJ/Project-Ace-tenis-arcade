/** Metres, seconds. Net at z=0, x to the right when looking from +z towards -z. ITF court dimensions. */
export const COURT = {
  halfLength: 11.885, singlesHalf: 4.115, doublesHalf: 5.485, service: 6.4,
  netCentre: 0.914, netPost: 1.07, postX: 5.03,
} as const;
export const BALL_RADIUS = 0.05;
export const GRAVITY = 9.81;
/** Below the real ~0.02 so arcade shots carry and stay readable. */
export const DRAG = 0.011;
export const STEP = 1 / 120;

export type SurfaceId = 'hard' | 'clay' | 'grass';
export interface Surface { restitution: number; grip: number }
export const SURFACES: Record<SurfaceId, Surface> = {
  hard: { restitution: 0.74, grip: 0.24 },
  clay: { restitution: 0.79, grip: 0.33 },
  grass: { restitution: 0.67, grip: 0.16 },
};

export const netHeight = (x: number) =>
  COURT.netCentre + (COURT.netPost - COURT.netCentre) * Math.min(1, Math.abs(x) / COURT.postX);
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
