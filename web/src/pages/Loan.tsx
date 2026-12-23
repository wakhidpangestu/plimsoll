import { useState } from 'react';
import type { ReactNode } from 'react';
import { isAddress, type Address, type Hex } from 'viem';

import { LOANS, LOCAL, deployment } from '../config.ts';
import { Hull, usedNow } from '../hull.tsx';
import {
  activityOf,
  canProveConduct,
  cleanUntil,
  confidentialTokenAbi,
  fmt,
  getLoan,
  plimsollAbi,
  publicClient,
  publicSummary,
  same,
  short,
  span,
  type Loan,
  type Opened,
} from '../plimsoll.ts';
import { openLoan } from '../open.ts';
import {
  ActionNote,
  Addr,
  Field,
  Copy,
  LimitWords,
  Row,
  StatusText,
  Tx,
  Value,
  parseAmount,
  useAction,
  useLoad,
} from '../ui.tsx';
import { useWallet } from '../wallet.tsx';

const FIRST = 'Encrypting in your browser. The first time can take a few minutes while Zama’s key downloads';
const CONFIRM = 'Confirm in your wallet';
const when = (sec: number) =>
  new Date(sec * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

function usePlimsoll() {
  const { send } = useWallet();
  return (functionName: string, args: readonly unknown[]) =>
    send({ address: LOANS, abi: plimsollAbi, functionName, args });
}

/** Fetch the signed bit for the pending question and store it. Asks first if nobody has. */
async function prove(
  l: Loan,
  kind: 'conduct' | 'return',
  plimsoll: ReturnType<typeof usePlimsoll>,
  say: (s: string) => void,
) {
  const pick = (x: Loan) => (kind === 'conduct' ? x.pending.conduct : x.pending.fullReturn);
  let handle = pick(l);
  if (/^0x0*$/.test(handle)) {
    say(`${CONFIRM}, step 1 of 2: ask the question`);
    await plimsoll(kind === 'conduct' ? 'requestConduct' : 'requestReturnProof', [l.id]);
    handle = pick((await getLoan(l.id))!);
  }
  say('Waiting for Zama’s key network to sign the answer');
  const { publicValue } = await import('../fhe.ts');
  const { value, proof } = await publicValue(handle);
  say(`${CONFIRM}, step 2 of 2: record the answer`);
  await plimsoll(kind === 'conduct' ? 'proveConduct' : 'proveReturn', [l.id, value, proof]);
  if (kind === 'conduct')
    return value ? 'Proven: the desk asked for more than its quota.' : 'Proven: the desk stayed inside its quota.';
  return value ? 'Proven: everything came back.' : 'Proven: the desk still owes tokens.';
}

async function finishPayout(
  handle: Hex,
  token: Address,
  send: ReturnType<typeof useWallet>['send'],
  say: (s: string) => void,
) {
  say('Waiting for Zama’s key network to sign the amount');
  const { publicValue } = await import('../fhe.ts');
  const { value, proof } = await publicValue(handle);
  say(`${CONFIRM} to finish the ERC-20 payout`);
  await send({
    address: token,
    abi: confidentialTokenAbi,
    functionName: 'finalizeUnwrap',
    args: [handle, value, proof],
  });
  return value as bigint;
}

function DeskPanel({ l, o, done }: { l: Loan; o?: Opened; done: () => void }) {
  const plimsoll = usePlimsoll();
  const { wallet, send, address } = useWallet();
  const a = useAction();
  const [amount, setAmount] = useState('');
  const [back, setBack] = useState('');
  const [venue, setVenue] = useState(0);
  const [sure, setSure] = useState(false);
  const v = parseAmount(amount);
  const b = parseAmount(back);
  const used = o ? usedNow(l, o) : 0n;
  const left = o ? o.quota - used : undefined;
  const over = left !== undefined && v !== undefined && v > left;
  const target = l.venues[venue]!;

  if (l.status === 'Offered')
    return (
      <Panel title="You are the desk on this offer">
        <p className="text-dim">
          Open the sealed terms first. Accepting starts the {span(l.termSec)} term, and nobody can change the terms
          afterwards.
        </p>
        <button
          className="btn btn-solid mt-5"
          disabled={!!a.busy || !o}
          onClick={() =>
            a.run(async (say) => {
              say(CONFIRM);
              await plimsoll('accept', [l.id]);
              done();
              return 'Accepted. The term has started.';
            })
          }
        >
          {o ? 'Accept these terms' : 'Open the terms to accept'}
        </button>
        <ActionNote a={a} />
      </Panel>
    );

  return (
    <Panel title="You are the desk">
      {l.status === 'Active' && (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run(async (say) => {
              say(FIRST);
              const { encrypt } = await import('../fhe.ts');
              const c = await encrypt(wallet!, [v!]);
              say(CONFIRM);
              const hash = await plimsoll('release', [l.id, target.account, c.h[0]!, c.proof]);
              if (target.erc20) {
                const r = await publicClient.getTransactionReceipt({ hash });
                const { parseEventLogs } = await import('viem');
                const [ev] = parseEventLogs({ abi: plimsollAbi, eventName: 'Released', logs: r.logs });
                const paid = await finishPayout(ev!.args.amountHandle, l.token, send, say);
                setAmount('');
                done();
                return `${fmt(paid)} ${l.symbol} reached the venue.`;
              }
              setAmount('');
              done();
              return 'Sent. Open the loan again to see what moved.';
            });
          }}
        >
          <Field
            label="Release to a venue"
            hint={
              left !== undefined
                ? `${fmt(left)} ${l.symbol} left for now, ${fmt(o!.stock)} in the vault. What you use frees up ${span(l.windowSec)} to ${span((l.windowSec * 7) / 6)} later.`
                : 'Open the sealed values above to see what you have left.'
            }
          >
            <select className="field" value={venue} onChange={(e) => setVenue(Number(e.target.value))}>
              {l.venues.map((x, i) => (
                <option key={x.account} value={i}>
                  {short(x.account)} · {x.erc20 ? 'ERC-20, public amount' : 'sealed amount'}
                </option>
              ))}
            </select>
          </Field>
          <input
            className="field"
            inputMode="decimal"
            placeholder="Amount"
            aria-label={`Amount in ${l.symbol}`}
            value={amount}
            aria-invalid={!!amount && !v}
            onChange={(e) => setAmount(e.target.value)}
          />
          {over && (
            <label className="flex cursor-pointer items-start gap-3 text-limit">
              <input
                type="checkbox"
                checked={sure}
                onChange={(e) => setSure(e.target.checked)}
                className="mt-1.5 h-4 w-4 accent-[var(--color-limit)]"
              />
              This is over your quota. Nothing will move and the loan stops for good. Send it anyway.
            </label>
          )}
          <button className="btn btn-solid" disabled={!v || !!a.busy || (over && !sure)}>
            Release
          </button>
        </form>
      )}
      <form
        className="mt-8 space-y-4 border-t border-line pt-6"
        onSubmit={(e) => {
          e.preventDefault();
          void a.run(async (say) => {
            const op = await publicClient.readContract({
              address: l.token,
              abi: confidentialTokenAbi,
              functionName: 'isOperator',
              args: [address!, LOANS],
            });
            if (!op) {
              say(`${CONFIRM}: let Plimsoll take back s${l.symbol} from you for one day`);
              await send({
                address: l.token,
                abi: confidentialTokenAbi,
                functionName: 'setOperator',
                args: [LOANS, Math.floor(Date.now() / 1000) + 86_400],
              });
            }
            say(FIRST);
            const { encrypt } = await import('../fhe.ts');
            const c = await encrypt(wallet!, [b!]);
            say(CONFIRM);
            await plimsoll('giveBack', [l.id, c.h[0]!, c.proof]);
            setBack('');
            done();
            return 'Returned. Plimsoll never takes more than you owe.';
          });
        }}
      >
        <Field
          label="Give tokens back"
          hint={o ? `You still owe ${fmt(o.released - o.returned)} ${l.symbol}.` : undefined}
        >
          <input
            className="field"
            inputMode="decimal"
            placeholder="Amount"
            value={back}
            aria-invalid={!!back && !b}
            onChange={(e) => setBack(e.target.value)}
          />
        </Field>
        <div className="flex flex-wrap gap-3">
          <button className="btn btn-line" disabled={!b || !!a.busy}>
            Give back
          </button>
          {l.status === 'Active' && (
            <button
              type="button"
              className="btn btn-line"
              disabled={!!a.busy}
              onClick={() =>
                a.run(async (say) => {
                  say(CONFIRM);
                  await plimsoll('close', [l.id]);
                  done();
                  return 'Closed. What was left went to the project.';
                })
              }
            >
              End the loan
            </button>
          )}
        </div>
      </form>
      <ActionNote a={a} />
    </Panel>
  );
}

function ProjectPanel({ l, done }: { l: Loan; done: () => void }) {
  const plimsoll = usePlimsoll();
  const a = useAction();
  const [reader, setReader] = useState('');
  const act = (fn: string, args: unknown[], text: string) => () =>
    a.run(async (say) => {
      say(CONFIRM);
      await plimsoll(fn, args);
      done();
      return text;
    });
  return (
    <Panel title="You are the project">
      {l.status === 'Offered' && (
        <div className="mb-6">
          <p className="mb-3 text-soft">
            Your tokens are in the vault. Send the desk this page so it can open the terms and accept.
          </p>
          <Copy text={window.location.href}>Copy the link for the desk</Copy>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        {l.status === 'Offered' && (
          <button
            className="btn btn-line"
            disabled={!!a.busy}
            onClick={act('cancel', [l.id], 'Cancelled. The tokens are back in your wallet.')}
          >
            Cancel the offer
          </button>
        )}
        {l.status === 'Active' && (
          <button
            className="btn btn-line"
            disabled={!!a.busy}
            onClick={act(
              'setPaused',
              [l.id, !l.paused],
              l.paused ? 'Running again.' : 'Paused. Everyone can see that.',
            )}
          >
            {l.paused ? 'Resume' : 'Pause releases'}
          </button>
        )}
        {l.status === 'Active' && (l.overLimitProven || Date.now() / 1000 > l.maturity) && (
          <button
            className="btn btn-solid"
            disabled={!!a.busy}
            onClick={act('close', [l.id], 'Closed. What was left is back in your wallet.')}
          >
            Close and take the rest back
          </button>
        )}
      </div>
      <form
        className="mt-7 space-y-4 border-t border-line pt-6"
        onSubmit={(e) => {
          e.preventDefault();
          void act('addReader', [l.id, reader.trim()], 'Added. This account can now decrypt the terms and totals.')();
        }}
      >
        <Field
          label="Show this loan to an exchange or auditor"
          hint="They can read the terms and totals, now and later. Removing them stops new values only."
        >
          <input
            className="field"
            placeholder="0x…"
            value={reader}
            onChange={(e) => setReader(e.target.value)}
            aria-invalid={!!reader && !isAddress(reader.trim())}
          />
        </Field>
        <button className="btn btn-line" disabled={!isAddress(reader.trim()) || !!a.busy || l.readers.length >= 3}>
          Add reader
        </button>
      </form>
      {l.readers.length > 0 && (
        <ul className="mt-4">
          {l.readers.map((r) => (
            <li key={r} className="flex min-h-11 items-center justify-between border-t border-line">
              <Addr a={r} name={same(r, deployment?.actors.publicReader) ? 'Public demo reader' : undefined} />
              <button
                className="link min-h-11 cursor-pointer px-2"
                disabled={!!a.busy}
                onClick={act('removeReader', [l.id, r], 'Removed. It cannot read new values.')}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <ActionNote a={a} />
    </Panel>
  );
}

const Panel = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="plate p-6 sm:p-7">
    <h2 className="mb-5 text-2xl">{title}</h2>
    {children}
  </section>
);

export default function LoanPage({ id }: { id: string }) {
  const { address, wallet, wrongChain, connect, send } = useWallet();
  const ok = /^\d{1,12}$/.test(id) && !!deployment;
  const loan = useLoad(async () => (ok ? ((await getLoan(BigInt(id))) ?? null) : null), [id]);
  const l = loan.data;
  const history = useLoad(async () => (l ? activityOf(l) : []), [l]);
  const [o, setO] = useState<Opened>();
  const [who, setWho] = useState('');
  const a = useAction();
  const proof = useAction();
  const plimsoll = usePlimsoll();

  if (loan.error)
    return (
      <p className="py-24 text-lg">
        {loan.error}{' '}
        <button className="link cursor-pointer" onClick={loan.reload}>
          Try again
        </button>
      </p>
    );
  if (l === null)
    return (
      <p className="py-24 text-lg">
        There is no loan {id} on this chain.{' '}
        <a className="link" href="#/loans">
          See all loans
        </a>
      </p>
    );
  if (!l)
    return (
      <div aria-busy>
        <div className="ghost bleed h-[430px]" />
        <p className="py-10 text-lg text-dim">Reading loan {id} from the chain…</p>
      </div>
    );

  const refresh = () => {
    setO(undefined);
    loan.reload();
  };
  const isDesk = same(address, l.desk);
  const isProject = same(address, l.project);
  const mine = isDesk || isProject || l.readers.some((r) => same(r, address));
  const demo = l.readers.some((r) => same(r, deployment?.actors.publicReader));
  const open = (as?: 'me') =>
    a.run(async (say) => {
      say(as ? 'Sign the read request in your wallet' : 'Asking Zama’s key network to decrypt for the demo reviewer');
      setO(await openLoan(l, as ? wallet : undefined));
      setWho(as ? 'you' : 'the demo reviewer');
    });
  const u = l.symbol;
  const ended = l.maturity > 0 && Date.now() / 1000 > l.maturity;
  const canAskConduct = canProveConduct(l);

  return (
    <>
      <Hull
        l={l}
        o={o}
        below={232}
        mark="sm"
        className="bleed min-h-[430px]"
        under={
          <div className="mx-auto max-w-[1240px] px-5 pt-4 sm:px-8">
            <div className="max-w-[42rem] pr-20 sm:pr-28 lg:pr-0">
              <LimitWords l={l} o={o} />
              <div className="mt-4 flex flex-wrap items-center gap-3">
                {o ? (
                  <>
                    <button className="btn btn-line bg-ground/75" onClick={() => setO(undefined)}>
                      Seal it again
                    </button>
                    <span className="text-soft">Decrypted for {who}. Nobody else sees this.</span>
                  </>
                ) : (
                  <>
                    {demo && (
                      <button className="btn btn-solid" disabled={!!a.busy} onClick={() => open()}>
                        Open as the demo reviewer
                      </button>
                    )}
                    {mine && (
                      <button
                        className={`btn ${demo ? 'btn-line bg-ground/75' : 'btn-solid'}`}
                        disabled={!!a.busy || wrongChain}
                        onClick={() => open('me')}
                      >
                        Open with my wallet
                      </button>
                    )}
                    {!demo && !mine && (
                      <p className="text-soft">
                        Only the project, the desk and the readers they chose can open this loan.
                      </p>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        }
      >
        <div className="mx-auto flex w-full max-w-[1240px] flex-1 flex-col justify-end px-5 pb-7 pt-10 sm:px-8">
          <a href="#/loans" className="self-start py-2 text-soft hover:text-ink">
            All loans
          </a>
          <h1 className="h1 mt-1 max-w-[15ch] sm:max-w-none">
            <span className="inline-block" style={{ viewTransitionName: `loan-${id}` }}>
              Loan {id}:
            </span>{' '}
            <StatusText l={l} />
          </h1>
        </div>
      </Hull>
      <ActionNote a={a} />

      <div className="mt-10 grid gap-8 lg:grid-cols-[1.15fr_1fr]">
        <div className="space-y-8">
          <section className="plate p-6 sm:p-7">
            <h2 className="mb-4 text-2xl">Sealed</h2>
            <dl>
              <Row k="Lent">
                <Value v={o?.principal} unit={u} handle={l.sealed.principal} />
              </Row>
              <Row k={`Quota per ${span(l.windowSec)}`}>
                <Value v={o?.quota} unit={u} handle={l.sealed.quota} />
              </Row>
              <Row k="Still in the vault">
                <Value v={o?.stock} unit={u} handle={l.sealed.stock} />
              </Row>
              <Row k="Released so far">
                <Value v={o?.released} unit={u} handle={l.sealed.released} />
              </Row>
              <Row k="Given back">
                <Value v={o?.returned} unit={u} handle={l.sealed.returned} />
              </Row>
              <Row k="Asked for more than the quota">
                {o ? (
                  <span className={`appear ${o.stopped ? 'text-limit' : ''}`}>
                    {o.stopped ? 'Yes. The loan is stopped' : 'No'}
                  </span>
                ) : (
                  <Value handle={l.sealed.stopped} />
                )}
              </Row>
            </dl>
          </section>

          <section className="plate p-6 sm:p-7">
            <h2 className="mb-4 text-2xl">Public</h2>
            <dl>
              <Row k="Project">
                <Addr a={l.project} />
              </Row>
              <Row k="Desk">
                <Addr a={l.desk} />
              </Row>
              <Row k="Tokens may go to">
                <span className="flex flex-col gap-1">
                  {l.venues.map((v) => (
                    <span key={v.account}>
                      <Addr
                        a={v.account}
                        name={same(v.account, l.desk) ? 'Desk wallet' : v.erc20 ? 'Pays plain ERC-20' : 'Confidential'}
                      />
                    </span>
                  ))}
                </span>
              </Row>
              <Row k="Term">
                {l.startedAt > 0 && l.status === 'Active' && (
                  <span
                    className="mb-2 block h-[3px] w-full min-w-40 overflow-hidden rounded-full bg-line-2"
                    aria-hidden
                  >
                    <span
                      className="block h-full origin-left bg-ink"
                      style={{
                        transform: `scaleX(${Math.min(Math.max((Date.now() / 1000 - l.startedAt) / l.termSec, 0.01), 1)})`,
                      }}
                    />
                  </span>
                )}
                {l.startedAt
                  ? `${l.status !== 'Active' ? 'Was due' : ended ? 'Ended' : 'Ends'} ${new Date(l.maturity * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`
                  : `${span(l.termSec)} from acceptance`}
              </Row>
            </dl>
            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
              <Copy text={publicSummary(l, window.location.href, LOCAL ? 'a local chain' : 'BNB Smart Chain Testnet')}>
                Copy a summary for an exchange
              </Copy>
              <span className="text-[0.92rem] text-dim">Public facts and a link. Nothing sealed.</span>
            </div>
          </section>
        </div>

        <div className="space-y-8">
          {isDesk && l.status !== 'Cancelled' && !wrongChain && <DeskPanel l={l} o={o} done={refresh} />}
          {isProject && l.status !== 'Cancelled' && !wrongChain && <ProjectPanel l={l} done={refresh} />}

          {(l.status === 'Active' || l.status === 'Closed') && (
            <Panel title="Public record">
              <ul className="space-y-4 text-lg">
                <li className={l.overLimitProven ? 'text-limit' : ''}>
                  {l.overLimitProven
                    ? 'The desk asked for more than its quota. The request moved nothing.'
                    : l.cleanThrough > 0n
                      ? `Inside its quota ${l.status === 'Closed' && l.cleanThrough === l.lastSlot ? 'for the whole loan' : `until ${when(cleanUntil(l))}`}.`
                      : 'Nobody has asked for a conduct proof yet.'}
                </li>
                {l.status === 'Closed' && (
                  <li>
                    {l.returnProven
                      ? 'Everything the desk took came back.'
                      : 'Not proven yet that everything came back.'}
                  </li>
                )}
              </ul>
              <p className="mt-4 text-[0.95rem] text-dim">
                Each line is one yes or no, signed by Zama’s key network and checked by the contract.{' '}
                {l.status === 'Active' && `The last few hours are never included.`}
              </p>
              <div className="flex flex-wrap gap-3 pt-5 empty:hidden">
                {canAskConduct && (
                  <button
                    className="btn btn-line"
                    disabled={!!proof.busy || wrongChain}
                    onClick={() =>
                      address
                        ? proof.run(async (say) => {
                            const t = await prove(l, 'conduct', plimsoll, say);
                            refresh();
                            return t;
                          })
                        : connect()
                    }
                  >
                    {address ? 'Prove the desk’s conduct' : 'Connect to prove conduct'}
                  </button>
                )}
                {l.status === 'Closed' && !l.returnProven && address && (
                  <button
                    className="btn btn-line"
                    disabled={!!proof.busy || wrongChain}
                    onClick={() =>
                      proof.run(async (say) => {
                        const t = await prove(l, 'return', plimsoll, say);
                        refresh();
                        return t;
                      })
                    }
                  >
                    Prove the return
                  </button>
                )}
              </div>
              <ActionNote a={proof} />
            </Panel>
          )}

          <section>
            <h2 className="mb-5 text-2xl">Seen on-chain</h2>
            {!history.data && <p className="text-dim">Reading activity…</p>}
            {history.data?.length === 0 && <p className="text-dim">No recent activity that this node still serves.</p>}
            <ol className="trail">
              {history.data?.map((r) => (
                <li key={r.tx} className="flex flex-wrap items-center justify-between gap-x-4 py-2">
                  <span>
                    <Tx h={r.tx}>{r.text}</Tx>
                    {r.script && <span className="block text-[0.92rem] text-dim">Our script: {r.script}</span>}
                  </span>
                  {r.payout && address && (
                    <button
                      className="btn btn-line btn-sm"
                      disabled={!!proof.busy}
                      onClick={() =>
                        proof.run(async (say) => {
                          const paid = await finishPayout(r.payout!.handle, r.payout!.token, send, say);
                          refresh();
                          return `${fmt(paid)} ${u} reached the venue.`;
                        })
                      }
                    >
                      Finish payout
                    </button>
                  )}
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </>
  );
}
