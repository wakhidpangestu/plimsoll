/**
 * Mutation test: break the contract in one place at a time and check that the tests notice.
 *
 *   npm run test:mutation            all mutants, a few minutes
 *   npm run test:mutation -- clamp   only mutants whose name contains "clamp"
 *
 * Works in a temporary copy, so the repository is never touched.
 */
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const FILE = 'contracts/Plimsoll.sol';
const MUTANTS: [name: string, from: string, to: string][] = [
  ['any token is accepted', 'if (!TOKENS.isSealed(t.token)) revert UnknownToken();', ''],
  [
    'quota is not clamped',
    'FHE.min(FHE.fromExternal(extQuota, inputProof), t.ceiling)',
    'FHE.fromExternal(extQuota, inputProof)',
  ],
  [
    'quota check lets one more through',
    'FHE.le(amount, FHE.sub(l.quota, l.usedInWindow))',
    'FHE.le(amount, FHE.add(FHE.sub(l.quota, l.usedInWindow), 1))',
  ],
  [
    'quota check refuses the exact quota',
    'FHE.le(amount, FHE.sub(l.quota, l.usedInWindow))',
    'FHE.lt(amount, FHE.sub(l.quota, l.usedInWindow))',
  ],
  [
    'quota check can wrap',
    'FHE.le(amount, FHE.sub(l.quota, l.usedInWindow))',
    'FHE.le(FHE.add(amount, l.usedInWindow), l.quota)',
  ],
  [
    'stock is not checked',
    'FHE.and(FHE.and(withinQuota, FHE.le(amount, l.stock)), FHE.not(l.stopped))',
    'FHE.and(withinQuota, FHE.not(l.stopped))',
  ],
  [
    'stop flag is ignored',
    'FHE.and(FHE.and(withinQuota, FHE.le(amount, l.stock)), FHE.not(l.stopped))',
    'FHE.and(withinQuota, FHE.le(amount, l.stock))',
  ],
  ['a breach does not stop the loan', 'FHE.or(l.stopped, FHE.not(withinQuota))', 'FHE.or(l.stopped, l.stopped)'],
  ['a breach is forgotten', 'FHE.or(l.stopped, FHE.not(withinQuota))', 'FHE.not(withinQuota)'],
  [
    'asking over the stock counts as a breach',
    'FHE.or(l.stopped, FHE.not(withinQuota))',
    'FHE.or(l.stopped, FHE.not(ok))',
  ],
  [
    'used is not counted',
    'l.usedInWindow = _share(id, FHE.add(l.usedInWindow, moved));',
    'l.usedInWindow = _share(id, l.usedInWindow);',
  ],
  [
    'asked instead of moved is counted',
    'l.usedInWindow = _share(id, FHE.add(l.usedInWindow, moved));',
    'l.usedInWindow = _share(id, FHE.add(l.usedInWindow, amount));',
  ],
  [
    'one slot fewer is counted',
    'uint64 private constant COUNTED = SLOTS + 1;',
    'uint64 private constant COUNTED = SLOTS;',
  ],
  ['slots are not cleared', 'slots[i] = euint64.wrap(0);', ''],
  ['old slots stay in the sum', 'used = FHE.sub(used, old);', ''],
  [
    'a second release in a slot replaces the first',
    'inSlot = FHE.add(inSlot, moved);',
    'inSlot = FHE.add(moved, uint64(0));',
  ],
  ['a long break clears only one slot', 's - last < COUNTED ? s - last : COUNTED', 's - last < COUNTED ? s - last : 1'],
  [
    'proof covers the running slot',
    'FHE.makePubliclyDecryptable(l.stoppedAtSlotStart)',
    'FHE.makePubliclyDecryptable(l.stopped)',
  ],
  [
    'closing hides the last slot',
    '        l.stoppedAtSlotStart = l.stopped;\n        euint64 moved',
    '        euint64 moved',
  ],
  ['a pending proof can be replaced', ' || through == _conductProof[id].slot', ''],
  [
    'a clean answer is recorded as a breach',
    'if (overLimit) l.overLimitProven = true;',
    'if (!overLimit) l.overLimitProven = true;',
  ],
  ['answers are not checked', 'FHE.checkSignatures(handles, abi.encode(value), decryptionProof);', ''],
  [
    'return proof before closing',
    'if (l.status != Status.Closed) revert WrongStatus();\n        // A pending',
    '// A pending',
  ],
  ['return proof compares the wrong total', 'FHE.eq(l.released, l.returned)', 'FHE.eq(l.returned, l.returned)'],
  [
    'desk can give back more than it owes',
    'FHE.min(FHE.fromExternal(extAmount, inputProof), FHE.sub(l.released, l.returned))',
    'FHE.fromExternal(extAmount, inputProof)',
  ],
  ['returned tokens stay in the vault after closing', 'active ? address(this) : l.project', 'address(this)'],
  ['any venue is accepted', 'if (kind == VenueKind.None) revert VenueNotApproved();', ''],
  ['a paused loan pays', 'if (l.paused) revert LoanPaused();', ''],
  ['an ended loan pays', 'if (block.timestamp >= maturityOf(id)) revert LoanEnded();', ''],
  ['anyone can close early', 'if (block.timestamp < maturityOf(id) && !early) revert TooEarly();', ''],
  ['the project can close without proof', 'msg.sender == l.project && l.overLimitProven', 'msg.sender == l.project'],
  ['anyone can release', 'if (msg.sender != _loans[id].desk) revert NotDesk();', ''],
  ['anyone can run project calls', 'if (msg.sender != _loans[id].project) revert NotProject();', ''],
  [
    'an accepted offer can be cancelled',
    'if (l.status != Status.Offered) revert WrongStatus();\n        l.status = Status.Cancelled;',
    'l.status = Status.Cancelled;',
  ],
  ['removed readers keep reading', 'rs.pop();', 'rs.pop(); rs.push(reader);'],
  ['more than three readers', ' || rs.length >= MAX_READERS', ''],
  ['uneven windows are accepted', ' || t.windowSec % SLOTS != 0', ''],
  [
    'two ERC-20 kinds are mixed up',
    'venues[i].erc20 ? VenueKind.Erc20 : VenueKind.Confidential',
    'VenueKind.Confidential',
  ],
];

const only = process.argv[2];
const list = MUTANTS.filter(([n]) => !only || n.includes(only));
const source = readFileSync(FILE, 'utf8');
for (const [n, from] of MUTANTS)
  if (source.split(from).length < 2) throw new Error(`mutant "${n}" no longer matches the source`);

const dir = mkdtempSync(join(tmpdir(), 'plimsoll-mutate-'));
for (const f of ['contracts', 'test', 'hardhat.config.ts', 'package.json', 'tsconfig.json'])
  cpSync(f, join(dir, f), { recursive: true });
symlinkSync(resolve('node_modules'), join(dir, 'node_modules'), 'junction');

/** Stops at the first failing test, because one is enough. */
const run = () =>
  new Promise<string | undefined>((done) => {
    const p = spawn(process.execPath, ['node_modules/hardhat/dist/src/cli.js', 'test', 'nodejs'], { cwd: dir });
    let out = '';
    let killer: string | undefined;
    const on = (b: Buffer) => {
      out += b;
      const m = out.match(/\n\s+(?:✖|\d+\)) (.*?)(?: \(\d+ms\))?\n/) ?? out.match(/(Compilation failed|HHE\d+[^\n]*)/);
      if (m && !killer) {
        killer = m[1];
        p.kill('SIGKILL');
      }
    };
    p.stdout.on('data', on);
    p.stderr.on('data', on);
    p.on('close', (code) =>
      done(
        !/✔|✖|passing|\d\) /.test(out)
          ? `Compilation failed: ${out.slice(-400)}`
          : (killer ?? (code ? 'a failing test' : undefined)),
      ),
    );
  });

let survived = 0;
try {
  for (const [i, [name, from, to]] of list.entries()) {
    writeFileSync(
      join(dir, FILE),
      source.replace(from, () => to),
    );
    const killer = await run();
    if (killer?.startsWith('Compilation') || killer?.startsWith('HHE'))
      throw new Error(`mutant "${name}" did not run. ${killer}`);
    if (!killer) survived++;
    console.log(
      `${String(i + 1).padStart(2)}/${list.length} ${killer ? 'caught  ' : 'SURVIVED'} ${name}${killer ? `  <- ${killer}` : ''}`,
    );
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(`\n${list.length - survived} of ${list.length} mutants caught`);
process.exitCode = survived ? 1 : 0;
