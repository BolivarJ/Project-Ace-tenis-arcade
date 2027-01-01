import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { clamp, lerp, type SurfaceId } from '../engine/constants.ts';
import type { Player } from '../engine/match.ts';
import { session } from '../game/session.ts';
import { useApp, usePrefs } from '../game/store.ts';
import { BallAndEffects, Characters } from './Actors.tsx';
import { perf } from '../game/perf.ts';
import { ballPos } from './shared.ts';
import { THEMES } from './themes.ts';
import { World } from './World.tsx';

export const TIERS = {
  low: { dpr: 0.75, shadow: 0, density: 0.3 },
  medium: { dpr: 1, shadow: 1024, density: 0.6 },
  high: { dpr: 1.75, shadow: 2048, density: 0.88 },
} as const;
export type Tier = keyof typeof TIERS;

/** Advances the simulation before anything visual reads it. */
function GameLoop() {
  useFrame((_, dt) => {
    session.frame(dt);
    const m = session.match, a = session.running ? m.alpha : 1;
    ballPos.set(lerp(m.prevBall.x, m.ball.x, a) + m.warp.x, lerp(m.prevBall.y, m.ball.y, a) + m.warp.y, lerp(m.prevBall.z, m.ball.z, a) + m.warp.z);
  }, -2);
  return null;
}

/** Renders one view per human side with scissored viewports, sharing a single shadow pass. */
function Views() {
  const { gl, scene, size } = useThree();
  const cams = useMemo(() => [0, 1].map((i) => {
    const c = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
    c.layers.enable(1 + i);
    return { c, pos: new THREE.Vector3(0, 9, 22), look: new THREE.Vector3(), ready: false };
  }), []);
  const orbit = useRef(0);
  useEffect(() => { gl.shadowMap.autoUpdate = false; gl.info.autoReset = false; }, [gl]);

  useFrame((_, dt) => {
    const cpu0 = performance.now(), d = Math.min(dt, 0.05), m = session.match, mode = session.config.mode;
    const { split, reducedMotion } = usePrefs.getState();
    const two = mode === 'versus', W = size.width, H = size.height;
    const k = (r: number) => 1 - Math.exp(-d * r);
    gl.info.reset();
    gl.shadowMap.needsUpdate = true;
    gl.setScissorTest(two);
    const want = new THREE.Vector3(), look = new THREE.Vector3();
    for (let i = 0; i < (two ? 2 : 1); i++) {
      const v = cams[i]!, p = m.players[i]!;
      const cols = split === 'columns';
      const w = two && cols ? W / 2 : W, h = two && !cols ? H / 2 : H;
      const aspect = w / h;
      if (mode === 'demo') {
        // Broadcast camera drifting behind the menu. The court sits to the right, clear of the menu.
        if (!reducedMotion) orbit.current += d * 0.06;
        const a = 0.62 + Math.sin(orbit.current) * 0.28;
        want.set(Math.sin(a) * 21, 8.2 + Math.sin(orbit.current * 0.7) * 1.2, Math.cos(a) * 21);
        look.set(-3.4 * Math.cos(a), 0.6, 3.4 * Math.sin(a));
        v.c.fov = 38;
      } else {
        const over = m.phase === 'match-over', since = m.time - m.phaseAt;
        const star: Player = m.players[m.score.winner ?? i]!;
        if (over && since > 0.9) {
          const a = since * 0.35;
          want.set(star.x + Math.sin(a) * 3.6 * star.side, 1.7, star.z - Math.cos(a) * 4.2 * star.side); look.set(star.x, 1.15, star.z); v.c.fov = 40;
        } else if (m.phase === 'intro' && !reducedMotion) {
          const t = clamp(since / 2.1, 0, 1), e = t * t * (3 - 2 * t);
          want.set(lerp(p.side * 9, 0, e), lerp(3, 4.9, e), p.side * lerp(6, 19.6, e)); look.set(0, lerp(1.4, 0.7, e), -p.side * lerp(2, 4, e)); v.c.fov = 46;
        } else {
          const back = Math.max(19.4, Math.abs(p.z) + 5.4);
          want.set(p.x * 0.62, 4.7 + Math.max(0, back - 20) * 0.25, p.side * Math.min(back, 20.9));
          look.set(p.x * 0.34 + ballPos.x * 0.08, (aspect < 1.2 ? -0.35 : -0.55) + clamp(ballPos.y - 3, 0, 4) * 0.25, -p.side * 3.5);
          // Narrow viewports need a taller lens to keep both sidelines in frame.
          v.c.fov = clamp((2 * Math.atan(Math.tan(0.36) / aspect) * 180) / Math.PI, 43, 62);
        }
      }
      // Close side view for scripts/closeup.mjs.
      if (import.meta.env.DEV && (window as { __cam?: boolean }).__cam) { want.set(p.x + 2.1, 1.5, p.z - 3); look.set(p.x, 1.1, p.z); v.c.fov = 42; v.pos.copy(want); v.look.copy(look); }
      const smooth = mode === 'demo' ? 1.5 : m.phase === 'match-over' ? 2.5 : 5;
      if (!v.ready) { v.pos.copy(want); v.look.copy(look); v.ready = true; }
      v.pos.lerp(want, k(smooth)); v.look.lerp(look, k(smooth));
      v.c.position.copy(v.pos);
      if (session.shake > 0.02 && !reducedMotion && mode !== 'demo') { v.c.position.x += (Math.random() - 0.5) * 0.09 * session.shake; v.c.position.y += (Math.random() - 0.5) * 0.09 * session.shake; }
      v.c.lookAt(v.look); v.c.aspect = aspect; v.c.updateProjectionMatrix();
      const x = two && cols ? i * w : 0, y = two && !cols ? (1 - i) * h : 0;
      gl.setViewport(x, y, w, h); if (two) gl.setScissor(x, y, w, h);
      gl.render(scene, v.c); // the first render consumes shadowMap.needsUpdate; the second view reuses the map
    }
    session.fx.length = 0;
    perf.calls = gl.info.render.calls; perf.triangles = gl.info.render.triangles; perf.cpuMs += (performance.now() - cpu0 - perf.cpuMs) * 0.1;
  }, 1);
  return null;
}

/** Measures real frame rate and, in automatic mode, trades decoration for smoothness. */
function Governor({ tier, setTier }: { tier: Tier; setTier: (t: Tier) => void }) {
  const s = useRef({ t: 0, n: 0, slow: 0 });
  useFrame((_, dt) => {
    const q = s.current; q.t += dt; q.n++;
    if (q.t < 1) return;
    perf.fps = q.n / q.t; perf.frameMs = (q.t / q.n) * 1000; perf.tier = tier; q.t = q.n = 0;
    if (document.hidden) return;
    q.slow = perf.fps < 48 ? q.slow + 1 : 0;
    if (q.slow < 2) return;
    // Far below target there is no point in stepping down gradually.
    if (usePrefs.getState().quality === 'auto' && tier !== 'low') { q.slow = -1; setTier(tier === 'high' && perf.fps > 30 ? 'medium' : 'low'); }
    else if (q.slow >= 4 && perf.fps < 30 && !useApp.getState().slow) useApp.getState().set({ slow: 'slow' });
  });
  return null;
}

/** True when the browser draws on the processor because graphics acceleration is off. */
function isSoftware(r: THREE.WebGLRenderer) {
  const g = r.getContext(), x = g.getExtension('WEBGL_debug_renderer_info');
  return /swiftshader|llvmpipe|software|basic render/i.test(String(g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER)));
}

export function Stage() {
  const quality = usePrefs((s) => s.quality), chars = usePrefs((s) => s.chars), outfits = usePrefs((s) => s.outfits), court = usePrefs((s) => s.court);
  useApp((s) => s.matchId);
  const [auto, setAuto] = useState<Tier>('high');
  const tier = quality === 'auto' ? auto : quality;
  const T = TIERS[tier];
  const live = session.config.mode !== 'demo';
  const surface: SurfaceId = live ? session.config.surface : court;
  return (
    <Canvas
      className="stage" shadows="percentage" dpr={Math.min(devicePixelRatio, T.dpr)}
      gl={{ antialias: tier !== 'low', powerPreference: 'high-performance', alpha: false, stencil: false }}
      onCreated={({ gl }) => { gl.toneMapping = THREE.ACESFilmicToneMapping; if (isSoftware(gl)) { setAuto('low'); useApp.getState().set({ slow: 'software' }); } }}
      aria-hidden
    >
      <Exposure value={THEMES[surface].exposure} />
      <GameLoop />
      <Governor tier={tier} setTier={setAuto} />
      <World surface={surface} density={T.density} shadowSize={T.shadow} />
      <Characters chars={live ? session.config.chars : chars} outfits={live ? session.config.outfits : outfits} machine={session.config.mode === 'training'} />
      <BallAndEffects surface={surface} />
      <Views />
    </Canvas>
  );
}
function Exposure({ value }: { value: number }) {
  const gl = useThree((s) => s.gl);
  useEffect(() => { gl.toneMappingExposure = value * 1.12; }, [gl, value]);
  return null;
}
