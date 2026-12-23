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

export default function Loans({ q }: { q?: string }) {
  const { data, error, reload } = useLoad(async () => (deployment ? listLoans(q ? 200 : 24) : []), [q]);
  const shown = q ? data?.filter((l) => mentions(l, q)) : data;
  return (
    <>
      <div className="grid gap-x-16 gap-y-8 pb-12 pt-14 lg:grid-cols-[1fr_1.3fr] lg:items-end">
        <div>
          <h1 className="h2">{q ? 'Token check' : 'Loans'}</h1>
          <p className="mt-3 max-w-[30rem] text-lg text-dim">
            Everything here is what any stranger can read from the chain.
          </p>
        </div>
        <CheckForm key={q} value={q} />
      </div>
      {q && shown && (
        <div className="mb-14 border-t border-line pt-10">
          <Answer q={q} loans={shown} />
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
      {!data && !error && <p className="border-t border-line py-6 text-dim">Reading loans from the chain…</p>}
      {!q && data?.length === 0 && (
        <p className="border-t border-line py-6 text-dim">
          No loans on this chain yet.{' '}
          <a className="link" href="#/new">
            Offer the first one
          </a>
        </p>
      )}
      <ul className="border-b border-line empty:hidden">
        {shown?.map((l) => (
          <li key={l.id.toString()} className="border-t border-line">
            <a
              href={`#/loans/${l.id}`}
              className="grid grid-cols-[3.5rem_1fr] gap-x-6 gap-y-2 py-6 transition-colors hover:bg-raise sm:grid-cols-[4rem_1.2fr_1.4fr_1fr] sm:items-baseline sm:px-3"
            >
              <span className="num row-span-3 text-2xl sm:row-span-1">{l.id.toString()}</span>
              <span className="text-lg">
                <StatusText l={l} />
                {l.cleanThrough > 0n && !l.overLimitProven && (
                  <span className="block text-[0.95rem] text-dim">
                    Proven inside its quota until{' '}
                    {new Date(cleanUntil(l) * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}
                  </span>
                )}
              </span>
              <span>
                <span className="num">{fmt(l.ceiling)}</span> {l.symbol} in {anyWindow(l.windowSec)}, at most
                {l.supply > 0n && (
                  <span className="block text-[0.95rem] text-dim">{pct(l.ceiling, l.supply)} of supply</span>
                )}
              </span>
              <span className="text-dim sm:text-right">
                Desk <span className="num">{short(l.desk)}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}
