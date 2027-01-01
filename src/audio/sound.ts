import { usePrefs, type Volumes } from '../game/store.ts';

type Bus = Exclude<keyof Volumes, 'master' | 'umpire'>;
/** Every sound is synthesised, so there are no audio assets to download or license. */
class Sound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private buses = {} as Record<Bus, GainNode>;
  private noise!: AudioBuffer;
  private crowdLevel: GainNode | null = null;
  private music: { timer: ReturnType<typeof setInterval>; gain: GainNode } | null = null;
  private wantMusic = false;
  private wantCrowd = false;
  private voices = 0;

  /** Must be called from a user gesture at least once. */
  unlock() {
    if (!this.ctx) {
      const ctx = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 5;
      this.out = ctx.createGain();
      this.out.connect(comp).connect(ctx.destination);
      for (const b of ['sfx', 'crowd', 'music', 'ui'] as Bus[]) { this.buses[b] = ctx.createGain(); this.buses[b].connect(this.out); }
      this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.applyVolumes();
      usePrefs.subscribe(() => this.applyVolumes());
      document.addEventListener('visibilitychange', () => { void (document.hidden ? ctx.suspend() : ctx.resume()); });
      if (this.wantCrowd) this.crowd(true);
      if (this.wantMusic) this.playMusic(true);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }
  private applyVolumes() {
    const { volumes: v, muted: m } = usePrefs.getState();
    const t = this.ctx!.currentTime;
    this.out.gain.setTargetAtTime(m.master ? 0 : v.master, t, 0.03);
    for (const b of Object.keys(this.buses) as Bus[]) this.buses[b].gain.setTargetAtTime(m[b] ? 0 : v[b] ** 1.5, t, 0.03);
  }

  private env(bus: Bus, peak: number, attack: number, decay: number, pan = 0, at = 0) {
    const c = this.ctx!, t = c.currentTime + at, g = c.createGain(), p = c.createStereoPanner();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    p.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(p).connect(this.buses[bus]);
    return { g, t, end: t + attack + decay + 0.02, p };
  }
  private burst(bus: Bus, peak: number, decay: number, type: BiquadFilterType, freq: number, q: number, o: { pan?: number; at?: number; to?: number; attack?: number } = {}) {
    if (!this.ctx || this.voices > 48) return;
    const c = this.ctx, e = this.env(bus, peak, o.attack ?? 0.002, decay, o.pan, o.at);
    const s = c.createBufferSource(), f = c.createBiquadFilter();
    s.buffer = this.noise; s.loop = true; f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(freq, e.t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, e.end);
    s.connect(f).connect(e.g); s.start(e.t, Math.random() * 1.5); s.stop(e.end);
    this.track(s, e.p);
  }
  private tone(bus: Bus, peak: number, decay: number, type: OscillatorType, freq: number, o: { pan?: number; at?: number; to?: number; attack?: number } = {}) {
    if (!this.ctx || this.voices > 48) return;
    const e = this.env(bus, peak, o.attack ?? 0.002, decay, o.pan, o.at), s = this.ctx.createOscillator();
    s.type = type; s.frequency.setValueAtTime(freq, e.t);
    if (o.to) s.frequency.exponentialRampToValueAtTime(o.to, e.end);
    s.connect(e.g); s.start(e.t); s.stop(e.end);
    this.track(s, e.p);
  }
  private track(s: AudioScheduledSourceNode, tail: AudioNode) { this.voices++; s.onended = () => { this.voices--; tail.disconnect(); }; }

  hit(speed: number, perfect: boolean, pan: number) {
    const k = Math.min(1, speed / 35);
    this.burst('sfx', 0.5 + k * 0.4, 0.06 + k * 0.04, 'bandpass', 1500 + k * 900, 1.1, { pan });
    this.tone('sfx', 0.5 + k * 0.5, 0.11, 'sine', 260 + k * 60, { to: 90, pan });
    this.tone('sfx', 0.12, 0.16, 'triangle', 820 + k * 200, { to: 640, pan });
    if (perfect) { this.tone('sfx', 0.16, 0.5, 'sine', 1760, { pan }); this.tone('sfx', 0.1, 0.6, 'sine', 2637, { pan, at: 0.04 }); }
  }
  whoosh(pan: number) { this.burst('sfx', 0.16, 0.16, 'bandpass', 500, 1.4, { to: 1900, pan, attack: 0.05 }); }
  bounce(speed: number, pan: number) { const k = Math.min(1, speed / 9); this.tone('sfx', 0.3 + k * 0.3, 0.09, 'sine', 210, { to: 80, pan }); this.burst('sfx', 0.14 + k * 0.12, 0.045, 'lowpass', 1500, 0.7, { pan }); }
  net() { this.burst('sfx', 0.45, 0.22, 'bandpass', 480, 0.9, { to: 180 }); for (let i = 0; i < 4; i++) this.burst('sfx', 0.1, 0.04, 'highpass', 3200, 1, { at: 0.03 + i * 0.035 }); }
  click() { this.tone('ui', 0.25, 0.06, 'triangle', 620, { to: 880 }); }
  back() { this.tone('ui', 0.22, 0.08, 'triangle', 700, { to: 420 }); }
  hover() { this.tone('ui', 0.06, 0.03, 'sine', 1100); }
  tick(final = false) { this.tone('ui', 0.4, final ? 0.35 : 0.09, 'square', final ? 1046 : 523); }
  joined() { [523, 784].forEach((f, i) => this.tone('ui', 0.3, 0.16, 'triangle', f, { at: i * 0.09 })); }
  score(good: boolean) { (good ? [659, 880, 1175] : [523, 440]).forEach((f, i) => this.tone('ui', 0.2, 0.18, 'triangle', f, { at: i * 0.07 })); }
  target(points: number) { (points > 25 ? [784, 1047, 1568] : points > 10 ? [784, 1047] : [784]).forEach((f, i) => this.tone('sfx', 0.22, 0.2, 'triangle', f, { at: i * 0.06 })); }
  fanfare(win: boolean) {
    const notes = win ? [523, 659, 784, 1047, 784, 1047, 1319] : [440, 392, 349, 294];
    notes.forEach((f, i) => { const at = i * (win ? 0.13 : 0.26); this.tone('music', 0.5, 0.35, 'sawtooth', f / 2, { at, attack: 0.01 }); this.tone('music', 0.4, 0.4, 'triangle', f, { at }); });
  }
  cheer(size: number) {
    const n = Math.round(14 + size * 50);
    this.burst('crowd', 0.35 + size * 0.6, 0.9 + size * 1.6, 'bandpass', 900, 0.6, { attack: 0.18, to: 1300 });
    this.burst('crowd', 0.2 + size * 0.35, 1.1 + size * 1.4, 'bandpass', 2100, 0.9, { attack: 0.25 });
    for (let i = 0; i < n; i++) this.burst('crowd', 0.05 + Math.random() * 0.14, 0.03, 'bandpass', 1100 + Math.random() * 1500, 2, { at: 0.05 + Math.random() * (0.8 + size * 1.8), pan: Math.random() * 2 - 1 });
  }
  gasp() { this.burst('crowd', 0.45, 0.7, 'bandpass', 620, 2.2, { attack: 0.12, to: 380 }); }

  crowd(on: boolean) {
    this.wantCrowd = on;
    if (!this.ctx) return;
    if (on && !this.crowdLevel) {
      const c = this.ctx, g = (this.crowdLevel = c.createGain());
      g.gain.value = 0.16;
      for (const [f, q, lfo] of [[420, 0.8, 0.13], [950, 1.1, 0.21]] as const) {
        const s = c.createBufferSource(), b = c.createBiquadFilter(), m = c.createGain(), o = c.createOscillator(), d = c.createGain();
        s.buffer = this.noise; s.loop = true; b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q;
        m.gain.value = 0.6; o.frequency.value = lfo; d.gain.value = 0.25; o.connect(d).connect(m.gain); o.start();
        s.connect(b).connect(m).connect(g); s.start(0, Math.random());
      }
      g.connect(this.buses.crowd);
    }
    this.crowdLevel?.gain.setTargetAtTime(on ? 0.16 : 0, this.ctx.currentTime, 0.4);
  }
  /** Crowd hushes during play and swells in long rallies. */
  tension(v: number) { if (this.ctx && this.crowdLevel && this.wantCrowd) this.crowdLevel.gain.setTargetAtTime(0.08 + v * 0.3, this.ctx.currentTime, 0.5); }

  playMusic(on: boolean) {
    this.wantMusic = on;
    const c = this.ctx;
    if (!c) return;
    if (!on) {
      if (this.music) { const m = this.music; this.music = null; m.gain.gain.setTargetAtTime(0, c.currentTime, 0.25); clearInterval(m.timer); setTimeout(() => m.gain.disconnect(), 1500); }
      return;
    }
    if (this.music) return;
    const gain = c.createGain(); gain.connect(this.buses.music);
    const step = 60 / 116 / 4;
    const chords = [[57, 60, 64, 67], [53, 57, 60, 64], [60, 64, 67, 71], [55, 59, 62, 69]];
    const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
    const voice = (type: OscillatorType, f: number, t: number, len: number, vol: number, cut: number) => {
      const o = c.createOscillator(), g = c.createGain(), b = c.createBiquadFilter();
      o.type = type; o.frequency.value = f; b.type = 'lowpass'; b.frequency.value = cut;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(b).connect(g).connect(gain); o.start(t); o.stop(t + len + 0.02);
    };
    const drum = (t: number, kind: 'kick' | 'hat' | 'clap') => {
      const g = c.createGain(); g.connect(gain);
      if (kind === 'kick') {
        const o = c.createOscillator(); o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(44, t + 0.12);
        g.gain.setValueAtTime(0.6, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2); o.connect(g); o.start(t); o.stop(t + 0.22); return;
      }
      const s = c.createBufferSource(), f = c.createBiquadFilter();
      s.buffer = this.noise; f.type = kind === 'hat' ? 'highpass' : 'bandpass'; f.frequency.value = kind === 'hat' ? 8000 : 1500;
      const len = kind === 'hat' ? 0.035 : 0.13;
      g.gain.setValueAtTime(kind === 'hat' ? 0.09 : 0.26, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
      s.connect(f).connect(g); s.start(t, Math.random()); s.stop(t + len + 0.01);
    };
    const bass = [0, -1, -1, 0, -1, -1, 0, -1, 0, -1, -1, 0, -1, 12, -1, 7];
    const arp = [0, -1, 2, -1, 1, -1, 3, 2, -1, 1, -1, 2, 0, -1, 3, -1];
    let n = 0, next = c.currentTime + 0.08;
    const timer = setInterval(() => {
      if (next < c.currentTime - 0.5) next = c.currentTime + 0.05;
      while (next < c.currentTime + 0.22) {
        const s = n % 16, bar = Math.floor(n / 16), ch = chords[bar % 4]!;
        if (s % 8 === 0 || (s === 10 && bar % 2)) drum(next, 'kick');
        if (s % 8 === 4) drum(next, 'clap');
        if (s % 2 === 0) drum(next, 'hat');
        if (bass[s]! >= 0) voice('sawtooth', hz(ch[0]! - 24 + bass[s]!), next, 0.2, 0.28, 520);
        if (bar % 8 >= 2 && arp[s]! >= 0) voice('triangle', hz(ch[arp[s]!]! + 12), next, 0.24, 0.16, 3200);
        if (s === 0 || s === 6) for (const m of ch) voice('sawtooth', hz(m), next, s ? 0.5 : 0.34, 0.05, 1500);
        n++; next += step;
      }
    }, 60);
    this.music = { timer, gain };
  }

  /** Umpire calls use the browser's own speech voice, when there is one. */
  say(text: string) {
    const { volumes, muted, lang } = usePrefs.getState();
    if (!('speechSynthesis' in window) || muted.umpire || muted.master || volumes.umpire * volumes.master < 0.02) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === 'es' ? 'es-ES' : 'en-GB'; const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith(lang)); if (voice) u.voice = voice;
    u.rate = 1.05; u.pitch = 0.9; u.volume = volumes.umpire * volumes.master;
    speechSynthesis.speak(u);
  }
}
export const sound = new Sound();
