import { fileURLToPath } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Connect, type Plugin } from 'vite';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/** Serves /api from the same handler that runs in production. */
const api: Plugin = {
  name: 'plimsoll-api',
  configureServer(s) {
    s.middlewares.use((req, res, next) =>
      req.url?.startsWith('/api')
        ? void s.ssrLoadModule('/server/node.ts').then((m) => m.default(req, res), next)
        : next(),
    );
  },
  async configurePreviewServer(s) {
    const file = here('./dist-server/node.js');
    const m = (await import(file).catch(() => undefined)) as { default: Connect.SimpleHandleFunction } | undefined;
    if (m) s.middlewares.use((req, res, next) => (req.url?.startsWith('/api') ? m.default(req, res) : next()));
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), api],
  // Only PLIMSOLL_PUBLIC_* reaches the bundle.
  envPrefix: 'PLIMSOLL_PUBLIC_',
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@zama-fhe/sdk'] },
  server: {
    host: 'localhost',
    port: 5173,
    strictPort: true,
    // The dev server may read this app, core, the docs and the public deployment records, never the repo root (.env lives there).
    fs: { strict: true, allow: [here('.'), here('../deployments'), here('../docs'), here('../core')] },
  },
  preview: { host: 'localhost', port: 5173, strictPort: true },
});
