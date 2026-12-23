/** The wallet menu: what this browser has, what you can get, and the account once you are in. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { formatEther } from 'viem';

import { LOCAL, addrUrl, chain, deployment } from './config.ts';
import { publicClient, short } from './plimsoll.ts';
import { useLoad } from './ui.tsx';
import { explain, useWallet, type Found } from './wallet.tsx';

/** Wallets that let you add BSC Testnet. The links are the ones their own documentation gives. */
const KNOWN: { name: string; ids: RegExp; logo: string; get: string; open?: (page: string) => string }[] = [
  {
    name: 'MetaMask',
    ids: /metamask/i,
    logo: '/wallets/metamask.svg',
    get: 'https://metamask.io/download',
    open: (page) => `https://link.metamask.io/dapp/${page.replace(/^https?:\/\//, '')}`,
  },
  { name: 'Rabby', ids: /rabby/i, logo: '/wallets/rabby.svg', get: 'https://rabby.io' },
  {
    name: 'OKX Wallet',
    ids: /okx|okex/i,
    logo: '/wallets/okx.svg',
    get: 'https://web3.okx.com/download',
    open: (page) =>
      `https://web3.okx.com/download?deeplink=${encodeURIComponent(`okx://wallet/dapp/url?dappUrl=${encodeURIComponent(page)}`)}`,
  },
  {
    name: 'Trust Wallet',
    ids: /trust/i,
    logo: '/wallets/trust.svg',
    get: 'https://trustwallet.com/download',
    open: (page) => `https://link.trustwallet.com/open_url?coin_id=60&url=${encodeURIComponent(page)}`,
  },
];
const NETWORK = LOCAL ? 'the local chain' : 'BSC Testnet';
const PHONE = /android|iphone|ipad|ipod/i.test(navigator.userAgent);
/** The picture the wallet brought along, else the one we ship for it. */
const logoOf = (w: Pick<Found, 'id' | 'name' | 'icon'>) =>
  w.icon ?? KNOWN.find((k) => k.ids.test(`${w.id} ${w.name}`))?.logo;

const ICONS = {
  copy: 'M9 9h10v11H9zM15 9V4H5v11h4',
  done: 'm5 12.5 4.5 4.5L19 7.5',
  loans: 'M5 7h14M5 12h14M5 17h8',
  out: 'M8 16 17 7M9 7h8v8',
  swap: 'M4 9h15l-4-4M20 15H5l4 4',
  off: 'M12 4v8M7.5 7a7 7 0 1 0 9 0',
  close: 'M6 6l12 12M18 6 6 18',
} as const;
const Icon = ({ d, size = 20 }: { d: keyof typeof ICONS; size?: number }) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.7"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="shrink-0"
    aria-hidden
  >
    <path d={ICONS[d]} />
  </svg>
);

function Logo({ name, src, size }: { name: string; src?: string; size: number }) {
  const style = { width: size, height: size, borderRadius: size * 0.26 };
  return src ? (
    <img src={src} alt="" width={size} height={size} style={style} className="wallet-logo" />
  ) : (
    <span
      aria-hidden
      style={{ ...style, fontSize: size * 0.46 }}
      className="wallet-logo grid place-items-center bg-raise-2 font-medium"
    >
      {name[0]}
    </span>
  );
}

function Stage({ children }: { children: ReactNode }) {
  return (
    <div className="stage">
      <img src="/hole-720.webp" alt="" width={720} height={720} className="stage-hole" />
      <div className="stage-words" aria-live="polite">
        {children}
      </div>
    </div>
  );
}
const Words = ({ title, children }: { title: string; children: ReactNode }) => (
  <>
    <p className="text-xl font-medium tracking-[-0.02em]">{title}</p>
    <div className="mx-auto mt-1.5 max-w-[19rem] text-[0.98rem] text-dim">{children}</div>
  </>
);

type Look = { name: string; mine?: Found };

function Choose() {
  const { found, pick, closeMenu } = useWallet();
  const [look, setLook] = useState<Look>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [left, setLeft] = useState(false);
  /** The wallet has an older question open, and is waiting for its answer. */
  const [open, setOpen] = useState(false);
  const run = useRef<AbortController>(undefined);
  useEffect(() => () => run.current?.abort(), []);

  const see = (x: Look) => () => {
    if (busy || x.name === look?.name) return;
    setLook(x);
    setError(undefined);
    setLeft(false);
  };
  const go = async (w: Found) => {
    const c = new AbortController();
    run.current = c;
    setLook({ name: w.name, mine: w });
    setBusy(true);
    setOpen(false);
    setError(undefined);
    try {
      if (await pick(w, () => !c.signal.aborted && setOpen(true), c.signal)) closeMenu();
    } catch (e) {
      if (!c.signal.aborted) setError(explain(e));
    } finally {
      if (!c.signal.aborted) setBusy(false);
    }
  };

  const more = KNOWN.filter((k) => !found.some((f) => k.ids.test(`${f.id} ${f.name}`))).filter((k) => !PHONE || k.open);
  const page = window.location.href;
  return (
    <div className="wallet">
      <div className="wallet-list">
        {found.length > 0 && (
          <>
            <h3>Installed</h3>
            <ul>
              {found.map((w) => {
                const x = { name: w.name, mine: w };
                return (
                  <li key={w.id}>
                    <button
                      className="wallet-row"
                      data-on={look?.name === w.name}
                      aria-disabled={busy}
                      onPointerEnter={see(x)}
                      onFocus={see(x)}
                      onClick={() => !busy && void go(w)}
                    >
                      <Logo name={w.name} src={logoOf(w)} size={42} />
                      <span className="flex-1">{w.name}</span>
                      {busy && look?.name === w.name ? (
                        <i className="spin" />
                      ) : (
                        <i className="h-2 w-2 rounded-full bg-ink" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {more.length > 0 && (
          <>
            <h3>{PHONE ? 'Open in an app' : found.length ? 'Get another' : 'Get a wallet'}</h3>
            <ul>
              {more.map((k) => {
                const x = { name: k.name };
                return (
                  <li key={k.name}>
                    <a
                      className="wallet-row"
                      data-on={look?.name === k.name}
                      href={PHONE ? k.open!(page) : k.get}
                      {...(PHONE ? {} : { target: '_blank', rel: 'noreferrer' })}
                      onPointerEnter={see(x)}
                      onFocus={see(x)}
                      onClick={() => setLeft(!PHONE)}
                    >
                      <Logo name={k.name} src={k.logo} size={42} />
                      <span className="flex-1">{k.name}</span>
                      <span className="text-dim">
                        <Icon d="out" />
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>

      <Stage>
        {busy ? (
          <Words title={open ? `${look!.name} is waiting for you` : `Answer in ${look!.name}`}>
            {open
              ? 'Click its icon at the top right of the browser, unlock it, and approve. This page connects by itself.'
              : 'No window? Click its icon at the top right of the browser.'}{' '}
            <button
              className="link cursor-pointer text-soft"
              onClick={() => {
                run.current?.abort();
                setBusy(false);
              }}
            >
              Stop waiting
            </button>
          </Words>
        ) : error ? (
          <Words title="Not connected">
            <span role="alert" className="text-limit">
              {error}
            </span>
            <button className="btn btn-solid btn-sm mx-auto mt-4 flex" onClick={() => void go(look!.mine!)}>
              Try again
            </button>
          </Words>
        ) : left ? (
          <Words title={`Installed ${look!.name}?`}>
            This page has to load again to see it.
            <button className="btn btn-solid btn-sm mx-auto mt-4 flex" onClick={() => window.location.reload()}>
              Reload
            </button>
          </Words>
        ) : look ? (
          <Words title={look.name}>
            {look.mine
              ? 'Ready in this browser. Click to connect.'
              : PHONE
                ? 'Opens this page inside the app.'
                : 'Not in this browser yet. Opens its own download page.'}
          </Words>
        ) : (
          <Words
            title={found.length ? 'Your keys stay with you' : PHONE ? 'Your wallet is an app' : 'No wallet here yet'}
          >
            {found.length
              ? 'Plimsoll sees your address and nothing else.'
              : PHONE
                ? 'Phone browsers cannot see it. Open this page inside the app.'
                : 'Pick one to install. Any wallet that can add BSC Testnet works.'}
          </Words>
        )}
        {deployment && !busy && !error && !left && (
          <a
            className="link mt-4 inline-block text-[0.95rem] text-soft"
            href={`#/loans/${deployment.loans.stopped}`}
            onClick={closeMenu}
          >
            Look around without a wallet
          </a>
        )}
      </Stage>
    </div>
  );
}

function Account() {
  const { address, from, wrongChain, switchChain, disconnect, closeMenu, connect } = useWallet();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const bnb = useLoad(async () => publicClient.getBalance({ address: address! }), [address]).data;
  const change = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await switchChain();
      closeMenu();
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="wallet">
      <div className="wallet-list">
        <ul>
          <li>
            <button
              className="wallet-row wallet-act"
              onClick={() =>
                navigator.clipboard.writeText(address!).then(
                  () => setCopied(true),
                  () => window.prompt('Copy this', address),
                )
              }
            >
              <Icon d={copied ? 'done' : 'copy'} />
              <span aria-live="polite">{copied ? 'Copied' : 'Copy address'}</span>
            </button>
          </li>
          <li>
            <a className="wallet-row wallet-act" href={`#/loans/of/${address}`} onClick={closeMenu}>
              <Icon d="loans" />
              My loans
            </a>
          </li>
          {!LOCAL && (
            <li>
              <a className="wallet-row wallet-act" href={addrUrl(address!)} target="_blank" rel="noreferrer">
                <Icon d="out" />
                View on BscScan
              </a>
            </li>
          )}
          <li>
            <button
              className="wallet-row wallet-act"
              onClick={() => {
                disconnect();
                connect();
              }}
            >
              <Icon d="swap" />
              Use another wallet
            </button>
          </li>
          <li>
            <button
              className="wallet-row wallet-act"
              onClick={() => {
                disconnect();
                closeMenu();
              }}
            >
              <Icon d="off" />
              Disconnect
            </button>
          </li>
        </ul>
      </div>
      <Stage>
        {wrongChain ? (
          <Words title="Wrong network">
            {from?.name} is on another network. Plimsoll runs on {NETWORK}.
            {error && <span className="mt-1.5 block text-limit">{error}</span>}
            <button className="btn btn-solid btn-sm mx-auto mt-4 flex" disabled={busy} onClick={() => void change()}>
              {busy ? 'Answer in the wallet' : `Switch to ${NETWORK}`}
            </button>
          </Words>
        ) : (
          <>
            <p className="num flex items-center justify-center gap-2.5 text-xl">
              {from && <Logo name={from.name} src={logoOf(from)} size={28} />}
              {short(address!)}
            </p>
            <p className="mt-1.5 min-h-6 text-dim">
              {bnb !== undefined && (
                <span className="appear inline-block">
                  <span className="num text-ink">
                    {Number(formatEther(bnb)).toLocaleString('en-US', { maximumFractionDigits: 4 })}
                  </span>{' '}
                  {chain.nativeCurrency.symbol} on {NETWORK}
                </span>
              )}
            </p>
          </>
        )}
      </Stage>
    </div>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-label={title}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
    >
      <h2 className="absolute left-6 top-6 z-10 text-[1.45rem]">{title}</h2>
      <button className="sheet-close" aria-label="Close" onClick={() => ref.current!.close()}>
        <Icon d="close" />
      </button>
      {children}
    </dialog>
  );
}

export function WalletMenu() {
  const { menu, address, closeMenu } = useWallet();
  if (!menu) return null;
  return (
    <Sheet title={address ? 'Your wallet' : 'Connect a wallet'} onClose={closeMenu}>
      {address ? <Account /> : <Choose />}
    </Sheet>
  );
}

export function WalletButton() {
  const w = useWallet();
  const src = w.from && logoOf(w.from);
  return (
    <button
      className={`btn btn-sm ${w.address && w.wrongChain ? 'border border-limit text-limit' : 'btn-line'} ${w.address ? 'num' : ''}`}
      aria-haspopup="dialog"
      onClick={w.connect}
    >
      {!w.address ? (
        'Connect wallet'
      ) : w.wrongChain ? (
        'Wrong network'
      ) : (
        <>
          {src && <img src={src} alt="" width={20} height={20} className="rounded-[5px]" />}
          {short(w.address)}
        </>
      )}
    </button>
  );
}
