import { describe, expect, it } from 'vitest';
import { decode, DuplicateFilter, encode, seqNewer, type RtMessage } from '../shared/protocol.ts';
import { isCode, normaliseCode } from '../shared/room.ts';

describe('binary protocol', () => {
  it('round-trips every message', () => {
    const swing: RtMessage = { kind: 'swing', seq: 65535, type: 1, power: 0.85, direction: -0.42, confidence: 0.9, ageMs: 17.3, timestamp: 1_730_000 };
    const d = decode(encode(swing))!;
    expect(d).toMatchObject({ kind: 'swing', seq: 65535, type: 1, ageMs: 17.3, timestamp: 1_730_000 });
    if (d.kind === 'swing') { expect(d.power).toBeCloseTo(0.85, 2); expect(d.direction).toBeCloseTo(-0.42, 2); }
    expect(encode(swing).byteLength).toBe(13);
    expect(decode(encode({ kind: 'ping', seq: 4, t: 1234.5 }))).toEqual({ kind: 'ping', seq: 4, t: 1234.5 });
    expect(decode(encode({ kind: 'feedback', code: 2 }))).toEqual({ kind: 'feedback', code: 2 });
    const pose = decode(encode({ kind: 'pose', seq: 1, q: [0, 0.6, 0, -0.8], speed: 12.5 }))!;
    if (pose.kind === 'pose') { expect(pose.q[3]).toBeCloseTo(-0.8, 3); expect(pose.speed).toBeCloseTo(12.5, 2); }
  });
  it('rejects malformed input', () => {
    expect(decode(new ArrayBuffer(0))).toBeNull();
    expect(decode(new Uint8Array([1, 0, 0]).buffer)).toBeNull();
    const bad = new Uint8Array(13); bad[0] = 1; bad[3] = 99;
    expect(decode(bad.buffer)).toBeNull();
    expect(decode(new Uint8Array([200, 1]).buffer)).toBeNull();
  });
  it('orders sequence numbers across wraparound', () => {
    expect(seqNewer(1, 65535)).toBe(true); expect(seqNewer(65535, 1)).toBe(false); expect(seqNewer(5, 5)).toBe(false);
  });
  it('accepts each redundant event once, even out of order', () => {
    const f = new DuplicateFilter();
    expect([7, 7, 9, 8, 9, 7].map((s) => f.accept(s))).toEqual([true, false, true, true, false, false]);
  });
  it('normalises typed room codes', () => {
    expect(normaliseCode(' ab-2c9 ')).toBe('AB2C9'); expect(isCode('AB2C9')).toBe(true); expect(isCode('AB0C9')).toBe(false);
  });
});
