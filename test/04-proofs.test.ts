import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { Hex } from 'viem';

import { DAY, T, reverts, setup } from './helpers.ts';

const SLOT = DAY / 6;

describe('public proofs', () => {
  it('a clean record is proven slot by slot, by anyone', async () => {
    const f = await setup();
    const id = await f.active();
    await f.release(id, T(50_000));
    await reverts(f.loans.write.requestConduct([id], { account: f.w.outsider.account }), 'NothingToProve');
    await f.skip(SLOT);
    assert.equal(await f.proveConduct(id), false);
    assert.equal((await f.state(id)).raw.cleanThrough, 1n);
    await reverts(f.loans.write.requestConduct([id], { account: f.w.outsider.account }), 'NothingToProve');
    await f.skip(3 * SLOT);
    assert.equal(await f.proveConduct(id), false);
    assert.equal((await f.state(id)).raw.cleanThrough, 4n);
  });

  it('never covers the running slot, so nobody can probe the quota live', async () => {
    const f = await setup();
    const id = await f.active();
    await f.skip(SLOT);
    await f.release(id, T(50_001));
    assert.equal((await f.state(id)).stopped, true);
    assert.equal(await f.proveConduct(id), false, 'slot 0 was clean; this one is not reported yet');
    await f.skip(SLOT);
    assert.equal(await f.proveConduct(id), true);
    const { raw } = await f.state(id);
    assert.deepEqual([raw.overLimitProven, raw.cleanThrough], [true, 1n]);
  });

  it('closing settles the record at once, including the last slot', async () => {
    const f = await setup();
    const id = await f.active();
    await f.release(id, T(50_001));
    await f.loans.write.close([id], { account: f.w.desk.account });
    assert.equal(await f.proveConduct(id), true, 'a desk cannot close to hide a breach');
  });

  it('rejects a flipped answer, a proof for another loan, and a replay', async () => {
    const f = await setup();
    const bad = await f.active();
    const good = await f.active();
    await f.release(bad, T(50_001));
    await f.release(good, T(1));
    await f.skip(DAY);
    for (const id of [bad, good]) await f.loans.write.requestConduct([id]);
    const proofFor = async (id: bigint) => {
      const [h] = (await f.loans.read.pendingProofs([id])) as unknown as [Hex];
      const r = await f.fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: h });
      return { v: r.clearValue, p: r.checkSignaturesArgs.decryptionProof as Hex };
    };
    const [b, g] = [await proofFor(bad), await proofFor(good)];
    assert.deepEqual([b.v, g.v], [true, false]);
    await assert.rejects(f.loans.write.proveConduct([bad, false, b.p]));
    await assert.rejects(f.loans.write.proveConduct([bad, false, g.p]));
    await f.loans.write.proveConduct([bad, true, b.p]);
    await reverts(f.loans.write.proveConduct([bad, true, b.p]), 'NothingToProve');
    await f.loans.write.proveConduct([good, false, g.p]);
    await reverts(f.loans.write.proveConduct([999n, false, g.p]), 'NothingToProve');
  });

  it('a pending answer cannot be replaced to block it', async () => {
    const f = await setup();
    const id = await f.active();
    await f.skip(DAY);
    await f.loans.write.requestConduct([id]);
    await reverts(f.loans.write.requestConduct([id]), 'NothingToProve');
    await f.release(id, T(1));
    await f.loans.write.close([id], { account: f.w.desk.account });
    await f.loans.write.requestReturnProof([id]);
    await reverts(f.loans.write.requestReturnProof([id]), 'NothingToProve');
  });

  it('says nothing about the return while the loan runs', async () => {
    const f = await setup();
    const id = await f.active();
    await reverts(f.loans.write.requestReturnProof([id]), 'WrongStatus');
    await f.release(id, T(1));
    await reverts(f.loans.write.requestReturnProof([id]), 'WrongStatus');
  });

  it('publishes nothing but those two bits', async () => {
    const f = await setup();
    const id = await f.active();
    await f.release(id, T(1_000));
    await f.skip(DAY);
    await f.proveConduct(id);
    const l = (await f.loans.read.loanOf([id])) as unknown as Record<string, Hex>;
    for (const k of ['principal', 'quota', 'stock', 'usedInWindow', 'released', 'returned'])
      await assert.rejects(f.fhevm.helpers.decryptPublicUint64({ euint64: l[k]! }));
  });
});
