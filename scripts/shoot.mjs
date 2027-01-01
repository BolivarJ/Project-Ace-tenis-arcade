// Dev helper: node scripts/shoot.mjs <outDir> [url]  -> screenshots of the main screens.
import { chromium } from 'playwright';
const out = process.argv[2], url = process.argv[3] ?? 'http://localhost:5173/';
const b = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1440, height: 810 } });
const log = []; p.on('console', (m) => ['error', 'warning'].includes(m.type()) && log.push(m.text().slice(0, 240))); p.on('pageerror', (e) => log.push('PAGEERROR ' + e.message));
await p.goto(url); await p.waitForTimeout(4500); await p.screenshot({ path: `${out}/menu.png` });
await p.evaluate(() => { window.ace.start({ mode: 'versus', sources: ['cpu', 'cpu'], surface: 'hard', chars: ['mara', 'kofi'], outfits: [0, 1] }); });
await p.waitForTimeout(1200); await p.screenshot({ path: `${out}/intro.png` });
await p.waitForTimeout(4200); await p.screenshot({ path: `${out}/split1.png` });
await p.waitForTimeout(1700); await p.screenshot({ path: `${out}/split2.png` });
await p.evaluate(() => { window.ace.start({ mode: 'cpu', sources: ['cpu', 'cpu'], surface: 'clay', chars: ['bruno', 'yuki'], outfits: [3, 4] }); });
await p.waitForTimeout(6400); await p.screenshot({ path: `${out}/single.png` });
console.log(JSON.stringify(await p.evaluate(() => ({ fps: document.querySelector('.diag')?.innerText }))));
console.log([...new Set(log)].join('\n'));
await b.close();
