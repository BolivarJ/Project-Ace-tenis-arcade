// Every menu entry works, keyboard play works, and phone layouts fit small screens.
import { check, createRoom, enableMotion, launch, openHost, openPhone, server, sleep } from './harness.mjs';
const srv = await server(8795), b = await launch(), errors = [], S = process.env.SHOTS;
const shot = (p, n) => S && p.screenshot({ path: `${S}/${n}.png` });
try {
  const host = await openHost(b, srv.url, errors);
  await sleep(1200);
  for (const [name, file] of [['Customization', 'custom'], ['Settings', 'settings'], ['Training', 'training'], ['Play', 'play']]) {
    await host.getByRole('button', { name: new RegExp('^' + name) }).click();
    await host.getByRole('heading', { level: 1 }).waitFor(); await sleep(900); await shot(host, file);
    if (name === 'Customization') { await host.getByText('Kofi').first().click(); await host.getByText('Ink').click(); check((await host.evaluate(() => JSON.parse(localStorage.getItem('ace:prefs')).state.outfits[0])) === 4, 'customization is saved'); }
    if (name === 'Settings') { await host.getByText('Español').click(); await host.getByText('Pantalla dividida').waitFor(); await host.getByText('English').click(); check(true, 'language switches live'); }
    await host.keyboard.press('Escape'); await host.getByRole('button', { name: /^Play/ }).waitFor();
  }
  check(true, 'all menu entries open and return');

  await host.getByRole('button', { name: /^Play/ }).click();
  await host.getByText('Keyboard', { exact: true }).click(); await host.getByText('Terra Rossa').click();
  await host.getByRole('button', { name: 'Start match' }).click();
  await host.waitForFunction(() => window.ace.config.mode === 'cpu' && window.ace.match.phase !== 'intro', null, { timeout: 8000 });
  await host.evaluate(() => { const seen = new WeakSet(); let s = -1; setInterval(() => { const m = window.ace.match, p = m.players[0], k = () => dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' })); if (m.server === p && m.phase === 'serve' && m.time - m.phaseAt > 0.8 && s !== m.phaseAt) { s = m.phaseAt; k(); } if (m.server === p && m.phase === 'toss' && m.time - m.phaseAt > 1) k(); if (m.phase === 'rally' && p.plan && !seen.has(p.plan) && p.plan.t - m.time < 0.02) { seen.add(p.plan); k(); } }, 5); });
  await host.waitForFunction(() => window.ace.stats[0].hits >= 3, null, { timeout: 40000 });
  await shot(host, 'clay'); check(true, 'keyboard player rallies against the computer on clay');
  await host.keyboard.press('Escape'); await host.getByRole('button', { name: 'Resume' }).waitFor();
  const t = await host.evaluate(() => window.ace.match.time); await sleep(300);
  check(t === (await host.evaluate(() => window.ace.match.time)), 'pause freezes the simulation'); await shot(host, 'pause');
  await host.getByRole('button', { name: 'Leave match' }).click();

  await host.getByRole('button', { name: /^Training/ }).click(); await host.getByText('Garden Club').click();
  await host.getByRole('button', { name: 'Start training' }).click();
  await host.waitForFunction(() => window.ace.config.mode === 'training' && window.ace.match.training.points > 0, null, { timeout: 30000 });
  await shot(host, 'training-live'); check(true, 'training feeds balls and scores targets');
  await host.keyboard.press('Escape'); await host.getByRole('button', { name: 'Leave match' }).click();

  const code = await createRoom(host); await sleep(500); await shot(host, 'lobby');
  for (const [device, tag] of [['Pixel 7 landscape', 'land'], ['iPhone SE', 'small'], ['Galaxy S9+', 'port']]) {
    const p = await openPhone(b, srv.url, code, { device, errors });
    const fits = (sel) => p.evaluate((q) => { const r = document.querySelector(q).getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 && r.height >= 44; }, sel);
    await shot(p, `phone-safety-${tag}`);
    await p.locator('.go').scrollIntoViewIfNeeded();
    await enableMotion(p);
    check(await fits('.go'), `${device}: Ready button fully on screen and large enough`);
    await shot(p, `phone-${tag}`);
    await p.getByRole('button', { name: 'Options' }).click(); await p.getByRole('button', { name: 'Recalibrate' }).click();
    await p.getByRole('button', { name: 'Ready', exact: true }).waitFor({ timeout: 6000 });
    await p.getByRole('button', { name: 'Options' }).click(); await p.getByRole('button', { name: 'Disconnect' }).click();
    await host.waitForFunction(() => window.ace.room?.players.length === 0); await p.context().close();
  }
  check(true, 'recalibrate and disconnect work, freeing the seat');

  // Touch: a second finger must not steal or duplicate the swipe in progress.
  const q = await openPhone(b, srv.url, code, { errors, motion: false });
  await q.getByRole('button', { name: 'Turn on motion' }).click(); await q.getByRole('button', { name: 'Play with swipes' }).click({ timeout: 6000 });
  await q.getByRole('button', { name: 'Ready', exact: true }).waitFor({ timeout: 8000 }); // the seat is taken: nothing but swings changes the pad now
  const n = await q.evaluate(async () => { const pad = document.querySelector('.swipe'); let count = 0; new MutationObserver(() => count++).observe(document.querySelector('.racket'), { childList: true }); pad.setPointerCapture = () => {}; const ev = (t, id, x, y) => pad.dispatchEvent(new PointerEvent(t, { pointerId: id, clientX: x, clientY: y, bubbles: true })); ev('pointerdown', 1, 500, 200); ev('pointerdown', 2, 100, 100); ev('pointermove', 2, 400, 100); ev('pointermove', 1, 300, 200); ev('pointermove', 1, 200, 200); ev('pointerup', 2, 400, 100); ev('pointerup', 1, 200, 200); await new Promise((r) => setTimeout(r, 200)); return [count, document.querySelector('.flash b')?.textContent]; });
  check(n[1] === 'Forehand' && n[0] === 1, `multitouch: two fingers still make one swing (${n})`);
  check(errors.length === 0, 'no page errors ' + errors.slice(0, 3).join(' | '));
} finally { await b.close(); srv.stop(); }
