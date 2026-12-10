// Bundles the bot server into dist/ for the desktop app (Electron).
//   npm run build
import { build } from 'esbuild';
import fs from 'node:fs';

fs.mkdirSync('dist', { recursive: true });

await build({
  entryPoints: ['src/server.ts'],
  outfile: 'dist/server.cjs',
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  // playwright ships its own files/binaries and is loaded from node_modules at runtime
  external: ['playwright', 'playwright-core', 'playwright-core-camoufox'],
  logLevel: 'warning',
  // the desktop app passes these paths via env vars, so import.meta.url is never used there
  logOverride: { 'empty-import-meta': 'silent' },
});

// the recorder injects this file into pages as-is
fs.copyFileSync('src/recorder/inject.js', 'dist/inject.js');

console.log('Built dist/server.cjs + dist/inject.js');
