import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  createWalletClient,
  custom,
  getAddress,
  isAddress,
  type Address,
  type EIP1193Provider,
  type Hex,
  type WalletClient,
} from 'viem';

import { chain } from './config.ts';
import { publicClient } from './plimsoll.ts';

/** One wallet this browser really has. Name and icon come from the wallet itself, through EIP-6963. */
export interface Found {
  id: string;
  name: string;
  icon?: string;
  provider: EIP1193Provider;
}

interface Ctx {
  address?: Address;
  wallet?: WalletClient;
  /** The wallet behind the connected account. */
  from?: Found;
  wrongChain: boolean;
  found: readonly Found[];
  /** Opens the menu. The person picks the wallet there. */
  connect: () => void;
  menu: boolean;
  closeMenu: () => void;
  /** Resolves to true when the wallet is also on the right network. */
  pick: (w: Found, waiting: () => void, signal: AbortSignal) => Promise<boolean>;
  disconnect: () => void;
  switchChain: () => Promise<void>;
  /** Sends one contract call and waits for it. Throws if it reverts. */
  send: (call: {
    address: Address;
    abi: readonly unknown[];
    functionName: string;
    args: readonly unknown[];
  }) => Promise<Hex>;
}
const WalletContext = createContext<Ctx | null>(null);
export const useWallet = () => useContext(WalletContext)!;

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

// ------------------------------------------------------------------ which wallets are here
let list: readonly Found[] = [];
const watchers = new Set<() => void>();
const add = (w: Found) => {
  if (list.some((x) => x.id === w.id || x.provider === w.provider)) return;
  // The unnamed window.ethereum is only listed while no wallet has introduced itself.
  list = [...list.filter((x) => x.id !== 'injected'), w].sort((a, b) => a.name.localeCompare(b.name));
  watchers.forEach((f) => f());
};
export const lookForWallets = () => {
  window.dispatchEvent(new Event('eip6963:requestProvider'));
  if (!list.length && window.ethereum) add({ id: 'injected', name: 'Browser wallet', provider: window.ethereum });
};
window.addEventListener('eip6963:announceProvider', (e) => {
  const d = (e as CustomEvent<{ info: { rdns: string; name: string; icon: string }; provider: EIP1193Provider }>)
    .detail;
  if (!d?.info?.rdns || !d.provider) return;
  add({
    id: d.info.rdns,
    name: String(d.info.name).slice(0, 40),
    // An inline picture only. A web address here would tell a third party who is looking.
    icon: /^data:image\//.test(d.info.icon) ? d.info.icon : undefined,
    provider: d.provider,
  });
});
lookForWallets();
const watchWallets = (f: () => void) => {
  watchers.add(f);
  return () => void watchers.delete(f);
};

const LAST = 'plimsoll.wallet';
const remember = (id?: string) => {
  try {
    if (id) localStorage.setItem(LAST, id);
    else localStorage.removeItem(LAST);
  } catch {
    /* private mode */
  }
};
const last = () => {
  try {
    return localStorage.getItem(LAST);
  } catch {
    return null;
  }
};

/** Wallets that also hold other chains may list accounts that are not EVM addresses. */
const firstAccount = (a: unknown) =>
  (Array.isArray(a) ? a : [])
    .filter((x): x is string => isAddress(String(x), { strict: false }))
    .map((x) => getAddress(x))[0];

/** What the wallet itself said, dug out of the wrappers it may have put around it. */
const detail = (e: unknown): { code?: number; text: string } => {
  type Raw = { code?: number; message?: string; data?: Raw; cause?: Raw; originalError?: Raw };
  let at = e as Raw | undefined;
  let code: number | undefined;
  let text = '';
  for (let i = 0; at && typeof at === 'object' && i < 5; i++) {
    code ??= typeof at.code === 'number' ? at.code : undefined;
    if (at.message && !/^internal (json-rpc )?error\.?$/i.test(at.message)) text ||= at.message;
    at = at.data ?? at.originalError ?? at.cause;
  }
  return { code, text: text.split('\n')[0]!.slice(0, 140) };
};

/** Asks for an account. When the usual question fails inside the wallet, asks once more the newer way (EIP-2255). */
async function askAccount(w: Found, waiting: () => void, signal: AbortSignal): Promise<Address> {
  let why: unknown;
  for (const ask of [
    () => w.provider.request({ method: 'eth_requestAccounts' }),
    async () => {
      await w.provider.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] });
      return w.provider.request({ method: 'eth_accounts' });
    },
  ])
    try {
      const first = firstAccount(await ask());
      if (first) return first;
      throw new Error(`${w.name} has no Ethereum account for this page. Add or select one there, then try again.`);
    } catch (e) {
      const { code, text } = detail(e);
      // A no, or a question that is still open, is an answer.
      if (code === 4001 || /reject|denied|cancel/i.test(text)) throw new Error('User rejected');
      if (code === -32002 || /already pending/i.test(text)) {
        // The question from last time is still open in the wallet. Wait for the answer instead of giving up.
        waiting();
        while (!signal.aborted) {
          await new Promise((r) => setTimeout(r, 700));
          const first = firstAccount(await w.provider.request({ method: 'eth_accounts' }).catch(() => []));
          if (first) return first;
        }
        throw new Error('Stopped waiting.');
      }
      why ??= e;
    }
  if (/has no Ethereum account/.test((why as Error).message)) throw why;
  const { text } = detail(why);
  console.warn('wallet', w.id, why);
  throw new Error(
    `${w.name} could not answer${text ? ` (${text})` : ''}. Open it from the browser toolbar, unlock it, check that it has an Ethereum account, then try again.`,
  );
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const found = useSyncExternalStore(watchWallets, () => list);
  const [address, setAddress] = useState<Address>();
  const [chainId, setChainId] = useState<number>();
  const [from, setFrom] = useState<Found>();
  const [menu, setMenu] = useState(false);
  const provider = from?.provider;

  const enter = useCallback(async (w: Found, account: Address) => {
    // Some wallets cannot name their network before one is chosen. The account still counts, and the menu offers ours.
    const id = await w.provider.request({ method: 'eth_chainId' }).then(Number, () => undefined);
    setChainId(id);
    setFrom(w);
    setAddress(account);
    return id === chain.id;
  }, []);

  const pick = useCallback(
    async (w: Found, waiting: () => void, signal: AbortSignal) => {
      const account = await askAccount(w, waiting, signal);
      if (signal.aborted) return false;
      const right = await enter(w, account);
      remember(w.id);
      return right;
    },
    [enter],
  );

  // Come back to the wallet used last time, without asking. It answers only if it still trusts this site.
  const tried = useRef(false);
  useEffect(() => {
    const w = found.find((x) => x.id === last());
    if (!w || tried.current) return;
    tried.current = true;
    w.provider
      .request({ method: 'eth_accounts' })
      .then((a) => {
        const first = firstAccount(a);
        return first && enter(w, first);
      })
      .catch(() => undefined);
  }, [found, enter]);

  useEffect(() => {
    if (!provider) return;
    const accounts = (a: Address[]) => setAddress(firstAccount(a));
    const chainChanged = (c: string) => setChainId(Number(c));
    provider.on?.('accountsChanged', accounts);
    provider.on?.('chainChanged', chainChanged);
    return () => {
      provider.removeListener?.('accountsChanged', accounts);
      provider.removeListener?.('chainChanged', chainChanged);
    };
  }, [provider]);

  const wallet = useMemo(
    () =>
      address && provider ? createWalletClient({ account: address, chain, transport: custom(provider) }) : undefined,
    [address, provider],
  );

  const switchChain = useCallback(async () => {
    if (!wallet || !provider) return;
    try {
      await wallet.switchChain({ id: chain.id });
    } catch {
      await wallet.addChain({ chain });
      await wallet.switchChain({ id: chain.id });
    }
    setChainId(Number(await provider.request({ method: 'eth_chainId' })));
  }, [wallet, provider]);

  const send = useCallback<Ctx['send']>(
    async (call) => {
      if (!wallet || !address) throw new Error('Connect a wallet first.');
      const { request } = await publicClient.simulateContract({ ...call, account: address } as never);
      const hash = await wallet.writeContract(request as never);
      const r = await publicClient.waitForTransactionReceipt({ hash, timeout: 120_000 });
      if (r.status !== 'success') throw new Error('The transaction failed on-chain.');
      return hash;
    },
    [wallet, address],
  );

  const value = useMemo<Ctx>(
    () => ({
      address,
      wallet,
      from,
      found,
      menu,
      wrongChain: !!address && chainId !== chain.id,
      connect: () => {
        lookForWallets();
        setMenu(true);
      },
      closeMenu: () => setMenu(false),
      pick,
      disconnect: () => {
        remember();
        setAddress(undefined);
        setFrom(undefined);
      },
      switchChain,
      send,
    }),
    [address, wallet, from, found, menu, chainId, pick, switchChain, send],
  );
  return <WalletContext value={value}>{children}</WalletContext>;
}

/** The line a person needs, not the stack a developer needs. */
export function explain(e: unknown): string {
  const err = e as Error & { shortMessage?: string; cause?: unknown };
  const all = `${err.name} ${err.message} ${err.shortMessage ?? ''}`;
  const known: [RegExp, string][] = [
    [/user rejected|denied|SigningRejected/i, 'You declined it in your wallet. Nothing was sent.'],
    [/already pending|-32002/i, 'Your wallet is already asking. Open it and answer there.'],
    [
      /NotEntitled|not allowed to decrypt|not authorized/i,
      'This account is not on the list of people who can read this loan.',
    ],
    [/insufficient funds/i, 'Not enough test BNB for gas. Get some from the BNB Chain testnet faucet.'],
    [/NothingToProve/, 'There is nothing new to prove yet. The last few hours are never covered.'],
    [/VenueNotApproved/, 'That address is not one of the venues in the offer.'],
    [/UnknownToken/, 'Plimsoll only takes sealed tokens it created itself.'],
    [/LoanPaused/, 'The project has paused this loan.'],
    [/LoanEnded/, 'The term is over. Nothing more can be released.'],
    [/TooEarly/, 'The loan cannot be closed by this account yet.'],
    [/BadTerms/, 'The contract refused these terms. Check the addresses, the window and the term.'],
    [/ERC7984UnauthorizedSpender|unauthorized spender/i, 'Plimsoll is not allowed to move this token for you yet.'],
  ];
  for (const [re, text] of known) if (re.test(all)) return text;
  return (err.shortMessage ?? err.message ?? 'Something went wrong.').split('\n')[0]!.slice(0, 220);
}
