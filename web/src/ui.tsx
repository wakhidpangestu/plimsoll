import { flushSync } from 'react-dom';
import { cloneElement, useCallback, useEffect, useId, useState, type ReactElement, type ReactNode } from 'react';

import { LOCAL, addrUrl, txUrl } from './config.ts';
import { usedNow, type HullLoan } from './hull.tsx';
import { Settle, still } from './motion.tsx';
import { anyWindow, fmt, pct, short, type Loan, type Opened } from './plimsoll.ts';
import { explain } from './wallet.tsx';

// ------------------------------------------------------------------ routing
export function useRoute() {
  const get = () => window.location.hash.replace(/^#\/?/, '').split('/');
  const [parts, set] = useState(get);
  useEffect(() => {
    const on = () => {
      const to = get();
      const go = () => {
        flushSync(() => set(to));
        // A jump inside one document keeps its place. The page itself moves to the heading.
        if (!(to[0] === 'docs' && to[2])) window.scrollTo({ top: 0, behavior: 'instant' });
      };
      if (document.startViewTransition && !still() && !document.hidden) {
        // A second click, or a resize, cuts the crossfade short. The page has changed either way.
        const t = document.startViewTransition(go);
        t.ready.catch(() => undefined);
        t.finished.catch(() => undefined);
      } else go();
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return parts;
}

// ------------------------------------------------------------------ async helpers
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(() => {
    let live = true;
    setError(undefined);
    fn().then(
      (d) => live && setData(() => d),
      (e) => live && setError(explain(e)),
    );
    return () => {
      live = false;
    };
  }, deps);
  useEffect(load, [load]);
  return { data, error, reload: load };
}

/** Runs one user action at a time and keeps the person told about it. */
export function useAction() {
  const [busy, setBusy] = useState<string>();
  const [note, setNote] = useState<{ ok: boolean; text: string }>();
  const run = useCallback(async (work: (say: (step: string) => void) => Promise<string | void>) => {
    setNote(undefined);
    setBusy('Working');
    try {
      const text = await work(setBusy);
      if (text) setNote({ ok: true, text });
      return true;
    } catch (e) {
      setNote({ ok: false, text: explain(e) });
      return false;
    } finally {
      setBusy(undefined);
    }
  }, []);
  return { busy, note, run };
}
export type Action = ReturnType<typeof useAction>;

export function ActionNote({ a }: { a: Action }) {
  return (
    <div aria-live="polite" className="text-[0.95rem] [&>p]:mt-4">
      {a.busy && (
        <p className="text-soft">
          <span className="working">{a.busy}…</span>
        </p>
      )}
      {!a.busy && a.note && <p className={a.note.ok ? 'text-ink' : 'text-limit'}>{a.note.text}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ small parts
export function Addr({ a, name }: { a: string; name?: string }) {
  const text = (
    <>
      {name && <span className="mr-2 font-sans tracking-normal">{name}</span>}
      <span className={name ? 'text-dim' : ''}>{short(a)}</span>
    </>
  );
  return LOCAL ? (
    <span className="num" title={a}>
      {text}
    </span>
  ) : (
    <a className="num link" href={addrUrl(a)} target="_blank" rel="noreferrer" title={a}>
      {text}
    </a>
  );
}

export function Tx({ h, children }: { h: string; children: ReactNode }) {
  return LOCAL ? (
    <span>{children}</span>
  ) : (
    <a className="link" href={txUrl(h)} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

/** A value that is on-chain but unreadable to you, or its number once opened. */
export function Value({ v, unit, handle }: { v?: bigint; unit?: string; handle: string }) {
  const shut = v === undefined;
  return (
    <span
      className={`num inline-block rounded-[3px] px-2 text-base leading-7 ${shut ? 'sealed text-dim' : 'text-ink'}`}
      title={shut ? `Encrypted value ${handle}` : undefined}
    >
      {shut && <span className="sr-only">Sealed. Handle </span>}
      <Settle text={shut ? handle.slice(0, 10) : fmt(v)} />
      {!shut && unit && <span className="ml-1.5 text-dim">{unit}</span>}
    </span>
  );
}

export function StatusText({ l }: { l: Loan }) {
  const [text, hot] = l.overLimitProven
    ? ['Went over its quota', true]
    : l.paused
      ? ['Paused by the project', true]
      : l.status === 'Offered'
        ? ['Waiting for the desk', false]
        : l.status === 'Active'
          ? ['Running', false]
          : l.status === 'Closed'
            ? [l.returnProven ? 'Closed, returned in full' : 'Closed', false]
            : ['Cancelled', false];
  return <span className={hot ? 'text-limit' : 'text-ink'}>{text}</span>;
}

/** The two sentences that go under the line: what everyone knows, and what is sealed. */
export function LimitWords({ l, o }: { l: HullLoan; o?: Opened }) {
  return (
    <div data-words>
      <p className="text-xl font-medium text-limit">
        Never more than <span className="num">{fmt(l.ceiling)}</span> {l.symbol} in {anyWindow(l.windowSec)}
        {l.supply > 0n && <span className="font-normal">, {pct(l.ceiling, l.supply)} of supply</span>}
      </p>
      <p className="mt-1 text-soft" aria-live="polite">
        {o ? (
          <span className="appear inline-block">
            <span className="num">{fmt(usedNow(l, o))}</span> used of a private quota of{' '}
            <span className="num">{fmt(o.quota)}</span>
          </span>
        ) : (
          'What the desk has used is sealed. It is somewhere in the fog.'
        )}
      </p>
    </div>
  );
}

export function Copy({ text, children }: { text: string; children: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-line btn-sm"
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => {
            setDone(true);
            setTimeout(() => setDone(false), 2000);
          },
          () => window.prompt('Copy this', text),
        )
      }
    >
      <span aria-live="polite">{done ? 'Copied' : children}</span>
    </button>
  );
}

export function Row({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-t border-line py-3">
      <dt className="text-dim">{k}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  children: ReactElement<Record<string, unknown>>;
}) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-medium">
        {label}
      </label>
      {cloneElement(children, { id, 'aria-describedby': note ? `${id}-note` : undefined })}
      {note && (
        <p id={`${id}-note`} className={`mt-1.5 text-[0.92rem] ${error ? 'text-limit' : 'text-dim'}`}>
          {note}
        </p>
      )}
    </div>
  );
}

/** Whole tokens typed by a person, to 6-decimal units. Undefined when it is not a positive number. */
export function parseAmount(s: string): bigint | undefined {
  const m = s.replace(/[,\s_]/g, '').match(/^(\d{1,13})(?:\.(\d{1,6}))?$/);
  if (!m) return undefined;
  const v = BigInt(m[1]!) * 1_000_000n + BigInt((m[2] ?? '').padEnd(6, '0'));
  return v > 0n && v < 2n ** 64n ? v : undefined;
}
