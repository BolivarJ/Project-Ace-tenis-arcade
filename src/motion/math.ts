export type V3 = [number, number, number];
export type Quat = [number, number, number, number]; // x y z w

export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const norm = (a: V3): V3 => { const l = len(a); return l > 1e-9 ? scale(a, 1 / l) : [0, 0, 0]; };

export const qmul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qconj = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];
export const qnorm = (q: Quat): Quat => { const l = Math.hypot(...q) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
export const axisAngle = (axis: V3, angle: number): Quat => {
  const s = Math.sin(angle / 2), a = norm(axis);
  return [a[0] * s, a[1] * s, a[2] * s, Math.cos(angle / 2)];
};
export const rotate = (q: Quat, v: V3): V3 => {
  const u: V3 = [q[0], q[1], q[2]];
  const t = scale(cross(u, v), 2);
  return add(add(v, scale(t, q[3])), cross(u, t));
};
/** Shortest rotation taking unit vector a onto unit vector b. */
export const fromTo = (a: V3, b: V3): Quat => {
  const d = dot(a, b);
  if (d < -0.9999) return axisAngle(Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0]), Math.PI);
  const c = cross(a, b);
  return qnorm([c[0], c[1], c[2], 1 + d]);
};
/** Rotation vector (rad) of the shortest rotation q. */
export const qlog = (q: Quat): V3 => {
  const s = q[3] < 0 ? -1 : 1;
  const v: V3 = [q[0] * s, q[1] * s, q[2] * s], l = len(v);
  return l < 1e-9 ? [0, 0, 0] : scale(v, (2 * Math.atan2(l, q[3] * s)) / l);
};
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
