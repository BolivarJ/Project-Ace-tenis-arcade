import { seqNewer } from '../../shared/protocol.ts';

export type Transport = 'p2p' | 'relay' | 'none';
/** Live link measurements. Values are measured, never estimated; null means "not measured yet". */
export class LinkStats {
  rtt: number | null = null;
  jitter = 0;
  private recent: number[] = [];
  /** Fastest of the last round trips. Wi-Fi power saving delays some replies but not swings, so this is the fairer basis for timing. */
  get best() { return this.recent.length ? Math.min(...this.recent) : null; }
  sent = 0;
  received = 0;
  /** From gaps in the sequenced pose stream. */ lost = 0;
  rate = 0;
  lastHeard = 0;
  private lastSeq: number | null = null;
  private lastSeqAt = 0;
  private windowAt = 0;
  private windowCount = 0;

  addRtt(ms: number) {
    if (ms < 0 || ms > 10000) return;
    this.recent.push(ms); if (this.recent.length > 8) this.recent.shift();
    if (this.rtt === null) { this.rtt = ms; return; }
    this.jitter += (Math.abs(ms - this.rtt) - this.jitter) / 8;
    this.rtt += (ms - this.rtt) / 5;
  }
  heard(now = performance.now()) {
    this.received++; this.lastHeard = now; this.windowCount++;
    if (now - this.windowAt > 1000) { this.rate = (this.windowCount * 1000) / (now - this.windowAt); this.windowAt = now; this.windowCount = 0; }
  }
  /** Returns false for late packets, which must be discarded. */
  sequence(seq: number, now = performance.now()): boolean {
    // After a silence the sender may have restarted its counter (page reload): start over.
    const fresh = this.lastSeq === null || now - this.lastSeqAt > 1500;
    this.lastSeqAt = now;
    if (fresh || this.lastSeq === null) { this.lastSeq = seq; return true; }
    if (!seqNewer(seq, this.lastSeq)) return false;
    this.lost += ((seq - this.lastSeq) & 0xffff) - 1;
    this.lastSeq = seq;
    return true;
  }
  resetLink() { this.rtt = null; this.recent = []; this.jitter = 0; this.lastSeq = null; }
}
