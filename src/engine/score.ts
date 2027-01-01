export type Team = 0 | 1;
export interface MatchFormat {
  gamesPerSet: number; setsToWin: number;
  /** Sudden-death deuce. Keeps quick matches quick. */ noAd: boolean;
}
export const FORMATS = {
  quick: { gamesPerSet: 1, setsToWin: 1, noAd: false },
  short: { gamesPerSet: 3, setsToWin: 1, noAd: false },
  set: { gamesPerSet: 6, setsToWin: 1, noAd: false },
  full: { gamesPerSet: 6, setsToWin: 2, noAd: false },
} satisfies Record<string, MatchFormat>;
export type FormatId = keyof typeof FORMATS;

export type ScoreEvent = 'point' | 'game' | 'set' | 'match';
const LABELS = ['0', '15', '30', '40'];

export class TennisScore {
  points: [number, number] = [0, 0];
  games: [number, number] = [0, 0];
  sets: [number, number] = [0, 0];
  history: [number, number][] = [];
  tiebreak = false;
  winner: Team | null = null;
  server: Team;
  private tiebreakFirst: Team = 0;

  readonly format: MatchFormat;

  constructor(format: MatchFormat, firstServer: Team = 0) { this.format = format; this.server = firstServer; }

  /** True when the next point is served from the deuce (right) court. */
  get deuceCourt() { return (this.points[0] + this.points[1]) % 2 === 0; }
  get isDeuce() { return !this.tiebreak && this.points[0] >= 3 && this.points[0] === this.points[1]; }

  award(team: Team): ScoreEvent {
    if (this.winner !== null) return 'match';
    const other = (1 - team) as Team;
    this.points[team]++;
    const p = this.points[team], o = this.points[other];
    if (this.tiebreak) {
      if (p >= 7 && p - o >= 2) return this.winGame(team);
      // One serve, then two each.
      const played = p + o;
      this.server = (Math.floor((played + 1) / 2) % 2 === 0 ? this.tiebreakFirst : 1 - this.tiebreakFirst) as Team;
      return 'point';
    }
    if (p >= 4 && (p - o >= 2 || (this.format.noAd && o >= 3))) return this.winGame(team);
    // Collapse 4-4 back to 3-3 so a long deuce never grows the counters' meaning.
    if (p === o && p > 3) this.points = [3, 3];
    return 'point';
  }

  private winGame(team: Team): ScoreEvent {
    const other = (1 - team) as Team;
    const n = this.format.gamesPerSet;
    const wasTiebreak = this.tiebreak;
    this.points = [0, 0];
    this.games[team]++;
    this.server = (wasTiebreak ? 1 - this.tiebreakFirst : 1 - this.server) as Team;
    this.tiebreak = false;
    const g = this.games[team], o = this.games[other];
    if (wasTiebreak || (g >= n && (g - o >= 2 || n === 1))) {
      this.history.push([...this.games]);
      this.games = [0, 0];
      this.sets[team]++;
      if (this.sets[team] >= this.format.setsToWin) { this.winner = team; return 'match'; }
      return 'set';
    }
    if (g === n && o === n) { this.tiebreak = true; this.tiebreakFirst = this.server; }
    return 'game';
  }

  label(team: Team): string {
    const p = this.points[team], o = this.points[1 - team]!;
    if (this.tiebreak) return String(p);
    if (p >= 3 && o >= 3) return p > o ? 'AD' : '40';
    return LABELS[p] ?? '40';
  }

  /** Would `team` win a game / set / match by taking the next point? */
  pressure(team: Team): ScoreEvent {
    const c = this.clone();
    return c.award(team);
  }
  private clone() {
    const c = new TennisScore(this.format, this.server);
    c.points = [...this.points]; c.games = [...this.games]; c.sets = [...this.sets];
    c.tiebreak = this.tiebreak; c.tiebreakFirst = this.tiebreakFirst; c.winner = this.winner;
    return c;
  }
}
