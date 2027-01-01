import { Swing, type SwingType } from '../../shared/protocol.ts';
import type { Hand } from '../../shared/room.ts';
import { copyBall, inServiceBox, inSingles, makeBall, predict, solveShot, stepBall, type Ball, type PathPoint } from './ball.ts';
import type { Stats } from './characters.ts';
import { clamp, COURT, lerp, STEP, SURFACES, type SurfaceId } from './constants.ts';
import { TennisScore, type MatchFormat, type ScoreEvent, type Team } from './score.ts';

export type Quality = 'perfect' | 'good' | 'early' | 'late';
export type Stroke = 'forehand' | 'backhand' | 'overhead' | 'serve';
export type Phase = 'intro' | 'serve' | 'toss' | 'rally' | 'point-over' | 'match-over';
export type PointReason = 'winner' | 'ace' | 'out' | 'net' | 'double-fault' | 'double-bounce';

export interface SwingInput {
  type: SwingType; power: number; /** -1 player's left .. 1 player's right */ direction: number;
  /** How long ago the physical gesture peaked, including transport (s). */ age: number;
  /** `direction` is a deliberate choice (keys, CPU), so the gesture's own pull is not added. */ aimed?: boolean;
}
export interface ActiveSwing {
  /** Seconds the contact was delayed by transport: the ball is struck where it was that long ago. */ rewind: number;
  stroke: Stroke; type: SwingType; start: number; contact: number; end: number;
  power: number; direction: number; aimed: boolean; error: number; quality: Quality | null;
  /** null until contact; false = whiff */ hit: boolean | null;
  cx: number; cy: number; cz: number;
}
export interface Plan { t: number; x: number; y: number; z: number; standX: number; standZ: number; stroke: Stroke; /** A lob to be hit before it bounces. */ smash?: boolean; /** Running back for a lob that was let go. */ chase?: boolean }
export interface PlayerConfig { name: string; team: Team; hand: Hand; stats: Stats; cpu: null | Difficulty }
export interface Difficulty {
  /** s, standard deviation */ timing: number; /** chance of not swinging */ miss: number; power: number;
  /** How wide it dares to aim, and how consistently it picks the open side. */ aim: number; steady: number;
  /** s before it starts running */ react: number; /** running speed multiplier */ speed: number;
}
export const DIFFICULTY: Record<'easy' | 'medium' | 'hard', Difficulty> = {
  easy: { timing: 0.1, miss: 0.06, power: 0.45, aim: 0.6, steady: 0.15, react: 0.24, speed: 1 },
  medium: { timing: 0.065, miss: 0.03, power: 0.7, aim: 0.85, steady: 0.4, react: 0.14, speed: 1.09 },
  hard: { timing: 0.055, miss: 0.015, power: 0.85, aim: 0.95, steady: 0.45, react: 0.11, speed: 1.12 },
};

export interface Player extends PlayerConfig {
  index: number; side: 1 | -1; x: number; z: number; vx: number; vz: number;
  swing: ActiveSwing | null; plan: Plan | null; planAt: number; manual: { x: number; z: number } | null;
  mood: 'neutral' | 'joy' | 'sad'; moodAt: number;
}

export type GameEvent =
  | { type: 'hit'; player: number; quality: Quality; stroke: Stroke; swing: SwingType; speed: number; x: number; y: number; z: number }
  | { type: 'swing'; player: number; swing: SwingType }
  | { type: 'whiff'; player: number; reason: 'early' | 'late' | 'reach' }
  | { type: 'bounce'; x: number; z: number; speed: number; inside: boolean }
  | { type: 'net'; x: number; cord: boolean }
  | { type: 'toss'; player: number }
  /** A lob is dropping where this player can smash it. */ | { type: 'smash-chance'; player: number }
  | { type: 'fault'; second: boolean } | { type: 'let' }
  | { type: 'point'; team: Team; reason: PointReason; score: ScoreEvent; rally: number }
  | { type: 'target'; points: number; x: number; z: number }
  | { type: 'serve-ready'; player: number; second: boolean }
  | { type: 'match'; team: Team };

export interface MatchOptions {
  players: PlayerConfig[]; format: MatchFormat; surface: SurfaceId; seed?: number;
  /** Player 1 is replaced by a ball machine and nothing is scored. */ training?: boolean;
  firstServer?: Team;
}
export interface TrainingStats { hits: number; streak: number; best: number; points: number; perfect: number }

/** Shortest time from a swing arriving to contact: enough for the racket to be seen moving. */
const MIN_WINDUP = 0.025;
const MAX_WARP = 0.8;
const WARP_FADE = Math.exp(-1 / 120 / 0.03);
const HISTORY = 36; // 300 ms at 120 Hz
const TOSS_V = 5.5;
const TOSS_Y = 1.55;
const SERVE_Y = 2.55;
/** Seconds from toss until the ball falls through the ideal contact height. */
export const SERVE_IDEAL = TOSS_V / 9.81 + Math.sqrt((2 * (TOSS_Y + TOSS_V ** 2 / 19.62 - SERVE_Y)) / 9.81);
/** How far a forehand or backhand gesture carries the ball across the court by itself (1 = near the sideline). */
const ACROSS = 0.36;
/** Timing windows in seconds: |error| below these is perfect / good / still a hit. */
export const WINDOW = { perfect: 0.065, good: 0.15, early: 0.34, late: 0.27 } as const;
/** Sprint back to a lob let go in the air, so waiting for the bounce stays a fair choice. */
const CHASE = 1.8;
const HOME_Z = COURT.halfLength + 0.5;

export class Match {
  time = 0;
  phase: Phase = 'intro';
  phaseAt = 0;
  ball: Ball = makeBall();
  /** Previous tick, for render interpolation. */
  prevBall: Ball = makeBall();
  ballVisible = false;
  bounces = 0;
  lastHitter: number | null = null;
  secondServe = false;
  rally = 0;
  players: Player[];
  score: TennisScore;
  training: TrainingStats | null;
  /** Training only: bonus landing zone. */ target: { x: number; z: number; r: number } | null = null;
  lastPoint: { team: Team; reason: PointReason; score: ScoreEvent } | null = null;
  private events: GameEvent[] = [];
  private acc = 0;
  private history: Ball[] = Array.from({ length: HISTORY }, makeBall);
  private head = 0;
  /** Visual offset that fades after a rewound contact, so the ball glides to the racket instead of jumping. Never used by the rules. */
  readonly warp = { x: 0, y: 0, z: 0 };
  private serveShot = false;
  private tossWanted = -1e9;
  private touchedCord = false;
  private rng: number;
  private ai: { who: number; at: number; input: SwingInput }[] = [];
  private feedAt = 0;

  readonly opts: MatchOptions;

  constructor(opts: MatchOptions) {
    this.opts = opts;
    this.rng = (opts.seed ?? 1) >>> 0 || 1;
    this.score = new TennisScore(opts.format, opts.firstServer ?? 0);
    this.training = opts.training ? { hits: 0, streak: 0, best: 0, points: 0, perfect: 0 } : null;
    this.players = opts.players.map((p, index) => ({
      ...p, index, side: p.team === 0 ? 1 : -1, x: 0, z: (p.team === 0 ? 1 : -1) * HOME_Z, vx: 0, vz: 0,
      swing: null, plan: null, planAt: 0, manual: null, mood: 'neutral', moodAt: 0,
    }));
  }

  get server(): Player { return this.players.find((p) => p.team === this.score.server)!; }
  get alpha() { return this.acc / STEP; }
  drain(): GameEvent[] { const e = this.events; this.events = []; return e; }

  /** mulberry32: deterministic so tests and replays are reproducible. */
  private rand() {
    this.rng = (this.rng + 0x6d2b79f5) | 0;
    let t = Math.imul(this.rng ^ (this.rng >>> 15), 1 | this.rng);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  private gauss() { return (this.rand() + this.rand() + this.rand() + this.rand() - 2) * 1.73; }

  update(dt: number) {
    this.acc += Math.min(dt, 0.1);
    while (this.acc >= STEP) { this.acc -= STEP; this.step(); }
  }

  private setPhase(p: Phase) { this.phase = p; this.phaseAt = this.time; }

  step() {
    this.time += STEP;
    const since = this.time - this.phaseAt;
    copyBall(this.ball, this.prevBall);
    const w = this.warp; w.x *= WARP_FADE; w.y *= WARP_FADE; w.z *= WARP_FADE;
    switch (this.phase) {
      case 'intro':
        if (since > 2.4) this.beginServe();
        break;
      case 'serve':
        if (this.training) { if (this.time >= this.feedAt) this.feed(); }
        else { this.holdBall(); if (this.time - this.tossWanted < 2.5 && this.canToss(this.server)) this.toss(this.server); }
        break;
      case 'toss': case 'rally': case 'point-over': case 'match-over':
        this.stepFlight();
        break;
    }
    copyBall(this.ball, this.history[this.head]!);
    this.head = (this.head + 1) % HISTORY;
    for (let i = 0; i < this.ai.length; i++) {
      const a = this.ai[i]!;
      if (a.at > this.time) continue;
      this.ai.splice(i--, 1);
      this.swing(a.who, a.input);
    }
    for (const p of this.players) {
      // The smash was let go: fall back and play the lob after its bounce.
      if (this.phase === 'rally' && !p.cpu && !p.swing && p.plan?.smash && this.time > p.plan.t + WINDOW.late) this.replan(p.index, true, false);
      this.movePlayer(p); this.stepSwing(p);
    }
    if (this.phase === 'toss' && this.ball.y < 0.9 && this.ball.vy < 0) this.beginServe(this.secondServe); // missed toss: try again
    if (this.phase === 'point-over' && this.time - this.phaseAt > (this.training ? 0.9 : 2.6)) this.beginServe();
  }

  // ---------------------------------------------------------------- serving

  private beginServe(second = false) {
    this.setPhase('serve'); this.tossWanted = -1e9;
    this.secondServe = second;
    this.rally = 0; this.bounces = 0; this.lastHitter = null; this.serveShot = false; this.touchedCord = false;
    this.ai.length = 0;
    for (const p of this.players) {
      p.plan = null; p.mood = 'neutral';
      if (p.swing && p.swing.end < this.time) p.swing = null;
    }
    if (this.training) {
      this.feedAt = this.time + 0.9;
      this.ballVisible = false;
      this.target = { x: (this.rand() * 2 - 1) * 2.9, z: -(5 + this.rand() * 5), r: 1.5 };
      return;
    }
    const s = this.server;
    this.ballVisible = true;
    this.events.push({ type: 'serve-ready', player: s.index, second });
    if (s.cpu) {
      const d = s.cpu;
      const toss = this.time + 1.5 + this.rand() * 0.5;
      this.ai.push({ who: s.index, at: toss, input: { type: Swing.TOSS, power: 0.5, direction: 0, age: 0 } });
      this.ai.push({
        who: s.index, at: toss + SERVE_IDEAL + this.gauss() * d.timing * 0.8,
        input: { type: Swing.SERVE, power: clamp(d.power * (second ? 0.6 : 1) + this.gauss() * 0.12, 0.1, 1), direction: clamp(this.gauss() * d.aim, -1, 1), age: 0 },
      });
    }
  }

  private canToss(p: Player) { return this.time - this.phaseAt >= 0.5 && Math.hypot(p.vx, p.vz) <= 1.5; }

  private servePos(p: Player) {
    const d = this.score.deuceCourt ? 1 : -1;
    return { x: p.side * d * 1.1, z: p.side * (COURT.halfLength + 0.35) };
  }

  /** Ball rests in the server's free hand. */
  private holdBall() {
    const s = this.server, b = this.ball;
    const lefty = s.hand === 'left' ? -1 : 1;
    b.x = s.x - s.side * 0.28 * lefty; b.z = s.z - s.side * 0.38; b.y = 1.12;
    b.vx = b.vy = b.vz = b.spin = 0;
  }

  private toss(p: Player) {
    const b = this.ball;
    b.x = p.x + p.side * 0.12 * (p.hand === 'left' ? -1 : 1); b.z = p.z - p.side * 0.5; b.y = TOSS_Y;
    b.vx = b.vz = b.spin = 0; b.vy = TOSS_V;
    this.setPhase('toss');
    this.events.push({ type: 'toss', player: p.index });
  }

  private feed() {
    const b = this.ball;
    Object.assign(b, { x: (this.rand() * 2 - 1) * 1.5, y: 1.3, z: -COURT.halfLength + 0.5 });
    const level = Math.min(1, this.training!.streak / 12);
    const lob = this.rand() < 0.15;
    b.spin = 0.15;
    const v = solveShot(b, (this.rand() * 2 - 1) * lerp(1.6, 3.3, level), lerp(6.5, 9, this.rand()), lob ? 9 : lerp(13, 20, level), b.spin, lob ? 3.5 : 0.5);
    Object.assign(b, { vx: v.vx, vy: v.vy, vz: v.vz });
    this.ballVisible = true; this.lastHitter = 1; this.bounces = 0; this.serveShot = false; this.touchedCord = false;
    this.setPhase('rally');
    this.events.push({ type: 'toss', player: 1 });
    this.replan(0);
  }

  // ---------------------------------------------------------------- flight & rules

  private stepFlight() {
    if (!this.ballVisible) return;
    const e = stepBall(this.ball, STEP, SURFACES[this.opts.surface]);
    if (this.phase === 'toss' || !e) {
      if (this.phase === 'rally' && Math.abs(this.ball.z) > 23 && this.bounces === 1) this.endRally(this.players[this.lastHitter!]!.team, this.serveShot ? 'ace' : 'winner');
      return;
    }
    if (e !== 'bounce') {
      this.events.push({ type: 'net', x: this.ball.x, cord: e === 'netcord' });
      this.touchedCord ||= e === 'netcord';
      if (this.phase === 'rally') for (const p of this.players) if (p.index !== this.lastHitter) this.replan(p.index, true);
      return;
    }
    this.bounces++;
    const { x, z } = this.ball;
    if (this.phase !== 'rally') {
      if (this.bounces < 5) this.events.push({ type: 'bounce', x, z, speed: Math.abs(this.ball.vy), inside: true });
      return;
    }
    const hitter = this.players[this.lastHitter!]!;
    const other = (1 - hitter.team) as Team;
    if (this.bounces >= 2) {
      this.events.push({ type: 'bounce', x, z, speed: Math.abs(this.ball.vy), inside: true });
      this.endRally(hitter.team, this.serveShot ? 'ace' : this.rally <= 1 ? 'winner' : 'double-bounce');
      return;
    }
    const across = z * hitter.side < 0;
    const inside = this.serveShot ? inServiceBox(x, z, hitter.side, this.score.deuceCourt) : across && inSingles(x, z);
    this.events.push({ type: 'bounce', x, z, speed: Math.abs(this.ball.vy), inside });
    if (this.serveShot) {
      if (inside && this.touchedCord) { this.events.push({ type: 'let' }); this.beginServe(this.secondServe); return; }
      if (!inside) {
        this.events.push({ type: 'fault', second: this.secondServe });
        if (this.secondServe) this.endRally(other, 'double-fault');
        else this.beginServe(true);
        return;
      }
    } else if (!inside) {
      this.endRally(other, across ? 'out' : 'net');
      return;
    } else if (this.training && hitter.index === 0) {
      this.scoreTraining(x, z);
    }
  }

  private scoreTraining(x: number, z: number) {
    const t = this.training!, g = this.target;
    t.streak++; t.best = Math.max(t.best, t.streak);
    const d = g ? Math.hypot(x - g.x, z - g.z) : 9;
    const pts = d < g!.r * 0.45 ? 50 : d < g!.r ? 25 : 10;
    t.points += pts;
    this.events.push({ type: 'target', points: pts, x, z });
    this.setPhase('point-over');
  }

  private endRally(team: Team, reason: PointReason) {
    for (const p of this.players) p.plan = null;
    this.ai.length = 0;
    if (this.training) { if (team !== 0) this.training.streak = 0; this.setPhase('point-over'); return; }
    const score = this.score.award(team);
    this.lastPoint = { team, reason, score };
    for (const p of this.players) { p.mood = p.team === team ? 'joy' : 'sad'; p.moodAt = this.time; }
    this.events.push({ type: 'point', team, reason, score, rally: this.rally });
    if (score === 'match') { this.setPhase('match-over'); this.events.push({ type: 'match', team }); }
    else this.setPhase('point-over');
  }

  // ---------------------------------------------------------------- input

  /** The only way any stroke happens: phones, keyboard and CPU all go through here. */
  swing(index: number, input: SwingInput) {
    const p = this.players[index];
    if (!p || this.phase === 'match-over') return;
    const now = this.time;
    const at = now - clamp(input.age, 0, 0.16);
    // A phone that has not yet heard the serve is over.
    if (input.type === Swing.SERVE && this.phase === 'rally') input = { ...input, type: Swing.FOREHAND, aimed: true };
    const serving = !this.training && p === this.server && (this.phase === 'serve' || this.phase === 'toss');
    if (p.swing && now < p.swing.end && (p.swing.hit !== false || now < p.swing.contact + 0.12)) return;

    if (serving) {
      if (this.phase === 'serve') {
        // Raised before reaching the line: the toss follows as soon as the server is in place.
        if (!this.canToss(p)) { if (input.type === Swing.TOSS) this.tossWanted = now; return; }
        this.toss(p);
        // A full swing without a toss gesture still serves: automatic toss, capped at "good".
        if (input.type !== Swing.TOSS) this.startSwing(p, 'serve', input, now + SERVE_IDEAL, 0.1, 'good');
        return;
      }
      if (input.type === Swing.TOSS) return;
      const error = at - (this.phaseAt + SERVE_IDEAL);
      this.events.push({ type: 'swing', player: index, swing: Swing.SERVE });
      // Tossing and swinging in one motion is natural with a phone: the racket then waits for the ball to come down.
      this.startSwing(p, 'serve', input, Math.max(at + 0.05, error < -0.6 ? at - error : error < 0 ? at - error * 0.6 : 0), error, this.grade(error));
      return;
    }
    if (input.type === Swing.TOSS) return;
    this.events.push({ type: 'swing', player: index, swing: input.type });

    const incoming = this.phase === 'rally' && this.lastHitter !== null && this.players[this.lastHitter]!.team !== p.team;
    const ideal = incoming ? this.idealContact(p, at) : null;
    if (ideal === null) { this.startSwing(p, strokeOf(input.type), input, now + 0.08, 0, null); return; }
    const error = at - ideal.t;
    if (error < -WINDOW.early || error > WINDOW.late) {
      this.startSwing(p, strokeOf(input.type), input, now + 0.08, error, null);
      // A practice swing long before the ball arrives is not worth a "too early" callout.
      if (error > -1) this.events.push({ type: 'whiff', player: index, reason: error < 0 ? 'early' : 'late' });
      return;
    }
    const lateral = (ideal.x - p.x) * p.side * (p.hand === 'left' ? -1 : 1);
    const stroke: Stroke = ideal.y > 1.85 ? 'overhead' : lateral > 0.3 ? 'forehand' : lateral < -0.3 ? 'backhand' : input.type === Swing.BACKHAND ? 'backhand' : 'forehand';
    // Early swings meet the ball slightly in front; late ones connect immediately.
    const meant = Math.max(at + 0.045, error < 0 ? ideal.t - Math.min(0.1, -error * 0.5) : 0);
    this.startSwing(p, stroke, input, meant, error, this.grade(error));
  }

  private grade(e: number): Quality {
    const a = Math.abs(e);
    return a <= WINDOW.perfect ? 'perfect' : a <= WINDOW.good ? 'good' : e < 0 ? 'early' : 'late';
  }

  /** `meant` is when the player's own swing would meet the ball. If that is already past, contact is now and the ball is rewound. */
  private startSwing(p: Player, stroke: Stroke, i: SwingInput, meant: number, error: number, quality: Quality | null) {
    const contact = Math.max(this.time + MIN_WINDUP, meant);
    p.swing = {
      rewind: quality ? contact - meant : 0,
      stroke, type: i.type, start: this.time, contact, end: contact + (quality ? 0.42 : 0.3),
      power: clamp(i.power, 0, 1), direction: clamp(i.direction, -1, 1), aimed: !!i.aimed, error, quality, hit: null,
      cx: p.x + p.side * 0.7, cy: 1, cz: p.z - p.side * 0.5,
    };
  }

  /** When the ball is best met by this player: the movement plan, or the crossing of their hitting plane under manual control. */
  private idealContact(p: Player, at: number): { t: number; x: number; y: number } | null {
    if (p.plan && !p.manual) return p.plan;
    const plane = p.z - p.side * 0.5;
    for (const q of predict(this.ball, SURFACES[this.opts.surface], 2.5)) {
      if (this.bounces + q.bounces >= 2) break;
      if (this.serveShot && this.bounces + q.bounces === 0) continue;
      if ((q.z - plane) * p.side >= 0) return { t: this.time + q.t, x: q.x, y: q.y };
    }
    // Already past: look back through the recent flight so a late swing is judged fairly.
    for (let k = 1; k < HISTORY; k++) {
      const h = this.history[(this.head - k + HISTORY) % HISTORY]!;
      if ((h.z - plane) * p.side < 0) return { t: this.time - k * STEP, x: h.x, y: h.y };
    }
    void at;
    return null;
  }

  private stepSwing(p: Player) {
    const s = p.swing;
    if (!s) return;
    if (s.hit === null) {
      if (s.quality) { s.cx = this.ball.x; s.cy = this.ball.y; s.cz = this.ball.z; }
      // An early swing waits (briefly) for a fast ball to enter the strike zone.
      const front = (p.z - this.ball.z) * p.side;
      if (this.time >= s.contact && s.quality && s.stroke !== 'serve' && front > 1.5 && this.time < s.contact + 0.12) return;
      if (this.time >= s.contact) this.contact(p, s);
    } else if (this.time > s.end) p.swing = null;
  }

  private contact(p: Player, s: ActiveSwing) {
    s.hit = false;
    if (!s.quality) return;
    const b = this.ball;
    const serving = s.stroke === 'serve';
    if (serving ? this.phase !== 'toss' : this.phase !== 'rally' || this.lastHitter === null || this.players[this.lastHitter]!.team === p.team) return;
    if (!serving && this.serveShot && this.bounces === 0) return;
    const from = { x: b.x, y: b.y, z: b.z };
    if (s.rewind > STEP) this.rewind(s.rewind);
    const dx = Math.abs(b.x - p.x), dz = (b.z - p.z) * p.side;
    const reach = 1.55 * p.stats.reach;
    // The timing window already bounds lateness, so depth is lenient; what must be earned is getting to the ball sideways.
    if (dx > reach || dz > 3.2 || dz < -2 || b.y > 3.05 || (serving && b.y < 0.95)) {
      this.events.push({ type: 'whiff', player: p.index, reason: 'reach' });
      return;
    }
    // A late ball is struck level with the body, not from metres behind it.
    if (dz > 0.8) { b.z = p.z + p.side * 0.8; b.y = clamp(b.y, 0.35, 2.6); }
    // A late serve is weaker, never impossible: the ball is met at full stretch of a lower arm.
    if (serving || s.stroke === 'overhead') b.y = Math.max(b.y, 1.9);
    // A long glide back looks odd; past this distance the impact itself hides the difference.
    const w = this.warp, gap = Math.hypot(from.x - b.x, from.y - b.y, from.z - b.z), part = Math.min(1, MAX_WARP / (gap || 1));
    w.x = (from.x - b.x) * part; w.y = (from.y - b.y) * part; w.z = (from.z - b.z) * part;
    copyBall(b, this.prevBall);
    s.hit = true; s.cx = b.x; s.cy = b.y; s.cz = b.z;
    if (serving) this.launchServe(p, s); else this.launchShot(p, s, dx / reach);
  }

  private rewind(seconds: number) {
    const b = this.ball, k = Math.min(HISTORY - 1, Math.round(seconds / STEP) + 1);
    copyBall(this.history[(this.head - k + HISTORY) % HISTORY]!, b);
  }

  // ---------------------------------------------------------------- shots

  private launchServe(p: Player, s: ActiveSwing) {
    const deuce = this.score.deuceCourt;
    const sx = -p.side * (deuce ? 1 : -1);
    const q = s.quality!;
    const sloppy = q === 'perfect' ? 0 : q === 'good' ? 0.3 : 1;
    const safety = this.secondServe ? 0.5 : 1;
    const aim = clamp(0.5 + s.direction * p.side * sx * 0.5, 0, 1);
    const scatter = (0.18 + sloppy * 0.55) * safety / p.stats.control;
    const tx = sx * lerp(0.5, 3.5, aim) + this.gauss() * scatter;
    const tz = -p.side * (lerp(4.6, 5.7, s.power) + this.gauss() * scatter * 1.1 + sloppy * (s.power > 0.7 ? 0.45 : 0.1) * safety);
    const speed = lerp(15, 30, s.power) * p.stats.power * (q === 'perfect' ? 1.06 : 1 - sloppy * 0.15);
    this.serveShot = true;
    this.launch(p, s, tx, tz, speed, 0.16 + 0.1 * p.stats.spin, q === 'early' || q === 'late' ? 0.02 : 0.12);
    this.setPhase('rally');
  }

  private launchShot(p: Player, s: ActiveSwing, stretch: number) {
    const b = this.ball, q = s.quality!;
    const hand = p.hand === 'left' ? -1 : 1;
    const e = clamp(s.error / WINDOW.late, -1, 1);
    // Meeting a forehand early pulls it across the body; late pushes it down the line. Mirrored for backhands.
    const timing = e * hand * (s.stroke === 'backhand' ? -1 : 1);
    const across = s.aimed ? 0 : s.type === Swing.FOREHAND ? -hand : s.type === Swing.BACKHAND ? hand : 0;
    // A real smash goes away from the opponent unless the player aims it.
    const foe = this.players.find((o) => o.team !== p.team)!;
    const open = s.type === Swing.SMASH && s.stroke === 'overhead' && !s.aimed ? (foe.x * p.side > 0 ? -1 : 1) * 0.6 : 0;
    const aim = clamp(timing * (across ? 0.45 : 0.55) + s.direction * 0.75 + across * ACROSS + open, -1, 1);
    const off = q === 'perfect' ? 0 : q === 'good' ? 0.35 : 1;
    const expected = s.stroke === 'forehand' ? Swing.FOREHAND : Swing.BACKHAND;
    const mismatch = (s.type === Swing.FOREHAND || s.type === Swing.BACKHAND) && s.stroke !== 'overhead' && s.type !== expected;
    const scatter = (0.16 + off * 0.95 + stretch * 0.3) / p.stats.control;
    let speed: number, depth: number, spin: number, clearance: number;
    let power = s.power * (mismatch ? 0.85 : 1);
    if (s.type === Swing.LOB) {
      speed = lerp(8.5, 10.5, power); depth = lerp(8.6, 10.4, power); spin = 0.02; clearance = 3.4;
    } else if (b.y > 1.75) {
      // Overhead: smash gestures get the full reward, other swings just block it back.
      if (s.type !== Swing.SMASH) power *= 0.65;
      speed = lerp(20, 40, power); depth = lerp(6, 9.5, this.rand()); spin = 0.06; clearance = 0.12;
    } else {
      speed = lerp(14, 32, power); depth = lerp(7, 10.3, 0.35 + power * 0.65); spin = (0.16 + power * 0.14) * p.stats.spin;
      clearance = q === 'perfect' ? 0.2 : 0.35;
      // Smashing a low ball is a flat drive: the fastest groundstroke, skimming the net and aimed by timing alone.
      if (s.type === Swing.SMASH) { speed = lerp(24, 38, power); depth = lerp(8, 10.2, power); spin = 0.3 * p.stats.spin; clearance = 0.06; }
    }
    speed *= p.stats.power * (q === 'perfect' ? 1.12 : q === 'good' ? 1 : 0.84);
    depth += off * power * 1.5;
    // Badly timed contact can dump the ball into the net.
    const netted = off === 1 && this.rand() < 0.16 / p.stats.control;
    const tx = p.side * aim * 3.55 + this.gauss() * scatter * 0.8;
    const tz = -p.side * (depth + this.gauss() * scatter);
    this.serveShot = false;
    this.launch(p, s, tx, netted ? -p.side * 0.6 : tz, speed, spin, netted ? -5 : clearance);
  }

  private launch(p: Player, s: ActiveSwing, tx: number, tz: number, speed: number, spin: number, clearance: number) {
    const b = this.ball;
    const v = solveShot(b, tx, tz, speed, spin, clearance);
    b.vx = v.vx; b.vy = v.vy; b.vz = v.vz; b.spin = spin;
    this.bounces = 0; this.touchedCord = false; this.lastHitter = p.index; this.rally++;
    p.plan = null;
    if (this.training && p.index === 0) { this.training.hits++; if (s.quality === 'perfect') this.training.perfect++; }
    this.events.push({
      type: 'hit', player: p.index, quality: s.quality!, stroke: s.stroke, swing: s.type,
      speed: Math.hypot(v.vx, v.vy, v.vz), x: b.x, y: b.y, z: b.z,
    });
    for (const o of this.players) if (o.team !== p.team) this.replan(o.index);
  }

  // ---------------------------------------------------------------- positioning

  /** Picks where and when to meet the ball, and schedules the CPU's swing. */
  private replan(index: number, keepReaction = false, attack = true) {
    const p = this.players[index];
    if (!p || (this.training && index === 1)) return;
    const path = predict(this.ball, SURFACES[this.opts.surface], 4);
    const hand = p.hand === 'left' ? -1 : 1;
    const react = p.cpu ? p.cpu.react : 0.08;
    let best: Plan | null = null, bestCost = Infinity;
    const smashable = attack && !this.willBeOut(path);
    const consider = (q: PathPoint) => {
      const total = this.bounces + q.bounces;
      if (total >= 2 || q.z * p.side < 0.8 || q.y < 0.3 || q.y > 2.75) return;
      if (this.serveShot && total === 0) return;
      const overhead = q.y > 1.85;
      if (!attack && (total === 0 || q.t < 0.5)) return; // time to step back and swing again
      // Only a lob drops this steeply; taking it in the air beats waiting for the bounce.
      const lobbed = overhead && total === 0 && smashable && q.vy < -3;
      // Keep the ball on the forehand side unless that means running around it.
      const rel = (q.x - p.x) * p.side * hand;
      const fh = rel > -0.45;
      const offset = overhead ? 0.2 : 0.78;
      const standX = q.x - p.side * hand * (fh ? offset : -offset);
      const standZ = q.z + p.side * (lobbed ? 1 : 0.5);
      const need = Math.max(0, Math.hypot(standX - p.x, standZ - p.z) - 0.35) / (topSpeed(p) * (attack ? 1 : CHASE)) + 0.12 + (keepReaction ? 0 : react);
      const short = Math.max(0, need - q.t);
      const cost = short * 14 + Math.abs(q.y - (overhead ? 2.35 : 1.0)) * 0.8 + (overhead ? 0.25 : 0) + (total === 0 ? 0.7 : 0) - (lobbed ? 2 : 0) +
        Math.max(0, Math.abs(q.z) - 14.5) * 0.35 + Math.max(0, 8 - Math.abs(q.z)) * 0.06;
      if (cost < bestCost) {
        bestCost = cost;
        best = { t: this.time + q.t, x: q.x, y: q.y, z: q.z, standX, standZ, stroke: overhead ? 'overhead' : fh ? 'forehand' : 'backhand', smash: lobbed, chase: !attack };
      }
    };
    path.forEach(consider);
    p.plan = best; p.planAt = this.time + (keepReaction ? 0 : react);
    if (!p.cpu) { if ((best as Plan | null)?.smash) this.events.push({ type: 'smash-chance', player: index }); return; }
    this.ai = this.ai.filter((a) => a.who !== index);
    const plan = best as Plan | null;
    if (!plan || this.rand() < p.cpu.miss) return;
    if (this.willBeOut(path)) return;
    const d = p.cpu;
    const foe = this.players.find((o) => o.team !== p.team)!;
    const lob = Math.abs(foe.z) < 7 && this.rand() < 0.6 || this.rand() < 0.05;
    const away = foe.x * p.side > 0 ? -1 : 1;
    this.ai.push({
      who: index, at: plan.t + clamp(this.gauss() * d.timing, -0.3, 0.3),
      input: {
        type: lob ? Swing.LOB : plan.stroke === 'overhead' ? Swing.SMASH : plan.stroke === 'forehand' ? Swing.FOREHAND : Swing.BACKHAND,
        power: clamp(d.power + this.gauss() * 0.14, 0.1, 1), direction: clamp(away * d.aim * lerp(d.steady, 1, this.rand()) + this.gauss() * 0.12, -1, 1), aimed: true, age: 0,
      },
    });
  }

  /** CPU leaves balls that are clearly going out. */
  private willBeOut(path: PathPoint[]) {
    const land = path.find((q) => q.bounces === 1);
    return !!land && !this.serveShot && this.bounces === 0 &&
      (Math.abs(land.x) > COURT.singlesHalf + 0.35 || Math.abs(land.z) > COURT.halfLength + 0.35);
  }

  private movePlayer(p: Player) {
    if (this.training && p.index === 1) return;
    let tx = 0, tz = p.side * HOME_Z;
    const waiting = this.phase === 'serve' || this.phase === 'toss' || this.phase === 'intro';
    if (waiting && !this.training) {
      if (p === this.server) ({ x: tx, z: tz } = this.servePos(p));
      else { const d = this.score.deuceCourt ? 1 : -1; tx = p.side * d * 2.1; tz = p.side * (COURT.halfLength + 0.9); }
    } else if (this.phase === 'rally' && p.plan && this.time >= p.planAt) {
      tx = p.plan.standX; tz = p.plan.standZ;
    } else if (this.phase === 'rally' && this.lastHitter === p.index) {
      tx = this.ball.x * 0.12;
    } else if (this.phase === 'rally' && this.serveShot) { tx = p.x; tz = p.z; }
    else if (this.phase === 'point-over' || this.phase === 'match-over') { tx = p.x; tz = p.z; }

    const max = topSpeed(p) * (p.plan?.chase ? CHASE : 1);
    let wx: number, wz: number;
    if (p.manual && this.phase === 'rally') {
      wx = p.manual.x * p.side * max; wz = p.manual.z * p.side * max;
    } else {
      const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
      const v = d < 0.03 ? 0 : Math.min(max, d * 7);
      wx = d ? (dx / d) * v : 0; wz = d ? (dz / d) * v : 0;
    }
    if (p.swing && p.swing.hit !== null) { wx *= 0.35; wz *= 0.35; }
    const ax = wx - p.vx, az = wz - p.vz, a = Math.hypot(ax, az), lim = 32 * STEP;
    const k = a > lim ? lim / a : 1;
    p.vx += ax * k; p.vz += az * k;
    p.x = clamp(p.x + p.vx * STEP, -7.5, 7.5);
    p.z = p.side * clamp((p.z + p.vz * STEP) * p.side, 1.2, 17);
  }
}

const topSpeed = (p: Player) => 6.4 * p.stats.speed * (p.cpu?.speed ?? 1);
const strokeOf = (t: SwingType): Stroke =>
  t === Swing.BACKHAND ? 'backhand' : t === Swing.SMASH || t === Swing.SERVE ? 'overhead' : 'forehand';
