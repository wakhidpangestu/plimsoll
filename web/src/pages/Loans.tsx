import { useState } from 'react';
import { getAddress, isAddress } from 'viem';

import { deployment } from '../config.ts';
import { anyWindow, cleanUntil, fmt, listLoans, mentions, pct, same, short, worstDay, type Loan } from '../plimsoll.ts';
import { Addr, Copy, StatusText, useLoad } from '../ui.tsx';

export function CheckForm({ value = '' }: { value?: string }) {
  const [q, setQ] = useState(value);
  const [tried, setTried] = useState(false);
  const bad = tried && !isAddress(q.trim());
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (isAddress(q.trim())) window.location.hash = `#/loans/of/${getAddress(q.trim())}`;
      }}
    >
      <label htmlFor="check" className="mb-2 block font-medium">
        Token, project or market maker address
      </label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          id="check"
          className="field flex-1"
          placeholder="0x…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-invalid={bad}
          aria-describedby="check-note"
        />
        <button className="btn btn-solid">Check</button>
      </div>
      <p id="check-note" className="mt-2 text-[0.92rem] text-dim">
        {bad ? (
          <span className="text-limit">That is not an address. It starts with 0x and has 42 characters.</span>
        ) : (
          'No wallet needed.'
        )}{' '}
        {deployment && (
          <button
            type="button"
            className="link cursor-pointer"
            onClick={() => (window.location.hash = `#/loans/of/${deployment!.contracts.TestProjectToken!.address}`)}
          >
            Try the demo token
          </button>
        )}
      </p>
    </form>
  );
}

function Answer({ q, loans }: { q: string; loans: Loan[] }) {
  const ofToken = loans.filter((l) => same(q, l.underlying) || same(q, l.token));
  if (!loans.length)
    return (
      <p className="text-xl">
        No Plimsoll loan mentions <Addr a={q} />. That does not mean there is no loan. Ask the project whether it lends
        tokens to a market maker, and under what limit.
      </p>
    );
  if (!ofToken.length)
    return (
      <p className="text-xl">
        <Addr a={q} /> takes part in {loans.length} {loans.length === 1 ? 'loan' : 'loans'}, listed below.
      </p>
    );
  const { symbol, supply } = ofToken[0]!;
  const sum = worstDay(ofToken);
  const day = supply && sum > supply ? supply : sum;
  const over = ofToken.filter((l) => l.overLimitProven).length;
  return (
    <div>
      <p className="max-w-[24ch] text-[clamp(1.7rem,3.6vw,2.8rem)] font-medium leading-[1.12] tracking-[-0.035em]">
        {day ? (
          <>
            At most{' '}
            <span className="text-limit">
              {fmt(day)} {symbol}
            </span>{' '}
            can leave these vaults in any 24 hours
            {supply > 0n && <>, {pct(day, supply)} of supply</>}.
          </>
        ) : (
          <>No {symbol} can leave a Plimsoll vault right now.</>
        )}
      </p>
      <p className="mt-4 max-w-[42rem] text-soft">
        This is the worst case over all running loans, from any second to any second.
        {over > 0 && ` ${over} ${over === 1 ? 'loan was' : 'loans were'} stopped after going over quota.`} Tokens lent
        outside Plimsoll are not covered.
      </p>
      <Badge token={ofToken[0]!.underlying} />
    </div>
  );
}

/** For the project's own site: the same number, always current. */
function Badge({ token }: { token: string }) {
  const src = `${window.location.origin}/api/badge/${token}.svg`;
  const page = `${window.location.origin}/#/loans/of/${token}`;
  const [ok, setOk] = useState(true);
  if (!ok) return null;
  return (
    <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
      <img src={src} height={30} alt="Badge with the most that can leave in 24 hours" onError={() => setOk(false)} />
      <Copy
        text={`<a href="${page}"><img src="${src}" height="30" alt="Market maker loan limit, checked on-chain"></a>`}
      >
        Copy for your site
      </Copy>
      <a className="link text-[0.95rem] text-dim" href={`/api/check/${token}`} target="_blank" rel="noreferrer">
        As JSON
      </a>
    </div>
  );
}

/** The mark on the hull, used as a state: a line while it holds, filled once it was crossed. */
function Mark({ l }: { l: Loan }) {
  const over = l.overLimitProven;
  const wait = l.status === 'Offered';
  const done = l.status === 'Closed' || l.status === 'Cancelled';
  const ink = over ? 'var(--color-limit)' : done || wait ? 'var(--color-faint)' : 'var(--color-ink)';
  return (
    <svg viewBox="0 0 44 44" width="44" height="44" fill="none" strokeWidth="2.4" aria-hidden className="shrink-0">
      <circle
        cx="22"
        cy="22"
        r="12"
        stroke={ink}
        strokeDasharray={wait ? '3.5 4.04' : undefined}
        fill={over ? 'var(--color-limit)' : 'none'}
      />
      {l.returnProven && !over ? (
        <path d="m16.5 22.5 4 4 7.5-8.5" stroke="var(--color-ink)" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <path d="M3 22h38" stroke={over ? 'var(--color-ground)' : wait || done ? ink : 'var(--color-limit)'} />
      )}
    </svg>
  );
}

const KINDS = {
  All: () => true,
  Running: (l: Loan) => l.status === 'Active' && !l.overLimitProven,
  'Went over': (l: Loan) => l.overLimitProven,
  Waiting: (l: Loan) => l.status === 'Offered',
  Closed: (l: Loan) => (l.status === 'Closed' || l.status === 'Cancelled') && !l.overLimitProven,
} as const;

export default function Loans({ q }: { q?: string }) {
  const { data, error, reload } = useLoad(async () => (deployment ? listLoans(q ? 200 : 24) : []), [q]);
  const [kind, setKind] = useState<keyof typeof KINDS>('All');
  const mine = q ? data?.filter((l) => mentions(l, q)) : data;
  const shown = mine?.filter(KINDS[kind]);
  return (
    <>
      <div className="grid gap-x-16 gap-y-8 pb-12 pt-14 md:pt-20 lg:grid-cols-[1fr_1.3fr] lg:items-end">
        <div>
          <h1 className="h1">{q ? 'Token check' : 'Loans'}</h1>
          <p className="mt-3 max-w-[30rem] text-lg text-dim">
            Everything here is what any stranger can read from the chain.
          </p>
        </div>
        <CheckForm key={q} value={q} />
      </div>
      {q && mine && (
        <div className="mb-14 border-t border-line pt-10">
          <Answer q={q} loans={mine} />
        </div>
      )}
      {error && (
        <p className="border-t border-line py-6 text-limit">
          {error}{' '}
          <button className="link cursor-pointer" onClick={reload}>
            Try again
          </button>
        </p>
      )}
      {!data && !error && (
        <div aria-busy>
          <p className="sr-only">Reading loans from the chain…</p>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="ghost mb-3 h-[104px] rounded-xl" />
          ))}
        </div>
      )}
      {!q && data?.length === 0 && (
        <p className="border-t border-line py-6 text-dim">
          No loans on this chain yet.{' '}
          <a className="link" href="#/new">
            Offer the first one
          </a>
        </p>
      )}
      {mine && mine.length > 1 && (
        <div className="-mx-5 mb-5 flex gap-2 overflow-x-auto px-5 pb-1 sm:mx-0 sm:px-0" role="group" aria-label="Show">
          {(Object.keys(KINDS) as (keyof typeof KINDS)[]).map((k) => {
            const n = mine.filter(KINDS[k]).length;
            if (!n) return null;
            return (
              <button
                key={k}
                className={`btn btn-sm rounded-full ${kind === k ? 'btn-solid' : 'btn-line'}`}
                aria-pressed={kind === k}
                onClick={() => setKind(k)}
              >
                {k} <span className={`num ${kind === k ? '' : 'text-dim'}`}>{n}</span>
              </button>
            );
          })}
        </div>
      )}
      <ul className="space-y-3">
        {shown?.map((l) => (
          <li key={l.id.toString()}>
            <a
              href={`#/loans/${l.id}`}
              className="plate plate-link grid grid-cols-[44px_1fr] items-center gap-x-4 gap-y-3 p-4 sm:p-5 md:grid-cols-[44px_1.15fr_1.35fr_auto_20px] md:gap-x-6"
            >
              <Mark l={l} />
              <span className="text-lg leading-snug">
                <span className="inline-block" style={{ viewTransitionName: `loan-${l.id}` }}>
                  <span className="font-medium">Loan {l.id.toString()}</span>
                </span>
                <span className="mx-2 text-faint" aria-hidden>
                  /
                </span>
                <StatusText l={l} />
                {l.cleanThrough > 0n && !l.overLimitProven && (
                  <span className="block text-[0.95rem] text-dim">
                    Proven inside its quota until{' '}
                    {new Date(cleanUntil(l) * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}
                  </span>
                )}
              </span>
              <span className="col-start-2 md:col-start-auto">
                <span className="num text-lg">{fmt(l.ceiling)}</span> {l.symbol} in {anyWindow(l.windowSec)}, at most
                {l.supply > 0n && (
                  <span className="block text-[0.95rem] text-dim">{pct(l.ceiling, l.supply)} of supply</span>
                )}
              </span>
              <span className="col-start-2 text-[0.95rem] text-dim md:col-start-auto">
                Desk <span className="num">{short(l.desk)}</span>
              </span>
              <svg
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="plate-arrow hidden text-dim md:block"
                aria-hidden
              >
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}
