import assert from 'node:assert/strict';

import { network } from 'hardhat';
import { getAddress, parseEther, parseEventLogs, toFunctionSelector, type Address, type Hex } from 'viem';

export const LOCAL_ACL = '0x50157CFfD6bBFA2DECe204a89ec419c23ef5755D' as Address;
export const DAY = 86_400;
/** Confidential token units: 6 decimals. */
export const T = (n: number | bigint) => BigInt(n) * 1_000_000n;

export const STATUS = { None: 0, Offered: 1, Active: 2, Closed: 3, Cancelled: 4 } as const;

/** Expect a custom error, by name or by selector (errors raised in modifiers reach viem as raw data). */
export const reverts = (p: Promise<unknown>, name: string) =>
  assert.rejects(p, new RegExp(`${name}|${toFunctionSelector(`${name}()`)}`));

const aclAbi = [
  {
    type: 'function',
    name: 'isAllowed',
    stateMutability: 'view',
    inputs: [
      { name: 'handle', type: 'bytes32' },
      { name: 'account', type: 'address' },
    ],
    outputs: [{ type: 'bool' }],
  },
] as const;

export interface OfferOpts {
  principal?: bigint;
  quota?: bigint;
  ceiling?: bigint;
  windowSec?: number;
  termSec?: number;
  venues?: { account: Address; erc20: boolean }[];
}

export async function setup() {
  const connection = await network.create();
  const { viem, fhevm, networkHelpers } = connection;
  const [deployer, project, desk, exchange, venue, venue2, outsider, desk2] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();

  // The permit must start no later than chain time (the mock chain can lag the wall clock) and stay valid while tests
  // move time forward.
  for (const name of ['decryptUint64', 'decryptBool'] as const) {
    const orig = fhevm.helpers[name].bind(fhevm.helpers) as (args: Record<string, unknown>) => Promise<unknown>;
    (fhevm.helpers as unknown as Record<string, unknown>)[name] = async (args: Record<string, unknown>) => {
      const chain = Number((await publicClient.getBlock()).timestamp);
      const startTimestamp = Math.min(chain, Math.floor(Date.now() / 1000)) - 3;
      return orig({ ...args, options: { validity: { startTimestamp, durationDays: 365 } } });
    };
  }

  const erc20 = await viem.deployContract('TestProjectToken');
  const tokens = await viem.deployContract('SealedTokens');
  await tokens.write.create([erc20.address]);
  const token = await viem.getContractAt(
    'ConfidentialProjectToken',
    (await tokens.read.sealedOf([erc20.address])) as Address,
  );
  const loans = await viem.deployContract('Plimsoll', [tokens.address]);
  const abi = loans.abi;

  async function fund(w: typeof project, whole: bigint) {
    await erc20.write.transfer([w.account.address, parseEther(whole.toString())]);
    await erc20.write.approve([token.address, parseEther(whole.toString())], { account: w.account });
    await token.write.wrap([w.account.address, parseEther(whole.toString())], { account: w.account });
    await token.write.setOperator([loans.address, Number(await networkHelpers.time.latest()) + 800 * DAY], {
      account: w.account,
    });
  }
  await fund(project, 200_000_000n);

  async function encrypt(values: bigint[], user: Address) {
    const r = await fhevm.client.encryptValues({
      values: values.map((value) => ({ type: 'euint64' as const, value })),
      contractAddress: loans.address,
      userAddress: user,
    });
    return { h: r.encryptedValues as unknown as Hex[], proof: r.inputProof as Hex };
  }

  async function events(hash: Hex) {
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    return {
      receipt,
      logs: parseEventLogs({ abi, logs: receipt.logs }) as unknown as {
        eventName: string;
        args: Record<string, unknown>;
      }[],
    };
  }

  async function offer(o: OfferOpts = {}, by = project, to = desk) {
    const e = await encrypt([o.principal ?? T(1_000_000), o.quota ?? T(50_000)], by.account.address);
    const terms = {
      token: token.address,
      desk: to.account.address,
      ceiling: o.ceiling ?? T(100_000),
      windowSec: o.windowSec ?? DAY,
      termSec: o.termSec ?? 30 * DAY,
    };
    const venues = o.venues ?? [{ account: getAddress(venue.account.address), erc20: false }];
    await loans.write.offer([terms, venues, e.h[0]!, e.h[1]!, e.proof], { account: by.account });
    return (await loans.read.loanCount()) as bigint;
  }

  const accept = (id: bigint, by = desk) => loans.write.accept([id], { account: by.account });

  async function active(o: OfferOpts = {}) {
    const id = await offer(o);
    await accept(id);
    return id;
  }

  async function release(id: bigint, amount: bigint, to: Address = venue.account.address, by = desk) {
    const e = await encrypt([amount], by.account.address);
    const hash = await loans.write.release([id, to, e.h[0]!, e.proof], { account: by.account });
    const { receipt, logs } = await events(hash);
    const ev = logs.find((l) => l.eventName === 'Released')!;
    const handle = ev.args.amountHandle as Hex;
    return { receipt, logs, handle, moved: await clear64(handle), slot: ev.args.slot as bigint };
  }

  async function giveBack(id: bigint, amount: bigint, by = desk) {
    const e = await encrypt([amount], by.account.address);
    const { logs } = await events(await loans.write.giveBack([id, e.h[0]!, e.proof], { account: by.account }));
    return clear64(logs.find((l) => l.eventName === 'Returned')!.args.amountHandle as Hex);
  }

  /** Test-only cleartext reads. They bypass access control and exist only on the mock. */
  const clear64 = (euint64: Hex) => fhevm.cleartextDb.readUint64({ euint64 }) as Promise<bigint>;
  const clearBool = (ebool: Hex) => fhevm.cleartextDb.readBool({ ebool }) as Promise<boolean>;

  async function state(id: bigint) {
    const l = (await loans.read.loanOf([id])) as unknown as Record<string, never> & Record<string, Hex>;
    return {
      raw: l as unknown as Record<string, unknown>,
      principal: await clear64(l.principal!),
      quota: await clear64(l.quota!),
      stock: await clear64(l.stock!),
      usedInWindow: await clear64(l.usedInWindow!),
      released: await clear64(l.released!),
      returned: await clear64(l.returned!),
      stopped: await clearBool(l.stopped!),
    };
  }

  const balance = async (a: Address) => {
    const h = (await token.read.confidentialBalanceOf([a])) as Hex;
    return /^0x0+$/.test(h) ? 0n : clear64(h);
  };

  const isAllowed = (handle: Hex, account: Address) =>
    publicClient.readContract({ address: LOCAL_ACL, abi: aclAbi, functionName: 'isAllowed', args: [handle, account] });

  /** Ask, fetch the KMS-signed bit, prove. Anyone can do all three; the outsider does it here. */
  async function proveConduct(id: bigint) {
    await loans.write.requestConduct([id], { account: outsider.account });
    const [handle] = (await loans.read.pendingProofs([id])) as unknown as [Hex];
    const r = await fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: handle });
    await loans.write.proveConduct([id, r.clearValue, r.checkSignaturesArgs.decryptionProof as Hex], {
      account: outsider.account,
    });
    return r.clearValue;
  }
  async function proveReturn(id: bigint) {
    await loans.write.requestReturnProof([id], { account: outsider.account });
    const [, , handle] = (await loans.read.pendingProofs([id])) as unknown as [Hex, bigint, Hex];
    const r = await fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: handle });
    await loans.write.proveReturn([id, r.clearValue, r.checkSignaturesArgs.decryptionProof as Hex], {
      account: outsider.account,
    });
    return r.clearValue;
  }

  return {
    connection,
    viem,
    fhevm,
    networkHelpers,
    publicClient,
    erc20,
    tokens,
    token,
    loans,
    w: { deployer, project, desk, exchange, venue, venue2, outsider, desk2 },
    fund,
    encrypt,
    events,
    offer,
    accept,
    active,
    release,
    giveBack,
    clear64,
    clearBool,
    state,
    balance,
    isAllowed,
    proveConduct,
    proveReturn,
    skip: (sec: number) => networkHelpers.time.increase(sec),
  };
}
