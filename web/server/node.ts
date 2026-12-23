/** Node's request and response around the fetch-style handler. Used by Vercel, `vite dev` and `vite preview`. */
import type { IncomingMessage, ServerResponse } from 'node:http';

import { handle } from './handler.ts';

export default async function (req: IncomingMessage, res: ServerResponse) {
  const r = await handle(new Request(`http://localhost${req.url ?? '/'}`, { method: req.method ?? 'GET' }));
  res.statusCode = r.status;
  r.headers.forEach((v, k) => res.setHeader(k, v));
  res.end(req.method === 'HEAD' ? undefined : await r.text());
}
