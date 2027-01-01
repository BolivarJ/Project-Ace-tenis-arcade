import { Canvas, useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { Vector3 } from 'three';
import { characterById } from '../engine/characters.ts';
import { Match } from '../engine/match.ts';
import { FORMATS } from '../engine/score.ts';
import { Rig } from '../render/rig.ts';

const AHEAD = new Vector3(0, 1.3, -9);
function Model({ char, outfit }: { char: string; outfit: number }) {
  const rig = useMemo(() => new Rig(char, outfit), [char, outfit]);
  const match = useMemo(() => new Match({ players: ([0, 1] as const).map((team) => ({ name: '', team, hand: 'right', stats: characterById(char).stats, cpu: null })), format: FORMATS.quick, surface: 'hard' }), [char]);
  useEffect(() => () => rig.dispose(), [rig]);
  useFrame((_, dt) => { const p = match.players[0]!; p.x = p.z = 0; match.time += dt; rig.update(p, match, Math.min(dt, 0.05), AHEAD, null); });
  return <primitive object={rig.mesh} />;
}
export function Preview(p: { char: string; outfit: number }) {
  // Framed for the tallest character (Kofi and his hair), so everyone fits and heights stay comparable.
  return (
    <Canvas dpr={[1, 2]} camera={{ position: [-1.56, 1.66, -3.75], fov: 36 }} onCreated={({ camera }) => camera.lookAt(0, 0.95, 0)} aria-hidden>
      <hemisphereLight args={['#dfe8ff', '#5d7fb0', 1.7]} /><directionalLight position={[-3, 5, -4]} intensity={2.4} color="#fff0d8" /><directionalLight position={[4, 3, 3]} intensity={1.3} color="#8fd0ff" />
      <Model {...p} />
    </Canvas>
  );
}
