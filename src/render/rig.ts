import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { PoseMsg } from '../../shared/protocol.ts';
import { clamp } from '../engine/constants.ts';
import type { ActiveSwing, Match, Player, Stroke } from '../engine/match.ts';
import { LOOKS, OUTFITS, type Look, type Outfit } from './looks.ts';

/**
 * Original, fully procedural character: one SkinnedMesh (one draw call) on a flat 15-bone skeleton.
 * Poses are solved per frame with two-bone IK, so the racket head is placed exactly on the ball at the
 * simulation's contact time instead of playing a canned clip near it.
 *
 * Local space: -z faces the net, +x is the racket side. Left-handers are the mirror image (scale.x = -1).
 */
const B = { hips: 0, chest: 1, head: 2, uaR: 3, faR: 4, haR: 5, uaL: 6, faL: 7, haL: 8, thR: 9, shR: 10, ftR: 11, thL: 12, shL: 13, ftL: 14 } as const;
const UA = 0.27, FA = 0.25, TH = 0.41, SH = 0.4, SHOULDER = 0.2, HIP = 0.1;
/** Grip to string-bed centre. */
const RACKET = 0.5;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

function buildGeometry(look: Look, o: Outfit) {
  const parts: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const put = (g: THREE.BufferGeometry, color: string, bone: number, p: [number, number, number] = [0, 0, 0], r: [number, number, number] = [0, 0, 0], s: [number, number, number] = [1, 1, 1]) => {
    g.applyMatrix4(m.compose(V(...p), q.setFromEuler(e.set(...r)), V(...s)));
    const n = g.getAttribute('position').count, c = new THREE.Color(color);
    const col = new Float32Array(n * 3), idx = new Uint16Array(n * 4), w = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { c.toArray(col, i * 3); idx[i * 4] = bone; w[i * 4] = 1; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(idx, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4));
    g.deleteAttribute('uv');
    parts.push(g);
  };
  const ball = (r: number) => new THREE.SphereGeometry(r, 18, 14);
  const limb = (r1: number, r2: number, l: number) => new THREE.CylinderGeometry(r1, r2, l, 14, 1);
  const k = look.bulk, skin = look.skin;

  // torso: lathe profiles give a tapered athletic silhouette
  const chest = new THREE.LatheGeometry([[0, -0.26], [0.128, -0.25], [0.135, -0.12], [0.165, 0.04], [0.172, 0.13], [0.14, 0.2], [0.065, 0.235], [0, 0.24]].map(([x, y]) => new THREE.Vector2(x! * k, y)), 22);
  put(chest, o.shirt, B.chest, [0, 0, 0], [0, 0, 0], [1.12, 1, 0.78]);
  put(new THREE.TorusGeometry(0.066, 0.016, 8, 20), o.trim, B.chest, [0, 0.222, 0], [Math.PI / 2, 0, 0], [1.1, 1, 1]);
  put(new THREE.CylinderGeometry(0.1735 * k, 0.17 * k, 0.03, 22, 1, true), o.trim, B.chest, [0, 0.075, 0], [0, 0, 0], [1.125, 1, 0.785]);
  put(limb(0.05, 0.056, 0.12), skin, B.chest, [0, 0.27, 0]);
  const hips = new THREE.LatheGeometry([[0, -0.12], [0.11, -0.11], [0.148, -0.03], [0.142, 0.06], [0.126, 0.1], [0, 0.11]].map(([x, y]) => new THREE.Vector2(x! * k, y)), 20);
  put(hips, o.shorts, B.hips, [0, 0, 0], [0, 0, 0], [1.08, 1, 0.86]);

  // head
  put(ball(0.168), skin, B.head, [0, 0.03, 0], [0, 0, 0], [0.94, 1.08, 0.98]);
  put(ball(0.03), skin, B.head, [0, 0.005, -0.168], [0, 0, 0], [0.8, 0.8, 0.9]);
  for (const s of [-1, 1]) {
    put(ball(0.03), skin, B.head, [s * 0.158, 0.02, 0.005], [0, 0, 0], [0.5, 1, 0.8]);
    put(ball(0.031), '#ffffff', B.head, [s * 0.06, 0.04, -0.146], [0, 0, 0], [0.85, 1.1, 0.5]);
    put(ball(0.019), '#241a1c', B.head, [s * 0.058, 0.04, -0.158], [0, 0, 0], [0.9, 1.15, 0.5]);
    put(ball(0.006), '#ffffff', B.head, [s * 0.052, 0.049, -0.168]);
    put(new THREE.CapsuleGeometry(0.0075, 0.04, 3, 8), look.hairColor, B.head, [s * 0.062, 0.09, -0.148], [0.2, 0, Math.PI / 2 + s * 0.16]);
  }
  put(new THREE.TorusGeometry(0.032, 0.0065, 6, 12, Math.PI), '#8d3b38', B.head, [0, -0.045, -0.152], [0.2, 0, Math.PI]);
  if (look.beard) put(new THREE.SphereGeometry(0.155, 18, 8, 0, Math.PI * 2, Math.PI * 0.6, Math.PI * 0.4), look.hairColor, B.head, [0, 0.005, -0.012], [-0.2, 0, 0], [0.98, 1.12, 1]);
  const cap = (r: number, theta: number, color: string, tilt = 0.32) => put(new THREE.SphereGeometry(r, 20, 12, 0, Math.PI * 2, 0, theta), color, B.head, [0, 0.045, 0.008], [tilt, 0, 0], [0.98, 1.06, 1.02]);
  const brim = (c: string) => put(new THREE.CylinderGeometry(0.15, 0.15, 0.014, 20, 1, false, Math.PI / 2, Math.PI), c, B.head, [0, 0.105, -0.095], [-0.14, 0, 0], [0.86, 1, 0.95]);
  switch (look.hair) {
    case 'short': cap(0.18, 1.5, look.hairColor, 0.42); put(ball(0.07), look.hairColor, B.head, [0.03, 0.185, -0.09], [0, 0, 0.3], [1.5, 0.6, 0.9]); break;
    case 'bun': cap(0.178, 1.62, look.hairColor, 0.5); put(ball(0.072), look.hairColor, B.head, [0, 0.2, 0.1]); put(new THREE.TorusGeometry(0.05, 0.014, 6, 14), o.shirt, B.head, [0, 0.165, 0.075], [0.7, 0, 0]); break;
    case 'afro': put(new THREE.IcosahedronGeometry(0.225, 3), look.hairColor, B.head, [0, 0.12, 0.045], [0, 0, 0], [1, 0.92, 0.95]); put(new THREE.CylinderGeometry(0.166, 0.17, 0.042, 22, 1, true), o.shirt, B.head, [0, 0.1, 0], [0.1, 0, 0]); break;
    case 'pony': cap(0.178, 1.6, look.hairColor, 0.5); put(new THREE.CapsuleGeometry(0.046, 0.17, 5, 12), look.hairColor, B.head, [0, 0.02, 0.225], [-0.45, 0, 0]); put(new THREE.CylinderGeometry(0.172, 0.174, 0.03, 22, 1, true), o.trim, B.head, [0, 0.1, 0], [0.12, 0, 0]); break;
    case 'visor': cap(0.177, 1.6, look.hairColor, 0.5); put(ball(0.085), look.hairColor, B.head, [0, -0.02, 0.13], [0, 0, 0], [1.3, 1.3, 0.8]); put(new THREE.CylinderGeometry(0.178, 0.178, 0.045, 22, 1, true), o.trim, B.head, [0, 0.105, 0], [0.05, 0, 0]); brim(o.trim); break;
    case 'cap': cap(0.182, 1.45, o.shirt, 0.16); brim(o.shirt); put(ball(0.07), look.hairColor, B.head, [0, -0.01, 0.13], [0, 0, 0], [1.7, 1.2, 0.7]); break;
    case 'bald': break;
  }

  // limbs: each bone's origin is its upper joint and it extends along -y
  for (const [ua, fa, ha] of [[B.uaR, B.faR, B.haR], [B.uaL, B.faL, B.haL]] as const) {
    put(ball(0.07 * k), o.shirt, ua);
    put(limb(0.07 * k, 0.066 * k, 0.15), o.shirt, ua, [0, -0.075, 0]);
    put(new THREE.TorusGeometry(0.063 * k, 0.008, 6, 16), o.trim, ua, [0, -0.15, 0], [Math.PI / 2, 0, 0]);
    put(limb(0.05 * k, 0.041 * k, 0.15), skin, ua, [0, -0.2, 0]);
    put(ball(0.043 * k), skin, fa);
    put(limb(0.044 * k, 0.032, FA), skin, fa, [0, -FA / 2, 0]);
    put(limb(0.041, 0.041, 0.045), o.trim, fa, [0, -FA + 0.045, 0]);
    put(ball(0.046), skin, ha, [0, 0, 0], [0, 0, 0], [0.9, 1.05, 1]);
  }
  for (const [th, sh, ft] of [[B.thR, B.shR, B.ftR], [B.thL, B.shL, B.ftL]] as const) {
    put(ball(0.088 * k), o.shorts, th);
    put(limb(0.088 * k, 0.095 * k, 0.24), o.shorts, th, [0, -0.11, 0]);
    put(limb(0.067 * k, 0.05 * k, 0.22), skin, th, [0, -TH + 0.11, 0]);
    put(ball(0.052 * k), skin, sh);
    put(new THREE.LatheGeometry([[0.05, 0], [0.058, -0.1], [0.046, -0.24], [0.035, -SH]].map(([x, y]) => new THREE.Vector2(x! * k, y)).reverse(), 14), skin, sh);
    put(limb(0.042, 0.04, 0.13), o.trim, sh, [0, -SH + 0.07, 0]);
    put(new THREE.CapsuleGeometry(0.052, 0.13, 5, 14), o.shoes, ft, [0, -0.02, -0.045], [Math.PI / 2, 0, 0], [0.95, 1, 0.95]);
    put(new THREE.BoxGeometry(0.1, 0.026, 0.245), '#ffffff', ft, [0, -0.064, -0.045]);
    put(ball(0.05), o.shoes, ft, [0, 0.01, 0.03]);
  }

  // racket: grip at the hand, head along +y, string bed facing z
  const r = B.haR;
  put(limb(0.0165, 0.0185, 0.2), '#2a2430', r, [0, 0.04, 0]);
  for (const s of [-1, 1]) put(limb(0.009, 0.009, 0.17), o.racket, r, [s * 0.036, 0.215, 0], [0, 0, -s * 0.42]);
  put(new THREE.TorusGeometry(0.15, 0.0125, 8, 36), o.racket, r, [0, RACKET, 0], [0, 0, 0], [1, 1.28, 1]);
  for (let i = -4; i <= 4; i++) {
    const t = i / 5;
    put(new THREE.BoxGeometry(0.0035, 0.37 * Math.sqrt(1 - t * t), 0.0025), '#fffbe8', r, [t * 0.15, RACKET, 0]);
    put(new THREE.BoxGeometry(0.29 * Math.sqrt(1 - t * t), 0.0035, 0.0025), '#fffbe8', r, [0, RACKET + t * 0.19, 0]);
  }
  const all = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
  for (const g of parts) g.dispose();
  return all;
}

interface Key { u: number; h: THREE.Vector3; d: THREE.Vector3; yaw: number }
const key = (u: number, h: [number, number, number], d: [number, number, number], yaw: number): Key => ({ u, h: V(...h), d: V(...d).normalize(), yaw });
/** u: -1 loaded, 0 contact (hand solved from the ball), 1 finished. */
const STROKES: Record<'forehand' | 'backhand' | 'overhead' | 'lob', Key[]> = {
  forehand: [key(-1, [0.6, 1.1, 0.2], [0.35, 0.65, 0.65], 0.95), key(-0.4, [0.64, 0.86, 0.1], [0.72, -0.2, 0.62], 0.75), key(0, [0.55, 1, -0.4], [0.93, 0.08, -0.3], 0.1), key(0.45, [0.05, 1.32, -0.5], [-0.45, 0.45, -0.7], -0.6), key(1, [-0.26, 1.46, -0.14], [-0.35, 0.45, 0.8], -0.95)],
  backhand: [key(-1, [-0.44, 1.12, -0.05], [-0.35, 0.65, 0.62], -1.15), key(-0.4, [-0.48, 0.9, -0.12], [-0.78, -0.15, 0.55], -0.95), key(0, [-0.4, 1, -0.45], [-0.93, 0.08, -0.3], -0.45), key(0.45, [0.3, 1.32, -0.52], [0.45, 0.45, -0.7], 0.1), key(1, [0.58, 1.46, -0.1], [0.55, 0.65, 0.4], 0.4)],
  overhead: [key(-1, [0.38, 1.48, 0.22], [-0.15, 0.9, 0.3], 0.85), key(-0.4, [0.3, 1.5, 0.28], [0.1, -0.85, 0.5], 0.6), key(0, [0.18, 1.95, -0.25], [0.04, 0.96, -0.24], -0.1), key(0.45, [0.02, 1.2, -0.6], [-0.1, -0.35, -0.93], -0.55), key(1, [-0.3, 0.82, -0.3], [-0.35, -0.7, -0.35], -0.75)],
  lob: [key(-1, [0.5, 0.95, 0.2], [0.35, 0.2, 0.8], 0.8), key(-0.4, [0.5, 0.6, 0.05], [0.5, -0.65, 0.5], 0.5), key(0, [0.42, 0.85, -0.45], [0.75, -0.15, -0.6], 0.1), key(0.45, [0.2, 1.5, -0.55], [0.05, 0.85, -0.5], -0.35), key(1, [0.05, 1.75, -0.3], [-0.15, 0.95, 0.15], -0.5)],
};
const READY = key(0, [0.14, 1.04, -0.36], [-0.3, 0.72, -0.6], 0);

const UPV = V(0, 1, 0);
const _a = V(), _b = V(), _c = V(), _m = new THREE.Matrix4();
/** Orientation whose -y follows `dir` and whose z axis stays close to -front. */
function aim(out: THREE.Quaternion, dir: THREE.Vector3, front: THREE.Vector3) {
  _b.copy(dir).negate().normalize();
  _c.copy(front).negate();
  _a.crossVectors(_b, _c).normalize();
  _c.crossVectors(_a, _b);
  out.setFromRotationMatrix(_m.makeBasis(_a, _b, _c));
}
const _dir = V(), _pole = V();
/** Two-bone IK: returns the middle joint and pulls `end` back within reach. */
function solve(mid: THREE.Vector3, root: THREE.Vector3, end: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3) {
  _dir.subVectors(end, root);
  let d = _dir.length();
  const max = (l1 + l2) * 0.998;
  if (d > max) { _dir.multiplyScalar(max / d); end.copy(root).add(_dir); d = max; }
  _dir.divideScalar(d || 1);
  _pole.copy(pole).addScaledVector(_dir, -pole.dot(_dir)).normalize();
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d || 1);
  mid.copy(root).addScaledVector(_dir, a).addScaledVector(_pole, Math.sqrt(Math.max(0, l1 * l1 - a * a)));
}
const ease = (t: number) => t * t * (3 - 2 * t);

export class Rig {
  readonly mesh: THREE.SkinnedMesh;
  private bones: THREE.Bone[];
  private cycle = 0;
  private hand = READY.h.clone();
  private rdir = READY.d.clone();
  private yaw = 0;
  private crouch = 0.08;
  private lean = V();
  private lunge = V();
  private swing: { s: ActiveSwing; stroke: Stroke } | null = null;
  private u = -2;
  private left = V(-0.1, 1.05, -0.35);
  private look = V(0, 1.2, -6);
  private j = { hips: V(), chest: V(), head: V(), shR: V(), shL: V(), elR: V(), elL: V(), hpR: V(), hpL: V(), knR: V(), knL: V(), ftR: V(), ftL: V(), tip: V() };
  private material: THREE.MeshStandardMaterial;

  constructor(char: string, outfit: number) {
    const look = LOOKS[char] ?? LOOKS.mara!;
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 });
    this.mesh = new THREE.SkinnedMesh(buildGeometry(look, OUTFITS[outfit] ?? OUTFITS[0]!), this.material);
    this.bones = Array.from({ length: 15 }, () => new THREE.Bone());
    this.mesh.add(...this.bones);
    this.mesh.bind(new THREE.Skeleton(this.bones, this.bones.map(() => new THREE.Matrix4())), new THREE.Matrix4());
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.userData.height = look.height;
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.skeleton.dispose(); this.material.dispose(); }

  /** ball: interpolated render position. pose: live phone orientation, when this player holds one. */
  update(p: Player, m: Match, dt: number, ball: THREE.Vector3, pose: PoseMsg | null, still = false) {
    const mirror = p.hand === 'left' ? -1 : 1, t = m.time, j = this.j;
    const h = this.mesh.userData.height as number;
    this.mesh.position.set(p.x, 0, p.z);
    this.mesh.rotation.y = p.side === 1 ? 0 : Math.PI;
    this.mesh.scale.set(mirror * h, h, h);
    const toLocal = (out: THREE.Vector3, x: number, y: number, z: number) => out.set(((x - p.x) * p.side * mirror) / h, y / h, ((z - p.z) * p.side) / h);
    const k = (rate: number) => 1 - Math.exp(-dt * rate);

    // --- which stroke, and how far through it
    if (p.swing && this.swing?.s !== p.swing) this.swing = { s: p.swing, stroke: p.swing.stroke };
    let keys: Key[] | null = null, blend = 14;
    const b = toLocal(_b.clone(), ball.x, ball.y, ball.z);
    if (this.swing) {
      const s = this.swing.s;
      keys = s.type === 4 && this.swing.stroke === 'forehand' ? STROKES.lob : this.swing.stroke === 'serve' ? STROKES.overhead : STROKES[this.swing.stroke];
      if (t < s.contact) { const from = -1 + 0.35 * (1 - clamp((s.contact - s.start) / 0.2, 0, 1)); this.u = from + (0 - from) * ease(clamp((t - s.start) / Math.max(0.03, s.contact - s.start), 0, 1)); }
      else this.u = clamp((t - s.contact) / 0.27, 0, 1);
      blend = 60;
      if (t > s.contact + 0.5 || t < s.start) { this.swing = null; keys = null; }
    } else if (p.plan && m.phase === 'rally' && p.plan.t - t < 0.75) {
      // Preparation: turn and take the racket back as the ball approaches.
      keys = STROKES[p.plan.stroke === 'serve' ? 'overhead' : p.plan.stroke]; this.u = -1; blend = 9;
    } else if (m.phase === 'toss' && m.server === p) { keys = STROKES.overhead; this.u = -1; blend = 8; }

    const hand = V(), rdir = V();
    let yaw = 0, crouch = 0.07;
    const joy = p.mood === 'joy' && (m.phase === 'point-over' || m.phase === 'match-over') && t - p.moodAt > 0.35;
    const sad = p.mood === 'sad' && (m.phase === 'point-over' || m.phase === 'match-over') && t - p.moodAt > 0.35;
    let jump = 0, nod = 0;
    if (keys) {
      let i = 0; while (i < keys.length - 2 && this.u > keys[i + 1]!.u) i++;
      const A = keys[i]!, C = keys[i + 1]!, f = ease(clamp((this.u - A.u) / (C.u - A.u), 0, 1));
      const s = this.swing?.s;
      const solved = (q: Key, out: THREE.Vector3) => {
        if (q.u !== 0 || !s?.quality || s.hit === false) return out.copy(q.h);
        // Put the string bed on the ball: live while approaching, frozen at the impact point afterwards.
        const c = t < s.contact ? b : toLocal(V(), s.cx, s.cy, s.cz);
        return out.copy(c).addScaledVector(q.d, -RACKET);
      };
      hand.lerpVectors(solved(A, V()), solved(C, V()), f);
      rdir.copy(A.d).lerp(C.d, f).normalize();
      yaw = A.yaw + (C.yaw - A.yaw) * f;
      crouch = this.swing?.stroke === 'overhead' || this.swing?.stroke === 'serve' ? 0.02 : 0.13;
    } else if (joy) {
      const w = t - p.moodAt, big = m.phase === 'match-over';
      const beat = Math.abs(Math.sin(w * (big ? 5.2 : 6.5)));
      jump = still ? 0 : beat * (big ? 0.34 : 0.16); crouch = 0.1 * (1 - beat);
      hand.set(0.34, 1.72 + beat * 0.16, -0.1); rdir.set(0.15 + 0.3 * Math.sin(w * 9), 1, -0.1).normalize();
      yaw = Math.sin(w * 3.2) * 0.35; blend = 10;
    } else if (sad) {
      hand.set(0.26, 0.72, -0.1); rdir.set(0.1, -0.9, -0.35).normalize(); crouch = 0.1; nod = 0.55; blend = 6;
      yaw = Math.sin((t - p.moodAt) * 1.6) * 0.18;
    } else { hand.copy(READY.h); rdir.copy(READY.d); hand.y += Math.sin(t * 2.4 + p.index) * 0.012; }

    // The character's racket mirrors the real phone whenever no stroke owns the arm.
    if (pose && !this.swing && !joy && !sad) {
      const [x, y, z, w] = pose.q;
      const tip = V(2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)); // q * (0,1,0) in right/forward/up
      const live = V(tip.x * mirror, tip.z, -tip.y);
      const share = keys ? 0.45 : 0.85;
      rdir.lerp(live, share).normalize();
      if (!keys) hand.add(V(live.x * 0.3, live.y * 0.22, Math.max(0, live.z) * 0.25));
      blend = Math.max(blend, 28);
    }
    const kb = k(blend);
    this.hand.lerp(hand, this.swing ? 1 : kb);
    this.rdir.lerp(rdir, this.swing ? 1 : kb).normalize();
    this.yaw += (yaw - this.yaw) * k(this.swing ? 30 : 10);

    // --- legs and body
    const vx = p.vx * p.side * mirror, vz = p.vz * p.side, speed = Math.hypot(vx, vz), run = clamp(speed / 5, 0, 1);
    this.cycle += dt * (speed > 0.25 ? 5 + speed * 1.75 : 0);
    const airborne = this.swing && (this.swing.stroke === 'overhead' || this.swing.stroke === 'serve') && this.u > -0.5 && this.u < 0.6;
    if (airborne) jump = Math.max(jump, 0.14 * Math.cos(this.u * 1.9));
    // Anticipation hop while the opponent is hitting.
    const hop = speed < 0.5 && !keys && !joy && !sad && m.phase === 'rally' ? Math.abs(Math.sin(t * 8)) * 0.035 : 0;
    this.crouch += (crouch + run * 0.05 - this.crouch) * k(10);
    this.lean.lerp(_c.set(clamp(vx * 0.022, -0.14, 0.14), 0, clamp(vz * 0.022, -0.12, 0.1) - (keys ? 0.03 : 0.045)), k(9));

    // Reach: if the arm cannot get there, the whole body lunges.
    const hipY = 0.86 - this.crouch + hop + jump + Math.abs(Math.cos(this.cycle)) * 0.035 * run;
    const shoulderY = hipY + 0.56;
    const need = V(this.hand.x - Math.cos(this.yaw) * SHOULDER, this.hand.y - shoulderY, this.hand.z - Math.sin(this.yaw) * SHOULDER);
    const over = need.length() - (UA + FA) * 0.97;
    const lunge = over > 0 ? need.normalize().multiplyScalar(over) : V();
    this.lunge.lerp(lunge, this.swing ? k(45) : k(8));
    const L = this.lunge;

    j.hips.set(L.x * 0.8, hipY + clamp(L.y, -0.35, 0.45), L.z * 0.8);
    j.chest.copy(j.hips).add(_c.set(this.lean.x + L.x * 0.2, 0.34, this.lean.z + L.z * 0.2 + nod * -0.05));
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    j.shR.copy(j.chest).add(_c.set(cy * SHOULDER, 0.14, sy * SHOULDER));
    j.shL.copy(j.chest).add(_c.set(-cy * SHOULDER, 0.14, -sy * SHOULDER));
    j.head.copy(j.chest).add(_c.set(this.lean.x * 0.5, 0.44, this.lean.z * 0.5 - 0.02 - nod * 0.06));
    const hy = this.yaw * 0.25, cz = Math.cos(hy), sz = Math.sin(hy);
    j.hpR.copy(j.hips).add(_c.set(cz * HIP, -0.05, sz * HIP)); j.hpL.copy(j.hips).add(_c.set(-cz * HIP, -0.05, -sz * HIP));

    const stride = clamp(speed * 0.1, 0, 0.48), nx = speed ? vx / speed : 0, nz = speed ? vz / speed : 0;
    const width = 0.17 + this.crouch * 0.7 + Math.hypot(L.x, L.z) * 0.15;
    const foot = (out: THREE.Vector3, s: number, ph: number) => {
      const c = Math.cos(ph), lift = Math.max(0, Math.sin(ph));
      const step = this.swing && !airborne ? s * -Math.sign(this.yaw || 1) * 0.1 : 0;
      out.set(s * (width * (1 - run * 0.4)) + nx * c * stride + L.x * (L.x * s > 0 ? 0.95 : 0.35), 0.085 + lift * (0.05 + run * 0.2) * Math.min(1, speed * 2) + Math.max(0, jump + hop + Math.max(0, L.y) * 0.9) * (airborne ? 1 : 0.95), nz * c * stride + step + L.z * 0.5);
    };
    foot(j.ftR, 1, this.cycle); foot(j.ftL, -1, this.cycle + Math.PI);
    solve(j.knR, j.hpR, j.ftR, TH, SH, _a.set(0.18, 0.1, -1)); solve(j.knL, j.hpL, j.ftL, TH, SH, _a.set(-0.18, 0.1, -1));

    // --- arms
    const grip = this.hand.clone();
    solve(j.elR, j.shR, grip, UA, FA, _a.set(0.55, -0.75, 0.45));
    const free = V();
    const serving = m.server === p && (m.phase === 'serve' || m.phase === 'toss') && m.ballVisible && !m.training;
    if (serving && (m.phase === 'serve' || ball.y < 1.75) && !this.swing) { toLocal(free, ball.x, ball.y - 0.07, ball.z); blend = 40; }
    else if (serving) free.set(-0.14, 1.95, -0.34);
    else if (joy) free.set(-0.36, 1.65 + jump, -0.05);
    else if (sad) free.set(-0.27, 0.78, -0.02);
    else if (keys === STROKES.forehand || keys === STROKES.lob) this.u < 0 ? free.set(-0.12, 1.22, -0.48) : free.set(-0.36, 1.1, -0.05);
    else if (keys === STROKES.backhand) this.u < 0 ? free.copy(grip).addScaledVector(this.rdir, 0.1) : free.set(-0.5, 1.15, 0.18);
    else if (keys) this.u < 0 ? free.set(-0.12, 1.95, -0.3) : free.set(-0.2, 1.0, -0.2);
    else free.copy(grip).addScaledVector(this.rdir, 0.16).add(_c.set(-0.03, 0, 0)); // cradles the throat of the racket
    this.left.lerp(free, k(blend > 30 ? 45 : 14));
    const lh = this.left.clone();
    solve(j.elL, j.shL, lh, UA, FA, _a.set(-0.6, -0.75, 0.35));

    // --- write bones
    const bn = this.bones, front = _a.clone();
    const limb = (i: number, from: THREE.Vector3, to: THREE.Vector3, f: THREE.Vector3) => { bn[i]!.position.copy(from); aim(bn[i]!.quaternion, V().subVectors(to, from), f); };
    const fwd = V(0, 0, -1);
    bn[B.hips]!.position.copy(j.hips); bn[B.hips]!.quaternion.setFromEuler(new THREE.Euler(-this.lean.z * 0.8, -hy * 1.6, -this.lean.x * 0.8));
    bn[B.chest]!.position.copy(j.chest); bn[B.chest]!.quaternion.setFromEuler(new THREE.Euler(-(this.lean.z + L.z * 0.3) * 1.5 - nod * 0.35, -this.yaw, -(this.lean.x + L.x * 0.35), 'YXZ'));
    bn[B.head]!.position.copy(j.head);
    // Eyes on the ball.
    this.look.lerp(sad ? _c.set(0, 0.2, -1.5) : m.ballVisible ? _c.set(clamp(b.x, -6, 6), clamp(b.y, 0.3, 5), Math.min(b.z, -0.7)) : _c.set(0, 1.2, -8), k(12));
    const lx = this.look.x - j.head.x, ly = this.look.y - j.head.y, lz = this.look.z - j.head.z;
    bn[B.head]!.quaternion.setFromEuler(new THREE.Euler(clamp(Math.atan2(ly, Math.hypot(lx, lz)), -0.7, 0.75), clamp(Math.atan2(-lx, -lz), -1.15, 1.15), 0, 'YXZ'));
    limb(B.uaR, j.shR, j.elR, fwd); limb(B.faR, j.elR, grip, fwd); limb(B.uaL, j.shL, j.elL, fwd); limb(B.faL, j.elL, lh, fwd);
    limb(B.thR, j.hpR, j.knR, fwd); limb(B.shR, j.knR, j.ftR, fwd); limb(B.thL, j.hpL, j.knL, fwd); limb(B.shL, j.knL, j.ftL, fwd);
    bn[B.haL]!.position.copy(lh); bn[B.haL]!.quaternion.copy(bn[B.faL]!.quaternion);
    // Racket: +y along rdir with the strings facing the net, as far as that is possible.
    const y = this.rdir, zAxis = front.set(0, 0, 1).addScaledVector(y, -y.z);
    if (zAxis.lengthSq() < 0.05) zAxis.set(0, 1, 0).addScaledVector(y, -y.y);
    zAxis.normalize();
    bn[B.haR]!.position.copy(grip);
    bn[B.haR]!.quaternion.setFromRotationMatrix(_m.makeBasis(V().crossVectors(y, zAxis), y, zAxis));
    const toe = (i: number, pos: THREE.Vector3, ph: number) => { bn[i]!.position.copy(pos); bn[i]!.quaternion.setFromAxisAngle(_c.set(1, 0, 0), -Math.max(0, Math.sin(ph)) * 0.6 * run - (pos.y > 0.16 ? 0.35 : 0)); };
    toe(B.ftR, j.ftR, this.cycle); toe(B.ftL, j.ftL, this.cycle + Math.PI);
    void UPV;
  }
}
