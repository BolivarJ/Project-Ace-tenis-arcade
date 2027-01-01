import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { session } from '../game/session.ts';
import { usePrefs } from '../game/store.ts';
import { Rig } from './rig.ts';
import { THEMES } from './themes.ts';
import { ballPos } from './shared.ts';

export function Characters({ chars, outfits, machine }: { chars: [string, string]; outfits: [number, number]; machine: boolean }) {
  const rigs = useMemo(() => [new Rig(chars[0], outfits[0]), new Rig(chars[1], outfits[1])], [chars[0], chars[1], outfits[0], outfits[1]]);
  useEffect(() => () => rigs.forEach((r) => r.dispose()), [rigs]);
  useFrame((_, dt) => {
    const m = session.match, d = session.running ? Math.min(dt, 0.05) : 0;
    const still = usePrefs.getState().reducedMotion;
    rigs.forEach((r, i) => { const p = m.players[i]; if (p && d) r.update(p, m, d, ballPos, session.pose(i), still); });
  }, -1);
  return <><primitive object={rigs[0]!.mesh} />{machine ? <BallMachine /> : <primitive object={rigs[1]!.mesh} />}</>;
}

function BallMachine() {
  const drum = useRef<THREE.Group>(null);
  const kick = useRef(0);
  useFrame((_, dt) => {
    for (const e of session.fx) if (e.type === 'toss') kick.current = 1;
    kick.current *= Math.exp(-dt * 7);
    drum.current!.position.z = -kick.current * 0.14;
  });
  return (
    <group position={[0, 0, -11.5]}>
      <mesh castShadow position={[0, 0.55, 0]}><boxGeometry args={[0.8, 0.9, 0.7]} /><meshStandardMaterial color="#f2553d" roughness={0.5} /></mesh>
      <mesh position={[0, 0.55, 0.355]}><planeGeometry args={[0.55, 0.5]} /><meshStandardMaterial color="#23324f" /></mesh>
      {[-0.3, 0.3].map((x) => <mesh key={x} castShadow position={[x, 0.14, 0.2]} rotation-z={Math.PI / 2}><cylinderGeometry args={[0.14, 0.14, 0.1, 18]} /><meshStandardMaterial color="#23324f" /></mesh>)}
      <group ref={drum}><mesh castShadow position={[0, 1.22, 0.25]} rotation-x={Math.PI / 2 - 0.25}><cylinderGeometry args={[0.13, 0.17, 0.75, 20]} /><meshStandardMaterial color="#fff6ea" roughness={0.4} /></mesh></group>
      <mesh castShadow position={[0, 1.18, -0.18]}><cylinderGeometry args={[0.36, 0.22, 0.42, 20, 1, true]} /><meshStandardMaterial color="#23324f" side={THREE.DoubleSide} /></mesh>
      {[[0, 0], [0.13, 0.06], [-0.12, 0.05], [0.02, -0.13], [-0.1, -0.1], [0.12, -0.09]].map(([x, z], i) => <mesh key={i} position={[x!, 1.34 + (i % 2) * 0.05, -0.18 + z!]}><sphereGeometry args={[0.075, 12, 10]} /><meshStandardMaterial color="#e2f24b" /></mesh>)}
    </group>
  );
}

const TRAIL = 16, SPARKS = 90;
/** Ball, trail, bounce marks, impact sparks and the timing ring. Everything is pooled; nothing allocates per hit. */
export function BallAndEffects({ surface }: { surface: keyof typeof THEMES }) {
  const ball = useRef<THREE.Mesh>(null), blob = useRef<THREE.Mesh>(null), target = useRef<THREE.Group>(null);
  const rings = useRef<(THREE.Mesh | null)[]>([]), cues = useRef<(THREE.Mesh | null)[]>([]), zones = useRef<(THREE.Mesh | null)[]>([]);
  const pool = useMemo(() => {
    const trail = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: '#f4ff8a', transparent: true, opacity: 0.3, depthWrite: false }), TRAIL);
    const sparks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, toneMapped: false }), SPARKS);
    const marks = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.16, depthWrite: false }), 14);
    for (const i of [trail, sparks, marks]) { i.frustumCulled = false; const z = new THREE.Matrix4().makeScale(0, 0, 0); for (let k = 0; k < i.count; k++) i.setMatrixAt(k, z); }
    for (let k = 0; k < SPARKS; k++) sparks.setColorAt(k, new THREE.Color('#fff'));
    return {
      trail, sparks, marks, path: Array.from({ length: TRAIL }, () => new THREE.Vector3(0, -5, 0)), glow: 0,
      p: Array.from({ length: SPARKS }, () => ({ x: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, max: 1, size: 0.03 })), next: 0, mark: 0,
      ring: [0, 1, 2].map(() => ({ t: 9, size: 1 })), nextRing: 0,
    };
  }, []);
  useEffect(() => () => { for (const i of [pool.trail, pool.sparks, pool.marks]) { i.geometry.dispose(); (i.material as THREE.Material).dispose(); i.dispose(); } }, [pool]);
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), s: new THREE.Vector3(), c: new THREE.Color(), v: new THREE.Vector3() }), []);

  useFrame((_, rawDt) => {
    const m = session.match, dt = session.running ? Math.min(rawDt, 0.05) : 0, { m: mat, q, s, c, v } = tmp;
    q.identity();
    const few = usePrefs.getState().reducedMotion;
    const spray = (x: number, y: number, z: number, n: number, color: string, speed: number, up: number, size: number, life: number) => {
      for (let i = 0; i < (few ? Math.ceil(n / 4) : n); i++) {
        const k = pool.next++ % SPARKS, p = pool.p[k]!, a = Math.random() * 6.283, r = speed * (0.3 + Math.random() * 0.7);
        p.x.set(x, y, z); p.v.set(Math.cos(a) * r, up * (0.3 + Math.random()), Math.sin(a) * r); p.life = p.max = life * (0.6 + Math.random() * 0.6); p.size = size * (0.6 + Math.random() * 0.8);
        pool.sparks.setColorAt(k, c.set(color));
      }
      pool.sparks.instanceColor!.needsUpdate = true;
    };
    const ring = (x: number, y: number, z: number, size: number, color: string, flat: boolean) => {
      const k = pool.nextRing++ % 3, o = rings.current[k]!;
      pool.ring[k] = { t: 0, size }; o.position.set(x, y, z); o.rotation.x = flat ? -Math.PI / 2 : 0; (o.material as THREE.MeshBasicMaterial).color.set(color);
    };
    for (const e of session.fx) {
      if (e.type === 'hit') {
        const perfect = e.quality === 'perfect';
        spray(e.x, e.y, e.z, perfect ? 18 : 7, perfect ? '#fff27a' : '#ffffff', perfect ? 4.6 : 2.6, 2.2, perfect ? 0.05 : 0.035, 0.38);
        ring(e.x, e.y, e.z, perfect ? 0.75 : 0.45, perfect ? '#fff27a' : '#ffffff', false);
        pool.glow = perfect ? 1 : 0.35;
      } else if (e.type === 'bounce') {
        spray(e.x, 0.05, e.z, surface === 'clay' ? 12 : 6, THEMES[surface].dust, 1.3, surface === 'clay' ? 1.5 : 0.9, surface === 'clay' ? 0.055 : 0.035, 0.45);
        ring(e.x, 0.02, e.z, 0.5, '#ffffff', true);
        mat.compose(v.set(e.x, 0.013, e.z), q, s.set(0.1, 1, 0.14)); pool.marks.setMatrixAt(pool.mark++ % 14, mat); pool.marks.instanceMatrix.needsUpdate = true;
      } else if (e.type === 'target') { ring(e.x, 0.03, e.z, e.points > 10 ? 2.4 : 1, e.points > 10 ? '#fff27a' : '#ffffff', true); if (e.points > 10) spray(e.x, 0.1, e.z, 20, '#fff27a', 3, 4, 0.06, 0.7); }
    }
    // ball
    const b = ball.current!, sp = Math.hypot(m.ball.vx, m.ball.vy, m.ball.vz);
    b.visible = blob.current!.visible = m.ballVisible;
    b.position.copy(ballPos); b.rotation.x += dt * 14; b.rotation.z += dt * 5;
    blob.current!.position.set(ballPos.x, 0.015, ballPos.z);
    const sh = 0.13 + ballPos.y * 0.03; blob.current!.scale.set(sh, sh, sh); (blob.current!.material as THREE.MeshBasicMaterial).opacity = Math.max(0.12, 0.42 - ballPos.y * 0.045);
    pool.glow *= Math.exp(-dt * 1.1);
    // The trail starts again at each strike, so it never draws the ball's way back to the racket.
    if (session.fx.some((e) => e.type === 'hit')) for (const v of pool.path) v.copy(ballPos);
    if (dt) { pool.path.unshift(pool.path.pop()!.copy(ballPos)); }
    const fast = Math.min(1, Math.max(0, (sp - 7) / 16));
    for (let i = 0; i < TRAIL; i++) { const r = m.ballVisible ? 0.085 * (1 - i / TRAIL) * fast * (1 + pool.glow * 0.7) : 0; mat.compose(pool.path[i]!, q, s.set(r, r, r)); pool.trail.setMatrixAt(i, mat); }
    pool.trail.instanceMatrix.needsUpdate = true;
    (pool.trail.material as THREE.MeshBasicMaterial).color.setRGB(1, 1, 0.45 + 0.4 * (1 - pool.glow));
    // sparks
    for (let i = 0; i < SPARKS; i++) {
      const p = pool.p[i]!; if (p.life <= 0) continue;
      p.life -= dt; p.v.y -= 9 * dt; p.x.addScaledVector(p.v, dt); if (p.x.y < 0.02) { p.x.y = 0.02; p.v.multiplyScalar(0.5); }
      const r = Math.max(0, p.life / p.max) * p.size; mat.compose(p.x, q, s.set(r, r, r)); pool.sparks.setMatrixAt(i, mat);
    }
    pool.sparks.instanceMatrix.needsUpdate = true;
    pool.ring.forEach((r, i) => { const o = rings.current[i]!; r.t += dt; const k = r.t / 0.35; o.visible = k < 1; if (k < 1) { const z = r.size * (0.25 + 0.75 * Math.sqrt(k)); o.scale.set(z, z, z); (o.material as THREE.MeshBasicMaterial).opacity = 0.75 * (1 - k); } });
    // Timing ring: closes onto the ball exactly when it should be hit. Each player only sees their own (camera layers).
    const show = usePrefs.getState().timingRing;
    for (let i = 0; i < 2; i++) {
      const p = m.players[i]!, cue = cues.current[i]!, zone = zones.current[i]!;
      const human = session.config.sources[i] !== 'cpu';
      const on = show && human && m.phase === 'rally' && !!p.plan && !p.swing;
      const left = on ? p.plan!.t - m.time : 9;
      cue.visible = zone.visible = on && left < 0.9 && left > -0.25;
      if (!cue.visible) continue;
      const near = Math.max(0, left / 0.9), good = Math.abs(left) < 0.15;
      cue.position.copy(ballPos); const z = 0.17 + near * 1.15; cue.scale.set(z, z, z);
      const cm = cue.material as THREE.MeshBasicMaterial; cm.color.set(good ? '#fff27a' : '#ffffff'); cm.opacity = good ? 1 : 0.75 - near * 0.5;
      zone.position.set(p.plan!.x, 0.02, p.plan!.z); (zone.material as THREE.MeshBasicMaterial).opacity = 0.35 * (1 - near);
    }
    const g = target.current!; g.visible = !!m.target && !!m.training;
    if (m.target) { g.position.set(m.target.x, 0.018, m.target.z); const k = 1 + Math.sin(m.time * 4) * 0.03; g.scale.set(k, k, k); }
  });
  const ringMat = <meshBasicMaterial transparent depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />;
  return (
    <>
      <mesh ref={ball} castShadow><sphereGeometry args={[0.085, 20, 14]} /><meshStandardMaterial color="#e2f24b" emissive="#b9cc1f" emissiveIntensity={0.55} roughness={0.75} /></mesh>
      <mesh ref={blob} rotation-x={-Math.PI / 2}><circleGeometry args={[1, 20]} /><meshBasicMaterial color="#04122a" transparent depthWrite={false} /></mesh>
      <primitive object={pool.trail} /><primitive object={pool.sparks} /><primitive object={pool.marks} />
      {[0, 1, 2].map((i) => <mesh key={i} ref={(o) => { rings.current[i] = o; }} visible={false}><ringGeometry args={[0.82, 1, 36]} />{ringMat}</mesh>)}
      {[0, 1].map((i) => <mesh key={i} ref={(o) => { cues.current[i] = o; o?.layers.set(1 + i); }} visible={false}><ringGeometry args={[0.88, 1, 44]} />{ringMat}</mesh>)}
      {[0, 1].map((i) => <mesh key={i} ref={(o) => { zones.current[i] = o; o?.layers.set(1 + i); }} visible={false} rotation-x={-Math.PI / 2}><circleGeometry args={[0.42, 28]} />{ringMat}</mesh>)}
      <group ref={target} visible={false}>
        <mesh rotation-x={-Math.PI / 2}><ringGeometry args={[1.38, 1.5, 48]} />{ringMat}</mesh>
        <mesh rotation-x={-Math.PI / 2}><circleGeometry args={[0.675, 36]} /><meshBasicMaterial color="#fff27a" transparent opacity={0.5} depthWrite={false} /></mesh>
      </group>
    </>
  );
}
