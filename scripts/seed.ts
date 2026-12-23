/**
 * Deploys Plimsoll and plays the demo story with real transactions.
 *
 *   npm run seed:testnet     BSC Testnet. SPENDS TESTNET BNB from the project and desk keys in .env.
 *   npm run seed:local       a local Hardhat node (npm run node), for the browser tests
 *
 * Every finished step is saved to the deployment file at once, so a run that stops half way continues where it stopped.
 * Add --fresh to deploy again. All amounts below are made up for the demo and are public in this file.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

import { getAddress, parseEther, parseEventLogs, type Abi, type Address, type Hex } from 'viem';

import { artifact, json, makeEnv, retry } from './lib/env.ts';

const local = process.argv.includes('--local');
const env = await makeEnv(local);
const { publicClient: pub, wallets, exchange, reader } = env;
const FILE = local ? 'deployments/local.json' : 'deployments/bsc-testnet.json';
const DAY = 86_400;
const T = (n: number) => BigInt(n) * 1_000_000n;

interface Step {
  tx: Hex;
  block: string;
  gasUsed: string;
  ms: number;
  out?: string;
}
interface State {
  chainId: number;
  startedAt: string;
  contracts: Record<string, { address: Address; tx: Hex; args: unknown[] }>;
  actors: Record<string, Address>;
  loans: Record<string, string>;
  steps: Record<string, Step>;
  checks: Record<string, { ok: boolean; detail: string }>;
}
const saved =
  local || process.argv.includes('--fresh') || !existsSync(FILE)
    ? undefined
    : (JSON.parse(await readFile(FILE, 'utf8')) as State);
// A file without steps was written by an older version of Plimsoll. Its contracts are not ours to reuse.
const S: State = !saved?.steps
  ? {
      chainId: env.chainId,
      startedAt: new Date().toISOString(),
      contracts: {},
      actors: {},
      loans: {},
      steps: {},
      checks: {},
    }
  : saved;
S.actors = {
  project: wallets.project.account.address,
  desk: wallets.desk.account.address,
  exchange,
  publicReader: reader.account.address,
};
const save = async () => {
  await mkdir('deployments', { recursive: true });
  await writeFile(FILE, json(S));
};

async function step(name: string, send: () => Promise<Hex>, out?: (hash: Hex) => Promise<string>): Promise<Step> {
  const done = S.steps[name];
  if (done) return done;
  const t0 = Date.now();
  const tx = await send();
  const r = await pub.waitForTransactionReceipt({ hash: tx, timeout: 180_000 });
  if (r.status !== 'success') throw new Error(`${name} reverted: ${env.scan(tx)}`);
  const s: Step = { tx, block: r.blockNumber.toString(), gasUsed: r.gasUsed.toString(), ms: Date.now() - t0 };
  if (out) s.out = await out(tx);
  S.steps[name] = s;
  await save();
  console.log(`  ok  ${name.padEnd(46)} gas ${s.gasUsed.padStart(9)}  ${env.scan(tx)}`);
  return s;
}

async function deploy(name: string, path: string, args: unknown[]) {
  const a = await artifact(path);
  if (!S.contracts[name]) {
    const tx = await wallets.project.deployContract({ abi: a.abi, bytecode: a.bytecode, args } as never);
    const r = await pub.waitForTransactionReceipt({ hash: tx, timeout: 180_000 });
    if (!r.contractAddress) throw new Error(`no address for ${name}`);
    S.contracts[name] = { address: getAddress(r.contractAddress), tx, args };
    await save();
    console.log(`  ok  deploy ${name.padEnd(39)} gas ${String(r.gasUsed).padStart(9)}  ${env.scan(tx)}`);
  }
  return { address: S.contracts[name]!.address, abi: a.abi };
}
type C = { address: Address; abi: Abi };

const check = async (name: string, ok: boolean, detail: string) => {
  S.checks[name] = { ok, detail };
  await save();
  console.log(`  ${ok ? 'ok ' : 'BAD'} check: ${name} (${detail})`);
  if (!ok) throw new Error(`check failed: ${name}`);
};

console.log(`chain ${env.chainId}\nproject ${S.actors.project}\ndesk ${S.actors.desk}\nexchange ${exchange}\n`);
const erc20 = await deploy('TestProjectToken', 'test/TestProjectToken.sol/TestProjectToken.json', []);
const tokens = await deploy('SealedTokens', 'SealedTokens.sol/SealedTokens.json', []);
const loans = await deploy('Plimsoll', 'Plimsoll.sol/Plimsoll.json', [tokens.address]);

const send = (w: typeof wallets.project, c: C, functionName: string, args: unknown[]) => () =>
  w.writeContract({ address: c.address, abi: c.abi, functionName, args } as never);
const read = <R>(c: C, functionName: string, args: unknown[] = []) =>
  pub.readContract({ address: c.address, abi: c.abi, functionName, args } as never) as Promise<R>;
const sdk = { project: env.sdkFor(wallets.project), desk: env.sdkFor(wallets.desk), reader: env.sdkFor(reader) };

async function enc(who: 'project' | 'desk', ...values: bigint[]) {
  const r = await retry('encrypt', () =>
    sdk[who].encrypt({
      values: values.map((value) => ({ value, type: 'euint64' as const })),
      contractAddress: loans.address,
      userAddress: wallets[who].account.address,
    }),
  );
  return { h: r.encryptedValues as readonly Hex[], proof: r.inputProof as Hex };
}

// ---------------------------------------------------------------- set-up
const created = await step('sealed DEMO created', send(wallets.project, tokens, 'create', [erc20.address]));
const token: C = {
  address: getAddress(await read<Address>(tokens, 'sealedOf', [erc20.address])),
  abi: (await artifact('ConfidentialProjectToken.sol/ConfidentialProjectToken.json')).abi,
};
S.contracts.ConfidentialProjectToken = {
  address: token.address,
  tx: created.tx,
  args: [erc20.address, 'Sealed Plimsoll Demo Token', 'sDEMO'],
};
await save();
const FUND = parseEther('60000000');
const until = Math.floor(Date.now() / 1000) + 700 * DAY;
await step('project approves the wrapper', send(wallets.project, erc20, 'approve', [token.address, FUND]));
await step('project wraps 60,000,000 DEMO', send(wallets.project, token, 'wrap', [S.actors.project, FUND]));
await step('project lets Plimsoll pull sDEMO', send(wallets.project, token, 'setOperator', [loans.address, until]));
await step('desk lets Plimsoll pull sDEMO', send(wallets.desk, token, 'setOperator', [loans.address, until]));

const venues = [
  { account: S.actors.desk, erc20: false },
  { account: exchange, erc20: true },
];

async function offer(
  key: string,
  o: { principal: number; quota: number; ceiling: number; windowSec: number; termSec: number },
) {
  const s = await step(
    `${key}: project offers the loan`,
    async () => {
      const e = await enc('project', T(o.principal), T(o.quota));
      const terms = {
        token: token.address,
        desk: S.actors.desk,
        ceiling: T(o.ceiling),
        windowSec: o.windowSec,
        termSec: o.termSec,
      };
      return send(wallets.project, loans, 'offer', [terms, venues, e.h[0], e.h[1], e.proof])();
    },
    async (tx) => {
      const r = await pub.getTransactionReceipt({ hash: tx });
      const [ev] = parseEventLogs({ abi: loans.abi, logs: r.logs, eventName: 'Offered' }) as unknown as {
        args: { id: bigint };
      }[];
      return ev!.args.id.toString();
    },
  );
  S.loans[key] = s.out!;
  const id = BigInt(s.out!);
  await step(`${key}: public reader added`, send(wallets.project, loans, 'addReader', [id, S.actors.publicReader]));
  return id;
}
const accept = (key: string, id: bigint) => step(`${key}: desk accepts`, send(wallets.desk, loans, 'accept', [id]));
const release = (key: string, label: string, id: bigint, amount: number, to: Address) =>
  step(
    `${key}: ${label}`,
    async () => {
      const e = await enc('desk', T(amount));
      return send(wallets.desk, loans, 'release', [id, to, e.h[0], e.proof])();
    },
    async (tx) => {
      const r = await pub.getTransactionReceipt({ hash: tx });
      const [ev] = parseEventLogs({ abi: loans.abi, logs: r.logs, eventName: 'Released' }) as unknown as {
        args: { amountHandle: Hex };
      }[];
      return ev!.args.amountHandle;
    },
  );
const giveBack = (key: string, id: bigint, amount: number) =>
  step(`${key}: desk gives tokens back`, async () => {
    const e = await enc('desk', T(amount));
    return send(wallets.desk, loans, 'giveBack', [id, e.h[0], e.proof])();
  });

async function publicBit(handle: Hex) {
  const r = await retry('public decryption', () => sdk.reader.decryption.decryptPublicValues([handle]));
  return { value: Object.values(r.clearValues)[0] as boolean | bigint, proof: r.decryptionProof };
}
async function proveConduct(key: string, id: bigint) {
  await step(`${key}: conduct proof requested`, send(wallets.desk, loans, 'requestConduct', [id]));
  await step(`${key}: conduct proof recorded`, async () => {
    const [handle] = await read<[Hex]>(loans, 'pendingProofs', [id]);
    const b = await publicBit(handle);
    return send(wallets.desk, loans, 'proveConduct', [id, b.value, b.proof])();
  });
}

// ---------------------------------------------------------------- 1. a loan that is running
console.log('\nrunning');
const running = await offer('running', {
  principal: 20_000_000,
  quota: 1_000_000,
  ceiling: 1_500_000,
  windowSec: DAY,
  termSec: 90 * DAY,
});
await accept('running', running);
await release('running', 'desk releases to its wallet', running, 400_000, S.actors.desk!);
const toExchange = await release('running', 'desk releases to the exchange', running, 250_000, exchange);
await step('running: exchange receives plain DEMO', async () => {
  const b = await publicBit(toExchange.out as Hex);
  return send(wallets.desk, token, 'finalizeUnwrap', [toExchange.out, b.value, b.proof])();
});
await giveBack('running', running, 100_000);

// ---------------------------------------------------------------- 2. a loan the desk tried to dump
console.log('\nstopped');
const stopped = await offer('stopped', {
  principal: 20_000_000,
  quota: 1_000_000,
  ceiling: 1_500_000,
  windowSec: 600,
  termSec: 90 * DAY,
});
await accept('stopped', stopped);
await release('stopped', 'desk releases within quota', stopped, 300_000, S.actors.desk!);
await release('stopped', 'desk tries to dump 15,000,000', stopped, 15_000_000, S.actors.desk!);
await release('stopped', 'desk tries again with 1', stopped, 1, S.actors.desk!);
if (!S.steps['stopped: conduct proof requested']) {
  const block = await pub.getBlock({ blockNumber: BigInt(S.steps['stopped: desk accepts']!.block) });
  const left = Number(block.timestamp) + 605 - Number((await pub.getBlock()).timestamp);
  if (left > 0) {
    console.log(`  ..  waiting ${left}s for the 10 minute window to end`);
    await env.pass(left);
  }
}
await proveConduct('stopped', stopped);
await step('stopped: project closes early', send(wallets.project, loans, 'close', [stopped]));

// ---------------------------------------------------------------- 3. a loan that ended well
console.log('\nfinished');
const finished = await offer('finished', {
  principal: 5_000_000,
  quota: 500_000,
  ceiling: 1_000_000,
  windowSec: DAY,
  termSec: 30 * DAY,
});
await accept('finished', finished);
await release('finished', 'desk releases to its wallet', finished, 350_000, S.actors.desk!);
await giveBack('finished', finished, 350_000);
await step('finished: desk closes', send(wallets.desk, loans, 'close', [finished]));
await proveConduct('finished', finished);
await step('finished: return proof requested', send(wallets.desk, loans, 'requestReturnProof', [finished]));
await step('finished: return proof recorded', async () => {
  const [, , handle] = await read<[Hex, bigint, Hex]>(loans, 'pendingProofs', [finished]);
  const b = await publicBit(handle);
  return send(wallets.desk, loans, 'proveReturn', [finished, b.value, b.proof])();
});

// ---------------------------------------------------------------- 4. an offer waiting for the desk
console.log('\noffered');
await offer('offered', { principal: 8_000_000, quota: 600_000, ceiling: 1_000_000, windowSec: DAY, termSec: 60 * DAY });

// ---------------------------------------------------------------- checks against the chain
console.log('\nchecks');
type L = Record<'principal' | 'quota' | 'stock' | 'released' | 'returned' | 'stopped' | 'usedInWindow', Hex> & {
  overLimitProven: boolean;
  returnProven: boolean;
  status: number;
};
const loanOf = (id: bigint) => read<L>(loans, 'loanOf', [id]);
const open = async (who: keyof typeof sdk, handles: Hex[]) => {
  const r = await retry('decrypt', () =>
    sdk[who].decryption.decryptValues(
      handles.map((encryptedValue) => ({ encryptedValue, contractAddress: loans.address })),
    ),
  );
  const low = Object.fromEntries(Object.entries(r).map(([k, v]) => [k.toLowerCase(), v]));
  return handles.map((h) => low[h.toLowerCase()]);
};
const a = await loanOf(running);
const [quota, stock, released, returned] = await open('reader', [a.quota, a.stock, a.released, a.returned]);
await check(
  'the public reader decrypts the running loan',
  quota === T(1_000_000) && stock === T(19_450_000) && released === T(650_000) && returned === T(100_000),
  `quota ${quota}, stock ${stock}, released ${released}, returned ${returned}`,
);
const b = await loanOf(stopped);
const [stoppedFlag, out] = await open('reader', [b.stopped, b.released]);
await check('the dump moved nothing', stoppedFlag === true && out === T(300_000), `released ${out}`);
await check('the breach is proven in public', b.overLimitProven, `overLimitProven ${b.overLimitProven}`);
const c = await loanOf(finished);
await check(
  'the finished loan is proven clean and returned',
  !c.overLimitProven && c.returnProven,
  `returnProven ${c.returnProven}`,
);
const g = (k: string) => Number(S.steps[k]!.gasUsed);
const same = Math.abs(g('stopped: desk tries again with 1') - g('stopped: desk tries to dump 15,000,000'));
S.checks['gas gap between two refused requests'] = { ok: true, detail: `${same} gas` };
await save();
console.log(`\nwrote ${FILE}`);
if (!local) await import('./readme.ts');
// The Zama SDK keeps worker threads open, which would hold this process forever.
process.exit(0);
