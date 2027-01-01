import react from '@vitejs/plugin-react';
import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

/** So a QR shown on localhost during development points at an address a phone can reach. */
const lan = () =>
  Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254'))?.address ?? '';

const build = Date.now().toString(36);

export default defineConfig(({ command }) => ({
  // Relative base: the same build works on a GitHub Pages sub-path and on a Worker root.
  base: './',
  plugins: [react(), { name: 'version', generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build }) }); } }],
  define: { __BUILD__: JSON.stringify(command === 'build' ? build : ''), __LAN_IP__: JSON.stringify(command === 'serve' ? lan() : '') },
  server: {
    host: true,
    proxy: { '/api': { target: 'http://127.0.0.1:8787', ws: true } },
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        controller: resolve(import.meta.dirname, 'controller/index.html'),
        lab: resolve(import.meta.dirname, 'motion-lab/index.html'),
      },
    },
  },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
}));
