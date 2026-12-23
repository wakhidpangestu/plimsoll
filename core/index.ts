/**
 * Everything needed to read Plimsoll, with no dependencies. The web app, the API and the keeper all use this file.
 * It takes any viem public client, or anything else with the same `readContract`.
 */
import type { Address, Hex } from 'viem';

import { confidentialTokenAbi } from './abi/confidentialToken.ts';
import { plimsollAbi } from './abi/plimsoll.ts';
import { sealedTokensAbi } from './abi/sealedTokens.ts';
import { testTokenAbi } from './abi/testToken.ts';

export { confidentialTokenAbi, plimsollAbi, sealedTokensAbi, testTokenAbi };

export interface Reader {
  readContract(args: {
    address: Address;
    abi: readonly unknown[];
    functionName: string;
    args?: readonly unknown[];
  }): Promise<unknown>;
}

/** A window is six slots. See `SLOTS` in the contract. */
export const SLOTS = 6;
export const DECIMALS = 6;
export type Status = 'Offered' | 'Active' | 'Closed' | 'Cancelled';
const STATUS = ['None', 'Offered', 'Active', 'Closed', 'Cancelled'] as const;

export const SEALED = ['principal', 'quota', 'stock', 'usedInWindow', 'released', 'returned', 'stopped'] as const;
export type SealedKey = (typeof SEALED)[number];

export interface Loan {
  id: bigint;
  token: Address;
  /** The project's plain ERC-20 behind the sealed token. */
  underlying: Address;
  symbol: string;
  /** Total supply of the project's token, in the same 6-decimal units as the loan. */
  supply: bigint;
  project: Address;
  desk: Address;
  ceiling: bigint;
  windowSec: number;
  termSec: number;
  status: Status;
  paused: boolean;
  overLimitProven: boolean;
  returnProven: boolean;
  startedAt: number;
  maturity: number;
  /** The slot the contract last saw, and the slot it would see now. */
  lastSlot: bigint;
  slot: bigint;
  /** Slots proven clean, from the start. */
  cleanThrough: bigint;
  sealed: Record<SealedKey, Hex>;
  venues: { account: Address; erc20: boolean }[];
  readers: Address[];
  pending: { conduct: Hex; through: bigint; fullReturn: Hex };
}

export const isZero = (h: string) => /^0x0*$/.test(h);
export const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

export function plimsoll(client: Reader, address: Address) {
  const read = <T>(functionName: string, args: unknown[] = []) =>
    client.readContract({ address, abi: plimsollAbi, functionName, args }) as Promise<T>;

  const tokens = new Map<Address, Promise<{ underlying: Address; symbol: string; supply: bigint }>>();
  function infoOf(token: Address) {
    let p = tokens.get(token);
    if (!p) {
      p = (async () => {
        const t = { address: token, abi: confidentialTokenAbi };
        const [underlying, rate] = (await Promise.all([
          client.readContract({ ...t, functionName: 'underlying' }),
          client.readContract({ ...t, functionName: 'rate' }),
        ])) as [Address, bigint];
        const u = { address: underlying, abi: testTokenAbi };
        const [symbol, supply] = (await Promise.all([
          client.readContract({ ...u, functionName: 'symbol' }),
          client.readContract({ ...u, functionName: 'totalSupply' }),
        ])) as [string, bigint];
        return { underlying, symbol: symbol.replace(/[^\w.$-]/g, '').slice(0, 12) || 'tokens', supply: supply / rate };
      })().catch(() => {
        tokens.delete(token);
        return { underlying: token, symbol: 'tokens', supply: 0n };
      });
      tokens.set(token, p);
    }
    return p;
  }

  async function getLoan(id: bigint): Promise<Loan | undefined> {
    type Raw = Omit<Loan, 'status' | 'startedAt'> & Record<SealedKey, Hex> & { status: number; startedAt: bigint };
    const [l, venues, readers, maturity, slot, pending] = await Promise.all([
      read<Raw>('loanOf', [id]),
      read<Loan['venues']>('venuesOf', [id]),
      read<Address[]>('readersOf', [id]),
      read<bigint>('maturityOf', [id]),
      read<bigint>('slotOf', [id]),
      read<[Hex, bigint, Hex]>('pendingProofs', [id]),
    ]);
    if (!l.status) return undefined;
    return {
      id,
      ...(await infoOf(l.token)),
      token: l.token,
      project: l.project,
      desk: l.desk,
      ceiling: l.ceiling,
      windowSec: l.windowSec,
      termSec: l.termSec,
      status: STATUS[l.status] as Status,
      paused: l.paused,
      overLimitProven: l.overLimitProven,
      returnProven: l.returnProven,
      startedAt: Number(l.startedAt),
      maturity: Number(maturity),
      lastSlot: l.lastSlot,
      slot,
      cleanThrough: l.cleanThrough,
      sealed: Object.fromEntries(SEALED.map((k) => [k, l[k]])) as Loan['sealed'],
      venues: [...venues],
      readers: [...readers],
      pending: { conduct: pending[0], through: pending[1], fullReturn: pending[2] },
    };
  }

  /** Newest first. */
  async function listLoans(max = 24): Promise<Loan[]> {
    const n = await read<bigint>('loanCount');
    const ids = Array.from({ length: Math.min(Number(n), max) }, (_, i) => n - BigInt(i));
    const out: Loan[] = [];
    for (let i = 0; i < ids.length; i += 12)
      out.push(...(await Promise.all(ids.slice(i, i + 12).map(getLoan))).filter((l): l is Loan => !!l));
    return out;
  }

  return { getLoan, listLoans };
}

// ------------------------------------------------------------------ what a loan means

/** Has the desk asked for more than its quota since the last proof? Anyone may ask once a slot has ended. */
export const canProveConduct = (l: Loan) =>
  !l.overLimitProven && (l.status === 'Closed' ? l.lastSlot : l.status === 'Active' ? l.slot : 0n) > l.cleanThrough;

/** The moment up to which the desk is proven to have stayed inside its quota. */
export const cleanUntil = (l: Loan) =>
  Math.min(l.startedAt + (Number(l.cleanThrough) * l.windowSec) / SLOTS, l.maturity || Infinity);

/** The most that can leave in any 24 hours, over all running loans given. Holds from any second to any second. */
export const worstDay = (loans: Loan[], now = Date.now() / 1000) =>
  loans
    .filter((l) => l.status === 'Active' && !l.overLimitProven && now < l.maturity)
    .reduce((sum, l) => sum + l.ceiling * BigInt(Math.ceil(86_400 / l.windowSec)), 0n);

export const mentions = (l: Loan, a: string) => [l.token, l.underlying, l.project, l.desk].some((x) => same(x, a));

// ------------------------------------------------------------------ words and numbers

export const fmt = (v: bigint, digits?: number) => {
  const n = Number(v) / 10 ** DECIMALS;
  return n.toLocaleString('en-US', { maximumFractionDigits: digits ?? (v % 1_000_000n ? 6 : 0) });
};
export const pct = (part: bigint, whole: bigint) => {
  if (!whole) return '';
  const p = (Number(part) / Number(whole)) * 100;
  return `${p >= 1 ? p.toFixed(1).replace(/\.0$/, '') : p ? p.toPrecision(2).replace(/\.?0+$/, '') : '0'}%`;
};
export const span = (sec: number) => {
  const say = (n: number, unit: string) => (n === 1 ? unit : `${n} ${unit}s`);
  if (sec % 86_400 === 0) return say(sec / 86_400, 'day');
  if (sec % 3600 === 0) return say(sec / 3600, 'hour');
  return say(Math.round(sec / 60), 'minute');
};
/** "in any 24 hours" is what the contract promises, from any second to any second. */
export const anyWindow = (sec: number) => (sec === 86_400 ? 'any 24 hours' : `any ${span(sec)}`);
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const day = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);
const minute = (t: number) => `${new Date(t * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

export const conductText = (l: Loan) =>
  l.overLimitProven
    ? 'proven over quota, stopped'
    : l.cleanThrough
      ? `proven inside quota until ${minute(cleanUntil(l))}`
      : 'no proof yet';

/** What an exchange or a holder can be told about a loan without opening it. */
export const publicSummary = (l: Loan, url: string, network: string) =>
  [
    `Plimsoll loan ${l.id} on ${network}`,
    `Token: ${l.symbol} ${l.underlying}`,
    `Project: ${l.project}`,
    `Market maker: ${l.desk}`,
    `Limit: never more than ${fmt(l.ceiling)} ${l.symbol} in ${anyWindow(l.windowSec)}${l.supply ? ` (${pct(l.ceiling, l.supply)} of supply)` : ''}`,
    `Tokens may go to: ${l.venues.map((v) => `${v.account} (${v.erc20 ? 'plain ERC-20' : 'confidential'})`).join(', ')}`,
    `Term: ${l.startedAt ? `${day(l.startedAt)} to ${day(l.maturity)}` : `${span(l.termSec)} from acceptance`}`,
    `Status: ${l.status}${l.paused ? ', paused' : ''}`,
    `Conduct: ${conductText(l)}`,
    ...(l.status === 'Closed' ? [`Return: ${l.returnProven ? 'proven in full' : 'not proven'}`] : []),
    'Amount lent and quota: encrypted. The project can add your account as a reader.',
    `Check it: ${url}`,
  ].join('\n');

/** The public side of a loan as JSON. Amounts are whole tokens as decimal strings. */
export const publicJson = (l: Loan) => ({
  id: Number(l.id),
  status: l.status.toLowerCase(),
  paused: l.paused,
  token: { symbol: l.symbol, erc20: l.underlying, sealed: l.token },
  project: l.project,
  desk: l.desk,
  ceiling: {
    amount: fmt(l.ceiling).replace(/,/g, ''),
    windowSeconds: l.windowSec,
    shareOfSupply: pct(l.ceiling, l.supply) || null,
  },
  venues: l.venues.map((v) => ({ account: v.account, payout: v.erc20 ? 'erc20' : 'confidential' })),
  startedAt: l.startedAt ? new Date(l.startedAt * 1000).toISOString() : null,
  endsAt: l.maturity ? new Date(l.maturity * 1000).toISOString() : null,
  conduct: {
    overLimitProven: l.overLimitProven,
    cleanUntil: !l.overLimitProven && l.cleanThrough ? new Date(cleanUntil(l) * 1000).toISOString() : null,
  },
  returnProven: l.returnProven,
  sealed: ['principal', 'quota', 'stock', 'usedInWindow', 'released', 'returned', 'stopped'],
});
