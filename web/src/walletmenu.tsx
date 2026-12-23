/** The wallet menu: what this browser has, what you can get, and the account once you are in. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { formatEther } from 'viem';

import { LOCAL, addrUrl, chain, deployment } from './config.ts';
import { publicClient, short } from './plimsoll.ts';
import { Copy, useLoad } from './ui.tsx';
import { explain, useWallet, type Found } from './wallet.tsx';

/** Wallets that let you add BSC Testnet. The links are the ones their own documentation gives. */
const KNOWN: { name: string; ids: RegExp; get: string; open?: (page: string) => string }[] = [
  {
    name: 'MetaMask',
    ids: /metamask/i,
    get: 'https://metamask.io/download',
    open: (page) => `https://link.metamask.io/dapp/${page.replace(/^https?:\/\//, '')}`,
  },
  { name: 'Rabby', ids: /rabby/i, get: 'https://rabby.io' },
  {
    name: 'OKX Wallet',
    ids: /okx|okex/i,
    get: 'https://web3.okx.com/download',
    open: (page) =>
      `https://web3.okx.com/download?deeplink=${encodeURIComponent(`okx://wallet/dapp/url?dappUrl=${encodeURIComponent(page)}`)}`,
  },
  {
    name: 'Trust Wallet',
    ids: /trust/i,
    get: 'https://trustwallet.com/download',
    open: (page) => `https://link.trustwallet.com/open_url?coin_id=60&url=${encodeURIComponent(page)}`,
  },
];
const NETWORK = LOCAL ? 'the local chain' : 'BSC Testnet';
const PHONE = /android|iphone|ipad|ipod/i.test(navigator.userAgent);

/** A wallet's own picture, or the first letter of its name. Never a logo we drew. */
const Face = ({ name, icon }: { name: string; icon?: string }) =>
  icon ? (
    <img src={icon} alt="" width={36} height={36} className="h-9 w-9 shrink-0 rounded-[9px]" />
  ) : (
    <span
      aria-hidden
      className="grid h-9 w-9 shrink-0 place-items-center rounded-[9px] border border-line-2 bg-ground font-medium text-soft"
    >
      {name[0]}
    </span>
  );

const row =
  'flex min-h-[60px] w-full cursor-pointer items-center gap-3.5 rounded-xl px-3 text-left transition-colors hover:bg-white/[0.07] disabled:cursor-wait';

function Choose() {
  const { found, pick, closeMenu } = useWallet();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<{ id: string; text: string }>();
  const go = async (w: Found) => {
    setBusy(w.id);
    setError(undefined);
    try {
      if (await pick(w)) closeMenu();
    } catch (e) {
      setError({ id: w.id, text: explain(e) });
    } finally {
      setBusy(undefined);
    }
  };
  const more = KNOWN.filter((k) => !found.some((f) => k.ids.test(`${f.id} ${f.name}`)));
  const page = window.location.href;
  const usable = PHONE ? more.filter((k) => k.open) : more;
  return (
    <>
      {found.length > 0 && (
        <section>
          <h3 className="px-3 pb-1.5 text-[0.92rem] font-normal tracking-normal text-dim">Ready in this browser</h3>
          <ul>
            {found.map((w) => (
              <li key={w.id}>
                <button className={row} disabled={!!busy} onClick={() => void go(w)}>
                  <Face name={w.name} icon={w.icon} />
                  <span className="flex-1 text-[1.05rem] font-medium">{w.name}</span>
                  <span className={`text-[0.92rem] ${busy === w.id ? 'text-ink' : 'text-dim'}`} aria-live="polite">
                    {busy === w.id ? 'Answer in the wallet…' : 'Connect'}
                  </span>
                </button>
                {error?.id === w.id && (
                  <p role="alert" className="px-3 pb-2 text-[0.95rem] text-limit">
                    {error.text}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {!found.length && (
        <p className="px-3 pb-4 text-soft">
          {PHONE
            ? 'Phone browsers cannot see your wallet app. Open this page inside the app instead.'
            : 'No wallet found in this browser. Install one, then come back to this page.'}
        </p>
      )}
      {usable.length > 0 && (
        <section className={found.length ? 'mt-4 border-t border-line pt-4' : ''}>
          <h3 className="px-3 pb-1.5 text-[0.92rem] font-normal tracking-normal text-dim">
            {PHONE ? 'Open in a wallet app' : found.length ? 'Not installed here' : 'Works with ' + NETWORK}
          </h3>
          <ul>
            {usable.map((k) => (
              <li key={k.name}>
                <a
                  className={row}
                  href={PHONE ? k.open!(page) : k.get}
                  {...(PHONE ? {} : { target: '_blank', rel: 'noreferrer' })}
                >
                  <Face name={k.name} />
                  <span className="flex-1 text-[1.05rem] font-medium">{k.name}</span>
                  <span className="text-[0.92rem] text-dim">{PHONE ? 'Open' : 'Install'}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="mt-4 border-t border-line px-3 pt-4 text-[0.95rem] text-dim">
        Connecting shares your address and nothing else.{' '}
        {deployment && (
          <a className="link text-soft" href={`#/loans/${deployment.loans.stopped}`} onClick={closeMenu}>
            Look around without a wallet
          </a>
        )}
      </p>
    </>
  );
}

function Account() {
  const { address, from, wrongChain, switchChain, disconnect, closeMenu, connect } = useWallet();
  const [error, setError] = useState<string>();
  const bnb = useLoad(async () => publicClient.getBalance({ address: address! }), [address]).data;
  return (
    <>
      <div className="flex items-center gap-3.5 px-3">
        <Face name={from?.name ?? 'Wallet'} icon={from?.icon} />
        <div>
          <p className="num text-lg">{short(address!)}</p>
          <p className="text-[0.95rem] text-dim">
            {from?.name}
            {bnb !== undefined && (
              <>
                ,{' '}
                <span className="num">
                  {Number(formatEther(bnb)).toLocaleString('en-US', { maximumFractionDigits: 4 })}
                </span>{' '}
                {chain.nativeCurrency.symbol}
              </>
            )}
          </p>
        </div>
      </div>
      {wrongChain && (
        <div className="mx-3 mt-4 rounded-xl border border-limit/60 p-4">
          <p>Your wallet is on another network. Plimsoll runs on {NETWORK}.</p>
          <button
            className="btn btn-solid btn-sm mt-3"
            onClick={() => switchChain().then(closeMenu, (e) => setError(explain(e)))}
          >
            Switch to {NETWORK}
          </button>
          {error && <p className="mt-2 text-[0.95rem] text-limit">{error}</p>}
        </div>
      )}
      <ul className="mt-4 border-t border-line pt-3">
        <li>
          <a className={row} href={`#/loans/of/${address}`} onClick={closeMenu}>
            Loans with this account
          </a>
        </li>
        {!LOCAL && (
          <li>
            <a className={row} href={addrUrl(address!)} target="_blank" rel="noreferrer">
              Open in BscScan
            </a>
          </li>
        )}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2.5 border-t border-line px-3 pt-4">
        <Copy text={address!}>Copy address</Copy>
        <button
          className="btn btn-line btn-sm"
          onClick={() => {
            disconnect();
            connect();
          }}
        >
          Use another wallet
        </button>
        <button
          className="btn btn-line btn-sm"
          onClick={() => {
            disconnect();
            closeMenu();
          }}
        >
          Disconnect
        </button>
      </div>
    </>
  );
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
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
      <div className="p-3 pb-5 pt-5">
        <div className="mb-4 flex items-center justify-between px-3">
          <h2 className="text-2xl">{title}</h2>
          <button
            className="-mr-2 grid h-11 w-11 cursor-pointer place-items-center rounded-full text-dim hover:bg-white/10 hover:text-ink"
            aria-label="Close"
            onClick={() => ref.current!.close()}
          >
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              aria-hidden
            >
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        {children}
      </div>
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
          {w.from?.icon && <img src={w.from.icon} alt="" width={18} height={18} className="rounded-[4px]" />}
          {short(w.address)}
        </>
      )}
    </button>
  );
}
