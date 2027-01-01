// Two emulated phones play a complete match over WebRTC.
import { check, createRoom, enableMotion, gesture, launch, openHost, openPhone, server, sleep, waitMatch } from './harness.mjs';
const srv = await server(8791), b = await launch(), errors = [];
// RELAY=1 forces both phones through the server, as on networks without a direct path.
const want = process.env.RELAY ? 'relay' : 'p2p';
try {
  // CI has no GPU: at a few frames per second the bot below swings late, so draw less there. Screens covers rendering.
  const light = !!process.env.CI;
  const host = await openHost(b, srv.url, errors, light ? { width: 640, height: 360 } : undefined);
  await host.evaluate((quality) => localStorage.setItem('ace:prefs', JSON.stringify({ version: 1, state: { quality, format: 'quick', lang: 'en', chars: ['mara', 'kofi'] } })), light ? 'low' : 'auto');
  await host.reload();
  const code = await createRoom(host);
  const phones = [];
  for (const name of ['Ana', 'Leo']) { const p = await openPhone(b, srv.url, code, { name, errors, query: want === 'relay' ? '&relay' : '' }); await enableMotion(p); phones.push(p); }
  await host.waitForFunction(() => window.ace.room?.players.every((p) => p.connected) && window.ace.room.players.length === 2);
  await host.waitForFunction((want) => [0, 1].every((i) => window.ace.link.transport(i) === want), want, { timeout: 12000 });
  check(true, want === 'relay' ? 'both phones connected through the server' : 'both phones connected peer to peer');
  for (const p of phones) await p.getByRole('button', { name: 'Ready', exact: true }).click();
  await waitMatch(host);
  check((await host.evaluate(() => window.ace.match.players.map((p) => p.name).join())) === 'Ana,Leo', 'names and seats carried into the match');

  // The bot decides in the host page when to swing, and the emulated phone performs the whole gesture.
  const takes = Object.fromEntries(['forehand', 'backhand', 'smash', 'serve'].map((g) => [g, gesture(g, { strength: 1.1 })]));
  for (const p of phones) await p.evaluate((t) => { window.__takes = t; }, Object.fromEntries(Object.entries(takes).map(([k, v]) => [k, v.samples])));
  await host.exposeFunction('phoneSwing', (i, g) => phones[i].evaluate((k) => window.__play(window.__takes[k]), g));
  await host.evaluate((lead) => {
    const done = new WeakSet(); let served = -1;
    window.__log = { swings: 0, hits: [0, 0], whiffs: {}, quality: {} };
    const handle = window.ace.handle.bind(window.ace);
    window.__rally = [];
    const onSwing = window.ace.link.onSwing; window.ace.link.onSwing = (slot, a) => { if (window.ace.match.phase === 'rally') window.__rally.push(a.msg.type); onSwing(slot, a); };
    window.ace.handle = (e) => { if (e.type === 'hit') { window.__log.hits[e.player]++; window.__log.quality[e.quality] = (window.__log.quality[e.quality] ?? 0) + 1; } if (e.type === 'whiff') { const p = window.ace.match.players[e.player], k = `${e.reason}:${p.swing?.stroke}:${p.swing?.type}:${p.swing?.error.toFixed(2)}:${(window.ace.match.ball.z - p.z).toFixed(1)}`; window.__log.whiffs[k] = (window.__log.whiffs[k] ?? 0) + 1; } handle(e); };
    setInterval(() => {
      const m = window.ace.match; if (window.ace.config.mode !== 'versus') return;
      if (m.phase === 'serve' && m.time - m.phaseAt > 0.9 && served !== m.phaseAt) { served = m.phaseAt; window.__log.swings++; void window.phoneSwing(m.server.index, 'serve'); }
      if (m.phase === 'rally') for (const p of m.players) if (p.plan && !done.has(p.plan) && p.plan.t - m.time < lead + 0.03) { done.add(p.plan); if (Math.min(...window.__log.hits) >= 2 && Math.random() < (p.index ? 0.65 : 0.1)) continue; /* once both have proved they can hit, let balls go so points end */ window.__log.swings++; void window.phoneSwing(p.index, p.plan.stroke === 'overhead' ? 'smash' : p.plan.stroke); }
    }, 4);
  }, (takes.forehand.peakAt - 1000) / 1000);

  const t0 = Date.now();
  // Points end at random and CI renders in software, so allow far longer than the usual minute.
  while (Date.now() - t0 < 150000 && !(await host.evaluate(() => window.ace.match.phase === 'match-over'))) await sleep(400);
  const r = await host.evaluate(() => ({ phase: window.ace.match.phase, winner: window.ace.match.score.winner, log: window.__log, traces: window.ace.traces, loss: [0, 1].map((i) => { const s = window.ace.link.seats.get(i).stats; return { received: s.received, lost: s.lost, rtt: s.rtt, jitter: s.jitter }; }) }));
  console.log('  ' + JSON.stringify(r.log), JSON.stringify(r.loss));
  check(r.phase === 'match-over' && r.winner !== null, `full match finished in ${Math.round((Date.now() - t0) / 1000)} s (${r.phase}, hits ${r.log.hits.join('-')}, swings ${r.log.swings})`);
  const rally = await host.evaluate(() => window.__rally);
  check(rally.length > 2 && rally.every((x) => x < 5), `after the serve, phones recognise real strokes again (${rally.join()})`);
  check(r.log.hits[0] > 1 && r.log.hits[1] > 1, `each phone hit with its own player (${r.log.hits.join('-')}, misses ${JSON.stringify(r.log.whiffs)})`);
  const avg = (k) => (r.traces.reduce((a, x) => a + (x[k] ?? 0), 0) / r.traces.length).toFixed(1);
  console.log(`  measured on this machine (loopback, not Wi-Fi): peak-to-send ${avg('ageMs')} ms, RTT ${avg('rtt')} ms, receive-to-simulation ${avg('toSimMs')} ms, receive-to-frame ${avg('toFrameMs')} ms`);
  await host.getByRole('button', { name: 'Rematch' }).waitFor({ timeout: 9000 });
  if (process.env.SHOTS) await host.screenshot({ path: process.env.SHOTS + '/results.png' });
  await host.getByRole('button', { name: 'Rematch' }).click();
  await waitMatch(host);
  check((await host.evaluate(() => window.ace.match.score.points.join())) === '0,0', 'rematch starts clean with the same phones');
  check(errors.length === 0, 'no page errors ' + errors.slice(0, 3).join(' | '));
} finally { await b.close(); srv.stop(); }
