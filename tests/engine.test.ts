import { describe, expect, it } from 'vitest';
import { Swing } from '../shared/protocol.ts';
import { inServiceBox, inSingles, makeBall, predict, solveShot, stepBall } from '../src/engine/ball.ts';
import { CHARACTERS } from '../src/engine/characters.ts';
import { STEP, SURFACES } from '../src/engine/constants.ts';
import { DIFFICULTY, Match, type GameEvent, type PlayerConfig } from '../src/engine/match.ts';
import { FORMATS, TennisScore, type Team } from '../src/engine/score.ts';

const stats = CHARACTERS[0]!.stats;
const human = (team: Team): PlayerConfig => ({ name: `P${team}`, team, hand: 'right', stats, cpu: null });
const cpu = (team: Team, d: keyof typeof DIFFICULTY): PlayerConfig => ({ ...human(team), cpu: DIFFICULTY[d] });

describe('scoring', () => {
  const play = (s: TennisScore, seq: string) => [...seq].map((c) => s.award(Number(c) as Team));
  it('counts 15, 30, 40, game', () => {
    const s = new TennisScore(FORMATS.set);
    play(s, '0'); expect(s.label(0)).toBe('15');
    play(s, '0'); expect(s.label(0)).toBe('30');
    play(s, '0'); expect(s.label(0)).toBe('40');
    expect(play(s, '0')).toEqual(['game']);
    expect(s.games).toEqual([1, 0]);
    expect(s.server).toBe(1);
  });
  it('handles deuce and advantage in both directions', () => {
    const s = new TennisScore(FORMATS.set);
    play(s, '000111'); expect(s.isDeuce).toBe(true);
    play(s, '0'); expect([s.label(0), s.label(1)]).toEqual(['AD', '40']);
    play(s, '1'); expect(s.isDeuce).toBe(true);
    play(s, '1'); expect(s.label(1)).toBe('AD');
    expect(play(s, '1')).toEqual(['game']);
  });
  it('needs a two-game lead, then plays a tiebreak', () => {
    const s = new TennisScore(FORMATS.set);
    for (let i = 0; i < 5; i++) play(s, '00001111');
    expect(s.games).toEqual([5, 5]);
    expect(play(s, '0000').at(-1)).toBe('game');
    play(s, '1111');
    expect(s.tiebreak).toBe(true);
    const first = s.server;
    play(s, '0'); expect(s.server).toBe(1 - first);
    play(s, '0'); expect(s.server).toBe(1 - first);
    play(s, '0'); expect(s.server).toBe(first);
    play(s, '111000');
    expect(play(s, '0')).toEqual(['match']);
    expect(s.history).toEqual([[7, 6]]);
  });
  it('plays best of three sets', () => {
    const s = new TennisScore(FORMATS.full);
    play(s, '0000'.repeat(6)); expect(s.sets).toEqual([1, 0]);
    play(s, '1111'.repeat(6)); expect(s.sets).toEqual([1, 1]);
    expect(play(s, '1111'.repeat(6)).at(-1)).toBe('match');
    expect(s.winner).toBe(1);
  });
  it('reports pressure without mutating', () => {
    const s = new TennisScore(FORMATS.quick);
    play(s, '000'); expect(s.pressure(0)).toBe('match'); expect(s.pressure(1)).toBe('point');
    expect(s.points).toEqual([3, 0]);
  });
});

describe('ball physics', () => {
  it('falls, bounces and loses energy', () => {
    const b = { ...makeBall(), y: 2, z: 5 };
    let peak = 0, bounced = false;
    for (let i = 0; i < 240; i++) {
      if (stepBall(b, STEP, SURFACES.hard) === 'bounce') { if (bounced) break; bounced = true; }
      if (bounced) peak = Math.max(peak, b.y);
    }
    expect(bounced).toBe(true);
    expect(peak).toBeGreaterThan(0.8); expect(peak).toBeLessThan(1.4);
  });
  it('is stopped by the net and passes over it', () => {
    const low = { ...makeBall(), y: 0.6, z: 1, vz: -30 };
    let e = null; for (let i = 0; i < 10 && !e; i++) e = stepBall(low, STEP, SURFACES.hard);
    expect(e).toBe('net'); expect(low.z).toBeGreaterThan(0);
    const high = { ...makeBall(), y: 1.5, z: 1, vz: -30 };
    for (let i = 0; i < 10; i++) expect(stepBall(high, STEP, SURFACES.hard)).toBeNull();
    expect(high.z).toBeLessThan(0);
  });
  it('does not tunnel at extreme speed', () => {
    const b = { ...makeBall(), y: 0.5, z: 0.2, vz: -90 };
    expect(stepBall(b, STEP, SURFACES.hard)).toBe('net');
  });
  it('solves shots that land on target and clear the net', () => {
    for (const [speed, spin] of [[14, 0.2], [25, 0.3], [34, 0.2], [9, 0]] as const)
      for (const tx of [-3.5, 0, 3.5]) {
        const from = { x: 1, y: 1, z: 12 };
        const v = solveShot(from, tx, -9, speed, spin, 0.25);
        const land = predict({ ...from, vx: v.vx, vy: v.vy, vz: v.vz, spin }, SURFACES.hard, 5, STEP).find((p) => p.bounces === 1)!;
        expect(Math.hypot(land.x - tx, land.z + 9)).toBeLessThan(0.45);
      }
  });
  it('clay bounces higher than grass', () => {
    const top = (s: 'clay' | 'grass') => {
      const path = predict({ ...makeBall(), y: 1, z: 10, vy: 3, vz: -18 }, SURFACES[s], 4);
      return Math.max(...path.filter((p) => p.bounces === 1).map((p) => p.y));
    };
    expect(top('clay')).toBeGreaterThan(top('grass'));
  });
  it('calls lines and service boxes', () => {
    expect(inSingles(4.1, 11.8)).toBe(true); expect(inSingles(4.3, 5)).toBe(false); expect(inSingles(0, 12)).toBe(false);
    expect(inServiceBox(-2, -5, 1, true)).toBe(true); expect(inServiceBox(2, -5, 1, true)).toBe(false);
    expect(inServiceBox(2, 5, -1, true)).toBe(true); expect(inServiceBox(-2, -7, 1, true)).toBe(false);
  });
});

const run = (m: Match, seconds: number, each?: (e: GameEvent) => void) => {
  const all: GameEvent[] = [];
  for (let i = 0; i < seconds * 120; i++) {
    m.step();
    for (const e of m.drain()) { all.push(e); each?.(e); }
    if (m.phase === 'match-over') break;
  }
  return all;
};

describe('match', () => {
  for (const level of ['easy', 'medium', 'hard'] as const)
    it(`CPU vs CPU (${level}) finishes matches with believable tennis`, () => {
      const reasons: Record<string, number> = {};
      let points = 0, shots = 0, longest = 0, faults = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const m = new Match({ players: [cpu(0, level), cpu(1, level)], format: FORMATS.quick, surface: (['hard', 'clay', 'grass'] as const)[seed % 3]!, seed });
        run(m, 900, (e) => {
          if (e.type === 'fault') faults++;
          if (e.type !== 'point') return;
          points++; shots += e.rally; longest = Math.max(longest, e.rally);
          reasons[e.reason] = (reasons[e.reason] ?? 0) + 1;
        });
        expect(m.score.winner).not.toBeNull();
      }
      if (process.env.VERBOSE) process.stderr.write(JSON.stringify({ level, points, avg: +(shots / points).toFixed(1), longest, faults, ...reasons }) + '\n');
      expect(shots / points).toBeGreaterThan(2);
      expect(shots / points).toBeLessThan(25);
      expect(reasons.ace ?? 0).toBeLessThan(points * 0.35);
      expect((reasons.out ?? 0) + (reasons.net ?? 0)).toBeGreaterThan(0);
      expect((reasons['double-fault'] ?? 0) / points).toBeLessThan(0.15);
    });
  it('a swing with the ball nowhere near never hits', () => {
    const m = new Match({ players: [human(0), cpu(1, 'medium')], format: FORMATS.quick, surface: 'hard', firstServer: 1 });
    run(m, 3);
    m.swing(0, { type: Swing.FOREHAND, power: 1, direction: 0, age: 0 });
    const e = run(m, 0.5);
    expect(e.some((x) => x.type === 'hit' && x.player === 0)).toBe(false);
  });
  it('serve: toss then timed swing starts the rally; a missed toss can be retried', () => {
    const m = new Match({ players: [human(0), human(1)], format: FORMATS.quick, surface: 'hard' });
    run(m, 4); expect(m.phase).toBe('serve');
    m.swing(0, { type: Swing.TOSS, power: 0.5, direction: 0, age: 0 });
    expect(m.phase).toBe('toss');
    run(m, 1.6); expect(m.phase).toBe('serve'); expect(m.secondServe).toBe(false);
    run(m, 1);
    m.swing(0, { type: Swing.TOSS, power: 0.5, direction: 0, age: 0 });
    run(m, 0.95);
    m.swing(0, { type: Swing.SERVE, power: 0.7, direction: 0, age: 0 });
    const e = run(m, 0.5);
    expect(e.some((x) => x.type === 'hit' && x.stroke === 'serve')).toBe(true);
  });
  it('an unreturned serve is an ace', () => {
    const m = new Match({ players: [human(0), human(1)], format: FORMATS.quick, surface: 'hard', seed: 3 });
    run(m, 4);
    m.swing(0, { type: Swing.SERVE, power: 0.6, direction: 0, age: 0 });
    const e = run(m, 5);
    const p = e.find((x) => x.type === 'point');
    expect(p).toMatchObject({ team: 0, reason: 'ace' });
  });
  it('serves anywhere in the generous window connect; late and early ones are just weaker', () => {
    for (const [wait, quality] of [[0.45, 'early'], [0.79, 'good'], [0.89, 'perfect'], [1, 'good'], [1.12, 'late']] as const) {
      const m = new Match({ players: [human(0), human(1)], format: FORMATS.quick, surface: 'hard', seed: 5 });
      run(m, 4);
      m.swing(0, { type: Swing.TOSS, power: 0.5, direction: 0, age: 0 });
      run(m, wait);
      m.swing(0, { type: Swing.SERVE, power: 0.6, direction: 0, age: 0 });
      expect(run(m, 0.6).find((e) => e.type === 'hit'), `${wait} s after the toss`).toMatchObject({ quality });
    }
  });
  it('two faults give the point to the receiver', () => {
    let doubles = 0;
    for (let seed = 1; seed < 60; seed++) {
      const m = new Match({ players: [human(0), human(1)], format: FORMATS.quick, surface: 'hard', seed });
      run(m, 4);
      const events: GameEvent[] = [];
      for (let k = 0; k < 2; k++) {
        m.swing(0, { type: Swing.TOSS, power: 0.5, direction: 0, age: 0 });
        events.push(...run(m, 0.68)); // badly early
        m.swing(0, { type: Swing.SERVE, power: 1, direction: 1, age: 0 });
        events.push(...run(m, 2.5));
        if (!events.some((e) => e.type === 'fault')) break;
      }
      const p = events.find((e) => e.type === 'point');
      if (p?.type === 'point' && p.reason === 'double-fault') { doubles++; expect(p.team).toBe(1); expect(m.score.points[1]).toBe(1); }
    }
    expect(doubles).toBeGreaterThan(0);
  });
});
