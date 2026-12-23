import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { Address, Hex } from 'viem';

import { T, reverts, setup } from './helpers.ts';

const SEALED = ['principal', 'quota', 'stock', 'usedInWindow', 'released', 'returned', 'stopped'] as const;

describe('who can decrypt what', () => {
  it('project and desk read everything; venue, exchange and strangers read nothing', async () => {
    const f = await setup();
    const id = await f.offer();
    const check = async (label: string) => {
      const l = (await f.loans.read.loanOf([id])) as unknown as Record<string, Hex>;
      for (const k of SEALED) {
        for (const who of ['project', 'desk'] as const)
          assert.equal(await f.isAllowed(l[k]!, f.w[who].account.address), true, `${label}: ${who} ${k}`);
        for (const who of ['exchange', 'venue', 'outsider'] as const)
          assert.equal(await f.isAllowed(l[k]!, f.w[who].account.address), false, `${label}: ${who} ${k}`);
      }
    };
    await check('offered');
    await f.accept(id);
    await f.release(id, T(1_000));
    await check('after a release');
    await f.release(id, T(900_000));
    await check('after a stop');
    await f.loans.write.close([id], { account: f.w.desk.account });
    await check('closed');
  });

  it('decrypts for real through the user-decrypt flow, and refuses a stranger', async () => {
    const f = await setup();
    const id = await f.offer();
    const l = (await f.loans.read.loanOf([id])) as unknown as Record<string, Hex>;
    const dec = (userAddress: Address) =>
      f.fhevm.helpers.decryptUint64({ euint64: l.quota!, contractAddress: f.loans.address, userAddress });
    assert.equal(await dec(f.w.desk.account.address), T(50_000));
    await assert.rejects(dec(f.w.outsider.account.address));
  });

  it('a venue learns only the amount it received', async () => {
    const f = await setup();
    const id = await f.active();
    const r = await f.release(id, T(1_234));
    assert.equal(await f.isAllowed(r.handle, f.w.venue.account.address), true);
    assert.equal(await f.isAllowed(r.handle, f.w.outsider.account.address), false);
  });

  it('a reader gets terms and totals now and later, and loses later values once removed', async () => {
    const f = await setup();
    const id = await f.active();
    const ex = f.w.exchange.account.address;
    await f.release(id, T(1_000));
    await reverts(f.loans.write.addReader([id, ex], { account: f.w.desk.account }), 'NotProject');
    await f.loans.write.addReader([id, ex], { account: f.w.project.account });
    await reverts(f.loans.write.addReader([id, ex], { account: f.w.project.account }), 'BadReader');
    const read = async (k: string) =>
      f.isAllowed(((await f.loans.read.loanOf([id])) as unknown as Record<string, Hex>)[k]!, ex);
    for (const k of SEALED) assert.equal(await read(k), true, k);
    await f.release(id, T(2_000));
    for (const k of SEALED) assert.equal(await read(k), true, `${k} after a release`);
    await f.loans.write.removeReader([id, ex], { account: f.w.project.account });
    await f.release(id, T(3_000));
    for (const k of ['stock', 'usedInWindow', 'released', 'stopped'])
      assert.equal(await read(k), false, `${k} after removal`);
    assert.equal(await read('quota'), true, 'values already granted stay readable: documented limit');
  });

  it('caps the number of readers', async () => {
    const f = await setup();
    const id = await f.active();
    for (const who of ['exchange', 'venue2', 'outsider'] as const)
      await f.loans.write.addReader([id, f.w[who].account.address], { account: f.w.project.account });
    await reverts(
      f.loans.write.addReader([id, f.w.desk2.account.address], { account: f.w.project.account }),
      'BadReader',
    );
  });
});
