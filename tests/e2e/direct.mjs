// A network where hidden ".local" addresses and public ones never connect: only granting permission gives a direct link.
import { chromium } from 'playwright';
import { check, server } from './harness.mjs';
const srv = await server(8797), b = await chromium.launch({ args: ['--use-fake-device-for-media-stream'] });
try {
  const h = await b.newPage(); await h.addInitScript(() => localStorage.setItem('ace:prefs', JSON.stringify({ version: 1, state: { lang: 'en' } }))); await h.goto(srv.url);
  await h.getByRole('button', { name: /^Multiplayer/ }).click(); await h.getByRole('button', { name: 'Create room' }).click();
  await h.waitForFunction(() => /^[A-Z0-9]{5}$/.test(document.querySelector('.code')?.textContent ?? ''));
  const c = await b.newContext({ viewport: { width: 390, height: 760 }, permissions: [] }), p = await c.newPage();
  await p.addInitScript(() => {
    window.sent = [];
    RTCPeerConnection.prototype.addIceCandidate = async function () {};
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (d) {
      if (typeof d === 'string' && d.includes('"ice"')) { const k = JSON.parse(d).data.c.candidate, kind = /\.local /.test(k) ? 'hidden' : / typ host/.test(k) ? 'local' : 'public'; window.sent.push(kind); if (kind !== 'local') return; }
      return send.call(this, d);
    };
  });
  await p.goto(`${srv.url}controller/?r=${await h.locator('.code').innerText()}&l=en`);
  await p.getByRole('button', { name: 'Turn on motion' }).click(); await p.getByRole('button', { name: 'Play with swipes' }).click(); await p.waitForTimeout(3000);
  check(/Via server/.test(await p.locator('.link').innerText()) && !(await p.evaluate(() => window.sent.includes('local'))), 'without permission the address stays hidden and the relay carries the game');
  await p.getByRole('button', { name: 'Options' }).click(); if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/direct.png` });
  await p.getByRole('button', { name: 'Try a direct link' }).click(); await p.getByText('Permission was not given').waitFor({ timeout: 4000 }); check(true, 'refusing permission is explained and the game goes on');
  await c.grantPermissions(['microphone'], { origin: new URL(srv.url).origin });
  await p.getByRole('button', { name: 'Try a direct link' }).click();
  await p.locator('.link', { hasText: 'Direct' }).waitFor({ timeout: 12000 }).catch(() => {});
  check(/Direct/.test(await p.locator('.link').innerText()), `with permission the link becomes direct (${await p.evaluate(() => [...new Set(window.sent)].join())})`);
} finally { await b.close(); srv.stop(); }
