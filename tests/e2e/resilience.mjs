// Dropped phones, relay fallback, intruders, room closing, and a WebKit phone.
import { check, createRoom, enableMotion, launch, openHost, openPhone, server, sleep, swing, waitMatch } from './harness.mjs';
const srv = await server(8793), b = await launch(), errors = [];
try {
  const host = await openHost(b, srv.url, errors);
  const code = await createRoom(host);
  const a = await openPhone(b, srv.url, code, { name: 'Ana', errors });
  await enableMotion(a);
  const c = await openPhone(b, srv.url, code, { name: 'Leo', query: '&relay', errors });
  await enableMotion(c);
  await host.waitForFunction(() => window.ace.link.transport(0) === 'p2p' && window.ace.link.transport(1) === 'relay');
  check(true, 'one phone direct, the other forced through the server relay');

  const intruder = await openPhone(b, srv.url, code);
  await intruder.getByText('already has all its players').waitFor({ timeout: 4000 });
  check((await host.evaluate(() => window.ace.room.players.length)) === 2, 'third phone refused with an explanation');
  await intruder.context().close();

  for (const p of [a, c]) await p.getByRole('button', { name: 'Ready', exact: true }).click();
  await waitMatch(host);
  const before = await host.evaluate(() => window.ace.traces.length);
  await swing(a, 'forehand'); await swing(c, 'backhand'); await sleep(1500);
  const tr = await host.evaluate((n) => window.ace.traces.slice(n).map((t) => [t.slot, t.via, t.type]), before);
  // The server is in serve mode, so its gesture legitimately arrives as a serve.
  check(tr.filter((x) => x[0] === 0 && x[1] === 'p2p').length === 1 && tr.filter((x) => x[0] === 1 && x[1] === 'relay').length === 1, 'exactly one swing per gesture on each transport (no duplicates): ' + JSON.stringify(tr));

  await a.reload();
  await host.waitForFunction(() => window.ace.link.transport(0) !== 'none');
  await enableMotion(a).catch(() => {}); // in-match there is no Ready button to wait for
  await host.waitForFunction(() => window.ace.link.transport(0) === 'p2p' && !document.querySelector('.overlay'), null, { timeout: 12000 });
  check((await host.evaluate(() => window.ace.room.players.map((p) => p.name).join())) === 'Ana,Leo', 'reloaded phone recovered its own seat and the match goes on');

  await c.context().setOffline(true);
  await c.evaluate(() => dispatchEvent(new Event('offline')));
  await c.close();
  await host.getByText('A phone lost connection').waitFor({ timeout: 20000 });
  const frozen = await host.evaluate(async () => { const t = window.ace.match.time; await new Promise((r) => setTimeout(r, 400)); return window.ace.match.time === t; });
  check(frozen, 'losing a phone pauses the match');
  if (process.env.SHOTS) await host.screenshot({ path: process.env.SHOTS + '/lost.png' });

  await host.getByRole('button', { name: 'Leave match' }).click();
  await host.getByRole('button', { name: /^Multiplayer/ }).click();
  await host.getByRole('button', { name: 'Close room' }).click();
  await a.getByText('The computer closed the room').waitFor({ timeout: 4000 });
  check(true, 'closing the room tells the phones');

  await host.getByRole('button', { name: 'Create room' }).click();
  await host.waitForFunction((old) => window.ace.link && window.ace.link.code !== old, code);
  const code2 = await host.evaluate(() => window.ace.link.code);
  const wk = await launch('webkit');
  const w = await openPhone(wk, srv.url, code2, { name: 'Safari', errors, device: 'iPhone 14' });
  await w.getByRole('button', { name: 'Turn on motion' }).click();
  await w.getByRole('button', { name: 'Play with swipes' }).click({ timeout: 6000 });
  await w.getByRole('button', { name: 'Ready', exact: true }).click();
  await host.waitForFunction(() => window.ace.room?.players[0]?.ready);
  check(true, 'WebKit without sensors gets an explanation and the swipe fallback; transport ' + (await host.evaluate(() => window.ace.link.transport(0))));
  if (process.env.SHOTS) await w.screenshot({ path: process.env.SHOTS + '/webkit.png' });
  await wk.close();
  check(errors.length === 0, 'no page errors ' + errors.slice(0, 3).join(' | '));
} finally { await b.close(); srv.stop(); }
