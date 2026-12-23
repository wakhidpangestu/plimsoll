import { useMemo, useState } from 'react';

import { deployment } from '../config.ts';
import { Hull } from '../hull.tsx';
import { getLoan, type Loan, type Opened } from '../plimsoll.ts';
import { openLoan } from '../open.ts';
import { LimitWords, useAction, useLoad } from '../ui.tsx';
import { CheckForm } from './Loans.tsx';

/** Shown only when the live loan cannot be read, and labelled as an example. */
const EXAMPLE = {
  ceiling: 1_500_000_000_000n,
  symbol: 'DEMO',
  windowSec: 86_400,
  supply: 1_000_000_000_000_000n,
  slot: 0n,
  lastSlot: 0n,
};

function Hero() {
  const id = deployment?.loans.running;
  const { data: loan, error } = useLoad<Loan | undefined>(async () => (id ? getLoan(BigInt(id)) : undefined), [id]);
  const [opened, setOpened] = useState<Opened>();
  const a = useAction();
  return (
    <Hull
      l={loan ?? EXAMPLE}
      o={opened}
      below={268}
      className="bleed min-h-[calc(100svh-9.5rem)] md:min-h-[max(660px,min(calc(100svh-4rem),860px))]"
      under={
        <div className="mx-auto max-w-[1240px] px-5 pt-4 sm:px-8">
          <div className="max-w-[42rem] pr-20 md:max-w-[calc(56vw-2rem)] md:pr-0 xl:max-w-[38rem] 2xl:max-w-[42rem]">
            <LimitWords l={loan ?? EXAMPLE} o={opened} />
            {loan ? (
              <div
                className="mt-4 inline-flex rounded-lg border border-line-2 bg-ground/75 p-1"
                role="group"
                aria-label="Look at this loan as"
              >
                <button
                  className={`btn btn-sm ${opened ? 'text-soft' : 'btn-solid'}`}
                  aria-pressed={!opened}
                  onClick={() => setOpened(undefined)}
                >
                  Everyone
                </button>
                <button
                  className={`btn btn-sm ${opened ? 'btn-solid' : 'text-soft hover:text-ink'}`}
                  aria-pressed={!!opened}
                  disabled={!!a.busy}
                  onClick={() =>
                    a.run(async (say) => {
                      say('Asking Zama’s key network to decrypt for the reviewer');
                      setOpened(await openLoan(loan));
                    })
                  }
                >
                  Exchange reviewer
                </button>
              </div>
            ) : null}
            <p className="mt-3 text-[0.92rem] text-soft">
              {a.busy ? (
                `${a.busy}…`
              ) : a.note ? (
                <span className="text-limit">{a.note.text}</span>
              ) : loan ? (
                <>
                  <a className="link" href={`#/loans/${loan.id}`}>
                    Loan {loan.id.toString()}
                  </a>
                  , read from the chain just now
                </>
              ) : id && !error ? (
                'Reading the live loan…'
              ) : (
                'Example figures. The live loan is not available right now.'
              )}
            </p>
          </div>
        </div>
      }
    >
      <div className="mx-auto w-full max-w-[1240px] px-5 pb-8 pt-10 sm:px-8 sm:pt-16">
        <h1 className="display">
          Private terms.
          <br />
          Public limits.
        </h1>
        <p className="mt-6 max-w-[35rem] text-xl leading-8 text-soft">
          A vault for tokens lent to market makers. The contract stays sealed. How much can leave is public, and nobody
          can go past it.
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <a href="#/new" className="btn btn-solid">
            Offer a loan
          </a>
          <a
            href={deployment ? `#/loans/${deployment.loans.stopped}` : '#/loans'}
            className="btn btn-line bg-ground/40"
          >
            See a dump get stopped
          </a>
        </div>
      </div>
    </Hull>
  );
}

function CheckToken() {
  return (
    <section className="grid gap-x-16 gap-y-6 pt-24 lg:grid-cols-[1fr_1.3fr] lg:items-end">
      <h2 className="h2">Holding a token? See how fast its loans can reach the market.</h2>
      <CheckForm />
    </section>
  );
}

const HOURS = 21;
const DUMP = 70_000_000;
/** The GPS order flow, against one loan. Same rule as the contract: over the quota pays zero and stops the loan. */
function Replay() {
  const [quota, setQuota] = useState(2_500_000);
  const [patient, setPatient] = useState(false);
  const { naive, plimsoll, stoppedAt } = useMemo(() => {
    const perHour = patient ? quota / 20 : DUMP / HOURS;
    let used = 0;
    let stopped = false;
    let stoppedAt: number | undefined;
    const naive = [0];
    const plimsoll = [0];
    for (let h = 1; h <= HOURS; h++) {
      naive.push((DUMP / HOURS) * h);
      if (!stopped && perHour > quota - used + 1e-6) {
        if (!patient) {
          stopped = true;
          stoppedAt = h;
        }
      } else if (!stopped) used += perHour;
      plimsoll.push(used);
    }
    return { naive, plimsoll, stoppedAt };
  }, [quota, patient]);
  const W = 640;
  const H = 260;
  const path = (v: number[]) =>
    v.map((y, i) => `${i ? 'L' : 'M'}${(i / HOURS) * W} ${H - (y / DUMP) * (H - 12)}`).join('');
  const m = (n: number) => (n ? `${(n / 1e6).toLocaleString('en-US', { maximumFractionDigits: 1 })}M` : '0');
  return (
    <div className="grid gap-10 lg:grid-cols-[1.45fr_1fr] lg:gap-16">
      <figure>
        <svg
          viewBox={`0 -14 ${W} ${H + 40}`}
          className="w-full overflow-visible"
          role="img"
          aria-label={`Without Plimsoll ${m(DUMP)} tokens leave in 21 hours. With Plimsoll ${m(plimsoll.at(-1)!)} leave.`}
        >
          <line x1="0" x2={W} y1={H} y2={H} stroke="rgb(255 255 255 / .2)" />
          <path d={path(naive)} fill="none" stroke="var(--color-faint)" strokeWidth="2" strokeDasharray="5 5" />
          <path d={path(plimsoll)} fill="none" stroke="var(--color-ink)" strokeWidth="3" />
          <text x={W - 4} y={4} textAnchor="end" fill="var(--color-dim)" fontSize="15">
            What happened: {m(DUMP)}
          </text>
          <text
            x={W - 4}
            y={H - (plimsoll.at(-1)! / DUMP) * (H - 12) - 10}
            textAnchor="end"
            fill="var(--color-ink)"
            fontSize="15"
          >
            With this loan: {m(plimsoll.at(-1)!)}
          </text>
          <text x="0" y={H + 22} fill="var(--color-dim)" fontSize="14">
            Listing
          </text>
          <text x={W} y={H + 22} textAnchor="end" fill="var(--color-dim)" fontSize="14">
            21 hours later
          </text>
        </svg>
        <figcaption className="mt-4 text-[0.92rem] text-dim">
          Simulation. The total and the time are{' '}
          <a
            className="link"
            href="https://panews.io/articles/019d2884-19c0-72e0-ac8b-765b0fe84075"
            target="_blank"
            rel="noreferrer"
          >
            as reported by PANews
          </a>
          . The even hourly pace is ours.
        </figcaption>
      </figure>
      <div>
        <label htmlFor="quota" className="flex items-baseline justify-between">
          Private daily quota <span className="num text-xl">{m(quota)}</span>
        </label>
        <input
          id="quota"
          type="range"
          min={500_000}
          max={10_000_000}
          step={100_000}
          value={quota}
          onChange={(e) => setQuota(Number(e.target.value))}
        />
        <fieldset className="mt-6">
          <legend className="mb-2">The desk’s behaviour</legend>
          {(
            [
              [false, 'Dumps, as it did'],
              [true, 'Stays inside its quota'],
            ] as const
          ).map(([v, label]) => (
            <label key={label} className="flex min-h-11 cursor-pointer items-center gap-3">
              <input
                type="radio"
                name="desk"
                checked={patient === v}
                onChange={() => setPatient(v)}
                className="h-4 w-4 accent-[var(--color-limit)]"
              />
              {label}
            </label>
          ))}
        </fieldset>
        <p className="mt-6 border-t border-line pt-5 text-lg">
          {patient ? (
            <>The most it can move in that day is its quota, {m(quota)} tokens.</>
          ) : stoppedAt ? (
            <>
              Hour {stoppedAt}: the desk asks for more than it has left.{' '}
              <span className="text-limit">Nothing more moves, and the loan is stopped for good.</span> A few hours
              later, anyone can prove it.
            </>
          ) : (
            <>
              This quota is large enough for the whole flow. The public ceiling would have told holders that on day one.
            </>
          )}
        </p>
      </div>
    </div>
  );
}

const Source = ({ href, children }: { href: string; children: string }) => (
  <a className="link text-dim" href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
);

export default function Home() {
  return (
    <>
      <Hero />
      <CheckToken />

      <section className="mt-28 grid gap-x-16 gap-y-10 lg:grid-cols-[1fr_1.3fr]">
        <h2 className="h2">Holders find out about the loan when the price does.</h2>
        <div className="space-y-6 text-lg leading-8">
          <p>
            New tokens need liquidity, so the project lends part of its supply to a trading desk. In the GPS case the
            market maker sold 70 million tokens within 21 hours of listing.{' '}
            <Source href="https://panews.io/articles/019d2884-19c0-72e0-ac8b-765b0fe84075">PANews</Source>
          </p>
          <p>
            Since March 2026 Binance wants to know who a project’s market maker is, on what terms, and how lent tokens
            may be used.{' '}
            <Source href="https://www.coindesk.com/business/2026/03/25/binance-tightens-market-maker-rules-tells-token-issuers-they-must-disclose-partners">
              CoinDesk
            </Source>
          </p>
          <p>
            Publishing everything has its own cost: a public daily quota tells every trader how much the desk has left
            to sell. An encrypted quota under a public ceiling gives each side what it needs.
          </p>
          <p>
            Ships had this problem. Nobody on the dock could see the cargo, and overloaded ships sank. In 1876 Britain
            made a line on the hull compulsory, and anyone could check it.{' '}
            <Source href="https://www.rmg.co.uk/stories/maritime-history/samuel-plimsoll-ship-safety">
              Royal Museums Greenwich
            </Source>{' '}
            It is named after Samuel Plimsoll, and so are we.
          </p>
        </div>
      </section>

      <section className="mt-28">
        <h2 className="h2 mb-12 max-w-[18ch]">Replay the GPS dump against a Plimsoll loan.</h2>
        <Replay />
      </section>

      <section className="mt-28">
        <h2 className="h2 mb-10">How one loan runs</h2>
        <ol className="border-b border-line">
          {[
            [
              'The project offers',
              'It locks its tokens in the vault. The amount and the daily quota are encrypted in the browser. The ceiling, the venues and the term are public.',
            ],
            [
              'The desk accepts',
              'It opens the sealed terms, checks them, and accepts. After that nobody can change them, the project included.',
            ],
            [
              'The desk releases',
              'Tokens go to an approved venue. A request over the quota pays zero and stops the loan for good. On the confidential route it looks like any other request.',
            ],
            [
              'Anyone proves',
              'A few hours later, one signed answer: did the desk stay inside its quota? After the loan closes, one more: did everything come back?',
            ],
          ].map(([t, d]) => (
            <li key={t} className="grid gap-x-16 gap-y-2 border-t border-line py-6 lg:grid-cols-[1fr_1.3fr]">
              <h3 className="text-2xl">{t}</h3>
              <p className="text-lg text-soft">{d}</p>
            </li>
          ))}
        </ol>
        <p className="mt-6">
          <a className="link" href="#/docs/guide">
            Read the guide for projects, desks, exchanges and holders
          </a>
        </p>
      </section>

      <section className="mt-28 grid gap-x-16 gap-y-8 lg:grid-cols-[1fr_1.3fr]">
        <h2 className="h2">What Plimsoll cannot do</h2>
        <ul className="divide-y divide-line border-y border-line text-lg">
          <li className="py-4">See inside an exchange. It limits how fast tokens reach one, not what is sold there.</li>
          <li className="py-4">
            Know about tokens the project lends outside Plimsoll. Those side deals stay a matter of trust.
          </li>
          <li className="py-4">Hide who took part, when, or an amount paid out as plain ERC-20.</li>
          <li className="py-4">
            Promise safety with real money. This is testnet software without an outside audit.{' '}
            <a className="link" href="#/docs/privacy">
              Read the privacy and threat model
            </a>
          </li>
        </ul>
      </section>
    </>
  );
}
