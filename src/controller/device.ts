/** Small wrappers over optional mobile APIs: each one is a no-op where the browser lacks it. */
let ctx: AudioContext | null = null;
export function unlockAudio() { try { ctx ??= new AudioContext({ latencyHint: 'interactive' }); void ctx.resume(); } catch { /* silent phone is fine */ } }
/** The racket itself makes the sound, like a speaker in the handle. */
export function thwack(perfect: boolean) {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime;
  for (const [f, v, d] of perfect ? [[310, 0.8, 0.12], [1760, 0.25, 0.4], [2637, 0.15, 0.5]] : [[260, 0.7, 0.1], [900, 0.2, 0.12]] as const) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(f!, t); if (f! < 400) o.frequency.exponentialRampToValueAtTime(95, t + d!);
    g.gain.setValueAtTime(v!, t); g.gain.exponentialRampToValueAtTime(0.001, t + d!);
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + d! + 0.02);
  }
}
export const buzz = (p: number | number[]) => { try { navigator.vibrate?.(p); } catch { /* unsupported */ } };

let lock: WakeLockSentinel | null = null;
export async function keepAwake() {
  const ask = async () => { try { if (document.visibilityState === 'visible') lock = await navigator.wakeLock?.request('screen') ?? null; } catch { lock = null; } };
  await ask();
  document.addEventListener('visibilitychange', () => { if (!lock || lock.released) void ask(); });
}
export async function goFullscreen() {
  try { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); } catch { /* iPhone Safari has no page fullscreen */ }
  // Landscape is only a recommendation: sensor axes are fixed to the phone, so portrait plays identically.
  try { await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'); } catch { /* not allowed here */ }
}
