import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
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

interface Ctx {
  address?: Address;
  wallet?: WalletClient;
  wrongChain: boolean;
  connect: () => Promise<void>;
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

/** The first wallet that announces itself (EIP-6963), else window.ethereum. */
let announced: EIP1193Provider | undefined;
if (typeof window !== 'undefined') {
  window.addEventListener('eip6963:announceProvider', (e) => {
    announced ??= (e as CustomEvent<{ provider: EIP1193Provider }>).detail.provider;
  });
  window.dispatchEvent(new Event('eip6963:requestProvider'));
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [address, setAddress] = useState<Address>();
  const [chainId, setChainId] = useState<number>();
  const [provider, setProvider] = useState<EIP1193Provider>();

  const connect = useCallback(async () => {
    const p = window.ethereum ?? announced;
    if (!p) throw new Error('No wallet found. Install a browser wallet such as MetaMask or Rabby, then reload.');
    const [a] = (await p.request({ method: 'eth_requestAccounts' })) as Address[];
    setProvider(p);
    setChainId(Number(await p.request({ method: 'eth_chainId' })));
    setAddress(a ? getAddress(a) : undefined);
  }, []);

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
      wrongChain: !!address && chainId !== chain.id,
      connect,
      disconnect: () => setAddress(undefined),
      switchChain,
      send,
    }),
    [address, wallet, chainId, connect, switchChain, send],
  );
  return <WalletContext value={value}>{children}</WalletContext>;
}

/** The line a person needs, not the stack a developer needs. */
export function explain(e: unknown): string {
  const err = e as Error & { shortMessage?: string; cause?: unknown };
  const all = `${err.name} ${err.message} ${err.shortMessage ?? ''}`;
  const known: [RegExp, string][] = [
    [/user rejected|denied|SigningRejected/i, 'You declined it in your wallet. Nothing was sent.'],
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
