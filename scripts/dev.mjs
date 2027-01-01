// Room server on :8787 and the game with hot reload on :5173 (Vite proxies /api to the server).
import { mkdirSync } from 'node:fs';
import { start, VITE, WRANGLER } from './procs.mjs';
mkdirSync('dist', { recursive: true }); // wrangler requires the assets folder to exist
start(WRANGLER, ['dev', '--port', '8787'], { stdio: ['ignore', 'ignore', 'inherit'] });
start(VITE, []);
