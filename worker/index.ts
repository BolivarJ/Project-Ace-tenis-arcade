import { CODE_ALPHABET, CODE_LENGTH, DEFAULT_CAPACITY, isCode, MAX_CAPACITY } from '../shared/room';
import type { Room } from './room';

export { Room } from './room';

export interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  ASSETS: Fetcher;
  CREATE_LIMIT?: RateLimit;
  ALLOWED_ORIGINS: string;
  SITE_URL?: string;
  /** Optional overrides, used by the tests. */ SEAT_GRACE_MS?: string;
  HOST_GRACE_MS?: string;
}

/** 32 symbols, so a byte maps without bias. */
const randomCode = () =>
  [...crypto.getRandomValues(new Uint8Array(CODE_LENGTH))].map((b) => CODE_ALPHABET[b % 32]).join('');

function allowedOrigin(req: Request, env: Env): string | null {
  const origin = req.headers.get('Origin');
  if (!origin || origin === new URL(req.url).origin) return origin ?? '*';
  const list = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim());
  return list.includes('*') || list.includes(origin) ? origin : null;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) {
      // One public address: the Worker's own pages lead to the site, when there is one.
      if (env.SITE_URL && url.hostname.endsWith('.workers.dev')) return Response.redirect(new URL(url.pathname.slice(1) + url.search, env.SITE_URL).href, 302);
      return env.ASSETS.fetch(req);
    }

    const origin = allowedOrigin(req, env);
    if (!origin) return new Response('Origin not allowed', { status: 403 });
    const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    if (url.pathname === '/api/health') return Response.json({ ok: true }, { headers: cors });

    if (url.pathname === '/api/rooms' && req.method === 'POST') {
      const ip = req.headers.get('CF-Connecting-IP') ?? 'local';
      if (env.CREATE_LIMIT && !(await env.CREATE_LIMIT.limit({ key: ip })).success)
        return Response.json({ error: 'rate-limited' }, { status: 429, headers: cors });
      const body = (await req.json().catch(() => ({}))) as { capacity?: unknown };
      const capacity = Number.isInteger(body.capacity) ? Math.min(MAX_CAPACITY, Math.max(1, body.capacity as number)) : DEFAULT_CAPACITY;
      const token = crypto.randomUUID();
      for (let i = 0; i < 6; i++) {
        const code = randomCode();
        if (await env.ROOMS.getByName(code).create(code, token, capacity)) return Response.json({ code, token }, { headers: cors });
      }
      return Response.json({ error: 'busy' }, { status: 503, headers: cors });
    }

    const m = url.pathname.match(/^\/api\/rooms\/([0-9A-Z]+)\/(host|join)$/);
    if (m && isCode(m[1]!)) {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426, headers: cors });
      return env.ROOMS.getByName(m[1]!).fetch(req);
    }
    return Response.json({ error: 'not-found' }, { status: 404, headers: cors });
  },
} satisfies ExportedHandler<Env>;
