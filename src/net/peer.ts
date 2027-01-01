import type { Signal } from '../../shared/room.ts';

const ICE: RTCIceServer[] = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];

/**
 * One WebRTC connection with two pre-negotiated DataChannels:
 *   rt: unordered, no retransmits. Latest-wins data, plus redundant copies of swings.
 *   ev: unordered, reliable. Guarantees a swing arrives even if every redundant copy is lost.
 */
export class Peer {
  readonly pc: RTCPeerConnection;
  readonly gen: string;
  onData: (b: ArrayBuffer) => void = () => {};
  onOpen: () => void = () => {};
  onDead: () => void = () => {};
  private rt: RTCDataChannel;
  private ev: RTCDataChannel;
  private pending: RTCIceCandidateInit[] = [];
  private dead = false;
  private timer: ReturnType<typeof setTimeout>;
  private readonly signal: (s: Signal) => void;

  constructor(gen: string, signal: (s: Signal) => void) {
    this.gen = gen; this.signal = signal;
    this.pc = new RTCPeerConnection({ iceServers: ICE });
    this.rt = this.pc.createDataChannel('rt', { negotiated: true, id: 0, ordered: false, maxRetransmits: 0 });
    this.ev = this.pc.createDataChannel('ev', { negotiated: true, id: 1, ordered: false });
    for (const c of [this.rt, this.ev]) {
      c.binaryType = 'arraybuffer';
      c.onmessage = (e) => { if (e.data instanceof ArrayBuffer) this.onData(e.data); };
      c.onclose = () => this.fail();
    }
    this.rt.onopen = () => { clearTimeout(this.timer); this.onOpen(); };
    this.pc.onicecandidate = (e) => { if (e.candidate) signal({ k: 'ice', gen, c: e.candidate.toJSON() }); };
    this.pc.onconnectionstatechange = () => { if (this.pc.connectionState === 'failed') this.fail(); };
    this.timer = setTimeout(() => this.fail(), 12000);
  }
  get open() { return this.rt.readyState === 'open'; }

  async offer() {
    await this.pc.setLocalDescription();
    this.signal({ k: 'offer', gen: this.gen, sdp: this.pc.localDescription!.sdp });
  }
  async accept(s: Signal) {
    if (s.gen !== this.gen || this.dead) return;
    if (s.k === 'ice') {
      if (this.pc.remoteDescription) await this.pc.addIceCandidate(s.c).catch(() => {});
      else this.pending.push(s.c);
      return;
    }
    await this.pc.setRemoteDescription({ type: s.k, sdp: s.sdp });
    for (const c of this.pending.splice(0)) await this.pc.addIceCandidate(c).catch(() => {});
    if (s.k === 'offer') {
      await this.pc.setLocalDescription();
      this.signal({ k: 'answer', gen: this.gen, sdp: this.pc.localDescription!.sdp });
    }
  }
  sendFast(b: ArrayBuffer) {
    // Never queue stale real-time data behind a congested link.
    if (this.open && this.rt.bufferedAmount < 2048) this.rt.send(b);
  }
  sendReliable(b: ArrayBuffer) { if (this.ev.readyState === 'open') this.ev.send(b); }

  private fail() { if (!this.dead) { this.close(); this.onDead(); } }
  close() {
    this.dead = true;
    clearTimeout(this.timer);
    this.rt.onclose = this.ev.onclose = null;
    this.pc.close();
  }
}
