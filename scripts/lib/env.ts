/**
 * Clients for the two places the scripts run: BSC Testnet (97) and a local Hardhat node (31337).
 * Never print, log or write a value read from .env. Only addresses derived from keys are printed.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';

import { ZamaSDK, cleartext, memoryStorage } from '@zama-fhe/sdk';
import { bscTestnet as fheBscTestnet, hardhat as fheHardhat, type FheChain } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { createConfig } from '@zama-fhe/sdk/viem';
import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  toHex,
  type Abi,
  type Account,
  type Address,
  type Hex,
} from 'viem';
import { mnemonicToAccount, privateKeyToAccount } from 'viem/accounts';
import { bscTestnet, hardhat } from 'viem/chains';

if (existsSync('.env')) process.loadEnvFile('.env');

/**
 * A key everyone knows, on purpose. It is added as a reader of the demo loans, so anyone can run a real decryption
 * without a wallet. It can read the demo loans and do nothing else. Never add it to a real loan.
 */
export const PUBLIC_READER_KEY = keccak256(toHex('plimsoll public demo reader v1'));

/** The local node signs under its own EIP-712 domain, which differs from the SDK preset. */
export const LOCAL_FHE = {
  ...fheHardhat,
  gatewayChainId: 100733346448153,
  verifyingContractAddressInputVerification: '0x6189F6c0c3E40B4a3c72ec86262295D78d845297',
  verifyingContractAddressDecryption: '0xEaaA2FC6BC259dF015Aa7Dc8e59e0B67df622721',
} as const;

type Role = 'project' | 'desk' | 'exchange';
const KEYS: Record<Role, string[]> = {
  project: ['PROJECT_PRIVATE_KEY', 'DEPLOYER_PRIVATE_KEY'],
  desk: ['DESK_PRIVATE_KEY', 'AGENT_PRIVATE_KEY'],
  exchange: ['EXCHANGE_PRIVATE_KEY', 'MERCHANT_PRIVATE_KEY'],
};

export async function makeEnv(local: boolean) {
  const chain = local ? hardhat : bscTestnet;
  const rpc = local ? 'http://127.0.0.1:8545' : process.env.BSC_TESTNET_RPC_URL || fheBscTestnet.network;
  const publicClient = createPublicClient({ chain, transport: http(rpc) });
  const got = await publicClient.getChainId();
  if (got !== chain.id) throw new Error(`expected chain ${chain.id}, got ${got}`);

  const account = (role: Role): Account => {
    if (local) {
      const addressIndex = { project: 1, desk: 2, exchange: 3 }[role];
      return mnemonicToAccount('test test test test test test test test test test test junk', { addressIndex });
    }
    for (const n of KEYS[role]) {
      const v = process.env[n];
      if (v && /^0x[0-9a-fA-F]{64}$/.test(v)) return privateKeyToAccount(v as Hex);
    }
    throw new Error(`missing or malformed ${KEYS[role].join(' / ')} in .env (value not shown)`);
  };
  const walletOf = (a: Account) => createWalletClient({ account: a, chain, transport: http(rpc) });
  let made: { project: ReturnType<typeof walletOf>; desk: ReturnType<typeof walletOf> } | undefined;
  const roles = () => {
    if (made) return made;
    made = { project: walletOf(account('project')), desk: walletOf(account('desk')) };
    const all = [made.project.account.address, made.desk.account.address, account('exchange').address];
    if (new Set(all).size !== 3) throw new Error('project, desk and exchange must be three different accounts');
    return made;
  };
  const reader = walletOf(privateKeyToAccount(PUBLIC_READER_KEY));

  const fheChain = (
    local
      ? LOCAL_FHE
      : {
          ...fheBscTestnet,
          network: rpc,
          ...(process.env.ZAMA_RELAYER_API_KEY
            ? { auth: { __type: 'ApiKeyHeader' as const, value: process.env.ZAMA_RELAYER_API_KEY } }
            : {}),
        }
  ) as FheChain;
  const sdkFor = (w: ReturnType<typeof walletOf>) =>
    new ZamaSDK(
      createConfig({
        chains: [fheChain],
        publicClient,
        walletClient: w,
        storage: memoryStorage,
        relayers: { [fheChain.id]: local ? cleartext() : node() },
      } as never),
    );

  return {
    local,
    chainId: chain.id,
    publicClient,
    /** Only the seed script needs these keys. The keeper runs without them. */
    get wallets() {
      return roles();
    },
    get exchange() {
      return account('exchange').address;
    },
    reader,
    sdkFor,
    scan: (tx: Hex) => (local ? tx : `https://testnet.bscscan.com/tx/${tx}`),
    /** Let `sec` seconds pass: really wait on testnet, jump on the local node. */
    async pass(sec: number) {
      if (!local) return new Promise((r) => setTimeout(r, sec * 1000));
      await publicClient.request({ method: 'evm_increaseTime', params: [sec] } as never);
      await publicClient.request({ method: 'evm_mine', params: [] } as never);
    },
  };
}
export type Env = Awaited<ReturnType<typeof makeEnv>>;

export async function artifact(path: string): Promise<{ abi: Abi; bytecode: Hex }> {
  const a = JSON.parse(await readFile(`artifacts/contracts/${path}`, 'utf8'));
  return { abi: a.abi, bytecode: a.bytecode };
}

export const json = (v: unknown) => `${JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x), 2)}\n`;

/** Coprocessors compute after the transaction is mined, so a decrypt can need a few tries. */
export async function retry<T>(what: string, fn: () => Promise<T>, maxMs = 240_000): Promise<T> {
  const t0 = Date.now();
  for (let wait = 1_500; ; wait = Math.min(wait * 1.6, 12_000)) {
    try {
      return await fn();
    } catch (e) {
      if (Date.now() - t0 > maxMs) throw new Error(`${what}: ${(e as Error).message}`);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

export type Addr = Address;
