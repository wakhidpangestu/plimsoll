import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import { LOANS, LOCAL, addrUrl, deployment, txUrl } from '../config.ts';
import { Hull } from '../hull.tsx';
import { Roll, Settle, still, useScrub, useSeen } from '../motion.tsx';
import { openLoan } from '../open.ts';
import { fmt, getLoan, listLoans, pct, same, seenAs, short, worstDay, type Loan, type Opened } from '../plimsoll.ts';
import { LimitWords, useAction, useLoad } from '../ui.tsx';
import { CheckForm } from './Loans.tsx';

const PANEWS = 'https://panews.io/articles/019d2884-19c0-72e0-ac8b-765b0fe84075';
const COINDESK =
  'https://www.coindesk.com/business/2026/03/25/binance-tightens-market-maker-rules-tells-token-issuers-they-must-disclose-partners';
const GREENWICH = 'https://www.rmg.co.uk/stories/maritime-history/samuel-plimsoll-ship-safety';
const NETWORK = LOCAL ? 'a local chain' : 'BSC Testnet';

const Out = ({ href, children, className = 'link' }: { href: string; children: ReactNode; className?: string }) => (
  <a className={className} href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
);

/** Shown only when the live loan cannot be read, and labelled as an example. */
const EXAMPLE = {
  ceiling: 1_500_000_000_000n,
  symbol: 'DEMO',
  windowSec: 86_400,
  supply: 1_000_000_000_000_000n,
  slot: 0n,
  lastSlot: 0n,
};

// ------------------------------------------------------------------ 1. the hull
function Hero({ loan, failed }: { loan?: Loan; failed: boolean }) {
  const id = deployment?.loans.running;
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
            <div className="mt-4 h-[50px]">
              {loan && (
                <div
                  className="inline-flex rounded-lg border border-line-2 bg-ground/75 p-1"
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
                        say('Zama’s key network is decrypting this for the reviewer. About ten seconds');
                        setOpened(await openLoan(loan));
                      })
                    }
                  >
                    Exchange reviewer
                  </button>
                </div>
              )}
            </div>
            <p className="mt-3 text-[0.92rem] text-soft">
              {a.busy ? (
                <span className="working">{a.busy}</span>
              ) : a.note ? (
                <span className="text-limit">{a.note.text}</span>
              ) : loan ? (
                <>
                  <a className="link" href={`#/loans/${loan.id}`}>
                    Loan {loan.id.toString()}
                  </a>
                  , read from the chain just now
                </>
              ) : id && !failed ? (
                'Reading the live loan…'
              ) : (
                'Example figures. The live loan is not available right now.'
              )}
            </p>
          </div>
        </div>
      }
    >
      <div className="hero-words mx-auto w-full max-w-[1240px] px-5 pb-8 pt-10 sm:px-8 sm:pt-16">
        <h1 className="display">
          Private terms.
          <br />
          Public limits.
        </h1>
        <p className="mt-6 max-w-[33rem] text-xl leading-8 text-soft">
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

// ------------------------------------------------------------------ 2. the log
/** Every transaction the demo sent, in order. The strip moves with the page. */
function Log() {
  const steps = Object.entries(deployment?.steps ?? {});
  if (!steps.length) return null;
  return (
    <section className="bleed overflow-hidden border-b border-line py-7">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-baseline justify-between gap-x-8 gap-y-1 px-5 sm:px-8">
        <h2 className="text-xl">
          {steps.length} transactions on {NETWORK}, all public
        </h2>
        {!LOCAL && <Out href={addrUrl(LOANS)}>Open the contract on BscScan</Out>}
      </div>
      <div className="log mt-5" aria-hidden>
        {steps.map(([name, s]) => (
          <span key={s.tx} className="log-item">
            <span className="num text-ink">{short(s.tx)}</span>
            <span>{name.includes(': ') ? seenAs(name) : name[0]!.toUpperCase() + name.slice(1)}</span>
            <span className="num">block {s.block}</span>
          </span>
        ))}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ 3. the dump
const HOURS = 21;
const DOTS = 70;
const QUOTA = 2_500_000;
/** Deterministic, so the scene looks the same every time it is scrolled back. */
const rnd = (i: number, k: number) => {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const clamp = (v: number) => Math.min(Math.max(v, 0), 1);

function paint(c: HTMLCanvasElement, part: number) {
  const g = c.getContext('2d');
  if (!g) return;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const [w, h] = [c.clientWidth, c.clientHeight];
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const gap = w < 640 ? 20 : 56;
  const lane = (w - gap) / 2;
  const cols = w < 640 ? 10 : 14;
  const rows = DOTS / cols;
  const step = Math.min(lane / cols, (h * 0.36) / rows);
  const r = step * 0.34;
  const wide = lane / cols;
  const line = h * 0.56;
  const hour = part * HOURS;
  const seat = (i: number) => [((i % cols) + 0.5) * wide, r + 3 + Math.floor(i / cols) * step] as const;
  const token = (x: number, y: number, rgb: string, alpha: number) => {
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fillStyle = `rgba(${rgb},${alpha})`;
    g.fill();
    // The rim that makes it a coin and not a dot.
    g.beginPath();
    g.arc(x, y, r * 0.66, 0, 7);
    g.strokeStyle = `rgba(9,11,12,${0.55 * alpha})`;
    g.lineWidth = Math.max(r * 0.12, 0.8);
    g.stroke();
  };
  for (const side of [0, 1]) {
    const x0 = side * (lane + gap);
    for (let i = 0; i < DOTS; i++) {
      // The bottom row leaves first.
      const [sx, sy] = seat(DOTS - 1 - i);
      let x = x0 + sx;
      let y = sy;
      if (side === 0) {
        const t = clamp((hour - (i / DOTS) * HOURS) / 1.5);
        const [tx, ty] = seat(i);
        const e = t * t * (3 - 2 * t);
        const end = h - ty;
        x += (x0 + tx - x) * e;
        y += (end - y) * t * t;
        if (t > 0 && t < 1) {
          const tail = (end - sy) * 0.34 * t;
          const grad = g.createLinearGradient(0, y - tail, 0, y);
          grad.addColorStop(0, 'rgba(242,244,244,0)');
          grad.addColorStop(1, 'rgba(242,244,244,.5)');
          g.fillStyle = grad;
          g.fillRect(x - r * 0.5, y - tail, r, tail);
        }
        token(x, y, '242,244,244', 1 - 0.5 * clamp((t - 0.8) * 5));
      } else if (i < 4) {
        // The first hour asks for 3.3 million. The quota is 2.5 million, so all of it is refused at once.
        const t = clamp(hour / 2.6);
        const go = t < 0.5 ? (t / 0.5) ** 2 : 1 - (1 - (1 - (t - 0.5) / 0.5) ** 3);
        y += (line - r - 2 - y) * go;
        const heat = clamp(1 - Math.abs(t - 0.5) * 2.6);
        token(x, y, `${242 + 13 * heat},${244 - 165 * heat},${244 - 208 * heat}`, 1);
      } else token(x, y, '242,244,244', 1);
    }
    if (side) {
      const hit = clamp(1 - Math.abs(hour / 2.6 - 0.5) * 2.2);
      if (hit > 0) {
        const glow = g.createLinearGradient(0, line - h * 0.2, 0, line);
        glow.addColorStop(0, 'rgba(255,79,36,0)');
        glow.addColorStop(1, `rgba(255,79,36,${0.42 * hit})`);
        g.fillStyle = glow;
        g.fillRect(x0, line - h * 0.2, lane, h * 0.2);
      }
      g.fillStyle = '#ff4f24';
      g.fillRect(x0, line, lane, 3);
    }
  }
}

function Dump() {
  const box = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [hour, setHour] = useState(0);
  const draw = useCallback((part: number) => {
    // A short rest at both ends, so the first and the last state can be read.
    const p = clamp((part - 0.06) / 0.8);
    if (canvas.current) paint(canvas.current, p);
    setHour(Math.round(p * HOURS));
  }, []);
  useScrub(box, draw);
  const sold = Math.round((DOTS / HOURS) * hour);
  return (
    <section ref={box} className="bleed scene">
      <div className="scene-stage mx-auto flex max-w-[1240px] flex-col px-5 pb-28 pt-10 sm:px-8 md:pb-10 md:pt-16">
        <h2 className="h2 max-w-[17ch] md:max-w-none">70 million tokens, sold in 21 hours.</h2>
        <p className="mt-4 max-w-[44rem] text-lg text-soft">
          That is what <Out href={PANEWS}>PANews reported</Out> about the market maker behind GPS. Each dot is one
          million tokens. On the right, the same orders meet a Plimsoll loan.
        </p>
        <div className="relative mt-8 min-h-0 flex-1">
          <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-hidden />
          <p className="absolute right-0 top-[56%] mt-2.5 text-[0.95rem] text-limit">The limit</p>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-5 border-t border-line pt-4 sm:gap-14">
          <div>
            <p className="text-dim">Without a limit</p>
            <p className="mt-1 text-xl sm:text-3xl">
              <span className="num">{sold}M</span> sold
            </p>
          </div>
          <div>
            <p className="text-dim">Private quota of {QUOTA / 1e6}M a day</p>
            <p className="mt-1 text-xl sm:text-3xl">
              {hour < 1 ? (
                'First order…'
              ) : (
                <>
                  <span className="num">0</span> sold. <span className="text-limit">Loan stopped.</span>
                </>
              )}
            </p>
          </div>
        </div>
        <p className="mt-4 text-[0.92rem] text-dim">
          Hour <span className="num">{hour}</span> of {HOURS}. A simulation: total and time are as reported, the even
          pace and the quota are ours.
        </p>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ 4. the twins
/** Two real requests from loan 2. The public record of both reads the same. */
const TWINS = [
  {
    step: 'stopped: desk tries to dump 15,000,000',
    dump: true,
    asked: '15,000,000',
    moved: '0',
    end: 'Refused, and the loan is stopped for good.',
  },
  {
    step: 'stopped: desk releases within quota',
    dump: false,
    asked: '300,000',
    moved: '300,000',
    end: 'Inside the quota, so it was paid.',
  },
] as const;

function Twins() {
  const [guess, setGuess] = useState<number>();
  const S = deployment?.steps;
  const txs = TWINS.map((t) => S?.[t.step]);
  const tilt = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType !== 'mouse' || still()) return;
    const b = e.currentTarget.getBoundingClientRect();
    const [x, y] = [(e.clientX - b.x) / b.width - 0.5, (e.clientY - b.y) / b.height - 0.5];
    const card = e.currentTarget.firstElementChild as HTMLElement;
    card.style.transform = `rotateX(${-y * 7}deg) rotateY(${x * 9}deg)`;
  };
  if (!txs[0] || !txs[1]) return null;
  const done = guess !== undefined;
  const gap = Math.abs(Number(txs[0].gasUsed) - Number(txs[1].gasUsed));
  return (
    <section className="pt-28 md:pt-40">
      <h2 className="h2 max-w-[20ch]">One of these is a 15 million token dump. Which one?</h2>
      <p className="mt-4 max-w-[40rem] text-lg text-soft">
        Two real requests from loan 2 on {NETWORK}, as a block explorer shows them.
      </p>
      <div className="mt-10 grid gap-5 md:grid-cols-2 md:gap-8">
        {TWINS.map((t, i) => {
          const tx = txs[i]!;
          return (
            <div
              key={t.step}
              className="twin"
              onPointerMove={done ? undefined : tilt}
              onPointerLeave={(e) => ((e.currentTarget.firstElementChild as HTMLElement).style.transform = '')}
            >
              <div className="twin-tilt">
                <div className={`twin-card ${done ? 'is-open' : ''}`}>
                  <div className="twin-face" inert={done}>
                    <p className="num text-xl sm:text-2xl">{short(tx.tx)}</p>
                    <dl className="mt-5">
                      {[
                        ['Status', 'Success'],
                        ['Method', 'release'],
                        ['Input', '420 bytes'],
                      ].map(([k, v]) => (
                        <div key={k} className="flex justify-between border-t border-line py-2.5">
                          <dt className="text-dim">{k}</dt>
                          <dd>{v}</dd>
                        </div>
                      ))}
                      <div className="flex justify-between border-y border-line py-2.5">
                        <dt className="text-dim">Amount</dt>
                        <dd className="sealed rounded-[3px] px-2 text-dim">sealed</dd>
                      </div>
                    </dl>
                    <button className="btn btn-line mt-6 w-full" onClick={() => setGuess(i)}>
                      This is the dump
                    </button>
                  </div>
                  <div className="twin-face twin-back" inert={!done}>
                    <p className="text-dim">Asked for</p>
                    <p
                      className={`num mt-1 text-[clamp(1.9rem,4.6vw,3rem)] leading-none ${t.dump ? 'text-limit' : ''}`}
                    >
                      {t.asked}
                    </p>
                    <p className="mt-6 text-dim">Moved</p>
                    <p className="num mt-1 text-[clamp(1.9rem,4.6vw,3rem)] leading-none">{t.moved}</p>
                    <p className="mt-6">{t.end}</p>
                    {!LOCAL && (
                      <p className="mt-3">
                        <Out href={txUrl(tx.tx)}>See it on BscScan</Out>
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-6 min-h-[8.5rem] max-w-[46rem] text-lg sm:min-h-[6.5rem]" aria-live="polite">
        {done && (
          <div className="appear">
            <p>
              {TWINS[guess]!.dump
                ? 'Right, but you had to guess. So does everyone watching the desk.'
                : 'It was the other one. Nothing in the public record could have told you.'}
            </p>
            <p className="mt-2 text-[0.95rem] text-dim">
              The gas differs by {gap.toLocaleString('en-US')}, because the first request in a time slot has one sum
              less to do. Which request came first is public anyway.{' '}
              <button className="link cursor-pointer" onClick={() => setGuess(undefined)}>
                Turn them back
              </button>
            </p>
          </div>
        )}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ 5. one loan
function Artefact({ plain, sealed, label, tx }: { plain: string; sealed?: string; label: string; tx?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useSeen(ref, '0px 0px -34% 0px');
  return (
    <div ref={ref} className="plate p-5 sm:p-6">
      <p className="text-dim">{label}</p>
      <p className="num mt-2 text-[clamp(1.3rem,2.6vw,1.9rem)] leading-tight">
        <span className={sealed && seen ? 'sealed -ml-2 rounded-[4px] px-2 text-soft' : ''}>
          <Settle text={sealed && seen ? sealed : plain} ms={900} />
        </span>
      </p>
      {tx && (
        <p className="mt-3 text-[0.95rem] text-dim">
          {LOCAL ? <span className="num">{short(tx)}</span> : <Out href={txUrl(tx)}>{short(tx)} on BscScan</Out>}
        </p>
      )}
    </div>
  );
}

function OneLoan({ loan }: { loan?: Loan }) {
  const S = deployment?.steps ?? {};
  const cut = (h?: string) => (h ? `${h.slice(0, 18)}…` : undefined);
  const steps = [
    {
      t: 'The project offers',
      d: 'It locks its tokens. The amount and the daily quota are encrypted in the browser. The ceiling, the venues and the term are public.',
      a: { label: 'Private quota of loan 1', plain: '1,000,000 DEMO', sealed: cut(loan?.sealed.quota) },
      tx: S['running: project offers the loan']?.tx,
    },
    {
      t: 'The desk accepts',
      d: 'It opens the sealed terms, checks them and accepts. From then on nobody can change them, the project included.',
      a: { label: 'Status of loan 1', plain: !loan || loan.status === 'Active' ? 'Running' : loan.status },
      tx: S['running: desk accepts']?.tx,
    },
    {
      t: 'The desk releases',
      d: 'Tokens go to an approved venue. A request over the quota moves nothing and stops the loan for good.',
      a: { label: 'Released from loan 1 in the demo', plain: '650,000 DEMO', sealed: cut(loan?.sealed.released) },
      tx: S['running: desk releases to the exchange']?.tx,
    },
    {
      t: 'Anyone proves',
      d: 'Hours later, one signed answer: did the desk stay inside its quota? After the loan closes, one more: did everything come back?',
      a: { label: 'Loan 3, signed by Zama’s key network', plain: 'Inside quota. Returned.' },
      tx: S['finished: return proof recorded']?.tx,
    },
  ];
  return (
    <section className="pt-28 md:pt-40">
      <h2 className="h2 max-w-[16ch]">One loan, four public moments</h2>
      <ol className="course mt-14 md:mt-20">
        {steps.map((s) => (
          <li key={s.t} className="course-step grid gap-x-16 gap-y-5 pb-16 last:pb-0 md:grid-cols-2 md:pb-24">
            <div>
              <h3 className="text-[1.7rem]">{s.t}</h3>
              <p className="mt-3 max-w-[30rem] text-lg text-soft">{s.d}</p>
            </div>
            <Artefact {...s.a} tx={s.tx} />
          </li>
        ))}
      </ol>
      <p className="mt-12 md:pl-14">
        <a className="link" href="#/docs/guide">
          Read the guide for projects, desks, exchanges and holders
        </a>
      </p>
    </section>
  );
}

// ------------------------------------------------------------------ 6. holders
function Holders() {
  const ref = useRef<HTMLElement>(null);
  const near = useSeen(ref, '40% 0px');
  const seen = useSeen(ref, '0px 0px -30% 0px');
  const token = deployment?.contracts.TestProjectToken?.address;
  const { data } = useLoad(async () => {
    if (!near || !token) return undefined;
    const loans = (await listLoans(200)).filter((l) => same(l.underlying, token));
    return loans.length ? { day: worstDay(loans), supply: loans[0]!.supply, n: loans.length } : undefined;
  }, [near, token]);
  return (
    <section ref={ref} className="bleed mt-28 border-y border-line bg-raise md:mt-40">
      <div className="mx-auto grid max-w-[1240px] gap-x-16 gap-y-12 px-5 py-20 sm:px-8 md:py-28 lg:grid-cols-[1.25fr_1fr] lg:items-end">
        <div>
          <h2 className="h2 max-w-[15ch]">Holding a token? Know its worst day.</h2>
          <div className="mt-10 min-h-[9.5rem] sm:min-h-[11rem]">
            {data && (
              <>
                <p className="num text-[clamp(2.7rem,8.4vw,6.2rem)] leading-none text-limit">
                  <Roll text={fmt(data.day)} on={seen} />
                </p>
                <p className="mt-5 max-w-[34rem] text-lg text-soft">
                  DEMO can leave its vaults in any 24 hours, at most. That is {pct(data.day, data.supply)} of supply,
                  added up from {data.n} loans on {NETWORK} just now.
                </p>
              </>
            )}
          </div>
        </div>
        <CheckForm />
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ 7. why now
const WHY =
  'Since March 2026 Binance asks projects who their market maker is, on what terms, and how lent tokens may be used. Publish everything, and every trader sees how much the desk has left to sell. Hide it, and holders find out when the price does. Plimsoll keeps the quota sealed and the limit public.';

function Why() {
  const words = WHY.split(' ');
  return (
    <section className="pt-28 md:pt-40">
      <h2 className="sr-only">Why now</h2>
      <p className="lit max-w-[62rem]">
        {words.map((w, i) => (
          <span key={i} style={{ '--i': i / words.length } as React.CSSProperties}>
            {w}{' '}
          </span>
        ))}
      </p>
      <p className="mt-8 text-dim">
        Sources: <Out href={COINDESK}>CoinDesk on the Binance rules</Out>, <Out href={PANEWS}>PANews on GPS</Out>
      </p>
    </section>
  );
}

// ------------------------------------------------------------------ 8. limits
const CANNOT = [
  ['See inside an exchange', 'It limits how fast tokens reach one, not what is sold there.'],
  ['Know about side deals', 'Tokens the project lends outside Plimsoll stay a matter of trust.'],
  ['Hide who and when', 'The parties, the times and any amount paid out as plain ERC-20 are public.'],
  ['Hold real money safely', 'This is testnet software without an outside audit.'],
] as const;

function Cannot() {
  return (
    <section className="pt-28 md:pt-40">
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
        <h2 className="h2">What Plimsoll cannot do</h2>
        <a className="link pb-1" href="#/docs/privacy">
          Read the threat model
        </a>
      </div>
      <dl className="fog mt-12 grid gap-x-16 sm:grid-cols-2">
        {CANNOT.map(([t, d]) => (
          <div key={t} className="border-t border-line-2 py-7">
            <dt className="text-2xl font-medium tracking-[-0.025em]">{t}</dt>
            <dd className="mt-2 max-w-[28rem] text-lg text-soft">{d}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// ------------------------------------------------------------------ 9. the way out
function End() {
  return (
    <section className="bleed end mt-28 md:mt-40">
      <img src="/hole-720.webp" alt="" width={720} height={720} loading="lazy" className="end-hole" />
      <div className="relative mx-auto flex max-w-[1240px] flex-col items-center px-5 text-center sm:px-8">
        <h2 className="display max-w-[12ch]">Put the next loan under a line.</h2>
        <p className="mt-7 max-w-[36rem] text-lg text-soft">
          In 1876 Britain made a mark on every hull compulsory, so anyone on the dock could see when a ship was
          overloaded. It is named after <Out href={GREENWICH}>Samuel Plimsoll</Out>, and so are we.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <a href="#/new" className="btn btn-solid">
            Offer a loan
          </a>
          <a href="#/loans" className="btn btn-line bg-ground/60">
            See all loans
          </a>
        </div>
      </div>
    </section>
  );
}

export default function Home() {
  const id = deployment?.loans.running;
  const { data: loan, error } = useLoad<Loan | undefined>(async () => (id ? getLoan(BigInt(id)) : undefined), [id]);
  // The next pages are small. Have them ready before they are asked for.
  useEffect(() => {
    const t = setTimeout(() => void import('./Loan.tsx'), 4000);
    return () => clearTimeout(t);
  }, []);
  return (
    <>
      <Hero loan={loan} failed={!!error} />
      <Log />
      <Dump />
      <Twins />
      <OneLoan loan={loan} />
      <Holders />
      <Why />
      <Cannot />
      <End />
    </>
  );
}
