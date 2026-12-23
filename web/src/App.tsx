import { useEffect, useState } from 'react';

import { LOCAL, REPO, deployment } from './config.ts';
import { short } from './plimsoll.ts';
import Docs from './pages/Docs.tsx';
import Home from './pages/Home.tsx';
import LoanPage from './pages/Loan.tsx';
import Loans from './pages/Loans.tsx';
import NewLoan from './pages/NewLoan.tsx';

import { useRoute } from './ui.tsx';
import { explain, useWallet } from './wallet.tsx';

const NAV = [
  ['', 'Home', 'M4 11 12 4l8 7v9h-5v-6H9v6H4z'],
  ['loans', 'Loans', 'M4 6h16M4 12h16M4 18h10'],
  ['docs', 'Docs', 'M6 3h9l4 4v14H6zM14 3v5h5M9.5 13h6M9.5 17h6'],
] as const;

function Connect() {
  const w = useWallet();
  const [err, setErr] = useState<string>();
  useEffect(() => {
    if (!err) return;
    const t = setTimeout(() => setErr(undefined), 6000);
    return () => clearTimeout(t);
  }, [err]);
  const go = (f: () => Promise<void>) => () => f().catch((e) => setErr(explain(e)));
  return (
    <div className="relative">
      {!w.address ? (
        <button className="btn btn-line btn-sm" onClick={go(w.connect)}>
          Connect wallet
        </button>
      ) : w.wrongChain ? (
        <button className="btn btn-sm border border-limit text-limit" onClick={go(w.switchChain)}>
          Switch to BSC Testnet
        </button>
      ) : (
        <button className="btn btn-line btn-sm num" onClick={w.disconnect} title="Disconnect">
          {short(w.address)}
        </button>
      )}
      {err && (
        <p
          role="alert"
          className="absolute right-0 top-full z-50 mt-2 w-72 rounded-md border border-line-2 bg-raise-2 p-3 text-[0.92rem]"
        >
          {err}
        </p>
      )}
    </div>
  );
}

export default function App() {
  const [first = '', sub = '', rest = ''] = useRoute();
  const page = first === 'privacy' ? 'docs' : first;
  useEffect(() => {
    document.title =
      page === 'loans'
        ? sub === 'of'
          ? 'Token check · Plimsoll'
          : sub
            ? `Loan ${sub} · Plimsoll`
            : 'Loans · Plimsoll'
        : page === 'new'
          ? 'New loan · Plimsoll'
          : page === 'docs'
            ? 'Docs · Plimsoll'
            : 'Plimsoll: private terms, public limits';
  }, [page, sub]);
  const cur = page === 'new' ? 'new' : page;
  return (
    <>
      <a
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:bg-ink focus:px-4 focus:py-2 focus:text-ground"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b border-line bg-ground/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1240px] items-center gap-8 px-5 sm:px-8">
          <a href="#/" className="flex items-center gap-2 text-xl font-medium tracking-tight">
            <img src="/mark.webp" alt="" width={40} height={40} className="-my-1" />
            Plimsoll
          </a>
          <nav aria-label="Main" className="hidden gap-7 md:flex">
            {NAV.slice(1).map(([p, label]) => (
              <a
                key={p}
                href={`#/${p}`}
                aria-current={cur === p ? 'page' : undefined}
                className={cur === p ? 'text-ink' : 'text-dim hover:text-ink'}
              >
                {label}
              </a>
            ))}
            <a href={REPO} target="_blank" rel="noreferrer" className="text-dim hover:text-ink">
              Code
            </a>
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <a href="#/new" className="btn btn-line btn-sm hidden md:inline-flex">
              Offer a loan
            </a>
            <Connect />
          </div>
        </div>
      </header>

      {!deployment && (
        <p className="border-b border-line bg-raise px-5 py-3 text-center text-[0.95rem] sm:px-8">
          The contracts are not on BSC Testnet yet, so live loans are switched off on this build.
        </p>
      )}

      <main id="main" tabIndex={-1} className="mx-auto max-w-[1240px] px-5 pb-36 sm:px-8 md:pb-24">
        {page === 'loans' ? (
          sub === 'of' ? (
            <Loans key={rest} q={rest} />
          ) : sub ? (
            <LoanPage key={sub} id={sub} />
          ) : (
            <Loans />
          )
        ) : page === 'new' ? (
          <NewLoan />
        ) : page === 'docs' ? (
          <Docs name={first === 'privacy' ? 'privacy' : sub} at={rest} />
        ) : (
          <Home />
        )}
      </main>

      <footer className="border-t border-line pb-32 md:pb-0">
        <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-x-8 gap-y-2 px-5 py-8 text-[0.95rem] text-dim sm:px-8">
          <p>Testnet software. Not audited. {LOCAL ? 'Local chain.' : 'BNB Smart Chain Testnet (97).'}</p>
          <p className="flex gap-6">
            <a className="link" href={REPO} target="_blank" rel="noreferrer">
              GitHub
            </a>
            <a className="link" href="https://x.com/KerbSec" target="_blank" rel="noreferrer">
              X
            </a>
          </p>
        </div>
      </footer>

      <nav
        aria-label="Main, phone"
        className="fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-50 flex items-center gap-2.5 md:hidden"
      >
        <ul className="dock flex h-[60px] flex-1 items-center rounded-full p-1.5">
          {NAV.map(([p, label, d]) => (
            <li key={label} className="h-full flex-1">
              <a
                href={`#/${p}`}
                aria-current={cur === p ? 'page' : undefined}
                className={`flex h-full flex-col items-center justify-center rounded-full text-[0.72rem] leading-4 ${cur === p ? 'bg-white/15 text-ink' : 'text-[#d2d1cc]'}`}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="20"
                  height="20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  aria-hidden
                >
                  <path d={d} />
                </svg>
                {label}
              </a>
            </li>
          ))}
        </ul>
        <a
          href="#/new"
          aria-label="Offer a loan"
          className={`grid h-[60px] w-[60px] place-items-center rounded-full ${cur === 'new' ? 'bg-limit text-ground' : 'bg-ink text-ground'}`}
        >
          <svg
            viewBox="0 0 24 24"
            width="24"
            height="24"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
        </a>
      </nav>
    </>
  );
}
