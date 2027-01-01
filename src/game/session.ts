import { Feedback, Swing, type PoseMsg } from '../../shared/protocol.ts';
import type { RoomState } from '../../shared/room.ts';
import { sound } from '../audio/sound.ts';
import { characterById } from '../engine/characters.ts';
import type { SurfaceId } from '../engine/constants.ts';
import { DIFFICULTY, Match, type GameEvent, type PlayerConfig } from '../engine/match.ts';
import { FORMATS } from '../engine/score.ts';
import { HostLink } from '../net/host-link.ts';
import { LagHold, SeenClock } from './latency.ts';
import { EMPTY_HUD, tr, useApp, usePrefs, type Callout, type PlayerStats } from './store.ts';

export type Mode = 'demo' | 'cpu' | 'versus' | 'training';
export type Source = 'phone' | 'keyboard' | 'cpu';
export interface SessionConfig { mode: Mode; sources: [Source, Source]; surface: SurfaceId; chars: [string, string]; outfits: [number, number] }

const blank = (): PlayerStats => ({ hits: 0, perfect: 0, topSpeed: 0, aces: 0, winners: 0, points: 0, longest: 0 });
const WORDS = { en: ['love', 'fifteen', 'thirty', 'forty'], es: ['nada', 'quince', 'treinta', 'cuarenta'] };

/** Input latency probe: receipt of a swing to the simulation tick that consumed it, and to the frame that showed it. */
export interface SwingTrace { slot: number; via: string; ageMs: number; rtt: number | null; toSimMs: number; toFrameMs: number | null; type: number; power: number }

/**
 * Glue between inputs (phones, keyboard, CPU), the simulation and everything that reacts to it.
 * The renderer reads `match` directly every frame; React only hears about coarse changes through the store.
 */
class Session {
  match!: Match;
  config!: SessionConfig;
  link: HostLink | null = null;
  room: RoomState | null = null;
  onRoom = new Set<(r: RoomState | null) => void>();
  /** One-frame queue for the renderer's effects. */
  fx: GameEvent[] = [];
  excitement = 0;
  shake = 0;
  traces: SwingTrace[] = [];
  private pendingTrace: { tr: SwingTrace; at: number } | null = null;
  private stats: PlayerStats[] = [blank(), blank()];
  private hold = new LagHold();
  private seen = new SeenClock();
  private keys = new Set<string>();
  private calloutId = 0;
  private resumeTimer: ReturnType<typeof setInterval> | undefined;
  private slow = 1;
  private finishTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    addEventListener('keydown', (e) => this.key(e, true));
    addEventListener('keyup', (e) => this.key(e, false));
    addEventListener('blur', () => this.keys.clear());
    this.demo();
  }

  // ------------------------------------------------------------ lifecycle
  demo() {
    const p = usePrefs.getState();
    this.start({ mode: 'demo', sources: ['cpu', 'cpu'], surface: p.court, chars: p.chars, outfits: p.outfits });
  }

  start(config: SessionConfig) {
    clearTimeout(this.finishTimer); clearInterval(this.resumeTimer);
    const p = usePrefs.getState();
    this.config = config;
    const name = (i: 0 | 1) => {
      const seat = config.sources[i] === 'phone' ? this.room?.players.find((x) => x.slot === i)?.name : '';
      return seat || characterById(config.chars[i]).name;
    };
    const same = name(0) === name(1);
    const players = ([0, 1] as const).map((i): PlayerConfig => ({
      name: same ? `${name(i)} ${config.sources[i] === 'cpu' && config.mode !== 'demo' ? 'CPU' : i + 1}` : name(i), team: i, stats: characterById(config.chars[i]).stats,
      hand: config.sources[i] === 'phone' ? (this.room?.players.find((x) => x.slot === i)?.hand ?? 'right') : 'right',
      cpu: config.sources[i] === 'cpu' ? DIFFICULTY[config.mode === 'demo' ? 'hard' : p.level] : null,
    }));
    this.match = new Match({
      players, format: config.mode === 'demo' ? FORMATS.full : FORMATS[p.format], surface: config.surface,
      seed: (Math.random() * 2 ** 32) >>> 0, training: config.mode === 'training', firstServer: config.mode === 'demo' || Math.random() < 0.5 ? 0 : 1,
    });
    this.stats = [blank(), blank()];
    this.seen.clear(); this.hold = new LagHold();
    this.fx.length = 0; this.traces.length = 0; this.slow = 1;
    useApp.getState().set({ paused: null, countdown: 0, callouts: [], result: null, hud: EMPTY_HUD, matchId: useApp.getState().matchId + 1 });
    sound.crowd(config.mode !== 'demo');
    sound.playMusic(config.mode === 'demo');
    if (config.mode !== 'demo') {
      useApp.getState().go('match');
      if (config.sources.includes('phone')) this.link?.phase('playing');
      this.callout(config.mode === 'training' ? tr('Training', 'Entrenamiento') : `${players[0]!.name} vs ${players[1]!.name}`, config.mode === 'training' ? tr('Aim for the marked zone', 'Apunta a la zona marcada') : undefined);
    }
    this.syncHud(); this.syncPhones();
  }
  restart() { this.start(this.config); }
  /** Leaves the match; the room and its phones stay connected. */
  exit() {
    if (this.config.sources.includes('phone')) this.link?.phase('lobby');
    this.demo();
    this.syncPhones();
  }

  pause(reason: 'user' | 'phone') {
    if (this.config.mode === 'demo' || useApp.getState().screen !== 'match') return;
    clearInterval(this.resumeTimer);
    useApp.getState().set({ paused: reason, countdown: 0 });
    this.syncPhones();
  }
  resume() {
    if (!useApp.getState().paused) return;
    clearInterval(this.resumeTimer);
    let n = 3;
    useApp.getState().set({ paused: null, countdown: n }); sound.tick();
    this.resumeTimer = setInterval(() => {
      n--; useApp.getState().set({ countdown: n }); sound.tick(n === 0);
      if (n <= 0) { clearInterval(this.resumeTimer); this.syncPhones(); }
    }, 800);
    this.syncPhones();
  }
  get running() { const a = useApp.getState(); return !a.paused && a.countdown === 0; }

  // ------------------------------------------------------------ per frame
  frame(dt: number) {
    if (this.running) {
      const target = this.match.phase === 'match-over' && this.config.mode !== 'demo' && this.match.time - this.match.phaseAt < 1.1 ? 0.35 : 1;
      this.slow += (target - this.slow) * Math.min(1, dt * 8);
      const delays = this.config.sources.map((s, i) => (s === 'phone' ? (this.link?.seats.get(i)?.stats.best ?? 0) / 2000 : 0));
      this.match.update(dt * this.slow * this.hold.scale(this.match, delays, dt));
      this.seen.mark(performance.now(), this.match.time);
    }
    for (const e of this.match.drain()) this.handle(e);
    this.excitement *= Math.exp(-dt * 0.55);
    this.shake *= Math.exp(-dt * 9);
    if (this.pendingTrace) { this.pendingTrace.tr.toFrameMs = performance.now() - this.pendingTrace.at; this.pendingTrace = null; }
  }

  pose(slot: number): PoseMsg | null { return this.config.sources[slot] === 'phone' ? (this.link?.seats.get(slot)?.pose ?? null) : null; }

  private handle(e: GameEvent) {
    this.fx.push(e);
    const live = this.config.mode !== 'demo';
    const pan = 'x' in e ? e.x / 8 : 0;
    const human = (i: number) => this.config.sources[i] !== 'cpu';
    switch (e.type) {
      case 'hit': {
        const s = this.stats[e.player]!;
        s.hits++; if (e.quality === 'perfect') s.perfect++;
        s.topSpeed = Math.max(s.topSpeed, e.speed * 3.6);
        s.longest = Math.max(s.longest, this.match.rally);
        if (e.speed > 27) this.shake = Math.min(1, (e.speed - 22) / 16);
        if (!live) break;
        sound.hit(e.speed, e.quality === 'perfect' && human(e.player), pan);
        sound.tension(Math.min(1, this.match.rally / 14));
        if (human(e.player)) {
          const q = { perfect: [tr('Perfect', 'Perfecto'), Feedback.PERFECT], good: [tr('Good', 'Bien'), Feedback.GOOD], early: [tr('Early', 'Pronto'), Feedback.EARLY], late: [tr('Late', 'Tarde'), Feedback.LATE] } as const;
          this.callout(q[e.quality][0], `${Math.round(e.speed * 3.6)} km/h`, e.player);
          this.feedback(e.player, q[e.quality][1]);
        }
        this.syncHud();
        break;
      }
      case 'swing': if (live) sound.whoosh(0); break;
      case 'whiff':
        if (live && human(e.player)) {
          this.callout(e.reason === 'early' ? tr('Too early', 'Muy pronto') : e.reason === 'late' ? tr('Too late', 'Muy tarde') : tr('Out of reach', 'Fuera de alcance'), undefined, e.player);
          this.feedback(e.player, Feedback.MISS);
        }
        break;
      case 'bounce': if (live) sound.bounce(e.speed, pan); break;
      case 'net': if (live) { sound.net(); if (e.cord) sound.gasp(); } break;
      case 'let': if (live) { this.callout(tr('Let', 'Red, se repite')); sound.say(tr('Let', 'Red')); } break;
      case 'fault':
        if (live) { this.callout(e.second ? tr('Double fault', 'Doble falta') : tr('Fault', 'Falta'), e.second ? undefined : tr('Second serve', 'Segundo saque')); sound.say(e.second ? tr('Double fault', 'Doble falta') : tr('Fault', 'Falta')); }
        break;
      case 'serve-ready': if (live) sound.tension(0); this.syncHud(); this.syncPhones(); break;
      case 'toss': this.syncPhones(); break;
      case 'target':
        sound.target(e.points);
        this.callout(`+${e.points}`, e.points >= 50 ? tr('Bullseye', 'En el centro') : undefined, 0);
        this.syncHud();
        break;
      case 'point': this.point(e); break;
      case 'match': this.finish(e.team); break;
    }
    if (this.config.mode === 'training' && e.type === 'bounce') this.syncHud();
  }

  private point(e: Extract<GameEvent, { type: 'point' }>) {
    const s = this.stats[e.team]!;
    s.points++;
    if (e.reason === 'ace') { s.aces++; s.winners++; } else if (e.reason === 'winner') s.winners++;
    this.excitement = Math.min(1, 0.45 + e.rally / 16 + (e.score === 'point' ? 0 : 0.35));
    if (this.config.mode === 'demo') return;
    sound.cheer(this.excitement);
    const winner = this.match.players[e.team]!.name;
    const text = { ace: tr('Ace', 'Saque directo'), winner: tr('Winner', 'Punto ganador'), out: tr('Out', 'Fuera'), net: tr('Net', 'Red'), 'double-fault': tr('Double fault', 'Doble falta'), 'double-bounce': tr('Two bounces', 'Doble bote') }[e.reason];
    const sub = e.score === 'game' ? tr(`Game, ${winner}`, `Juego para ${winner}`) : e.score === 'set' ? tr(`Set, ${winner}`, `Set para ${winner}`) : e.score === 'match' ? tr(`Match, ${winner}`, `Partido para ${winner}`) : tr(`Point, ${winner}`, `Punto para ${winner}`);
    this.callout(text, sub);
    const cpu = this.config.sources.indexOf('cpu');
    sound.score(cpu === -1 || cpu !== e.team);
    for (const i of [0, 1] as const) this.feedback(i, i === e.team ? Feedback.POINT_WON : Feedback.POINT_LOST);
    sound.say(e.score === 'point' ? this.spokenScore() : sub);
    this.syncHud(); this.syncPhones();
  }

  private spokenScore() {
    const s = this.match.score, w = WORDS[usePrefs.getState().lang];
    const a = s.server, b = (1 - a) as 0 | 1;
    if (s.tiebreak) return `${s.points[a]}, ${s.points[b]}`;
    if (s.isDeuce) return tr('Deuce', 'Iguales');
    if (s.points[a] >= 3 && s.points[b] >= 3) return `${tr('Advantage', 'Ventaja')} ${this.match.players[s.points[a] > s.points[b] ? a : b]!.name}`;
    if (s.points[a] === s.points[b]) return `${w[s.points[a]]} ${tr('all', 'iguales')}`;
    return `${w[s.points[a]]}, ${w[s.points[b]]}`;
  }

  private finish(team: 0 | 1) {
    if (this.config.mode === 'demo') { this.finishTimer = setTimeout(() => this.demo(), 4000); return; }
    const cpu = this.config.sources.indexOf('cpu');
    const youWon = cpu === -1 ? null : cpu !== team;
    sound.fanfare(youWon !== false); sound.cheer(1);
    this.syncPhones();
    this.finishTimer = setTimeout(() => {
      useApp.getState().set({ result: { winner: team, names: [this.match.players[0]!.name, this.match.players[1]!.name], history: this.match.score.history, stats: this.stats, youWon } });
      useApp.getState().go('results');
    }, 3800);
  }

  private callout(text: string, sub?: string, player?: number) {
    const c: Callout = { id: ++this.calloutId, text, sub, tone: player === undefined ? 'big' : 'note', player };
    const app = useApp.getState();
    app.set({ callouts: [...app.callouts.filter((x) => x.player !== player), c] });
    setTimeout(() => { const a = useApp.getState(); a.set({ callouts: a.callouts.filter((x) => x.id !== c.id) }); }, player === undefined ? 1900 : 900);
  }

  private syncHud() {
    if (this.config.mode === 'demo') return;
    const m = this.match, s = m.score;
    const serving = !m.training && (m.phase === 'serve' || m.phase === 'toss') ? m.server.index : null;
    let note = '';
    if (!m.training && s.winner === null) {
      for (const t of [0, 1] as const) {
        const p = s.pressure(t);
        if (p === 'match') note = tr('Match point', 'Punto de partido');
        else if (p === 'set' && !note) note = tr('Set point', 'Punto de set');
        else if (p === 'game' && !note && t !== s.server) note = tr('Break point', 'Punto de quiebre');
      }
      if (!note && s.tiebreak) note = tr('Tiebreak', 'Desempate');
      else if (!note && s.isDeuce) note = tr('Deuce', 'Iguales');
    }
    useApp.getState().set({
      hud: {
        names: [m.players[0]!.name, m.players[1]!.name], points: [localLabel(s.label(0)), localLabel(s.label(1))], games: [...s.games], sets: [...s.sets], history: [...s.history],
        server: s.server, tiebreak: s.tiebreak, note, rally: m.rally, serving, secondServe: m.secondServe, training: m.training ? { ...m.training } : null,
      },
    });
  }

  // ------------------------------------------------------------ phones
  async openRoom(): Promise<HostLink> {
    if (this.link) return this.link;
    const link = await HostLink.create(2);
    this.link = link;
    let before = new Map<number, boolean>();
    link.onRoom = (r) => {
      this.room = r;
      const now = new Map(r.players.map((p) => [p.slot, p.connected]));
      for (const [slot, on] of now) if (on && !before.get(slot)) { sound.joined(); link.forgetGame(slot); }
      before = now;
      for (const f of this.onRoom) f(r);
      this.watchPhones();
      this.syncPhones();
    };
    link.onSwing = (slot, a) => {
      if (this.config.sources[slot] !== 'phone' || !this.running) return;
      const t = performance.now();
      this.match.swing(slot, { type: a.msg.type, power: a.msg.power, direction: a.msg.direction, age: this.seen.age(t, a.ageMs) });
      const trace: SwingTrace = { slot, via: a.via, ageMs: a.msg.ageMs, rtt: link.seats.get(slot)?.stats.rtt ?? null, toSimMs: t - a.at, toFrameMs: null, type: a.msg.type, power: a.msg.power };
      this.traces.push(trace); if (this.traces.length > 40) this.traces.shift();
      this.pendingTrace = { tr: trace, at: a.at };
    };
    link.onFatal = () => { this.link = null; this.room = null; for (const f of this.onRoom) f(null); this.watchPhones(); };
    return link;
  }
  closeRoom() { this.link?.close(); this.link = null; this.room = null; for (const f of this.onRoom) f(null); }

  /** A phone that drops mid-match pauses it; play resumes by itself when the phone is back. */
  private watchPhones() {
    if (this.config.mode === 'demo' || useApp.getState().screen !== 'match') return;
    const missing = this.config.sources.some((s, i) => s === 'phone' && !this.room?.players.find((p) => p.slot === i)?.connected);
    const paused = useApp.getState().paused;
    if (missing && paused !== 'phone') this.pause('phone');
    else if (!missing && paused === 'phone') this.resume();
  }
  private feedback(i: number, code: (typeof Feedback)[keyof typeof Feedback]) { if (this.config.sources[i] === 'phone') this.link?.feedback(i, code); }

  syncPhones() {
    if (!this.link) return;
    const m = this.match, playing = this.config.mode !== 'demo';
    for (const p of this.room?.players ?? []) {
      if (!playing || this.config.sources[p.slot] !== 'phone') { this.link.game(p.slot, { screen: 'lobby', serve: false, score: '' }); continue; }
      const me = p.slot as 0 | 1, s = m.score;
      this.link.game(me, {
        screen: s.winner !== null ? 'over' : this.running ? 'play' : 'paused',
        serve: !m.training && m.server.index === me && (m.phase === 'serve' || m.phase === 'toss'),
        score: m.training ? '' : `${localLabel(s.label(me))} - ${localLabel(s.label((1 - me) as 0 | 1))}`,
        ...(s.winner !== null ? { won: s.winner === me } : {}),
      });
    }
  }

  // ------------------------------------------------------------ keyboard
  private key(e: KeyboardEvent, down: boolean) {
    if (this.config.mode === 'demo' || useApp.getState().screen !== 'match') return;
    if (e.target instanceof HTMLInputElement) return;
    if (down && !e.repeat && (e.code === 'Escape' || e.code === 'KeyP')) { if (useApp.getState().paused) this.resume(); else this.pause('user'); return; }
    const k = e.code;
    if (down) this.keys.add(k); else this.keys.delete(k);
    const both = this.config.sources[0] === 'keyboard' && this.config.sources[1] === 'keyboard';
    this.config.sources.forEach((src, i) => {
      if (src !== 'keyboard') return;
      const maps = both ? [i === 0 ? P1 : P2] : [P1, P2];
      for (const m of maps) {
        const ax = (a: string, b: string) => (this.keys.has(b) ? 1 : 0) - (this.keys.has(a) ? 1 : 0);
        const x = ax(m.left, m.right), z = ax(m.up, m.down);
        const pl = this.match.players[i]!;
        if ([m.left, m.right, m.up, m.down].includes(k)) {
          e.preventDefault();
          if (this.match.phase === 'rally') pl.manual = x || z || pl.manual ? { x, z } : null;
        }
        if (this.match.phase !== 'rally') pl.manual = null;
        const type = m.swings[k];
        if (type && down && !e.repeat && this.running) {
          e.preventDefault();
          const serve = this.match.phase === 'serve' && this.match.server === pl;
          this.match.swing(i, { type: serve ? Swing.TOSS : type, power: this.keys.has(m.power) ? 0.95 : 0.6, direction: x * 0.8, aimed: x !== 0, age: 0 });
        }
      }
    });
  }
}
interface KeyMap { left: string; right: string; up: string; down: string; power: string; swings: Record<string, 1 | 2 | 3 | 4> }
const P1: KeyMap = { left: 'KeyA', right: 'KeyD', up: 'KeyW', down: 'KeyS', power: 'ShiftLeft', swings: { Space: 1, KeyF: 1, KeyG: 2, KeyR: 4, KeyT: 3 } };
const P2: KeyMap = { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown', power: 'ShiftRight', swings: { Enter: 1, KeyK: 1, KeyL: 2, KeyI: 4, KeyO: 3 } };

function localLabel(l: string) { return l === 'AD' ? tr('AD', 'V') : l; }

export const session = new Session();
if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) Object.assign(window, { ace: session, aceStore: useApp });
