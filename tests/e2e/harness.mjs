// Shared helpers. Phones here are emulated browsers fed with SYNTHETIC sensor events through the real
// DeviceMotion listener, detector, WebRTC/WebSocket stack and room server. They are not physical phones.
import { spawn, spawnSync } from 'node:child_process';
import { chromium, devices, webkit } from 'playwright';
import { simulate } from '../../src/motion/simulator.ts';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const check = (ok, what) => { if (!ok) { if (process.env.GITHUB_ACTIONS) console.log('::error::FAILED: ' + what); throw new Error('FAILED: ' + what); } console.log('  ok  ' + what); };

export async function server(port) {
  if (process.env.E2E_URL) return { url: process.env.E2E_URL.replace(/\/?$/, '/'), stop() {} };
  const p = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--port', String(port), '--inspector-port', String(port + 1000), '--persist-to', `.wrangler/e2e-${port}`], { stdio: 'ignore', env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } });
  const url = `http://localhost:${port}/`;
  for (let i = 0; i < 150; i++) { try { if ((await fetch(url + 'api/health')).ok) break; } catch { /* starting */ } await sleep(200); }
  return { url, stop() { if (process.platform === 'win32') spawnSync('taskkill', ['/F', '/T', '/PID', String(p.pid)], { stdio: 'ignore' }); else p.kill('SIGTERM'); } };
}
export const launch = (engine = 'chromium') => engine === 'webkit' ? webkit.launch()
  : chromium.launch({ args: ['--mute-audio', '--ignore-gpu-blocklist', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []), '--disable-features=WebRtcHideLocalIpsWithMdns'] });

export async function openHost(browser, url, errors = [], viewport = { width: 1280, height: 720 }) {
  const page = await (await browser.newContext({ viewport, locale: 'en-US' })).newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', (e) => errors.push('host: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push('host console: ' + m.text()));
  await page.goto(url + '?debug');
  return page;
}
/** Plays raw samples as DeviceMotion/DeviceOrientation events in real time. */
const PLAYER = () => {
  let run = 0;
  window.__still = null;
  window.__play = (samples) => {
    const id = ++run, t0 = performance.now(); let i = 0;
    const fire = (s) => {
      if (s.ob != null) dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: s.ob, gamma: s.og }));
      dispatchEvent(new DeviceMotionEvent('devicemotion', { rotationRate: { alpha: s.alpha, beta: s.beta, gamma: s.gamma }, accelerationIncludingGravity: { x: s.ax, y: s.ay, z: s.az }, interval: 16 }));
    };
    const tick = () => {
      if (id !== run) return;
      while (i < samples.length && samples[i].t - samples[0].t <= performance.now() - t0) fire(samples[i++]);
      if (i >= samples.length) { clearInterval(h); if (window.__still) window.__play(window.__still); }
    };
    const h = setInterval(tick, 4);
  };
};
export async function openPhone(browser, url, code, { name = '', query = '', errors = [], device = 'Pixel 7 landscape', motion = true } = {}) {
  const ctx = await browser.newContext({ ...devices[device], locale: 'en-US' });
  // Chromium denies the motion prompt when automated, which is also how the denied path is tested.
  if (motion && browser.browserType().name() === 'chromium') await ctx.grantPermissions(['accelerometer', 'gyroscope']);
  await ctx.addInitScript(PLAYER);
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('phone: ' + e.message));
  await page.goto(`${url}controller/?r=${code}${query}`);
  if (name) await page.getByLabel('Name').fill(name);
  return page;
}
const still = simulate('idle', { yaw: 0.3 }, 1000, 0).samples;
/** Turns motion on with a resting phone, which calibrates it. */
export async function enableMotion(phone) {
  await phone.evaluate((s) => { window.__still = s; window.__play(s); }, still);
  await phone.getByRole('button', { name: 'Turn on motion' }).click();
  await phone.getByRole('button', { name: 'Ready', exact: true }).waitFor({ timeout: 8000 });
}
export const gesture = (name, o = {}) => simulate(name, { yaw: 0.3, ...o }, 1000, 0);
export const swing = (phone, name, o) => phone.evaluate((s) => window.__play(s), gesture(name, o).samples);
export const createRoom = async (host) => {
  await host.getByRole('button', { name: /^Multiplayer/ }).click();
  await host.getByRole('button', { name: 'Create room' }).click();
  await host.waitForFunction(() => window.ace.link?.code && document.querySelector('.qr svg'));
  return host.evaluate(() => window.ace.link.code);
};
export const waitMatch = (host, mode = 'versus') => host.waitForFunction((m) => window.ace.config.mode === m && window.ace.match.phase === 'serve', mode, { timeout: 15000 });
