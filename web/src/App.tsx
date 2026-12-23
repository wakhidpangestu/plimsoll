import { Suspense, lazy, useEffect } from 'react';

import { LOANS, LOCAL, REPO, addrUrl, deployment } from './config.ts';
import Home from './pages/Home.tsx';
import Loans from './pages/Loans.tsx';

import { useRoute } from './ui.tsx';
import { WalletButton, WalletMenu } from './walletmenu.tsx';

const NAV = [
  ['', 'Home', 'M4 11 12 4l8 7v9h-5v-6H9v6H4z'],
  ['loans', 'Loans', 'M4 6h16M4 12h16M4 18h10'],
  ['docs', 'Docs', 'M6 3h9l4 4v14H6zM14 3v5h5M9.5 13h6M9.5 17h6'],
] as const;

const LoanPage = lazy(() => import('./pages/Loan.tsx'));
const NewLoan = lazy(() => import('./pages/NewLoan.tsx'));
const Docs = lazy(() => import('./pages/Docs.tsx'));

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
            <WalletButton />
          </div>
        </div>
      </header>

      {!deployment && (
        <p className="border-b border-line bg-raise px-5 py-3 text-center text-[0.95rem] sm:px-8">
          The contracts are not on BSC Testnet yet, so live loans are switched off on this build.
        </p>
      )}

      <main id="main" tabIndex={-1} className={`mx-auto max-w-[1240px] px-5 sm:px-8 ${page === '' ? '' : 'pb-24'}`}>
        <Suspense fallback={<div className="min-h-dvh" />}>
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
        </Suspense>
      </main>

      <footer className="border-t border-line pb-32 md:pb-0">
        <div className="mx-auto grid max-w-[1240px] gap-x-16 gap-y-8 px-5 py-12 sm:px-8 md:grid-cols-[1fr_auto]">
          <div className="max-w-[30rem]">
            <p className="flex items-center gap-2 text-lg font-medium">
              <img src="/mark.webp" alt="" width={32} height={32} loading="lazy" />
              Plimsoll
            </p>
            <p className="mt-2 text-[0.95rem] text-dim">
              Testnet software, not audited. Runs on {LOCAL ? 'a local chain' : 'BNB Smart Chain Testnet (97)'} with
              Zama FHE.
            </p>
          </div>
          <ul className="grid grid-cols-2 gap-x-14 gap-y-1 text-[0.95rem] text-soft">
            {(
              [
                ['Loans', '#/loans'],
                ['GitHub', REPO],
                ['Guide', '#/docs/guide'],
                ['X', 'https://x.com/KerbSec'],
                ['Privacy and threats', '#/docs/privacy'],
                ...(LOCAL || !deployment ? [] : [['Contract on BscScan', addrUrl(LOANS)]]),
              ] as [string, string][]
            ).map(([label, href]) => (
              <li key={label}>
                <a
                  className="block py-1.5 hover:text-ink"
                  href={href}
                  {...(href[0] === '#' ? {} : { target: '_blank', rel: 'noreferrer' })}
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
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
      <WalletMenu />
    </>
  );
}
