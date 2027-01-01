import { spawn, spawnSync } from 'node:child_process';
const kids = [];
/** Starts a Node CLI from node_modules without a shell, so it can be stopped reliably on every OS. */
export function start(script, args, opts = {}) {
  const p = spawn(process.execPath, [script, ...args], { stdio: 'inherit', ...opts });
  kids.push(p); p.on('exit', (code) => { if (!stopping) stop(code ?? 1); });
  return p;
}
let stopping = false;
export function stop(code = 0) {
  if (stopping) return; stopping = true;
  for (const k of kids) if (k.exitCode === null) { if (process.platform === 'win32') spawnSync('taskkill', ['/F', '/T', '/PID', String(k.pid)], { stdio: 'ignore' }); else k.kill('SIGTERM'); }
  process.exit(code);
}
process.on('SIGINT', () => stop()); process.on('SIGTERM', () => stop());
export const WRANGLER = 'node_modules/wrangler/bin/wrangler.js', VITE = 'node_modules/vite/bin/vite.js';
export async function waitFor(url, ms = 30000) { const end = Date.now() + ms; while (Date.now() < end) { try { if ((await fetch(url)).ok) return; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 200)); } throw new Error(`${url} did not start`); }
