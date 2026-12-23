/**
 * Verify the Plimsoll contracts of deployments/bsc-testnet.json on BscScan Testnet through the Etherscan API v2 (chainid 97).
 *
 *   node scripts/verify-bsc-testnet.ts            export files, check on-chain bytecode, submit, poll
 *   node scripts/verify-bsc-testnet.ts --export   export files only (no network)
 *   node scripts/verify-bsc-testnet.ts --only Plimsoll   one contract
 *
 * Always writes deployments/verify/<Contract>.standard-input.json, <Contract>.constructor-args.txt and summary.json
 * so the contracts can be verified by hand (BscScan "Solidity (Standard-Json-Input)") if the API path fails.
 * The API key is read from BSCSCAN_API_KEY or ETHERSCAN_API_KEY in .env and is never printed or written.
 */
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

import { concat, createPublicClient, encodeAbiParameters, http, type Abi, type Address, type Hex } from 'viem';
import { bscTestnet } from 'viem/chains';

if (existsSync('.env')) process.loadEnvFile('.env');

const EXPORT_ONLY = process.argv.includes('--export');
const ONLY = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : undefined;
const API = 'https://api.etherscan.io/v2/api';
const CHAIN_ID = 97;
const OUT = 'deployments/verify';

type Target = { name: string; source: string; artifact: string };
type Deployment = { chainId: number; contracts: Record<string, { address: Address; tx: Hex; args: unknown[] }> };

const encode = (abi: Abi, values: unknown[]) => {
  const ctor = abi.find((x) => x.type === 'constructor');
  return ctor && 'inputs' in ctor && ctor.inputs.length
    ? encodeAbiParameters(ctor.inputs, values as never)
    : ('0x' as Hex);
};

const artifacts: Record<
  string,
  {
    abi: Abi;
    bytecode: Hex;
    deployedBytecode: Hex;
    immutableReferences?: Record<string, { start: number; length: number }[]>;
  }
> = {};
async function art(path: string) {
  artifacts[path] ??= JSON.parse(await readFile(`artifacts/contracts/${path}`, 'utf8'));
  return artifacts[path]!;
}

const target = (name: string, dir = ''): Target => ({
  name,
  source: `project/contracts/${dir}${name}.sol`,
  artifact: `${dir}${name}.sol/${name}.json`,
});
const targets = [
  target('Plimsoll'),
  target('SealedTokens'),
  target('ConfidentialProjectToken'),
  target('TestProjectToken', 'test/'),
];

async function buildInfo(artifactPath: string) {
  const a = JSON.parse(await readFile(`artifacts/contracts/${artifactPath}`, 'utf8')) as { buildInfoId?: string };
  const dir = 'artifacts/build-info';
  const files = readdirSync(dir).filter((f) => f.endsWith('.json') && !f.endsWith('.output.json'));
  const pick = a.buildInfoId
    ? files.find((f) => f === `${a.buildInfoId}.json`)
    : files.length === 1
      ? files[0]
      : undefined;
  if (!pick) throw new Error(`cannot find the build-info for ${artifactPath} in ${dir}; run npm run compile`);
  return { input: `${dir}/${pick}`, output: `${dir}/${pick.replace(/\.json$/, '.output.json')}` };
}

type AstNode = { nodeType?: string; absolutePath?: string; nodes?: AstNode[] };
function closure(root: string, asts: Record<string, { ast: AstNode }>) {
  const seen = new Set<string>();
  const stack = [root];
  while (stack.length) {
    const s = stack.pop()!;
    if (seen.has(s)) continue;
    seen.add(s);
    for (const n of asts[s]?.ast?.nodes ?? [])
      if (n.nodeType === 'ImportDirective' && n.absolutePath) stack.push(n.absolutePath);
  }
  return [...seen].sort();
}

function stripImmutables(code: Hex, refs: Record<string, { start: number; length: number }[]> | undefined) {
  const b = Buffer.from(code.slice(2), 'hex');
  for (const list of Object.values(refs ?? {})) for (const r of list) b.fill(0, r.start, r.start + r.length);
  return b.toString('hex');
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function api(params: Record<string, string>, key: string, post = false) {
  const query = new URLSearchParams({ chainid: String(CHAIN_ID), ...(post ? {} : params), apikey: key });
  const res = await fetch(`${API}?${post ? new URLSearchParams({ chainid: String(CHAIN_ID) }) : query}`, {
    method: post ? 'POST' : 'GET',
    ...(post ? { body: new URLSearchParams({ ...params, apikey: key }) } : {}),
  });
  const body = (await res.json()) as { status: string; message: string; result: string };
  return body;
}

const deployment: Deployment = JSON.parse(await readFile('deployments/bsc-testnet.json', 'utf8'));
if (deployment.chainId !== CHAIN_ID) throw new Error(`deployments/bsc-testnet.json is for chain ${deployment.chainId}`);
const selected = targets.filter((t) => !ONLY || t.name === ONLY);
if (!selected.length) throw new Error(`unknown contract ${ONLY}`);

type Info = {
  solcLongVersion: string;
  input: { language: string; sources: Record<string, unknown>; settings: Record<string, unknown> };
};
type Out = { output: { sources: Record<string, { ast: AstNode }> } };
const builds: Record<string, { info: Info; output: Out }> = {};
async function build(t: Target) {
  const bi = await buildInfo(t.artifact);
  builds[bi.input] ??= {
    info: JSON.parse(await readFile(bi.input, 'utf8')) as Info,
    output: JSON.parse(await readFile(bi.output, 'utf8')) as Out,
  };
  return builds[bi.input]!;
}
const { info } = await build(selected[0]!);
const compilerversion = `v${info.solcLongVersion}`;

await mkdir(OUT, { recursive: true });
const summary: Record<string, unknown>[] = [];
const prepared: { t: Target; address: Address; input: string; args: Hex; contractname: string }[] = [];

for (const t of selected) {
  const a = await art(t.artifact);
  const { info, output } = await build(t);
  const entry = deployment.contracts[t.name];
  if (!entry?.address) throw new Error(`no ${t.name} in deployments/`);
  const sources = Object.fromEntries(closure(t.source, output.output.sources).map((s) => [s, info.input.sources[s]]));
  const { outputSelection: _drop, ...settings } = info.input.settings;
  const standardInput = {
    language: info.input.language,
    sources,
    settings: {
      ...settings,
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode', 'evm.deployedBytecode', 'metadata'] } },
    },
  };
  const input = JSON.stringify(standardInput);
  const args = encode(a.abi, entry.args);
  const contractname = `${t.source}:${t.name}`;
  await writeFile(`${OUT}/${t.name}.standard-input.json`, JSON.stringify(standardInput, null, 2) + '\n');
  await writeFile(`${OUT}/${t.name}.constructor-args.txt`, args.slice(2) + '\n');
  prepared.push({ t, address: entry.address, input, args, contractname });
  summary.push({
    contract: t.name,
    address: entry.address,
    contractname,
    compilerversion,
    sourceFiles: Object.keys(sources).length,
    constructorArgsBytes: (args.length - 2) / 2,
  });
  console.log(
    `exported ${t.name} (${Object.keys(sources).length} sources, ${(args.length - 2) / 2} bytes of constructor args)`,
  );
}

const results: Record<string, string> = {};

if (!EXPORT_ONLY) {
  const client = createPublicClient({
    chain: bscTestnet,
    transport: http(process.env.BSC_TESTNET_RPC_URL || undefined),
  });
  for (const p of prepared) {
    const a = await art(p.t.artifact);
    const tx = await client.getTransaction({ hash: deployment.contracts[p.t.name].tx });
    const expected = concat([a.bytecode, p.args]).toLowerCase();
    // The sealed token is created by the factory, so its transaction holds a call and not the code.
    const creationOk = tx.to !== null || tx.input.toLowerCase() === expected;
    const onchain = await client.getCode({ address: p.address });
    const runtimeOk =
      !!onchain &&
      stripImmutables(onchain, a.immutableReferences) === stripImmutables(a.deployedBytecode, a.immutableReferences);
    console.log(
      `${p.t.name}: creation input ${creationOk ? 'matches' : 'DIFFERS'}, runtime bytecode ${runtimeOk ? 'matches' : 'DIFFERS'}`,
    );
    if (!creationOk || !runtimeOk) results[p.t.name] = 'local artifact does not match chain; not submitted';
  }

  const key = process.env.BSCSCAN_API_KEY || process.env.ETHERSCAN_API_KEY || '';
  if (!key) {
    for (const p of prepared) results[p.t.name] ??= 'not submitted: no BSCSCAN_API_KEY / ETHERSCAN_API_KEY in .env';
  } else {
    for (const p of prepared) {
      if (results[p.t.name]) continue;
      const already = await api({ module: 'contract', action: 'getsourcecode', address: p.address }, key);
      const row = Array.isArray(already.result) ? (already.result[0] as { SourceCode?: string }) : undefined;
      if (row?.SourceCode) {
        results[p.t.name] = 'verified (already verified on BscScan)';
        continue;
      }
      const sub = await api(
        {
          module: 'contract',
          action: 'verifysourcecode',
          contractaddress: p.address,
          sourceCode: p.input,
          codeformat: 'solidity-standard-json-input',
          contractname: p.contractname,
          compilerversion,
          constructorArguements: p.args.slice(2),
        },
        key,
        true,
      );
      if (sub.status !== '1') {
        results[p.t.name] = `submit failed: ${sub.message} / ${String(sub.result).slice(0, 200)}`;
        continue;
      }
      let status = 'pending';
      for (let i = 0; i < 30; i++) {
        await sleep(5000);
        const chk = await api({ module: 'contract', action: 'checkverifystatus', guid: sub.result }, key);
        if (/pending/i.test(String(chk.result))) continue;
        status =
          chk.status === '1' || /already verified/i.test(String(chk.result))
            ? 'verified'
            : `failed: ${String(chk.result).slice(0, 200)}`;
        break;
      }
      results[p.t.name] = status;
    }
  }
  for (const [name, r] of Object.entries(results)) console.log(`${name}: ${r}`);
}

const summaryFile = ONLY ? `${OUT}/summary-${ONLY}.json` : `${OUT}/summary.json`;
await writeFile(
  summaryFile,
  JSON.stringify(
    {
      chainId: CHAIN_ID,
      explorer: 'https://testnet.bscscan.com',
      generatedAt: new Date().toISOString(),
      compiler: {
        version: compilerversion,
        evmVersion: info.input.settings.evmVersion,
        viaIR: info.input.settings.viaIR,
        optimizer: info.input.settings.optimizer,
      },
      manual:
        'BscScan > Verify & Publish > Solidity (Standard-Json-Input): upload <Contract>.standard-input.json, paste <Contract>.constructor-args.txt, contract name as below.',
      contracts: summary.map((s) => ({
        ...s,
        status: results[s.contract as string] ?? (EXPORT_ONLY ? 'exported only' : 'unknown'),
      })),
      ...(ONLY ? { only: ONLY } : {}),
    },
    null,
    2,
  ) + '\n',
);
console.log(`wrote ${summaryFile}`);
