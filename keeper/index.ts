/**
 * The keeper: does the public chores nobody should have to remember, and tells people when something happened.
 *
 *   npm run keeper              one pass, then exit (for cron or GitHub Actions)
 *   npm run keeper -- --watch   a pass every minute
 *   npm run keeper -- --dry     say what it would do, send nothing
 *   npm run keeper -- --local   against a local node
 *
 * It asks for conduct proofs, records them, closes loans at maturity, records return proofs and finishes ERC-20 payouts.
 * All of these are open to anyone, so its key needs gas and nothing else. If it stops, no token moves and no limit
 * changes: anyone can press the same buttons in the app.
 *
 * ALERT_WEBHOOK gets a JSON POST with `text` and `content`, which Slack and Discord both understand.
 */
import { readFile } from 'node:fs/promises';

import { createWalletClient, http, type Address, type Hex } from 'viem';
import { mnemonicToAccount, privateKeyToAccount } from 'viem/accounts';

import { confidentialTokenAbi, fmt, isZero, plimsoll, plimsollAbi, type Loan, type Reader } from '../core/index.ts';
import { makeEnv, retry } from '../scripts/lib/env.ts';
import { PAYOUT_GRACE, plan, type Job } from './plan.ts';

const has = (f: string) => process.argv.includes(f);
const local = has('--local');
const dry = has('--dry');
const env = await makeEnv(local);
const { publicClient: pub } = env;
const deployment = JSON.parse(
  await readFile(local ? 'deployments/local.json' : 'deployments/bsc-testnet.json', 'utf8'),
) as {
  contracts: Record<string, { address: Address }>;
};
const LOANS = deployment.contracts.Plimsoll!.address;
const { listLoans, getLoan } = plimsoll(pub as unknown as Reader, LOANS);

function account() {
  if (local)
    return mnemonicToAccount('test test test test test test test test test test test junk', { addressIndex: 9 });
  const k = process.env.KEEPER_PRIVATE_KEY;
  if (!k || !/^0x[0-9a-fA-F]{64}$/.test(k))
    throw new Error('missing or malformed KEEPER_PRIVATE_KEY (value not shown)');
  return privateKeyToAccount(k as Hex);
}
const wallet = createWalletClient({
  account: account(),
  chain: pub.chain,
  transport: http(pub.transport.url as string),
});
const sdk = env.sdkFor(env.reader);

async function send(address: Address, abi: readonly unknown[], functionName: string, args: readonly unknown[]) {
  // Simulating first turns a race with someone else into a clear message instead of a failed transaction.
  const { request } = await pub.simulateContract({
    address,
    abi,
    functionName,
    args,
    account: wallet.account,
  } as never);
  const hash = await wallet.writeContract(request as never);
  const r = await pub.waitForTransactionReceipt({ hash, timeout: 120_000 });
  if (r.status !== 'success') throw new Error('reverted');
  return hash;
}
const signed = (handle: Hex) =>
  retry('public decryption', async () => {
    const r = await sdk.decryption.decryptPublicValues([handle]);
    return { value: Object.values(r.clearValues)[0] as bigint | boolean, proof: r.decryptionProof as Hex };
  });

async function alert(text: string) {
  console.log(`  !!  ${text}`);
  const url = process.env.ALERT_WEBHOOK;
  if (!url || dry) return;
  await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text, content: text }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => console.log('  ..  the alert could not be delivered'));
}

async function run(l: Loan, job: Job) {
  const name = `Loan ${l.id} (${l.symbol})`;
  if (job.do === 'proveConduct') {
    const { value, proof } = await signed(l.pending.conduct);
    const tx = await send(LOANS, plimsollAbi, 'proveConduct', [l.id, value, proof]);
    if (value)
      await alert(
        `${name}: the market maker asked for more than its quota. The request moved nothing and the loan is stopped. ${env.scan(tx)}`,
      );
    return tx;
  }
  if (job.do === 'proveReturn') {
    const { value, proof } = await signed(l.pending.fullReturn);
    const tx = await send(LOANS, plimsollAbi, 'proveReturn', [l.id, value, proof]);
    await alert(`${name}: ${value ? 'everything came back' : 'the market maker still owes tokens'}. ${env.scan(tx)}`);
    return tx;
  }
  const tx = await send(LOANS, plimsollAbi, job.do, [l.id]);
  if (job.do === 'close')
    await alert(`${name}: the term is over. What was left went back to the project. ${env.scan(tx)}`);
  return tx;
}

/** ERC-20 payouts take two steps. If the desk closes its laptop after the first, the venue would wait forever. */
async function payouts(loans: Loan[]) {
  const head = await pub.getBlock();
  const from = head.number > 5000n ? head.number - 5000n : 0n;
  const logs = await pub.getContractEvents({
    address: LOANS,
    abi: plimsollAbi,
    eventName: 'Released',
    fromBlock: from,
    toBlock: head.number,
  });
  let n = 0;
  for (const g of logs) {
    const { id, amountHandle, erc20 } = g.args;
    const l = loans.find((x) => x.id === id);
    if (!erc20 || !l) continue;
    const to = await pub.readContract({
      address: l.token,
      abi: confidentialTokenAbi,
      functionName: 'unwrapRequester',
      args: [amountHandle!],
    });
    if (isZero(to)) continue;
    const { timestamp } = await pub.getBlock({ blockNumber: g.blockNumber });
    if (Number(head.timestamp - timestamp) < PAYOUT_GRACE) continue;
    n++;
    if (dry) {
      console.log(`  ..  would finish a payout of loan ${l.id}`);
      continue;
    }
    const { value, proof } = await signed(amountHandle!);
    const tx = await send(l.token, confidentialTokenAbi, 'finalizeUnwrap', [amountHandle, value, proof]);
    console.log(`  ok  loan ${l.id}: finished a payout of ${fmt(value as bigint)} ${l.symbol}  ${env.scan(tx)}`);
  }
  return n;
}

export async function pass() {
  const now = Number((await pub.getBlock()).timestamp);
  const loans = await listLoans(500);
  let done = 0;
  for (let l of loans) {
    // Follow a loan until it needs nothing: ask, record, ask for the return, record.
    for (let i = 0; i < 5; i++) {
      const job = plan(l, now);
      if (!job) break;
      if (dry) {
        console.log(`  ..  would ${job.do} for loan ${l.id}`);
        break;
      }
      try {
        const tx = await run(l, job);
        console.log(`  ok  loan ${l.id}: ${job.do}  ${env.scan(tx)}`);
        done++;
      } catch (e) {
        console.log(
          `  --  loan ${l.id}: ${job.do} did not go through: ${(e as Error).message.split('\n')[0]!.slice(0, 160)}`,
        );
        break;
      }
      l = (await getLoan(l.id))!;
    }
  }
  done += await payouts(loans);
  console.log(`${new Date().toISOString()}  ${loans.length} loans, ${done} ${dry ? 'payouts open' : 'steps done'}`);
}

if (has('--watch'))
  for (;;) {
    await pass().catch((e) => console.log(`  --  pass failed: ${(e as Error).message.split('\n')[0]}`));
    await new Promise((r) => setTimeout(r, 60_000));
  }
else {
  await pass();
  // The Zama SDK keeps worker threads open, which would hold this process, and the CI job, until its timeout.
  process.exit(0);
}
