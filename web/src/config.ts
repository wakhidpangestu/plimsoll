import type { Address, Hex } from 'viem';
import { bscTestnet, hardhat } from 'viem/chains';

interface Step {
  tx: Hex;
  block: string;
  gasUsed: string;
  ms: number;
  out?: string;
}
export interface Deployment {
  chainId: number;
  startedAt: string;
  contracts: Record<string, { address: Address; tx: Hex }>;
  actors: Record<string, Address>;
  loans: Record<string, string>;
  steps: Record<string, Step>;
  checks: Record<string, { ok: boolean; detail: string }>;
}

/** PLIMSOLL_PUBLIC_CHAIN=local points the app at a local Hardhat node. Everything else is BSC Testnet. */
export const LOCAL = import.meta.env.PLIMSOLL_PUBLIC_CHAIN === 'local';
const files = import.meta.glob<Deployment>('../../deployments/*.json', { eager: true, import: 'default' });
const found = files[LOCAL ? '../../deployments/local.json' : '../../deployments/bsc-testnet.json'];

/** Written by scripts/seed.ts. Undefined until the contracts are on this chain. */
export const deployment: Deployment | undefined = found && 'loans' in found ? found : undefined;
export const chain = LOCAL ? hardhat : bscTestnet;
export const RPCS = LOCAL
  ? ['http://127.0.0.1:8545']
  : [
      ...(import.meta.env.PLIMSOLL_PUBLIC_BSC_TESTNET_RPC
        ? [import.meta.env.PLIMSOLL_PUBLIC_BSC_TESTNET_RPC as string]
        : []),
      'https://bsc-testnet-rpc.publicnode.com',
      'https://bsc-testnet.bnbchain.org',
      'https://data-seed-prebsc-1-s1.binance.org:8545',
    ];

const at = (n: string) => deployment?.contracts[n]?.address;
export const LOANS = at('Plimsoll') as Address;
export const FACTORY = at('SealedTokens') as Address;
export const DEMO_ERC20 = at('TestProjectToken') as Address;
export const REPO = 'https://github.com/wakhidpangestu/plimsoll';

const EXPLORER = 'https://testnet.bscscan.com';
export const txUrl = (h: string) => `${EXPLORER}/tx/${h}`;
export const addrUrl = (a: string) => `${EXPLORER}/address/${a}`;
