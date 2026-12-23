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
  pick: (w: Found) => Promise<boolean>;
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

export function WalletProvider({ children }: { children: ReactNode }) {
  const found = useSyncExternalStore(watchWallets, () => list);
  const [address, setAddress] = useState<Address>();
  const [chainId, setChainId] = useState<number>();
  const [from, setFrom] = useState<Found>();
  const [menu, setMenu] = useState(false);
  const provider = from?.provider;

  const enter = useCallback(async (w: Found, accounts: readonly Address[]) => {
    const id = Number(await w.provider.request({ method: 'eth_chainId' }));
    setChainId(id);
    setFrom(w);
    setAddress(accounts[0] ? getAddress(accounts[0]) : undefined);
    return id === chain.id;
  }, []);

  const pick = useCallback(
    async (w: Found) => {
      const right = await enter(w, (await w.provider.request({ method: 'eth_requestAccounts' })) as Address[]);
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
      .then((a) => (a.length ? enter(w, a as Address[]) : undefined))
      .catch(() => undefined);
  }, [found, enter]);

  useEffect(() => {
    if (!provider) return;
    const accounts = (a: Address[]) => setAddress(a[0] ? getAddress(a[0]) : undefined);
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
