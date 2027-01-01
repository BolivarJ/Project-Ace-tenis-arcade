import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { COURT, netHeight, type SurfaceId } from '../engine/constants.ts';
import { session } from '../game/session.ts';
import { THEMES, type Theme } from './themes.ts';

const APRON = { x: 11.2, z: 21.5 };
const rand = (seed: number) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

/** Static coloured boxes/cylinders collapse into a single mesh, i.e. one draw call. */
class Batch {
  private parts: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, color: string, p: [number, number, number], r: [number, number, number] = [0, 0, 0]) {
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(1, 1, 1)));
    const c = new THREE.Color(color), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv');
    this.parts.push(g.index ? g.toNonIndexed() : g);
  }
  box(w: number, h: number, d: number, color: string, p: [number, number, number], r?: [number, number, number]) { this.add(new THREE.BoxGeometry(w, h, d), color, p, r); }
  cyl(r1: number, r2: number, h: number, color: string, p: [number, number, number], seg = 12) { this.add(new THREE.CylinderGeometry(r1, r2, h, seg), color, p); }
  build() { return mergeGeometries(this.parts); }
}

function courtGeometry(t: Theme) {
  const b = new Batch();
  const plane = (w: number, d: number, c: string, x: number, y: number, z: number) => b.add(new THREE.PlaneGeometry(w, d), c, [x, y, z], [-Math.PI / 2, 0, 0]);
  plane(APRON.x * 2, APRON.z * 2, t.apron, 0, 0, 0);
  const strips = t.court === t.courtAlt ? 1 : 12;
  const L = COURT.halfLength * 2 / strips;
  for (let i = 0; i < strips; i++) plane(COURT.doublesHalf * 2, L, i % 2 ? t.courtAlt : t.court, 0, 0.004, -COURT.halfLength + L * (i + 0.5));
  const white = '#ffffff', w = 0.065, y = 0.009;
  for (const s of [-1, 1]) {
    plane(COURT.doublesHalf * 2 + w, w * 1.6, white, 0, y, s * COURT.halfLength);
    plane(w, COURT.halfLength * 2, white, s * COURT.doublesHalf, y, 0);
    plane(w, COURT.halfLength * 2, white, s * COURT.singlesHalf, y, 0);
    plane(COURT.singlesHalf * 2, w, white, 0, y, s * COURT.service);
    plane(w, 0.3, white, 0, y, s * (COURT.halfLength - 0.15));
  }
  plane(w, COURT.service * 2, white, 0, y, 0);
  return b.build();
}

const ROWS = { side: 9, end: 8 };
/** [position, yaw] of every seat, plus the concrete that carries them. */
function stands(t: Theme) {
  const b = new Batch(), seats: { p: THREE.Vector3; yaw: number }[] = [];
  const row = (i: number, axis: 'x' | 'z', s: number, base: number, length: number) => {
    const y = 1.3 + i * 0.62, d = base + i * 0.95;
    if (axis === 'x') {
      b.box(0.95, y, length, i % 2 ? t.stand : shade(t.stand, 0.94), [s * (d + 0.47), y / 2, 0]);
      b.box(0.42, 0.14, length - 0.4, t.seat, [s * (d + 0.62), y + 0.2, 0]);
    } else {
      b.box(length, y, 0.95, i % 2 ? t.stand : shade(t.stand, 0.94), [0, y / 2, s * (d + 0.47)]);
      b.box(length - 0.4, 0.14, 0.42, t.seat, [0, y + 0.2, s * (d + 0.62)]);
    }
    for (let a = -length / 2 + 0.6; a < length / 2 - 0.5; a += 0.62) {
      if (Math.abs(Math.abs(a) - length / 6) < 0.55) continue; // stairways
      seats.push(axis === 'x' ? { p: new THREE.Vector3(s * (d + 0.6), y + 0.26, a), yaw: -s * Math.PI / 2 } : { p: new THREE.Vector3(a, y + 0.26, s * (d + 0.6)), yaw: s > 0 ? Math.PI : 0 });
    }
  };
  for (const s of [-1, 1]) {
    for (let i = 0; i < ROWS.side; i++) row(i, 'x', s, APRON.x, 37 + i * 1.3);
    for (let i = 0; i < ROWS.end; i++) row(i, 'z', s, APRON.z, 19 + i * 1.3);
    b.box(0.16, 1.1, APRON.z * 2, t.wall, [s * APRON.x, 0.55, 0]);
    b.box(APRON.x * 2, 1.1, 0.16, t.wall, [0, 0.55, s * APRON.z]);
    // back walls and canopy
    const top = 1.3 + ROWS.side * 0.62, back = APRON.x + ROWS.side * 0.95;
    b.box(0.4, top + 3.6, 49, shade(t.stand, 0.86), [s * (back + 0.2), (top + 3.6) / 2, 0]);
    b.box(6.2, 0.22, 49, t.wall, [s * (back - 2.7), top + 3.6, 0], [0, 0, -s * 0.1]);
    for (let z = -21; z <= 21; z += 7) b.cyl(0.09, 0.09, 3.4, '#ffffff', [s * (back - 0.6), top + 1.7, z], 8);
  }
  // umpire chair, benches, posts
  const u = COURT.postX + 1.35;
  for (const [x, z] of [[-0.36, -0.36], [0.36, -0.36], [-0.36, 0.36], [0.36, 0.36]] as const) b.cyl(0.035, 0.045, 1.75, '#ffffff', [u + x, 0.87, z], 8);
  b.box(0.85, 0.1, 0.85, t.wall, [u, 1.75, 0]); b.box(0.1, 0.7, 0.8, t.wall, [u + 0.4, 2.1, 0]);
  for (let i = 1; i < 5; i++) b.box(0.72, 0.04, 0.06, '#ffffff', [u, i * 0.34, 0.4]);
  // the umpire
  b.add(new THREE.CapsuleGeometry(0.2, 0.42, 6, 14), '#22304f', [u + 0.05, 2.2, 0]); b.add(new THREE.SphereGeometry(0.16, 16, 12), '#c98d66', [u, 2.72, 0]); b.cyl(0.17, 0.19, 0.1, '#ffffff', [u, 2.83, 0], 16); b.box(0.34, 0.16, 0.34, '#22304f', [u - 0.18, 1.9, 0]);
  for (const s of [-1, 1]) {
    b.box(0.6, 0.09, 2.4, '#ffffff', [u + 0.9, 0.5, s * 4]); b.box(0.07, 0.5, 2.4, '#ffffff', [u + 1.2, 0.85, s * 4]);
    for (const k of [-1, 1]) b.box(0.5, 0.5, 0.07, t.wall, [u + 0.9, 0.25, s * 4 + k]);
    b.box(0.7, 0.34, 0.42, ['#f2553d', '#f5a81c'][s > 0 ? 0 : 1]!, [u + 0.85, 0.2, s * 5.7]);
    b.cyl(0.055, 0.065, COURT.netPost + 0.06, shade(t.wall, 0.8), [s * COURT.postX, (COURT.netPost + 0.06) / 2, 0], 14);
  }
  return { geometry: b.build(), seats };
}
const shade = (c: string, k: number) => '#' + new THREE.Color(c).multiplyScalar(k).getHexString();

function scenery(t: Theme) {
  const b = new Batch(), r = rand(7);
  b.add(new THREE.CircleGeometry(260, 48), t.scenery === 'city' ? '#34406e' : t.scenery === 'cypress' ? '#c2a468' : '#6fae57', [0, -0.05, 0], [-Math.PI / 2, 0, 0]);
  if (t.scenery === 'city') {
    for (let i = 0; i < 90; i++) {
      const a = r() * Math.PI * 2, d = 80 + r() * 90, h = 12 + r() ** 2 * 62, w = 7 + r() * 9;
      const c = new THREE.Color('#5a68ad').lerp(new THREE.Color('#d79bb0'), (d - 80) / 110);
      b.box(w, h, w * (0.7 + r() * 0.5), '#' + c.getHexString(), [Math.sin(a) * d, h / 2, Math.cos(a) * d], [0, r() * 3, 0]);
      for (let k = 0; k < 5; k++) b.box(w * 0.5, 0.5, 0.3, '#ffdca0', [Math.sin(a) * (d - w * 0.55), h * (0.25 + r() * 0.65), Math.cos(a) * (d - w * 0.55)], [0, a, 0]);
    }
  } else {
    for (let i = 0; i < 130; i++) {
      const a = r() * Math.PI * 2, d = 46 + r() * 90, x = Math.sin(a) * d, z = Math.cos(a) * d;
      if (t.scenery === 'cypress' && i % 3) { const h = 11 + r() * 8; b.add(new THREE.ConeGeometry(1.5 + r() * 0.6, h, 9), i % 2 ? '#3f6b46' : '#335a3d', [x, h / 2, z]); }
      else {
        const h = 7 + r() * 5; b.cyl(0.35, 0.5, h, '#7b5a3e', [x, h / 2, z], 7);
        for (let k = 0; k < 3; k++) b.add(new THREE.IcosahedronGeometry(2.6 + r() * 1.5, 1), ['#4f9a4b', '#5faa53', '#438a46'][k]!, [x + (r() - 0.5) * 3, h + r() * 2, z + (r() - 0.5) * 3]);
      }
    }
    for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2, d = 185; b.add(new THREE.SphereGeometry(42 + r() * 24, 18, 10), t.scenery === 'cypress' ? '#b9a06f' : '#7fb777', [Math.sin(a) * d, -22, Math.cos(a) * d]); }
  }
  return b.build();
}

function boardTexture(t: Theme) {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = t.wall; g.fillRect(0, 0, 2048, 128);
  g.textBaseline = 'middle'; g.textAlign = 'center';
  // Fictional sponsors only.
  ['Project Ace', 'Topspin Cola', 'Baseline Radio', 'Volley Air'].forEach((s, i) => {
    g.fillStyle = i % 2 ? 'rgba(255,255,255,.82)' : '#ffffff';
    g.font = `${i % 2 ? 600 : 800} 66px "Saira Variable", sans-serif`;
    g.fillText(s, 256 + i * 512, 68);
  });
  const x = new THREE.CanvasTexture(c);
  x.colorSpace = THREE.SRGBColorSpace; x.anisotropy = 8;
  return x;
}

function netTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!; g.strokeStyle = '#fff'; g.lineWidth = 7; g.strokeRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}

function Net() {
  const ref = useRef<THREE.Mesh>(null);
  const SEG = 32;
  const { net, tape, map } = useMemo(() => {
    const map = netTexture();
    const net = new THREE.PlaneGeometry(COURT.postX * 2, 1, SEG, 5), p = net.getAttribute('position'), uv = net.getAttribute('uv');
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), v = p.getY(i) + 0.5; p.setY(i, v * (netHeight(x) - 0.04) + 0.02); uv.setXY(i, uv.getX(i) * 120, v * 11); }
    const shape: THREE.BufferGeometry[] = [];
    for (let i = 0; i < SEG; i++) {
      const x0 = -COURT.postX + (i * COURT.postX * 2) / SEG, x1 = x0 + (COURT.postX * 2) / SEG, y0 = netHeight(x0), y1 = netHeight(x1);
      shape.push(new THREE.BoxGeometry(Math.hypot(x1 - x0, y1 - y0) + 0.01, 0.075, 0.035).rotateZ(Math.atan2(y1 - y0, x1 - x0)).translate((x0 + x1) / 2, (y0 + y1) / 2 - 0.035, 0));
    }
    shape.push(new THREE.BoxGeometry(0.055, COURT.netCentre - 0.03, 0.03).translate(0, COURT.netCentre / 2, 0));
    return { net, tape: mergeGeometries(shape), map };
  }, []);
  const kick = useRef({ x: 0, a: 0, t: 0 });
  useEffect(() => () => { net.dispose(); tape.dispose(); map.dispose(); }, [net, tape, map]);
  useFrame((_, dt) => {
    for (const e of session.fx) if (e.type === 'net') kick.current = { x: e.x, a: e.cord ? 0.08 : 0.3, t: 0 };
    const k = kick.current;
    if (k.a < 0.002) return;
    k.t += dt; k.a *= Math.exp(-dt * 3.5);
    const p = net.getAttribute('position');
    for (let i = 0; i < p.count; i++) p.setZ(i, k.a * Math.cos(k.t * 17) * Math.exp(-(((p.getX(i) - k.x) / 1.4) ** 2)) * Math.sin(Math.min(1, p.getY(i)) * Math.PI * 0.9));
    p.needsUpdate = true;
  });
  return (
    <group>
      <mesh ref={ref} geometry={net} castShadow>
        <meshStandardMaterial map={map} alphaTest={0.35} color="#1b2230" side={THREE.DoubleSide} roughness={1} />
      </mesh>
      <mesh geometry={tape} castShadow><meshStandardMaterial color="#ffffff" roughness={0.8} /></mesh>
    </group>
  );
}

function Crowd({ seats, theme, density }: { seats: { p: THREE.Vector3; yaw: number }[]; theme: Theme; density: number }) {
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uHype: { value: 0 } }), []);
  const { bodies, heads, mat } = useMemo(() => {
    const r = rand(42), pick = seats.filter(() => r() < density);
    const body = mergeGeometries([new THREE.CapsuleGeometry(0.17, 0.26, 3, 8).translate(0, 0.28, 0), new THREE.BoxGeometry(0.32, 0.14, 0.34).translate(0, 0.08, 0.14)].map((g) => g.toNonIndexed()));
    const head = new THREE.IcosahedronGeometry(0.135, 1).translate(0, 0.74, 0);
    const mat = new THREE.MeshLambertMaterial();
    // Each fan bobs on their own phase, entirely on the GPU.
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms);
      s.vertexShader = 'uniform float uTime; uniform float uHype;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float ph = fract(sin(dot(instanceMatrix[3].xz, vec2(12.98, 78.23))) * 43758.5) * 6.283;
        transformed.y += max(0.0, sin(uTime * (7.0 + ph * .4) + ph)) * uHype * .34 + sin(uTime * 1.3 + ph) * .012;
        transformed.x += sin(uTime * 1.1 + ph * 3.0) * .02;`);
    };
    const bodies = new THREE.InstancedMesh(body, mat, pick.length), heads = new THREE.InstancedMesh(head, mat, pick.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color(), one = new THREE.Vector3();
    const skins = ['#f0c9a8', '#d9a47e', '#a8714d', '#6b4230', '#e8b896'];
    pick.forEach((s, i) => {
      const k = 0.9 + r() * 0.25;
      m.compose(s.p, q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw + (r() - 0.5) * 0.4), one.set(k, k, k));
      bodies.setMatrixAt(i, m); heads.setMatrixAt(i, m);
      bodies.setColorAt(i, c.set(theme.crowd[Math.floor(r() * theme.crowd.length)]!));
      heads.setColorAt(i, c.set(r() < 0.22 ? theme.crowd[Math.floor(r() * theme.crowd.length)]! : skins[Math.floor(r() * 5)]!));
    });
    return { bodies, heads, mat };
  }, [seats, theme, density, uniforms]);
  useEffect(() => () => { bodies.geometry.dispose(); heads.geometry.dispose(); bodies.dispose(); heads.dispose(); mat.dispose(); }, [bodies, heads, mat]);
  useFrame((_, dt) => { uniforms.uTime.value += dt; uniforms.uHype.value = session.excitement; });
  return <><primitive object={bodies} /><primitive object={heads} /></>;
}

function Sky({ t }: { t: Theme }) {
  const mat = useMemo(() => new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { a: { value: new THREE.Color(t.sky[0]) }, b: { value: new THREE.Color(t.sky[1]) }, c: { value: new THREE.Color(t.sky[2]) }, sun: { value: new THREE.Vector3(...t.sunPos).normalize() }, glow: { value: new THREE.Color(t.sun) } },
    vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 d; uniform vec3 a, b, c, sun, glow;
      float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main(){ vec3 v = normalize(d); float y = max(v.y, 0.);
        vec3 col = mix(c, b, smoothstep(0., .22, y)); col = mix(col, a, smoothstep(.16, .75, y));
        vec2 p = v.xz / (v.y + .12) * 1.6; float cl = n(p) * .55 + n(p * 2.1) * .3 + n(p * 4.3) * .15;
        col = mix(col, mix(c, vec3(1.), .65), smoothstep(.52, .8, cl) * smoothstep(.04, .3, y) * .6);
        col += glow * pow(max(dot(v, sun), 0.), 60.) * .5;
        gl_FragColor = vec4(col, 1.);
        #include <colorspace_fragment>
      }`,
  }), [t]);
  useEffect(() => () => mat.dispose(), [mat]);
  return <mesh material={mat} frustumCulled={false}><sphereGeometry args={[240, 32, 20]} /></mesh>;
}

function Floodlights() {
  const geo = useMemo(() => {
    const b = new Batch();
    for (const x of [-23, 23]) for (const z of [-19, 19]) {
      b.cyl(0.2, 0.32, 17, '#dfe4f5', [x, 8.5, z], 10);
      b.box(0.5, 2.6, 4.4, '#dfe4f5', [x, 18, z], [0, 0, Math.sign(x) * -0.35]);
    }
    return b.build();
  }, []);
  const lamps = useMemo(() => mergeGeometries([-23, 23].flatMap((x) => [-19, 19].flatMap((z) => Array.from({ length: 12 }, (_, i) =>
    new THREE.CircleGeometry(0.42, 14).rotateY(-Math.sign(x) * Math.PI / 2).translate(-Math.sign(x) * 0.3, ((i % 2) - 0.5) * 1.15, ((i >> 1) - 2.5) * 0.7).rotateZ(Math.sign(x) * -0.35).translate(x, 18, z))))), []);
  return <><mesh geometry={geo}><meshStandardMaterial vertexColors roughness={0.7} /></mesh><mesh geometry={lamps}><meshBasicMaterial color={[2.6, 2.4, 2.1]} toneMapped={false} side={THREE.DoubleSide} /></mesh></>;
}

export function World({ surface, density, shadowSize }: { surface: SurfaceId; density: number; shadowSize: number }) {
  const t = THEMES[surface];
  const geo = useMemo(() => ({ court: courtGeometry(t), ...stands(t), far: scenery(t), boards: boardTexture(t) }), [t]);
  useEffect(() => () => { geo.court.dispose(); geo.geometry.dispose(); geo.far.dispose(); geo.boards.dispose(); }, [geo]);
  const sun = useRef<THREE.DirectionalLight>(null);
  useEffect(() => {
    const l = sun.current!;
    Object.assign(l.shadow.camera, { left: -13, right: 13, top: 19, bottom: -19, near: 4, far: 62 });
    l.shadow.camera.updateProjectionMatrix();
    l.shadow.mapSize.set(shadowSize, shadowSize); l.shadow.map?.dispose(); l.shadow.map = null;
  }, [shadowSize]);
  return (
    <group>
      <Sky t={t} />
      <fog attach="fog" args={[t.sky[2], 70, 250]} />
      <hemisphereLight args={[t.hemi[0], t.hemi[1], t.hemi[2]]} />
      <directionalLight ref={sun} position={t.sunPos} color={t.sun} intensity={t.sunPower} castShadow={shadowSize > 0} shadow-bias={-0.0004} shadow-normalBias={0.03} />
      <mesh geometry={geo.court} receiveShadow><meshStandardMaterial vertexColors roughness={0.92} polygonOffset /></mesh>
      <mesh geometry={geo.geometry} receiveShadow castShadow><meshStandardMaterial vertexColors roughness={0.85} /></mesh>
      <mesh geometry={geo.far}><meshLambertMaterial vertexColors /></mesh>
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[0, 0.56, s * (APRON.z - 0.1)]} rotation-y={s > 0 ? Math.PI : 0}><planeGeometry args={[APRON.x * 2, 1]} /><meshStandardMaterial map={geo.boards} roughness={0.7} /></mesh>
          <mesh position={[s * (APRON.x - 0.1), 0.56, 0]} rotation-y={-s * Math.PI / 2}><planeGeometry args={[APRON.z * 2, 1]} /><meshStandardMaterial map={geo.boards} roughness={0.7} /></mesh>
        </group>
      ))}
      <Net />
      <Crowd seats={geo.seats} theme={t} density={density} />
      {t.flood > 0 && <Floodlights />}
    </group>
  );
}
