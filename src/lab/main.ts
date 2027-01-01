import '@fontsource-variable/saira/wdth.css';
import './lab.css';
import { SWING_NAMES } from '../../shared/protocol.ts';
import { DEFAULT_CONFIG, type DetectedSwing, type DetectorConfig } from '../motion/detector.ts';
import { MotionPipeline } from '../motion/pipeline.ts';
import { PhoneSensors } from '../motion/sensors.ts';
import { simulate, type GestureName } from '../motion/simulator.ts';
import type { RawSample, Recording } from '../motion/types.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const sensors = new PhoneSensors();
const config: DetectorConfig = { ...DEFAULT_CONFIG };
let pipe = make();
let points: { t: number; w: number; a: number }[] = [];
let hits: { t: number; name: string }[] = [];
let recording: RawSample[] | null = null;
let tapes: Recording[] = JSON.parse(localStorage.getItem('ace:tapes') ?? '[]') as Recording[];
let playing = 0;

function make() {
  const p = new MotionPipeline({}, 'right', sensors.invertedHint);
  p.detector.config = config;
  p.onCalibration = (v, r) => status(r ? (r.ok ? `Calibrated. Gyro noise ${r.noise.toFixed(3)} rad/s.` : 'Too much movement, still trying.') : `Calibrating ${Math.round(v * 100)}%. Hold still.`);
  p.onSwing = log;
  return p;
}
const status = (s: string) => { $('source').textContent = s; };
const hand = () => $<HTMLSelectElement>('hand').value as 'left' | 'right';

function feed(r: RawSample) {
  pipe.detector.hand = hand();
  pipe.detector.setMode($<HTMLSelectElement>('mode').value as 'rally' | 'serve');
  const d = pipe.push(r);
  if (!pipe.last) return;
  const s = pipe.detector.state;
  points.push({ t: r.t, w: s.omega, a: s.accel });
  while (points.length && points[0]!.t < r.t - 4000) points.shift();
  if (d) hits.push({ t: d.detectedAt, name: SWING_NAMES[d.type] });
}
function log(d: DetectedSwing) {
  const f = d.features, row = document.createElement('tr');
  for (const v of [SWING_NAMES[d.type], `${Math.round(d.power * 100)}%`, d.direction.toFixed(2), d.confidence.toFixed(2), f.peakOmega.toFixed(1), f.peakAccel.toFixed(1), Math.round((f.angle * 180) / Math.PI), Math.round(f.duration * 1000), f.lift.toFixed(2), f.prepared ? 'yes' : 'no', (d.detectedAt - d.peakAt).toFixed(1)]) {
    const c = document.createElement('td'); c.textContent = String(v); row.append(c);
  }
  const body = $('log').querySelector('tbody')!; body.prepend(row); while (body.children.length > 14) body.lastChild!.remove();
}

/** Recordings and synthetic gestures go through exactly the same pipeline as live data, in real time. */
function play(samples: RawSample[], name: string) {
  if (!samples.length) return;
  sensors.stop(); pipe = make(); points = []; hits = []; pipe.startCalibration(600);
  const id = ++playing, t0 = performance.now(), s0 = samples[0]!.t; let i = 0;
  const step = () => {
    if (id !== playing) return;
    while (i < samples.length && samples[i]!.t - s0 <= performance.now() - t0) feed(samples[i++]!);
    if (i < samples.length) requestAnimationFrame(step); else status(`Played ${name}: ${hits.length ? hits.map((h) => h.name).join(', ') : `no swing (last rejection: ${pipe.detector.state.lastReject ?? 'none'})`}.`);
  };
  step();
}

sensors.onSample = (r) => { recording?.push(r); feed(r); };
$('live').onclick = async () => {
  playing++; pipe = make(); points = []; hits = [];
  const s = await sensors.start();
  const why: Record<string, string> = { insecure: 'Sensors need https. Open this page from the deployed site.', denied: 'Permission denied. Close this tab, open it again and allow motion.', unsupported: 'This browser has no motion sensors.', 'no-data': 'No readings arrived. Computers have no motion sensors: open this page on a phone.', 'no-gyro': 'This device has no gyroscope.' };
  if (s === 'active') pipe.startCalibration(); else status(why[s] ?? s);
};
$('cal').onclick = () => pipe.startCalibration();
$('rec').onclick = () => {
  if (!recording) { recording = []; $('rec').textContent = 'Stop and save'; $('rec').classList.add('on'); return; }
  const samples = recording; recording = null; $('rec').textContent = 'Start recording'; $('rec').classList.remove('on');
  if (samples.length < 10) { status('Nothing was recorded. Turn on the sensors first.'); return; }
  tapes.push({ version: 1, label: $<HTMLInputElement>('label').value || `take-${tapes.length + 1}`, userAgent: navigator.userAgent, hand: hand(), createdAt: new Date().toISOString(), samples });
  saveTapes();
};
function saveTapes() { try { localStorage.setItem('ace:tapes', JSON.stringify(tapes)); } catch { status('Browser storage is full. Download and delete some recordings.'); } drawTapes(); }
function drawTapes() {
  $('tapes').replaceChildren(...tapes.map((tape, i) => {
    const li = document.createElement('li'), name = document.createElement('span'); name.textContent = `${tape.label} (${tape.samples.length} samples, ${tape.hand})`;
    const button = (text: string, f: () => void) => { const b = document.createElement('button'); b.textContent = text; b.onclick = f; return b; };
    li.append(name, button('Replay', () => { $<HTMLSelectElement>('hand').value = tape.hand; play(tape.samples, tape.label); }), button('Download', () => {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(tape)], { type: 'application/json' })); a.download = `${tape.label.replace(/[^\w-]+/g, '_')}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }), button('Delete', () => { tapes.splice(i, 1); saveTapes(); }));
    return li;
  }));
}
$('import').onclick = () => $('file').click();
$<HTMLInputElement>('file').onchange = async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return;
  try { const r = JSON.parse(await f.text()) as Recording; if (r.version !== 1 || !Array.isArray(r.samples)) throw new Error(); tapes.push(r); saveTapes(); } catch { status('That file is not a motion recording.'); }
};
for (const g of ['forehand', 'backhand', 'smash', 'lob', 'serve', 'fidget', 'shake', 'walk', 'slow-reposition', 'knock', 'roll'] as GestureName[]) {
  const b = document.createElement('button'); b.textContent = g;
  b.onclick = () => { if (g === 'serve') $<HTMLSelectElement>('mode').value = 'serve'; play(simulate(g, { rate: Number($<HTMLSelectElement>('rate').value), strength: Number($<HTMLInputElement>('strength').value), hand: hand(), seed: Math.floor(Math.random() * 1e6) }).samples, `synthetic ${g}`); };
  $('sims').append(b);
}
const RANGES: Record<keyof DetectorConfig, [number, number, number, string]> = {
  sensitivity: [0.5, 2, 0.05, 'Sensitivity'], onset: [1, 8, 0.1, 'Start, rad/s'], minPeak: [3, 15, 0.1, 'Minimum peak, rad/s'], maxPeak: [12, 35, 0.5, 'Full power, rad/s'], minAngle: [0.2, 1.5, 0.05, 'Minimum angle, rad'],
  minStraightness: [0.3, 0.95, 0.01, 'Straightness'], minDuration: [0.02, 0.2, 0.01, 'Shortest, s'], maxDuration: [0.4, 1.5, 0.05, 'Longest, s'], cooldown: [0.1, 0.8, 0.01, 'Cooldown, s'], backswingGuard: [1, 2, 0.05, 'Backswing guard'],
  liftRatio: [0.6, 0.98, 0.01, 'Lob axis'], dropRatio: [0.6, 0.98, 0.01, 'Smash axis'], minAccel: [0, 15, 0.5, 'Arm accel., m/s²'],
};
function sliders() {
  $('sliders').replaceChildren(...(Object.keys(RANGES) as (keyof DetectorConfig)[]).map((k) => {
    const [min, max, step, name] = RANGES[k], l = document.createElement('label'), i = document.createElement('input'), o = document.createElement('output');
    Object.assign(i, { type: 'range', min, max, step }); i.value = String(config[k]); o.textContent = String(config[k]);
    i.oninput = () => { config[k] = Number(i.value); o.textContent = i.value; };
    l.append(name, i, o); return l;
  }));
}
$('reset').onclick = () => { Object.assign(config, DEFAULT_CONFIG); sliders(); };
$('copy').onclick = async () => { await navigator.clipboard.writeText(JSON.stringify(config, null, 2)); status('Thresholds copied.'); };

const g = $<HTMLCanvasElement>('chart').getContext('2d')!;
function draw() {
  requestAnimationFrame(draw);
  const W = 900, H = 360, end = points.at(-1)?.t ?? 0, x = (t: number) => W - ((end - t) / 4000) * W;
  g.clearRect(0, 0, W, H); g.font = '18px "Saira Variable", sans-serif';
  g.strokeStyle = '#d5dcec'; g.fillStyle = '#4b5878'; g.lineWidth = 1;
  for (const v of [10, 20, 30]) { const y = H - (v / 36) * H; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); g.fillText(String(v), 6, y - 4); }
  g.setLineDash([8, 6]); g.strokeStyle = '#2f6fd0'; const y0 = H - (config.minPeak / config.sensitivity / 36) * H; g.beginPath(); g.moveTo(0, y0); g.lineTo(W, y0); g.stroke(); g.setLineDash([]);
  const line = (key: 'w' | 'a', c: string) => { g.strokeStyle = c; g.lineWidth = 3; g.beginPath(); points.forEach((p, i) => { const y = H - (Math.min(36, p[key]) / 36) * H; if (i) g.lineTo(x(p.t), y); else g.moveTo(x(p.t), y); }); g.stroke(); };
  line('a', '#c2410c'); line('w', '#2f6fd0');
  g.fillStyle = g.strokeStyle = '#14224a';
  for (const h of hits) { const px = x(h.t); if (px < 0) continue; g.beginPath(); g.moveTo(px, 26); g.lineTo(px, H); g.stroke(); g.fillText(h.name, Math.min(px + 6, W - 110), 22); }
  const s = pipe.detector.state, v3 = (v: readonly number[]) => v.map((n) => n.toFixed(2).padStart(6)).join('  '), deg = (r: number) => `${Math.round((r * 180) / Math.PI)}°`;
  const rows: [string, string][] = [
    ['Accelerometer x, y, z (m/s²)', pipe.last ? v3(pipe.last.accel) : '-'], ['Gyroscope x, y, z (rad/s)', v3(s.gyro)], ['Racket elevation, heading', `${deg(s.elevation)}, ${deg(s.heading)}`],
    ['Angular speed, arm acceleration', `${s.omega.toFixed(1)} rad/s, ${s.accel.toFixed(1)} m/s²`], ['State', `${pipe.calibrated ? 'calibrated' : 'not calibrated'}${s.tracking ? ', tracking a movement' : ''}`], ['Last rejection', s.lastReject ?? 'none'],
    ['Platform conventions', `acceleration ${pipe.normalizer.sign > 0 ? 'standard' : 'inverted'}, axes ${pipe.normalizer.mapping ? 'legacy' : 'standard'}`], ['Sensor rate', sensors.state === 'active' ? `${sensors.rate.toFixed(0)} Hz` : 'not live'],
  ];
  $('values').innerHTML = rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('');
}
sliders(); drawTapes(); draw();
