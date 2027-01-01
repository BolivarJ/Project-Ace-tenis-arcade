/** Runs the real Worker and Durable Object inside workerd via `wrangler dev`. */
import { spawn, type ChildProcess } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encode } from '../shared/protocol.ts';
import { CLOSE, type ClientMsg, type RoomState, type ServerMsg } from '../shared/room.ts';

const PORT = 8799, HTTP = `http://127.0.0.1:${PORT}`;
let proc: ChildProcess;

class Client {
  msgs: ServerMsg[] = []; bin: Uint8Array[] = []; text: string[] = []; code: number | null = null;
  ws: WebSocket;
  constructor(path: string) {
    this.ws = new WebSocket(`ws://127.0.0.1:${PORT}${path}`);
    this.ws.binaryType = 'arraybuffer';
    this.ws.onmessage = (e) => {
      if (typeof e.data !== 'string') this.bin.push(new Uint8Array(e.data as ArrayBuffer));
      else if (e.data === 'pong') this.text.push(e.data);
      else {
        const m = JSON.parse(e.data) as ServerMsg;
        this.msgs.push(m);
        if (m.t === 'error') this.code = CLOSE[m.code];
      }
    };
    this.ws.onclose = (e) => { this.code ??= e.code; };
  }
  send(m: ClientMsg) { this.ws.send(JSON.stringify(m)); }
  async until<T>(f: () => T | undefined | null | false, ms = 4000): Promise<T> {
    const end = Date.now() + ms;
    for (;;) {
      const v = f();
      if (v) return v;
      if (Date.now() > end) throw new Error('timeout; got ' + JSON.stringify({ msgs: this.msgs.slice(-3), code: this.code }));
      await new Promise((r) => setTimeout(r, 10));
    }
  }
  welcome() { return this.until(() => this.msgs.find((m) => m.t === 'welcome')); }
  get room(): RoomState | undefined { const m = this.msgs.findLast((x) => x.t === 'room' || x.t === 'welcome'); return m && 'room' in m ? m.room : undefined; }
}
const create = async (capacity?: number) =>
  (await (await fetch(`${HTTP}/api/rooms`, { method: 'POST', body: JSON.stringify({ capacity }) })).json()) as { code: string; token: string };
const open = async (capacity?: number) => {
  const { code, token } = await create(capacity);
  const host = new Client(`/api/rooms/${code}/host?token=${token}`);
  await host.welcome();
  const join = async (session = '') => { const c = new Client(`/api/rooms/${code}/join?session=${session}`); const w = await c.welcome(); return Object.assign(c, { slot: w.slot, session: w.session }); };
  return { code, token, host, join };
};

beforeAll(async () => {
  proc = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--port', String(PORT), '--inspector-port', '9339', '--persist-to', '.wrangler/test', '--var', 'SEAT_GRACE_MS:1200', '--var', 'HOST_GRACE_MS:1200'], { stdio: 'ignore', env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } });
  for (let i = 0; i < 150; i++) {
    try { if ((await fetch(`${HTTP}/api/health`)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('worker did not start');
}, 40_000);
afterAll(() => { proc?.kill(); });

describe.concurrent('rooms (workerd)', () => {
  it('seats two phones and refuses a third', async () => {
    const { code, host, join } = await open();
    const a = await join(), b = await join();
    expect([a.slot, b.slot]).toEqual([0, 1]);
    await host.until(() => host.room?.players.filter((p) => p.connected).length === 2);
    const c = new Client(`/api/rooms/${code}/join`);
    await c.until(() => c.code !== null);
    expect(c.code).toBe(CLOSE.full);
    expect(host.room!.players).toHaveLength(2);
  });
  it('admits more players when the capacity is raised', async () => {
    const { join } = await open(4);
    const slots = [];
    for (let i = 0; i < 4; i++) slots.push((await join()).slot);
    expect(slots).toEqual([0, 1, 2, 3]);
  });
  it('a dropped phone recovers its own seat; strangers cannot take it meanwhile', async () => {
    const { code, host, join } = await open();
    const a = await join(); await join();
    a.ws.close();
    await host.until(() => host.room?.players[0]?.connected === false);
    const stranger = new Client(`/api/rooms/${code}/join`);
    await stranger.until(() => stranger.code === CLOSE.full);
    const again = await join(a.session);
    expect(again.slot).toBe(0);
    await host.until(() => host.room?.players[0]?.connected === true);
  });
  it('the same phone opening twice replaces its old socket', async () => {
    const { host, join } = await open();
    const a = await join();
    const b = await join(a.session);
    expect(b.slot).toBe(0);
    await a.until(() => a.code === CLOSE.replaced);
    await new Promise((r) => setTimeout(r, 150));
    expect(host.room!.players[0]!.connected).toBe(true);
  });
  it('frees an abandoned seat after the grace period', async () => {
    const { host, join } = await open();
    const a = await join(); a.ws.close();
    await host.until(() => host.room?.players.length === 0, 4000);
    expect((await join()).slot).toBe(0);
  });
  it('ready, profile, phase and kick', async () => {
    const { host, join } = await open();
    const a = await join();
    a.send({ t: 'profile', name: '  <b>Ana</b> con nombre larguísimo ', hand: 'left' }); a.send({ t: 'ready', ready: true });
    await host.until(() => host.room?.players[0]?.ready);
    expect(host.room!.players[0]).toMatchObject({ hand: 'left' });
    expect(host.room!.players[0]!.name.length).toBeLessThanOrEqual(14);
    expect(host.room!.players[0]!.name).not.toContain('<');
    host.send({ t: 'phase', phase: 'playing' }); await a.until(() => a.room?.phase === 'playing');
    host.send({ t: 'phase', phase: 'lobby' }); await a.until(() => a.room?.phase === 'lobby' && !a.room.players[0]!.ready);
    host.send({ t: 'kick', slot: 0 }); await a.until(() => a.code === CLOSE.kicked);
  });
  it('players cannot issue host commands', async () => {
    const { host, join } = await open();
    const a = await join(), b = await join();
    a.send({ t: 'kick', slot: 1 }); a.send({ t: 'phase', phase: 'playing' }); a.send({ t: 'close' });
    a.send({ t: 'ready', ready: true });
    await host.until(() => host.room?.players[0]?.ready);
    expect(host.room!.phase).toBe('lobby'); expect(b.code).toBeNull();
  });
  it('relays binary both ways, tagged with the true sender', async () => {
    const { host, join } = await open();
    const a = await join(), b = await join();
    const ping = encode({ kind: 'ping', seq: 1, t: 5 });
    b.ws.send(ping);
    await host.until(() => host.bin.length);
    expect(host.bin[0]![0]).toBe(1); expect([...host.bin[0]!.slice(1)]).toEqual([...new Uint8Array(ping)]);
    host.ws.send(new Uint8Array([0, 5, 1]));
    await a.until(() => a.bin.length);
    expect([...a.bin[0]!]).toEqual([5, 1]); expect(b.bin).toHaveLength(0);
  });
  it('routes signalling between the right peers', async () => {
    const { host, join } = await open();
    const a = await join(), b = await join();
    b.send({ t: 'signal', data: { k: 'offer', gen: 'g', sdp: 'x' } });
    const s = await host.until(() => host.msgs.find((m) => m.t === 'signal'));
    expect(s).toMatchObject({ from: 1 });
    host.send({ t: 'signal', to: 1, data: { k: 'answer', gen: 'g', sdp: 'y' } });
    await b.until(() => b.msgs.find((m) => m.t === 'signal'));
    expect(a.msgs.some((m) => m.t === 'signal')).toBe(false);
  });
  it('a host can drop and return to its room; a wrong token cannot', async () => {
    const { code, token, host, join } = await open();
    const a = await join();
    const epoch = a.room!.hostEpoch;
    host.ws.close();
    await a.until(() => a.room?.hostConnected === false);
    const thief = new Client(`/api/rooms/${code}/host?token=nope`);
    await thief.until(() => thief.code === CLOSE['bad-token']);
    const back = new Client(`/api/rooms/${code}/host?token=${token}`);
    await back.welcome();
    await a.until(() => a.room?.hostConnected && a.room.hostEpoch > epoch);
  });
  it('closes: explicitly, and when the computer never returns', async () => {
    const one = await open(); const a = await one.join();
    one.host.send({ t: 'close' }); await a.until(() => a.code === CLOSE.closed);
    const late = new Client(`/api/rooms/${one.code}/join`); await late.until(() => late.code === CLOSE['not-found']);
    const two = await open(); const b = await two.join();
    two.host.ws.close(); await b.until(() => b.code === CLOSE.closed, 4000);
  });
  it('answers heartbeats and survives garbage', async () => {
    const { host, join } = await open();
    const a = await join();
    a.ws.send('ping'); await a.until(() => a.text.length);
    a.ws.send('{nope'); a.ws.send('null'); a.ws.send(new Uint8Array(500)); a.ws.send(new Uint8Array(1));
    a.send({ t: 'ready', ready: true }); await host.until(() => host.room?.players[0]?.ready);
    expect(host.bin).toHaveLength(0);
  });
  it('unknown rooms and malformed codes', async () => {
    const c = new Client('/api/rooms/ZZZZZ/join'); await c.until(() => c.code === CLOSE['not-found']);
    expect((await fetch(`${HTTP}/api/rooms/abc/join`)).status).toBe(404);
  });
});
