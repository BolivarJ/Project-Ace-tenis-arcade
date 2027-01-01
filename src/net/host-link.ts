import { decode, DuplicateFilter, encode, type FeedbackKind, type PoseMsg, type SwingMsg } from '../../shared/protocol.ts';
import type { ClientMsg, PhoneGameState, RoomError, RoomPhase, RoomState, Signal } from '../../shared/room.ts';
import { Peer } from './peer.ts';
import { RoomSocket, SERVER, wsUrl, type SocketStatus } from './socket.ts';
import { LinkStats, type Transport } from './stats.ts';

interface Seat { peer: Peer | null; stats: LinkStats; swings: DuplicateFilter; pose: PoseMsg | null; p2pHeard: number; pingSeq: number }
export interface SwingArrival { msg: SwingMsg; via: Transport; /** age at the phone + measured half RTT, ms */ ageMs: number; at: number }

/** Computer side: owns the room and turns any transport into one stream of swings per slot. */
export class HostLink {
  room: RoomState | null = null;
  onRoom: (r: RoomState) => void = () => {};
  onSwing: (slot: number, s: SwingArrival) => void = () => {};
  onStatus: (s: SocketStatus) => void = () => {};
  onFatal: (e: RoomError) => void = () => {};
  readonly seats = new Map<number, Seat>();
  readonly code: string;
  private socket: RoomSocket;
  private tick: ReturnType<typeof setInterval>;
  private lastGame = new Map<number, string>();

  static async create(capacity = 2): Promise<HostLink> {
    const r = await fetch(`${SERVER}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ capacity }) });
    if (!r.ok) throw new Error(r.status === 429 ? 'rate-limited' : 'server');
    const { code, token } = (await r.json()) as { code: string; token: string };
    return new HostLink(code, token);
  }

  private constructor(code: string, token: string) {
    this.code = code;
    this.socket = new RoomSocket(() => wsUrl(`/api/rooms/${code}/host?token=${token}`));
    this.socket.onStatus = (s) => this.onStatus(s);
    this.socket.onFatal = (e) => { this.dispose(); this.onFatal(e); };
    this.socket.onMessage = (m) => {
      if (m.t === 'welcome' || m.t === 'room') {
        this.room = m.room;
        for (const [slot, seat] of this.seats) if (!m.room.players.some((p) => p.slot === slot)) { seat.peer?.close(); this.seats.delete(slot); this.lastGame.delete(slot); }
        if (m.t === 'welcome') this.lastGame.clear();
        this.onRoom(m.room);
      } else if (m.t === 'signal') void this.signal(m.from, m.data).catch(() => {});
    };
    this.socket.onBinary = (b) => { if (b.byteLength > 2) this.receive(new Uint8Array(b)[0]!, b.slice(1), 'relay'); };
    this.tick = setInterval(() => { for (const slot of this.seats.keys()) this.ping(slot); }, 1000);
  }

  private seat(slot: number): Seat {
    let s = this.seats.get(slot);
    if (!s) this.seats.set(slot, (s = { peer: null, stats: new LinkStats(), swings: new DuplicateFilter(), pose: null, p2pHeard: 0, pingSeq: 0 }));
    return s;
  }

  private async signal(slot: number, data: Signal) {
    const s = this.seat(slot);
    if (data.k === 'offer') {
      s.peer?.close();
      const p = new Peer(data.gen, (d) => this.socket.send({ t: 'signal', to: slot, data: d }));
      s.peer = p;
      p.onData = (b) => this.receive(slot, b, 'p2p');
      p.onOpen = () => { s.stats.resetLink(); s.p2pHeard = performance.now(); this.ping(slot); };
      p.onDead = () => { if (s.peer === p) { s.peer = null; s.stats.resetLink(); } };
    }
    await s.peer?.accept(data);
  }

  transport(slot: number): Transport {
    const s = this.seats.get(slot);
    if (s?.peer?.open && performance.now() - s.p2pHeard < 2500) return 'p2p';
    return this.socket.open_ && this.room?.players.find((p) => p.slot === slot)?.connected ? 'relay' : 'none';
  }

  private receive(slot: number, b: ArrayBuffer, via: Transport) {
    const now = performance.now();
    const m = decode(b);
    if (!m) return;
    const s = this.seat(slot);
    s.stats.heard(now);
    if (via === 'p2p') s.p2pHeard = now;
    switch (m.kind) {
      case 'swing':
        if (!s.swings.accept(m.seq)) return;
        this.onSwing(slot, { msg: m, via, at: now, ageMs: m.ageMs + (s.stats.best ?? 0) / 2 });
        break;
      case 'pose': if (s.stats.sequence(m.seq)) s.pose = m; break;
      case 'ping': this.sendVia(slot, encode({ ...m, kind: 'pong' }), via); break;
      case 'pong': s.stats.addRtt(now - m.t); break;
    }
  }

  private sendVia(slot: number, b: ArrayBuffer, via: Transport) {
    const s = this.seat(slot);
    if (via === 'none') return;
    s.stats.sent++;
    if (via === 'p2p') { s.peer?.sendFast(b); return; }
    const out = new Uint8Array(b.byteLength + 1);
    out[0] = slot; out.set(new Uint8Array(b), 1);
    this.socket.sendBinary(out);
  }
  private ping(slot: number) {
    const s = this.seat(slot);
    const b = encode({ kind: 'ping', seq: s.pingSeq++, t: performance.now() });
    if (s.peer?.open) this.sendVia(slot, b, 'p2p');
    if (this.transport(slot) === 'relay') this.sendVia(slot, b, 'relay');
  }

  feedback(slot: number, code: FeedbackKind) { this.sendVia(slot, encode({ kind: 'feedback', code }), this.transport(slot)); }
  /** Sends only on change. */
  game(slot: number, state: PhoneGameState) {
    const key = JSON.stringify(state);
    if (this.lastGame.get(slot) === key || !this.socket.open_) return;
    this.lastGame.set(slot, key);
    this.send({ t: 'game', to: slot, state });
  }
  /** A phone that just reconnected needs the current state again. */
  forgetGame(slot: number) { this.lastGame.delete(slot); }
  phase(phase: RoomPhase) { this.send({ t: 'phase', phase }); }
  kick(slot: number) { this.send({ t: 'kick', slot }); }
  private send(m: ClientMsg) { this.socket.send(m); }
  close() { this.send({ t: 'close' }); setTimeout(() => this.dispose(), 50); }
  private dispose() {
    clearInterval(this.tick);
    for (const s of this.seats.values()) s.peer?.close();
    this.seats.clear();
    this.socket.close();
  }
}
