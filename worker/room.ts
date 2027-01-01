import { DurableObject } from 'cloudflare:workers';
import { CLOSE, type ClientMsg, type Hand, type RoomError, type RoomPhase, type RoomState, type ServerMsg } from '../shared/room';
import type { Env } from './index';

interface StoredPlayer { slot: number; session: string; name: string; hand: Hand; ready: boolean; leftAt: number | null }
interface Stored {
  code: string; token: string; capacity: number; phase: RoomPhase; hostEpoch: number; hostLeftAt: number | null; players: StoredPlayer[];
}
interface Attachment { id: string; role: 'host' | 'player'; slot: number }

/** How long a dropped phone keeps its seat, and how long a room outlives its computer. */
const DEFAULT_SEAT_GRACE = 120_000;
const DEFAULT_HOST_GRACE = 90_000;
const MAX_JSON = 32_768;
const MAX_BINARY = 64;

/**
 * One Durable Object per room: seats, WebRTC signalling, and a relay for phones that cannot connect directly.
 * It never simulates the game. All state is persisted, because hibernation discards memory between messages.
 */
export class Room extends DurableObject<Env> {
  private room: Stored | null = null;
  private readonly seatGrace: number;
  private readonly hostGrace: number;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.seatGrace = Number(env.SEAT_GRACE_MS) || DEFAULT_SEAT_GRACE;
    this.hostGrace = Number(env.HOST_GRACE_MS) || DEFAULT_HOST_GRACE;
    // Heartbeats are answered by the runtime without waking (or billing) the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => { this.room = (await ctx.storage.get<Stored>('room')) ?? null; });
  }

  async create(code: string, token: string, capacity: number): Promise<boolean> {
    if (this.room) return false;
    this.room = { code, token, capacity, phase: 'lobby', hostEpoch: 0, hostLeftAt: Date.now(), players: [] };
    await this.save();
    await this.schedule();
    return true;
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    const error = url.pathname.endsWith('/host') ? await this.joinHost(server, url) : await this.joinPlayer(server, url);
    // Browsers hide HTTP errors on upgrades, so refusals travel as close codes.
    if (error) this.refuse(server, error);
    return new Response(null, { status: 101, webSocket: client });
  }

  /** The message arrives at once; some browsers take ~2 s to surface the close code. */
  private refuse(ws: WebSocket, code: RoomError) {
    ws.serializeAttachment(null);
    this.send(ws, { t: 'error', code });
    try { ws.close(CLOSE[code], code); } catch { /* already closing */ }
  }

  private async joinHost(ws: WebSocket, url: URL): Promise<RoomError | null> {
    const r = this.room;
    if (!r) return 'not-found';
    if (url.searchParams.get('token') !== r.token) return 'bad-token';
    for (const old of this.sockets('host')) if (old !== ws) this.refuse(old, 'replaced');
    ws.serializeAttachment({ id: crypto.randomUUID(), role: 'host', slot: -1 } satisfies Attachment);
    r.hostEpoch++; r.hostLeftAt = null;
    await this.save();
    this.send(ws, { t: 'welcome', role: 'host', slot: -1, session: r.token, room: this.snapshot() });
    this.broadcast();
    return null;
  }

  private async joinPlayer(ws: WebSocket, url: URL): Promise<RoomError | null> {
    const r = this.room;
    if (!r) return 'not-found';
    this.expireSeats();
    const session = url.searchParams.get('session');
    let p = session ? r.players.find((x) => x.session === session) : undefined;
    if (p) {
      // The same phone coming back. Its stale socket, if any, is retired; nobody else can claim the seat.
      for (const old of this.sockets('player', p.slot)) if (old !== ws) this.refuse(old, 'replaced');
      p.leftAt = null;
    } else {
      const slot = Array.from({ length: r.capacity }, (_, i) => i).find((i) => !r.players.some((x) => x.slot === i));
      if (slot === undefined) return 'full';
      p = { slot, session: crypto.randomUUID(), name: '', hand: 'right', ready: false, leftAt: null };
      r.players.push(p);
      r.players.sort((a, b) => a.slot - b.slot);
    }
    ws.serializeAttachment({ id: crypto.randomUUID(), role: 'player', slot: p.slot } satisfies Attachment);
    await this.save();
    this.send(ws, { t: 'welcome', role: 'player', slot: p.slot, session: p.session, room: this.snapshot() });
    this.broadcast();
    return null;
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    const a = ws.deserializeAttachment() as Attachment | null;
    const r = this.room;
    if (!a || !r) return;
    if (typeof message !== 'string') { this.relay(a, message); return; }
    if (message.length > MAX_JSON) return;
    let m: ClientMsg;
    try { m = JSON.parse(message) as ClientMsg; } catch { return; }
    if (!m || typeof m !== 'object') return;

    if (m.t === 'signal') {
      const to = a.role === 'host' ? this.sockets('player', Number(m.to))[0] : this.sockets('host')[0];
      if (to) this.send(to, { t: 'signal', from: a.slot, data: m.data });
      return;
    }
    if (a.role === 'player') {
      const p = r.players.find((x) => x.slot === a.slot);
      if (!p) return;
      if (m.t === 'ready') p.ready = m.ready === true;
      else if (m.t === 'profile') {
        if (typeof m.name === 'string') p.name = m.name.replace(/[\p{C}<>]/gu, '').trim().slice(0, 14);
        if (m.hand === 'left' || m.hand === 'right') p.hand = m.hand;
      } else if (m.t === 'leave') {
        r.players = r.players.filter((x) => x !== p);
        ws.serializeAttachment(null);
        ws.close(1000, 'bye');
      } else return;
    } else {
      if (m.t === 'game') {
        for (const s of this.sockets('player', Number(m.to))) this.send(s, { t: 'game', state: m.state });
        return;
      }
      if (m.t === 'close') { await this.destroy(); return; }
      if (m.t === 'phase' && (m.phase === 'lobby' || m.phase === 'playing')) {
        r.phase = m.phase;
        if (m.phase === 'lobby') for (const p of r.players) p.ready = false;
      } else if (m.t === 'kick') {
        r.players = r.players.filter((x) => x.slot !== m.slot);
        for (const s of this.sockets('player', m.slot)) this.refuse(s, 'kicked');
      } else return;
    }
    await this.save();
    this.broadcast();
  }

  /** Fallback transport. Phone -> host gains a leading slot byte; host -> phone loses it. */
  private relay(a: Attachment, data: ArrayBuffer) {
    if (data.byteLength < 2 || data.byteLength > MAX_BINARY) return;
    if (a.role === 'player') {
      const out = new Uint8Array(data.byteLength + 1);
      out[0] = a.slot;
      out.set(new Uint8Array(data), 1);
      for (const h of this.sockets('host')) this.raw(h, out);
    } else {
      const slot = new Uint8Array(data)[0]!;
      for (const p of this.sockets('player', slot)) this.raw(p, data.slice(1));
    }
  }

  async webSocketClose(ws: WebSocket) { await this.dropped(ws); }
  async webSocketError(ws: WebSocket) { await this.dropped(ws); }

  private async dropped(ws: WebSocket) {
    const a = ws.deserializeAttachment() as Attachment | null;
    const r = this.room;
    if (!a || !r) return;
    ws.serializeAttachment(null);
    if (a.role === 'host') r.hostLeftAt = Date.now();
    else {
      const p = r.players.find((x) => x.slot === a.slot);
      if (p) p.leftAt = Date.now();
    }
    await this.save();
    await this.schedule();
    this.broadcast();
  }

  private expireSeats() {
    const r = this.room!, now = Date.now();
    r.players = r.players.filter((p) => p.leftAt === null || now - p.leftAt < this.seatGrace);
  }

  private async schedule() {
    const r = this.room;
    if (!r) return;
    const due = [r.hostLeftAt === null ? Infinity : r.hostLeftAt + this.hostGrace, ...r.players.map((p) => (p.leftAt === null ? Infinity : p.leftAt + this.seatGrace))];
    const next = Math.min(...due);
    if (Number.isFinite(next)) await this.ctx.storage.setAlarm(next + 50);
  }

  async alarm() {
    const r = this.room;
    if (!r) return;
    if (r.hostLeftAt !== null && Date.now() - r.hostLeftAt >= this.hostGrace) { await this.destroy(); return; }
    this.expireSeats();
    await this.save();
    await this.schedule();
    this.broadcast();
  }

  private async destroy() {
    this.room = null;
    for (const ws of this.ctx.getWebSockets()) if (ws.deserializeAttachment()) this.refuse(ws, 'closed');
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  private save() { return this.ctx.storage.put('room', this.room); }

  private sockets(role: Attachment['role'], slot?: number): WebSocket[] {
    return this.ctx.getWebSockets().filter((ws) => {
      if (ws.readyState !== WebSocket.OPEN) return false;
      const a = ws.deserializeAttachment() as Attachment | null;
      return a?.role === role && (slot === undefined || a.slot === slot);
    });
  }

  private snapshot(): RoomState {
    const r = this.room!;
    return {
      code: r.code, capacity: r.capacity, phase: r.phase, hostConnected: this.sockets('host').length > 0, hostEpoch: r.hostEpoch,
      players: r.players.map((p) => ({ slot: p.slot, name: p.name, hand: p.hand, ready: p.ready, connected: p.leftAt === null })),
    };
  }
  private broadcast() {
    if (!this.room) return;
    const msg: ServerMsg = { t: 'room', room: this.snapshot() };
    for (const ws of this.ctx.getWebSockets()) if (ws.deserializeAttachment()) this.send(ws, msg);
  }
  private send(ws: WebSocket, m: ServerMsg) { this.raw(ws, JSON.stringify(m)); }
  private raw(ws: WebSocket, data: string | ArrayBuffer | Uint8Array) {
    try { ws.send(data as string); } catch { /* socket is closing; its close event does the bookkeeping */ }
  }
}
