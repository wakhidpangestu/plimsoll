/** Everything that touches the Zama SDK. Loaded on demand: the encryption code is large. */
import { ZamaSDK, cleartext, memoryStorage } from '@zama-fhe/sdk';
import { bscTestnet as fheBscTestnet, hardhat as fheHardhat, type FheChain } from '@zama-fhe/sdk/chains';
import { createConfig } from '@zama-fhe/sdk/viem';
import { web } from '@zama-fhe/sdk/web';
import { createWalletClient, http, keccak256, toHex, type Address, type Hex, type WalletClient } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import { LOANS, LOCAL, RPCS, chain } from './config.ts';
import { publicClient } from './plimsoll.ts';

const fheChain = (
  LOCAL
    ? {
        ...fheHardhat,
        gatewayChainId: 100733346448153,
        verifyingContractAddressInputVerification: '0x6189F6c0c3E40B4a3c72ec86262295D78d845297',
        verifyingContractAddressDecryption: '0xEaaA2FC6BC259dF015Aa7Dc8e59e0B67df622721',
      }
    : { ...fheBscTestnet, network: RPCS[0]! }
) as FheChain;

const sdks = new WeakMap<WalletClient, ZamaSDK>();
function sdkFor(walletClient: WalletClient) {
  let s = sdks.get(walletClient);
  if (!s) {
    s = new ZamaSDK(
      createConfig({
        chains: [fheChain],
        publicClient,
        walletClient,
        storage: memoryStorage,
        relayers: { [fheChain.id]: LOCAL ? cleartext() : web() },
      } as never),
    );
    sdks.set(walletClient, s);
  }
  return s;
}

/**
 * A key everyone knows, on purpose. It is a reader of the demo loans, so a visitor without a wallet can run a real
 * decryption through Zama's KMS. It holds nothing and can sign nothing that matters.
 */
export const publicReader = createWalletClient({
  account: privateKeyToAccount(keccak256(toHex('plimsoll public demo reader v1'))),
  chain,
  transport: http(RPCS[0]),
});

export async function encrypt(wallet: WalletClient, values: bigint[]): Promise<{ h: Hex[]; proof: Hex }> {
  const r = await sdkFor(wallet).encrypt({
    values: values.map((value) => ({ value, type: 'euint64' as const })),
    contractAddress: LOANS,
    userAddress: wallet.account!.address,
  });
  return { h: [...(r.encryptedValues as readonly Hex[])], proof: r.inputProof as Hex };
}

const ZERO = /^0x0*$/;

/** Decrypts handles this wallet may read. The coprocessor can lag the block, so a fresh handle gets a few tries. */
export async function decrypt(
  wallet: WalletClient,
  handles: Hex[],
  contractAddress: Address = LOANS,
): Promise<(bigint | boolean)[]> {
  const live = handles.filter((h) => !ZERO.test(h));
  const r = await retry(() =>
    sdkFor(wallet).decryption.decryptValues(live.map((encryptedValue) => ({ encryptedValue, contractAddress }))),
  );
  const low = new Map(Object.entries(r).map(([k, v]) => [k.toLowerCase(), v as bigint | boolean]));
  return handles.map((h) => low.get(h.toLowerCase()) ?? 0n);
}

/** Fetches a value the contract has made public, with the KMS signatures that prove it on-chain. */
export async function publicValue(handle: Hex): Promise<{ value: bigint | boolean; proof: Hex }> {
  const r = await retry(() => sdkFor(publicReader).decryption.decryptPublicValues([handle]));
  return { value: Object.values(r.clearValues)[0] as bigint | boolean, proof: r.decryptionProof };
}

async function retry<T>(fn: () => Promise<T>, tries = 6): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const text = `${(e as Error).name} ${(e as Error).message}`;
      if (i >= tries || /reject|denied|NotEntitled|not allowed/i.test(text)) throw e;
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
}
