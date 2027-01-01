// Dev helper: node scripts/closeup.mjs <outDir>  -> close frames of real strokes, to judge animation.
import { chromium } from 'playwright';
const b = await chromium.launch({ args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--mute-audio'] });
const p = await b.newPage({ viewport: { width: 420, height: 420 } });
await p.goto('http://localhost:5173/?debug'); await p.waitForTimeout(2500);
await p.evaluate(() => { document.querySelector('.layer').style.display = document.querySelector('.diag').style.display = 'none'; window.ace.start({ mode: 'cpu', sources: ['cpu', 'cpu'], surface: 'hard', chars: ['ines', 'theo'], outfits: [2, 1] }); window.__cam = true; });
const shots = [];
for (let n = 0; n < 8; n++) {
  // Freeze time at chosen moments of a stroke, then look from the side.
  const offset = [-0.25, -0.03, 0.02, 0.2][n % 4];
  await p.evaluate(async (o) => { const s = window.ace; await new Promise((done) => { const i = setInterval(() => { const m = s.match, pl = m.players[0]; const t = pl.swing?.contact ?? (o < -0.1 ? pl.plan?.t : undefined); if (t !== undefined && m.time >= t + o && m.time < t + o + 0.05) { clearInterval(i); window.aceStore.getState().set({ paused: 'user' }); done(); } }, 2); }); }, offset);
  await p.waitForTimeout(700); shots.push(await p.screenshot({ type: 'jpeg', quality: 85 }));
  await p.evaluate(() => window.aceStore.getState().set({ paused: null })); await p.waitForTimeout(n % 4 === 3 ? 900 : 5);
}
await p.setViewportSize({ width: 1680, height: 840 });
await p.setContent('<body style="margin:0;display:grid;grid-template-columns:repeat(4,420px)">' + shots.map((s) => `<img src="data:image/jpeg;base64,${s.toString('base64')}">`).join(''));
await p.screenshot({ path: process.argv[2] + '/strokes.png' }); await b.close();
