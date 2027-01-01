/**
 * Binary real-time protocol (v1), little-endian. See docs/PROTOCOL.md.
 * Travels over a WebRTC DataChannel, or over the room WebSocket when P2P is unavailable.
 */
export const PROTOCOL_VERSION = 1;

export const Msg = { SWING: 1, POSE: 2, PING: 3, PONG: 4, FEEDBACK: 5 } as const;

export const Swing = { FOREHAND: 1, BACKHAND: 2, SMASH: 3, LOB: 4, SERVE: 5, TOSS: 6 } as const;
export type SwingType = (typeof Swing)[keyof typeof Swing];
export const SWING_NAMES: Record<SwingType, string> = {
  1: 'FOREHAND', 2: 'BACKHAND', 3: 'SMASH', 4: 'LOB', 5: 'SERVE', 6: 'TOSS',
};

export const Feedback = { PERFECT: 1, GOOD: 2, EARLY: 3, LATE: 4, MISS: 5, POINT_WON: 6, POINT_LOST: 7 } as const;
export type FeedbackKind = (typeof Feedback)[keyof typeof Feedback];

export interface SwingMsg {
  kind: 'swing'; seq: number; type: SwingType;
  /** 0..1 */ power: number;
  /** -1 (player's left) .. 1 (player's right) */ direction: number;
  /** 0..1 */ confidence: number;
  /** ms between the physical peak of the gesture and the moment it was sent */ ageMs: number;
  /** sender clock, ms, wraps at 2^32. Diagnostics only: clocks are not synchronised. */ timestamp: number;
}
export interface PoseMsg { kind: 'pose'; seq: number; q: [number, number, number, number]; speed: number }
export interface PingMsg { kind: 'ping' | 'pong'; seq: number; t: number }
export interface FeedbackMsg { kind: 'feedback'; code: FeedbackKind }
export type RtMessage = SwingMsg | PoseMsg | PingMsg | FeedbackMsg;

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export function encode(m: RtMessage): ArrayBuffer {
  switch (m.kind) {
    case 'swing': {
      const v = new DataView(new ArrayBuffer(13));
      v.setUint8(0, Msg.SWING);
      v.setUint16(1, m.seq & 0xffff, true);
      v.setUint8(3, m.type);
      v.setUint8(4, Math.round(clamp(m.power, 0, 1) * 255));
      v.setInt8(5, Math.round(clamp(m.direction, -1, 1) * 127));
      v.setUint8(6, Math.round(clamp(m.confidence, 0, 1) * 255));
      v.setUint16(7, Math.round(clamp(m.ageMs, 0, 6000) * 10), true);
      v.setUint32(9, Math.floor(m.timestamp) >>> 0, true);
      return v.buffer as ArrayBuffer;
    }
    case 'pose': {
      const v = new DataView(new ArrayBuffer(13));
      v.setUint8(0, Msg.POSE);
      v.setUint16(1, m.seq & 0xffff, true);
      for (let i = 0; i < 4; i++) v.setInt16(3 + i * 2, Math.round(clamp(m.q[i]!, -1, 1) * 32767), true);
      v.setUint16(11, Math.round(clamp(m.speed, 0, 60) * 1000), true);
      return v.buffer as ArrayBuffer;
    }
    case 'ping':
    case 'pong': {
      const v = new DataView(new ArrayBuffer(11));
      v.setUint8(0, m.kind === 'ping' ? Msg.PING : Msg.PONG);
      v.setUint16(1, m.seq & 0xffff, true);
      v.setFloat64(3, m.t, true);
      return v.buffer as ArrayBuffer;
    }
    case 'feedback':
      return new Uint8Array([Msg.FEEDBACK, m.code]).buffer as ArrayBuffer;
  }
}

/** Returns null for anything malformed: peers are untrusted input. */
export function decode(buf: ArrayBuffer): RtMessage | null {
  const v = new DataView(buf);
  if (v.byteLength < 2) return null;
  const type = v.getUint8(0);
  if (type === Msg.SWING && v.byteLength === 13) {
    const t = v.getUint8(3);
    if (t < 1 || t > 6) return null;
    return {
      kind: 'swing', seq: v.getUint16(1, true), type: t as SwingType,
      power: v.getUint8(4) / 255, direction: clamp(v.getInt8(5) / 127, -1, 1), confidence: v.getUint8(6) / 255,
      ageMs: v.getUint16(7, true) / 10, timestamp: v.getUint32(9, true),
    };
  }
  if (type === Msg.POSE && v.byteLength === 13) {
    const q = [0, 1, 2, 3].map((i) => v.getInt16(3 + i * 2, true) / 32767) as PoseMsg['q'];
    return { kind: 'pose', seq: v.getUint16(1, true), q, speed: v.getUint16(11, true) / 1000 };
  }
  if ((type === Msg.PING || type === Msg.PONG) && v.byteLength === 11) {
    const t = v.getFloat64(3, true);
    if (!Number.isFinite(t)) return null;
    return { kind: type === Msg.PING ? 'ping' : 'pong', seq: v.getUint16(1, true), t };
  }
  if (type === Msg.FEEDBACK && v.byteLength === 2) {
    const code = v.getUint8(1);
    return code >= 1 && code <= 7 ? { kind: 'feedback', code: code as FeedbackKind } : null;
  }
  return null;
}

/** a is newer than b, with 16-bit wraparound. */
export const seqNewer = (a: number, b: number) => a !== b && ((a - b) & 0xffff) < 0x8000;

/** Drops duplicates of redundantly-sent events while still accepting out-of-order ones. */
export class DuplicateFilter {
  private seen: number[] = [];
  accept(seq: number): boolean {
    if (this.seen.includes(seq)) return false;
    this.seen.push(seq);
    if (this.seen.length > 64) this.seen.shift();
    return true;
  }
  reset() { this.seen.length = 0; }
}
