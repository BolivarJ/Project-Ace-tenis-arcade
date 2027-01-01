import { closeReason, type ClientMsg, type RoomError, type ServerMsg } from '../../shared/room.ts';

export const SERVER: string = (import.meta.env.VITE_SERVER_URL as string | undefined)?.replace(/\/$/, '') || location.origin;
export const wsUrl = (path: string) => SERVER.replace(/^http/, 'ws') + path;

export type SocketStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';

/** WebSocket that heals itself: backoff with jitter, heartbeats, and instant retry when the network returns. */
export class RoomSocket {
  status: SocketStatus = 'connecting';
  onMessage: (m: ServerMsg) => void = () => {};
  onBinary: (b: ArrayBuffer) => void = () => {};
  onStatus: (s: SocketStatus) => void = () => {};
  /** The server refused us for good; no more retries. */
  onFatal: (e: RoomError) => void = () => {};
  private ws: WebSocket | null = null;
  private attempts = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private beat: ReturnType<typeof setInterval>;
  private heard = 0;
  private done = false;
  private readonly url: () => string;
  private readonly wake = () => {
    if (this.done || document.visibilityState === 'hidden') return;
    if (this.status === 'reconnecting') { clearTimeout(this.retry); this.open(); }
    else if (this.ws?.readyState === WebSocket.OPEN) this.ws.send('ping');
  };

  constructor(url: () => string) {
    this.url = url;
    this.beat = setInterval(() => this.heartbeat(), 5000);
    addEventListener('online', this.wake);
    document.addEventListener('visibilitychange', this.wake);
    queueMicrotask(() => this.open());
  }

  private set(s: SocketStatus) { if (s !== this.status) { this.status = s; this.onStatus(s); } }

  private open() {
    if (this.done) return;
    const ws = new WebSocket(this.url());
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.heard = performance.now();
    ws.onopen = () => { if (this.ws === ws) { this.attempts = 0; this.heard = performance.now(); this.set('open'); } };
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      this.heard = performance.now();
      if (e.data instanceof ArrayBuffer) this.onBinary(e.data);
      else if (e.data !== 'pong') {
        const m = JSON.parse(e.data as string) as ServerMsg;
        // Act on the message: the matching close event can lag by seconds.
        if (m.t === 'error') this.lost(m.code); else this.onMessage(m);
      }
    };
    ws.onclose = (e) => { if (this.ws === ws) this.lost(closeReason(e.code)); };
  }

  private lost(reason: RoomError | null) {
    const ws = this.ws;
    this.ws = null;
    if (this.done) return;
    if (reason) { ws?.close(1000); this.close(); this.onFatal(reason); return; }
    this.set('reconnecting');
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.open(), Math.min(4000, 200 * 1.8 ** this.attempts++) * (0.8 + Math.random() * 0.4));
  }

  private heartbeat() {
    const ws = this.ws;
    if (!ws) return;
    if (performance.now() - this.heard > 12000) {
      // Half-open connection: the browser may take minutes to notice. Abandon it now.
      ws.onclose = null; ws.close();
      this.lost(null);
    } else if (ws.readyState === WebSocket.OPEN) ws.send('ping');
  }

  get open_() { return this.ws?.readyState === WebSocket.OPEN; }
  send(m: ClientMsg) { if (this.open_) this.ws!.send(JSON.stringify(m)); }
  sendBinary(b: ArrayBuffer | Uint8Array<ArrayBuffer>) { if (this.open_) this.ws!.send(b); }

  close() {
    this.done = true;
    clearTimeout(this.retry); clearInterval(this.beat);
    removeEventListener('online', this.wake);
    document.removeEventListener('visibilitychange', this.wake);
    this.ws?.close(1000); this.ws = null;
    this.set('closed');
  }
}
