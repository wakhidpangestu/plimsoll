/**
 * The public API. One stateless function: it reads the chain and answers. No database, no key, no secret.
 *
 *   GET /api/loans/<id>           the public side of one loan
 *   GET /api/check/<address>      every loan of a token, project or market maker, and the most that can leave in a day
 *   GET /api/badge/<token>.svg    the same number as an image, for a project's own site
 */
import { createPublicClient, fallback, http, isAddress, type Address } from 'viem';

import {
  conductText,
  fmt,
  mentions,
  pct,
  plimsoll,
  publicJson,
  same,
  worstDay,
  type Loan,
  type Reader,
} from '../../core/index.ts';
import { LOANS, RPCS, chain, deployment } from '../src/config.ts';

const client = createPublicClient({
  chain,
  transport: fallback(RPCS.map((u) => http(u, { timeout: 6000 }))),
  batch: { multicall: !!chain.contracts?.multicall3 },
});
const { getLoan, listLoans } = plimsoll(client as unknown as Reader, LOANS);

const headers = {
  'access-control-allow-origin': '*',
  'cache-control': 'public, max-age=15, s-maxage=30, stale-while-revalidate=300',
  'x-content-type-options': 'nosniff',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body, null, 2), {
    status,
    headers: {
      ...headers,
      'content-type': 'application/json; charset=utf-8',
      ...(status === 200 ? {} : { 'cache-control': 'no-store' }),
    },
  });

/** Ten seconds of memory per instance, so a burst of badge views costs one read. */
let memo: { at: number; loans: Promise<Loan[]> } | undefined;
function all() {
  if (!memo || Date.now() - memo.at > 10_000) {
    const loans = listLoans(500);
    memo = { at: Date.now(), loans };
    loans.catch(() => (memo = undefined));
  }
  return memo!.loans;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export function badge(left: string, right: string, hot: boolean) {
  const w = (s: string) => Math.round(s.length * 7.1 + 24);
  const [a, b] = [w(left) + 14, w(right)];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${a + b}" height="30" viewBox="0 0 ${a + b} 30" role="img" aria-label="${esc(`${left}: ${right}`)}"><title>${esc(`${left}: ${right}`)}</title><rect width="${a + b}" height="30" rx="7" fill="#0b0d0e"/><rect x=".5" y=".5" width="${a + b - 1}" height="29" rx="6.500" fill="none" stroke="#fff" stroke-opacity=".16"/><circle cx="17" cy="15" r="5.500" fill="#000" stroke="#ff4f24" stroke-width="1.800"/><path d="M8 15h18" stroke="#ff4f24" stroke-width="1.800"/><g font-family="ui-sans-serif,system-ui,Segoe UI,Helvetica,Arial,sans-serif" font-size="12.500"><text x="31" y="19.300" fill="#c9cfd0" textLength="${a - 40}" lengthAdjust="spacingAndGlyphs">${esc(left)}</text><text x="${a}" y="19.300" font-weight="600" fill="${hot ? '#ff4f24' : '#f2f4f4'}" textLength="${b - 14}" lengthAdjust="spacingAndGlyphs">${esc(right)}</text></g></svg>`;
}
const svg = (body: string, status = 200) =>
  new Response(body, {
    status,
    headers: {
      ...headers,
      'content-type': 'image/svg+xml; charset=utf-8',
      'content-security-policy': "default-src 'none'",
    },
  });

function summary(address: string, loans: Loan[]) {
  const mine = loans.filter((l) => mentions(l, address));
  const ofToken = mine.filter((l) => same(l.underlying, address) || same(l.token, address));
  const first = ofToken[0];
  const cap = worstDay(ofToken);
  const most = first?.supply && cap > first.supply ? first.supply : cap;
  return { mine, first, most, stopped: ofToken.filter((l) => l.overLimitProven).length };
}

export async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'GET' && req.method !== 'HEAD') return json({ error: 'Only GET is supported.' }, 405);
  const url = new URL(req.url);
  // Vercel may hand over the rewritten URL, which carries the original path as a parameter.
  const path = url.pathname === '/api' ? (url.searchParams.get('path') ?? '/api') : url.pathname;
  const [, api, kind = '', raw = ''] = path.split('/');
  if (api !== 'api') return json({ error: 'Not found.' }, 404);
  if (!deployment) return json({ error: 'The contracts are not on this chain yet.' }, 503);
  try {
    if (kind === '')
      return json({
        chainId: chain.id,
        contract: LOANS,
        endpoints: ['/api/loans/{id}', '/api/check/{address}', '/api/badge/{token}.svg'],
      });
    if (kind === 'loans') {
      if (!/^\d{1,12}$/.test(raw)) return json({ error: 'A loan id is a number.' }, 400);
      const l = await getLoan(BigInt(raw));
      return l
        ? json({ chainId: chain.id, contract: LOANS, ...publicJson(l), conductText: conductText(l) })
        : json({ error: 'There is no such loan.' }, 404);
    }
    const address = raw.replace(/\.svg$/, '') as Address;
    if (kind !== 'check' && kind !== 'badge') return json({ error: 'Not found.' }, 404);
    if (!isAddress(address, { strict: false })) return json({ error: 'That is not an address.' }, 400);
    const s = summary(address, await all());
    if (kind === 'badge') {
      if (!s.first) return svg(badge('Market maker loans', 'none on Plimsoll', false));
      return svg(
        badge(
          'Can leave in 24h',
          s.most ? `at most ${fmt(s.most, 0)} ${s.first.symbol}` : `0 ${s.first.symbol}`,
          s.most > 0n,
        ),
      );
    }
    return json({
      chainId: chain.id,
      contract: LOANS,
      address,
      mostPerDay: s.first
        ? {
            amount: fmt(s.most).replace(/,/g, ''),
            symbol: s.first.symbol,
            shareOfSupply: pct(s.most, s.first.supply) || null,
          }
        : null,
      stoppedLoans: s.stopped,
      loans: s.mine.map(publicJson),
      note: 'Covers Plimsoll loans only. Tokens lent elsewhere are not visible here.',
    });
  } catch {
    // The reason can name an RPC endpoint, so it stays in the server log.
    return json({ error: 'The chain did not answer. Try again in a moment.' }, 502);
  }
}
