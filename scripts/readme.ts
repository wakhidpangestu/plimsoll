// Fills the status block of README.md from deployments/bsc-testnet.json, so no address is typed by hand.
import { readFile, writeFile } from 'node:fs/promises';

const d = JSON.parse(await readFile('deployments/bsc-testnet.json', 'utf8'));
const scan = 'https://testnet.bscscan.com';
const steps = Object.entries(d.steps as Record<string, { tx: string; gasUsed: string }>);
const checks = Object.values(d.checks as Record<string, { ok: boolean }>);
const tx = (label: string, name: string) => {
  const s = d.steps[name];
  return s
    ? `| ${label} | [${s.tx.slice(0, 10)}…](${scan}/tx/${s.tx}) | ${Number(s.gasUsed).toLocaleString('en-US')} |`
    : '';
};
const block = [
  `**Status:** live on BSC Testnet. ${steps.length} demo transactions, ${checks.filter((c) => c.ok).length} of ${checks.length} checks passed.`,
  '',
  '| Contract | Address |',
  '|---|---|',
  ...Object.entries(d.contracts as Record<string, { address: string }>).map(
    ([n, c]) => `| ${n} | [\`${c.address}\`](${scan}/address/${c.address}#code) |`,
  ),
  '',
  '| Demo step | Transaction | Gas |',
  '|---|---|---|',
  tx('Release inside the quota', 'stopped: desk releases within quota'),
  tx('Dump of 15,000,000, refused', 'stopped: desk tries to dump 15,000,000'),
  tx('Breach proven in public', 'stopped: conduct proof recorded'),
  tx('Clean loan, return proven', 'finished: return proof recorded'),
  '',
  'Every step: [`deployments/bsc-testnet.json`](deployments/bsc-testnet.json).',
].join('\n');
const md = await readFile('README.md', 'utf8');
await writeFile(
  'README.md',
  md.replace(/<!-- live:start -->[\s\S]*<!-- live:end -->/, () => `<!-- live:start -->\n${block}\n<!-- live:end -->`),
);
console.log('README.md status block updated');
