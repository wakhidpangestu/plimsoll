import { useState } from 'react';
import { isAddress, parseEventLogs, type Address } from 'viem';

import { DEMO_ERC20, FACTORY, LOANS, deployment } from '../config.ts';
import { Hull } from '../hull.tsx';
import {
  confidentialTokenAbi,
  isZero,
  sealedTokensAbi,
  plimsollAbi,
  testTokenAbi,
  fmt,
  pct,
  publicClient,
  same,
  short,
  span,
} from '../plimsoll.ts';
import { ActionNote, Field, LimitWords, parseAmount, useAction, useLoad } from '../ui.tsx';
import { useWallet } from '../wallet.tsx';

const WINDOWS = [
  [86_400, 'Day'],
  [3_600, 'Hour'],
  [600, '10 minutes, for testing'],
] as const;
const DAYS = [7, 30, 90, 180, 365];
const CONFIRM = 'Confirm in your wallet';

const ZERO_LEFT = 'Not enough tokens in this wallet for that amount.';
interface Token {
  erc20: Address;
  /** The sealed version. Missing until the project creates it. */
  wrapper?: Address;
  symbol: string;
  decimals: number;
  /** In 6-decimal units, like every amount in a loan. */
  supply: bigint;
}

/** Accepts a plain ERC-20 or its sealed version. */
async function findToken(address: Address): Promise<Token> {
  const factory = { address: FACTORY, abi: sealedTokensAbi } as const;
  const erc20 = (await publicClient.readContract({ ...factory, functionName: 'isSealed', args: [address] }))
    ? await publicClient.readContract({ address, abi: confidentialTokenAbi, functionName: 'underlying' })
    : address;
  const t = { address: erc20, abi: testTokenAbi } as const;
  const [symbol, decimals, supply, wrapper] = await Promise.all([
    publicClient.readContract({ ...t, functionName: 'symbol' }),
    publicClient.readContract({ ...t, functionName: 'decimals' }),
    publicClient.readContract({ ...t, functionName: 'totalSupply' }),
    publicClient.readContract({ ...factory, functionName: 'sealedOf', args: [erc20] }),
  ]).catch(() => {
    throw new Error('There is no ERC-20 token at this address on this chain.');
  });
  if (decimals < 6) throw new Error('Tokens with fewer than 6 decimals are not supported.');
  return {
    erc20,
    wrapper: isZero(wrapper) ? undefined : wrapper,
    symbol: symbol.slice(0, 12),
    decimals,
    supply: supply / 10n ** BigInt(decimals - 6),
  };
}

/** In order. The first match of the running step is lit while the offer is being made. */
const ASKS: [RegExp, string][] = [
  [/let the wrapper take/, 'let the sealed version take your tokens'],
  [/wrap .* so its balance/, 'wrap them, so the balance can be sealed'],
  [/move the sealed tokens/, 'let Plimsoll move them for one hour'],
  [/Encrypting|make the offer/, 'make the offer, with the terms encrypted'],
];

export default function NewLoan() {
  const { address, wallet, wrongChain, connect, switchChain, send } = useWallet();
  const a = useAction();
  const [own, setOwn] = useState(false);
  const [tokenAt, setTokenAt] = useState('');
  const [desk, setDesk] = useState('');
  const [principal, setPrincipal] = useState('2,000,000');
  const [quota, setQuota] = useState('100,000');
  const [ceiling, setCeiling] = useState('150,000');
  const [windowSec, setWindow] = useState(86_400);
  const [days, setDays] = useState(30);
  const [venues, setVenues] = useState([{ account: '', erc20: true }]);
  const [tried, setTried] = useState(false);
  const typed = tokenAt.trim();
  const token = useLoad<Token | undefined>(async () => {
    if (!deployment) return undefined;
    if (own) return isAddress(typed) ? findToken(typed) : undefined;
    return findToken(DEMO_ERC20);
  }, [own, typed]);
  const tk = own && !isAddress(typed) ? undefined : token.data;
  const held = useLoad(async () => {
    if (!own || !address || !tk) return undefined;
    const raw = await publicClient.readContract({
      address: tk.erc20,
      abi: testTokenAbi,
      functionName: 'balanceOf',
      args: [address],
    });
    return raw / 10n ** BigInt(tk.decimals - 6);
  }, [own, address, tk?.erc20]).data;
  const symbol = tk?.symbol ?? (own ? 'tokens' : 'DEMO');

  const p = parseAmount(principal);
  const q = parseAmount(quota);
  const c = parseAmount(ceiling);
  const err = {
    token: !own ? undefined : !isAddress(typed) ? 'Enter your token’s address.' : token.error,
    desk: !isAddress(desk.trim())
      ? 'Enter the desk’s wallet address.'
      : same(desk.trim(), address)
        ? 'The desk must be a different account.'
        : undefined,
    principal: !p
      ? 'Enter how many tokens to lend.'
      : own && held !== undefined && p > held
        ? `You hold ${fmt(held)} ${symbol}.`
        : undefined,
    quota: !q ? 'Enter a quota.' : c && q > c ? 'The quota cannot be above the public ceiling.' : undefined,
    ceiling: !c ? 'Enter a ceiling.' : undefined,
    venues:
      venues.some((v) => !isAddress(v.account.trim())) ||
      new Set(venues.map((v) => v.account.trim().toLowerCase())).size !== venues.length
        ? 'Each venue needs its own valid address.'
        : undefined,
  };
  const valid = !Object.values(err).some(Boolean);
  const show = (e?: string) => (tried ? e : undefined);

  const submit = () =>
    a.run(async (say) => {
      if (!tk) throw new Error('The token is still loading. Try again in a moment.');
      const erc20 = { address: tk.erc20, abi: testTokenAbi };
      const need = p! * 10n ** BigInt(tk.decimals - 6);
      const balance = () => publicClient.readContract({ ...erc20, functionName: 'balanceOf', args: [address!] });
      let have = await balance();
      if (have < need) {
        if (own) throw new Error(ZERO_LEFT);
        for (; have < need; have = await balance()) {
          say(`${CONFIRM}: take free DEMO test tokens`);
          await send({ ...erc20, functionName: 'faucet', args: [] });
        }
      }
      let wrapper = tk.wrapper;
      if (!wrapper) {
        say(`${CONFIRM}: create the sealed version of ${symbol}. This happens once per token, for everyone`);
        const factory = { address: FACTORY, abi: sealedTokensAbi };
        await send({ ...factory, functionName: 'create', args: [tk.erc20] });
        wrapper = await publicClient.readContract({ ...factory, functionName: 'sealedOf', args: [tk.erc20] });
        token.reload();
      }
      const conf = { address: wrapper, abi: confidentialTokenAbi };
      say(`${CONFIRM}: let the wrapper take your ${symbol}`);
      await send({ ...erc20, functionName: 'approve', args: [wrapper, need] });
      say(`${CONFIRM}: wrap ${symbol} so its balance can be sealed`);
      await send({ ...conf, functionName: 'wrap', args: [address!, need] });
      if (!(await publicClient.readContract({ ...conf, functionName: 'isOperator', args: [address!, LOANS] }))) {
        say(`${CONFIRM}: let Plimsoll move the sealed tokens for one hour`);
        await send({ ...conf, functionName: 'setOperator', args: [LOANS, Math.floor(Date.now() / 1000) + 3600] });
      }
      say('Encrypting the terms in your browser. The first time can take a few minutes while Zama’s key downloads');
      const { encrypt } = await import('../fhe.ts');
      const e = await encrypt(wallet!, [p!, q!]);
      say(`${CONFIRM}: make the offer`);
      const terms = { token: wrapper, desk: desk.trim() as Address, ceiling: c!, windowSec, termSec: days * 86_400 };
      const hash = await send({
        address: LOANS,
        abi: plimsollAbi,
        functionName: 'offer',
        args: [
          terms,
          venues.map((v) => ({ account: v.account.trim() as Address, erc20: v.erc20 })),
          e.h[0]!,
          e.h[1]!,
          e.proof,
        ],
      });
      const r = await publicClient.getTransactionReceipt({ hash });
      const [ev] = parseEventLogs({ abi: plimsollAbi, eventName: 'Offered', logs: r.logs });
      window.location.hash = `#/loans/${ev!.args.id}`;
    });

  const supply = tk?.supply ?? 0n;
  const rounds = p && q ? Number((p + q - 1n) / q) : 0;
  const slots = Math.floor((days * 86_400) / windowSec);
  return (
    <div className="grid gap-x-16 gap-y-12 pt-14 lg:grid-cols-[1.2fr_1fr] md:pt-20">
      <form
        noValidate
        className="space-y-7"
        onSubmit={(e) => {
          e.preventDefault();
          setTried(true);
          if (valid) void submit();
        }}
      >
        <div>
          <h1 className="h1">Offer a loan</h1>
          <p className="mt-3 text-lg text-dim">You need test BNB for gas. Nothing is final until the desk accepts.</p>
        </div>
        <fieldset>
          <legend className="mb-1.5 font-medium">Token</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                [false, 'DEMO', 'Free test token. You get it on the way.'],
                [true, 'Your own token', 'Any ERC-20 on this chain.'],
              ] as const
            ).map(([v, name, text]) => (
              <label
                key={name}
                className={`flex cursor-pointer items-start gap-3 rounded-md border p-4 ${own === v ? 'border-ink bg-raise' : 'border-line-2'}`}
              >
                <input
                  type="radio"
                  name="token"
                  checked={own === v}
                  onChange={() => setOwn(v)}
                  className="mt-1.5 h-4 w-4 accent-[var(--color-ink)]"
                />
                <span>
                  <span className="block font-medium">{name}</span>
                  <span className="text-[0.95rem] text-dim">{text}</span>
                </span>
              </label>
            ))}
          </div>
          {own && (
            <div className="mt-4">
              <Field
                label="Token address"
                error={isAddress(typed) ? token.error : show(err.token)}
                hint={
                  !tk
                    ? 'The plain ERC-20, or its sealed version if it has one.'
                    : tk.wrapper
                      ? `${tk.symbol}, with a sealed version at ${short(tk.wrapper)}.`
                      : `${tk.symbol}. The first loan also creates its sealed version: fully backed, no admin, one for everyone. Tokens that take a fee on transfer or rebase do not work.`
                }
              >
                <input
                  className="field"
                  placeholder="0x…"
                  value={tokenAt}
                  onChange={(e) => setTokenAt(e.target.value)}
                  aria-invalid={!!(isAddress(typed) ? token.error : show(err.token))}
                />
              </Field>
            </div>
          )}
        </fieldset>
        <Field
          label="Desk"
          hint="The market maker’s wallet. Only this account can accept and release."
          error={show(err.desk)}
        >
          <input
            className="field"
            placeholder="0x…"
            value={desk}
            onChange={(e) => setDesk(e.target.value)}
            aria-invalid={!!show(err.desk)}
          />
        </Field>
        <fieldset className="plate space-y-6 p-6 sm:p-7">
          <legend className="float-left mb-4 text-xl font-medium">Sealed: only you and the desk can read these</legend>
          <div className="clear-both grid gap-5 sm:grid-cols-2">
            <Field
              label="Tokens to lend"
              error={show(err.principal)}
              hint={own && held !== undefined ? `You hold ${fmt(held)} ${symbol}.` : undefined}
            >
              <input
                className="field"
                inputMode="decimal"
                value={principal}
                onChange={(e) => setPrincipal(e.target.value)}
                aria-invalid={!!show(err.principal)}
              />
            </Field>
            <Field label={`Quota per ${span(windowSec)}`} error={q && c && q > c ? err.quota : show(err.quota)}>
              <input
                className="field"
                inputMode="decimal"
                value={quota}
                onChange={(e) => setQuota(e.target.value)}
                aria-invalid={!!(q && c && q > c) || !!show(err.quota)}
              />
            </Field>
          </div>
          {rounds > 0 && (
            <p className="text-[0.95rem] text-soft">
              {rounds <= slots
                ? `The desk needs at least ${span(rounds * windowSec).replace(/^(day|hour)$/, 'one $1')} to move everything.`
                : 'The term ends before the desk could move everything. Whatever is left goes back to you.'}
            </p>
          )}
        </fieldset>
        <fieldset className="space-y-6">
          <legend className="mb-4 text-xl font-medium">Public: everyone can read these</legend>
          <div className="grid gap-5 sm:grid-cols-3">
            <Field
              label="Ceiling"
              error={show(err.ceiling)}
              hint={c && supply ? `${pct(c, supply)} of supply` : undefined}
            >
              <input
                className="field"
                inputMode="decimal"
                value={ceiling}
                onChange={(e) => setCeiling(e.target.value)}
                aria-invalid={!!show(err.ceiling)}
              />
            </Field>
            <Field label="Per">
              <select className="field" value={windowSec} onChange={(e) => setWindow(Number(e.target.value))}>
                {WINDOWS.map(([s, t]) => (
                  <option key={s} value={s}>
                    {t}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Term">
              <select className="field" value={days} onChange={(e) => setDays(Number(e.target.value))}>
                {DAYS.map((d) => (
                  <option key={d} value={d}>
                    {d} days
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div>
            <p className="mb-1.5 font-medium">Venues</p>
            <p className="mb-3 text-[0.92rem] text-dim">
              The only places tokens can go. Exchanges need plain ERC-20, which makes each amount public when it is
              paid.
            </p>
            <ul className="space-y-3">
              {venues.map((v, i) => (
                <li key={i} className="grid gap-2 sm:grid-cols-[1fr_13rem_auto]">
                  <input
                    className="field"
                    placeholder="0x…"
                    aria-label={`Venue ${i + 1} address`}
                    value={v.account}
                    onChange={(e) => setVenues(venues.map((x, j) => (j === i ? { ...x, account: e.target.value } : x)))}
                  />
                  <select
                    className="field"
                    aria-label={`Venue ${i + 1} payout`}
                    value={v.erc20 ? 'e' : 'c'}
                    onChange={(e) =>
                      setVenues(venues.map((x, j) => (j === i ? { ...x, erc20: e.target.value === 'e' } : x)))
                    }
                  >
                    <option value="e">Plain ERC-20</option>
                    <option value="c">Confidential</option>
                  </select>
                  {venues.length > 1 && (
                    <button
                      type="button"
                      className="link min-h-11 cursor-pointer px-2 text-left"
                      onClick={() => setVenues(venues.filter((_, j) => j !== i))}
                    >
                      Remove
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {show(err.venues) && <p className="mt-2 text-[0.92rem] text-limit">{err.venues}</p>}
            {venues.length < 8 && (
              <button
                type="button"
                className="btn btn-line btn-sm mt-3"
                onClick={() => setVenues([...venues, { account: '', erc20: true }])}
              >
                Add a venue
              </button>
            )}
          </div>
        </fieldset>
        <div>
          {!address ? (
            <button type="button" className="btn btn-solid" onClick={connect}>
              Connect a wallet to continue
            </button>
          ) : wrongChain ? (
            <button
              type="button"
              className="btn btn-solid"
              onClick={() => a.run(async () => void (await switchChain()))}
            >
              Switch to BSC Testnet
            </button>
          ) : (
            <button className="btn btn-solid" disabled={!!a.busy || !deployment}>
              Encrypt and offer
            </button>
          )}
          <div className="mt-3">
            <ActionNote a={a} />
          </div>
        </div>
      </form>

      <aside className="lg:sticky lg:top-24 lg:self-start">
        <h2 className="mb-5 text-2xl">What holders will see</h2>
        <Hull
          l={{ ceiling: c ?? 1n, symbol, windowSec, supply, slot: 0n, lastSlot: 0n }}
          below={210}
          mark="sm"
          className="min-h-[330px] rounded-lg"
          under={
            <div className="pl-5 pr-32 pt-4 sm:pl-6">
              {c ? (
                <LimitWords l={{ ceiling: c, symbol, windowSec, supply, slot: 0n, lastSlot: 0n }} />
              ) : (
                <p className="text-soft">Enter a ceiling to see it here.</p>
              )}
            </div>
          }
        />
        <h3 className="mt-9 text-xl">Your wallet will ask you to</h3>
        <ol className="asks mt-3">
          {ASKS.map(([re, text]) => (
            <li key={text} data-now={!!a.busy && re.test(a.busy)}>
              {text}
            </li>
          ))}
        </ol>
        <p className="mt-7 text-dim">
          The ceiling holds for every stretch of that length, wherever it starts. Once the desk accepts, neither side
          can change the terms.
        </p>
      </aside>
    </div>
  );
}
