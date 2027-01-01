import { decode, encode, type FeedbackKind, type PoseMsg, type SwingMsg } from '../../shared/protocol.ts';
import type { ClientMsg, PhoneGameState, RoomError, RoomState } from '../../shared/room.ts';
import { Peer } from './peer.ts';
import { RoomSocket, wsUrl, type SocketStatus } from './socket.ts';
import { LinkStats, type Transport } from './stats.ts';

/** Phone side: keeps the seat, prefers P2P, falls back to the relay without the player noticing. */
export class ControllerLink {
  slot = -1;
  room: RoomState | null = null;
  readonly stats = new LinkStats();
  onChange: () => void = () => {};
  onGame: (s: PhoneGameState) => void = () => {};
  onFeedback: (f: FeedbackKind) => void = () => {};
  onFatal: (e: RoomError) => void = () => {};
  private socket: RoomSocket;
  private peer: Peer | null = null;
  private epoch = -1;
  private seq = Math.floor(Math.random() * 65536);
  private poseSeq = 0;
  private pingSeq = 0;
  private lastPose = { t: 0, q: [0, 0, 0, 0] as PoseMsg['q'] };
  private retry: ReturnType<typeof setTimeout> | undefined;
  private tick: ReturnType<typeof setInterval>;
  private failures = 0;
  private p2pHeard = 0;
  private profile: ClientMsg | null = null;
  private readonly relayOnly: boolean;
  private readonly key: string;

  constructor(code: string, opts: { relayOnly?: boolean } = {}) {
    this.key = `ace:seat:${code}`;
    this.relayOnly = !!opts.relayOnly || typeof RTCPeerConnection === 'undefined';
    this.socket = new RoomSocket(() => {
      const s = localStorage.getItem(this.key);
      return wsUrl(`/api/rooms/${code}/join${s ? `?session=${s}` : ''}`);
    });
    this.socket.onStatus = () => this.onChange();
    this.socket.onFatal = (e) => { if (e !== 'replaced') localStorage.removeItem(this.key); this.shutdown(); this.onFatal(e); };
    this.socket.onBinary = (b) => this.receive(b, 'relay');
    this.socket.onMessage = (m) => {
      if (m.t === 'welcome') {
        this.slot = m.slot;
        localStorage.setItem(this.key, m.session);
        if (this.profile) this.socket.send(this.profile);
        this.setRoom(m.room);
      } else if (m.t === 'room') this.setRoom(m.room);
      else if (m.t === 'signal') void this.peer?.accept(m.data);
      else if (m.t === 'game') this.onGame(m.state);
    };
    this.tick = setInterval(() => this.ping(), 1000);
  }

  get status(): SocketStatus { return this.socket.status; }
  get transport(): Transport {
    if (this.peer?.open && performance.now() - this.p2pHeard < 2500) return 'p2p';
    return this.socket.open_ && this.room?.hostConnected ? 'relay' : this.peer?.open ? 'p2p' : 'none';
  }

  private setRoom(r: RoomState) {
    this.room = r;
    if (r.hostConnected && r.hostEpoch !== this.epoch) {
      this.epoch = r.hostEpoch;
      // A reconnected host socket does not imply a broken P2P link: only rebuild if it has gone quiet.
      if (!(this.peer?.open && performance.now() - this.p2pHeard < 2500)) { this.failures = 0; this.dial(); }
    }
    this.onChange();
  }

  /**
   * Browsers hide a phone's local address from pages unless the player has granted microphone access. Without it, some
   * networks can never connect directly. The microphone is released at once: nothing is recorded or sent.
   */
  async goDirect(): Promise<'ok' | 'denied'> {
    try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((x) => x.stop()); } catch { return 'denied'; }
    this.failures = 0; this.dial();
    return 'ok';
  }

  private dial() {
    clearTimeout(this.retry);
    this.peer?.close(); this.peer = null;
    if (this.relayOnly) return;
    const p = new Peer(crypto.randomUUID().slice(0, 8), (data) => this.socket.send({ t: 'signal', data }));
    this.peer = p;
    p.onData = (b) => this.receive(b, 'p2p');
    p.onOpen = () => { this.failures = 0; this.p2pHeard = performance.now(); this.stats.resetLink(); this.ping(); this.onChange(); };
    p.onDead = () => {
      if (this.peer !== p) return;
      this.peer = null; this.stats.resetLink(); this.onChange();
      // Keep trying in the background while the relay carries the game.
      this.retry = setTimeout(() => this.dial(), Math.min(30000, 1500 * 2 ** this.failures++));
    };
    void p.offer().catch(() => p.onDead());
  }

  private receive(b: ArrayBuffer, via: Transport) {
    const m = decode(b);
    if (!m) return;
    this.stats.heard();
    if (via === 'p2p') this.p2pHeard = performance.now();
    if (m.kind === 'ping') this.sendVia(encode({ ...m, kind: 'pong' }), via);
    else if (m.kind === 'pong') { this.stats.addRtt(performance.now() - m.t); this.onChange(); }
    else if (m.kind === 'feedback') this.onFeedback(m.code);
  }

  private sendVia(b: ArrayBuffer, via: Transport) {
    if (via === 'none') return;
    this.stats.sent++;
    if (via === 'p2p') this.peer?.sendFast(b); else this.socket.sendBinary(b);
  }
  private ping() {
    const b = encode({ kind: 'ping', seq: this.pingSeq++, t: performance.now() });
    // Probe P2P even while it looks unhealthy, otherwise it could never be declared healthy again.
    if (this.peer?.open) this.sendVia(b, 'p2p');
    if (this.transport === 'relay') this.sendVia(b, 'relay');
  }

  /** No batching, no debouncing: this runs inside the sensor callback. */
  swing(s: Omit<SwingMsg, 'kind' | 'seq'>) {
    const seq = (this.seq = (this.seq + 1) & 0xffff);
    const b = encode({ kind: 'swing', seq, ...s });
    if (this.transport === 'p2p') {
      const p = this.peer!;
      this.stats.sent += 2;
      p.sendFast(b); p.sendReliable(b);
      // Redundant copies cost 26 bytes and hide a lost packet in ~20 ms instead of a retransmission timeout.
      for (const d of [20, 45]) setTimeout(() => p.sendFast(encode({ kind: 'swing', seq, ...s, ageMs: s.ageMs + d })), d);
    } else this.sendVia(b, 'relay');
  }

  /** Cosmetic racket orientation: throttled, and silent while the phone is still. */
  pose(q: PoseMsg['q'], speed: number) {
    const now = performance.now(), t = this.transport;
    if (t === 'none' || now - this.lastPose.t < (t === 'p2p' ? 32 : 80)) return;
    const l = this.lastPose.q;
    const same = Math.abs(q[0] * l[0] + q[1] * l[1] + q[2] * l[2] + q[3] * l[3]) > 0.99995;
    if (same && now - this.lastPose.t < 500) return;
    this.lastPose = { t: now, q: [...q] };
    this.sendVia(encode({ kind: 'pose', seq: this.poseSeq++, q, speed }), t);
  }

  setProfile(p: { name?: string; hand?: 'left' | 'right' }) { this.profile = { t: 'profile', ...p }; this.socket.send(this.profile); }
  ready(ready: boolean) { this.socket.send({ t: 'ready', ready }); }
  leave() {
    this.socket.send({ t: 'leave' });
    localStorage.removeItem(this.key);
    setTimeout(() => this.shutdown(), 50);
  }
  private shutdown() {
    clearInterval(this.tick); clearTimeout(this.retry);
    this.peer?.close(); this.peer = null;
    this.socket.close();
  }
}
