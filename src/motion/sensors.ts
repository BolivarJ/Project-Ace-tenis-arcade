import type { RawSample } from './types.ts';

export type SensorState = 'idle' | 'insecure' | 'unsupported' | 'denied' | 'no-data' | 'no-gyro' | 'active';
type Askable = { requestPermission?: () => Promise<'granted' | 'denied'> };
const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** Live DeviceMotion source. `start` must be called directly from a tap: iOS only shows its prompt then. */
export class PhoneSensors {
  state: SensorState = 'idle';
  /** measured Hz */ rate = 0;
  readonly invertedHint = isIOS();
  onSample: (s: RawSample) => void = () => {};
  onState: (s: SensorState) => void = () => {};
  private ob: number | null = null;
  private og: number | null = null;
  private count = 0;
  private since = 0;
  private last = 0;
  private timer: ReturnType<typeof setInterval> | undefined;

  private set(s: SensorState) { if (s !== this.state) { this.state = s; this.onState(s); } }

  async start(): Promise<SensorState> {
    this.stop();
    if (!isSecureContext) { this.set('insecure'); return this.state; }
    if (typeof DeviceMotionEvent === 'undefined') { this.set('unsupported'); return this.state; }
    try {
      // Both prompts must be requested inside the same tap, so neither is awaited first.
      const asks = [DeviceMotionEvent as unknown as Askable, (globalThis.DeviceOrientationEvent ?? {}) as Askable].map((e) => e.requestPermission?.() ?? Promise.resolve('granted' as const));
      const [motion] = await Promise.all([asks[0]!, asks[1]!.catch(() => 'denied' as const)]);
      if (motion !== 'granted') { this.set('denied'); return this.state; }
    } catch { this.set('denied'); return this.state; }
    addEventListener('devicemotion', this.motion);
    addEventListener('deviceorientation', this.orientation);
    // Desktop browsers and some privacy settings expose the API but never deliver a reading.
    const ok = await new Promise<boolean>((r) => {
      const t0 = performance.now();
      const i = setInterval(() => { if (this.count > 3 || performance.now() - t0 > 1600) { clearInterval(i); r(this.count > 3); } }, 50);
    });
    if (!ok) { this.stop(); this.set(this.sawWithoutGyro ? 'no-gyro' : 'no-data'); return this.state; }
    this.set('active');
    this.timer = setInterval(() => { if (!document.hidden && performance.now() - this.last > 2500) this.set('no-data'); }, 1000);
    return this.state;
  }
  stop() { removeEventListener('devicemotion', this.motion); removeEventListener('deviceorientation', this.orientation); clearInterval(this.timer); this.count = 0; }

  private sawWithoutGyro = false;
  private orientation = (e: DeviceOrientationEvent) => { this.ob = e.beta; this.og = e.gamma; };
  private motion = (e: DeviceMotionEvent) => {
    const r = e.rotationRate, a = e.accelerationIncludingGravity;
    if (!a || a.x === null) return;
    if (!r || r.alpha === null) { this.sawWithoutGyro = true; return; }
    const now = performance.now();
    // Hardware-stamped event time has less jitter than "now", when the browser provides a sane one.
    const t = Math.abs(now - e.timeStamp) < 500 ? e.timeStamp : now;
    this.count++;
    if (now - this.since > 1000) { this.rate = this.since ? (this.rateCount * 1000) / (now - this.since) : 0; this.since = now; this.rateCount = 0; }
    this.rateCount++;
    this.last = now;
    if (this.state === 'no-data') this.set('active');
    this.onSample({ t, alpha: r.alpha, beta: r.beta, gamma: r.gamma, ax: a.x, ay: a.y, az: a.z, ob: this.ob, og: this.og });
  };
  private rateCount = 0;
}
