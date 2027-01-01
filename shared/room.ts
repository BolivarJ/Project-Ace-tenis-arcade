/** Room control-plane messages (JSON over WebSocket). */
export const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const CODE_LENGTH = 5;
export const DEFAULT_CAPACITY = 2;
/** The protocol, the relay and the engine all index players by slot, so raising this enables doubles. */
export const MAX_CAPACITY = 4;

export type Hand = 'right' | 'left';
export interface RoomPlayer { slot: number; name: string; hand: Hand; connected: boolean; ready: boolean }
export type RoomPhase = 'lobby' | 'playing';
export interface RoomState {
  code: string; capacity: number; phase: RoomPhase; hostConnected: boolean;
  /** Changes whenever the host (re)connects; phones renegotiate WebRTC on change. */ hostEpoch: number;
  players: RoomPlayer[];
}

export type Signal =
  | { k: 'offer'; gen: string; sdp: string }
  | { k: 'answer'; gen: string; sdp: string }
  | { k: 'ice'; gen: string; c: { candidate?: string; sdpMid?: string | null; sdpMLineIndex?: number | null; usernameFragment?: string | null } };

/** What the phone needs to know about the match. serve = this phone is serving and has not hit yet; tossed = the ball is in the air. */
export interface PhoneGameState { screen: 'lobby' | 'play' | 'paused' | 'over'; serve: boolean; tossed?: boolean; score: string; won?: boolean }

export type ClientMsg =
  | { t: 'signal'; to?: number; data: Signal }
  | { t: 'ready'; ready: boolean }
  | { t: 'profile'; name?: string; hand?: Hand }
  | { t: 'leave' }
  | { t: 'phase'; phase: RoomPhase }
  | { t: 'game'; to: number; state: PhoneGameState }
  | { t: 'kick'; slot: number }
  | { t: 'close' };

export type ServerMsg =
  | { t: 'welcome'; role: 'host' | 'player'; slot: number; session: string; room: RoomState }
  | { t: 'room'; room: RoomState }
  | { t: 'signal'; from: number; data: Signal }
  | { t: 'game'; state: PhoneGameState }
  | { t: 'error'; code: RoomError };

export type RoomError = 'not-found' | 'full' | 'closed' | 'kicked' | 'replaced' | 'bad-token' | 'rate-limited';

/** WebSocket close codes carrying a RoomError. Clients must not auto-reconnect on these. */
export const CLOSE: Record<RoomError, number> = {
  'not-found': 4004, full: 4009, closed: 4010, kicked: 4011, replaced: 4012, 'bad-token': 4003, 'rate-limited': 4029,
};
export const closeReason = (code: number): RoomError | null =>
  (Object.keys(CLOSE) as RoomError[]).find((k) => CLOSE[k] === code) ?? null;

export const normaliseCode = (s: string) =>
  s.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, CODE_LENGTH);
export const isCode = (s: string) => s.length === CODE_LENGTH && [...s].every((c) => CODE_ALPHABET.includes(c));
