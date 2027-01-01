// Runs the end-to-end suites in parallel against the production build. E2E_URL=https://... targets a deployment.
import { spawn } from 'node:child_process';
const run = (f) => new Promise((done) => { const p = spawn(process.execPath, ['--no-warnings', `tests/e2e/${f}.mjs`]); let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d)); p.on('close', (code) => { console.log(`${code ? 'FAIL' : 'PASS'} ${f}\n${out}`); done(code); }); });
const codes = await Promise.all(['match', 'resilience', 'screens', 'direct'].map(run));
process.exit(codes.some(Boolean) ? 1 : 0);
