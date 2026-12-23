/**
 * Writes Vercel's Build Output: the static app plus one function for /api. Everything the function needs is bundled into
 * one file, so there is nothing to install on the server. https://vercel.com/docs/build-output-api
 */
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { build } from 'vite';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const out = at('../../.vercel/output');
const fn = `${out}/functions/api.func`;

await rm(out, { recursive: true, force: true });
await mkdir(fn, { recursive: true });
await cp(at('../dist'), `${out}/static`, { recursive: true });
await build({
  root: at('..'),
  configFile: at('../vite.config.ts'),
  logLevel: 'warn',
  publicDir: false,
  ssr: { noExternal: true, target: 'node' },
  build: {
    ssr: at('./node.ts'),
    outDir: fn,
    emptyOutDir: false,
    minify: true,
    rollupOptions: { output: { entryFileNames: 'index.mjs', codeSplitting: false } },
  },
});
const json = (path, value) => writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
await json(`${fn}/.vc-config.json`, {
  runtime: 'nodejs22.x',
  handler: 'index.mjs',
  launcherType: 'Nodejs',
  shouldAddHelpers: false,
  maxDuration: 20,
});
const secure = {
  'content-security-policy':
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' https: wss:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'cross-origin-opener-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'referrer-policy': 'no-referrer',
  'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
};
await json(`${out}/config.json`, {
  version: 3,
  routes: [
    { src: '/(api(?:/.*)?)', dest: '/api?path=/$1' },
    { src: '/assets/.*', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true },
    { src: '/.*', headers: secure, continue: true },
    { handle: 'filesystem' },
    { src: '/[^.]*', dest: '/index.html' },
  ],
});
console.log('wrote .vercel/output');
