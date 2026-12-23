import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { formatEther, type Hex } from 'viem';

import { DAY, STATUS, T, reverts, setup } from './helpers.ts';

describe('loan lifecycle', () => {
  it('offer, accept, release, give back, close, prove the return', async () => {
    const f = await setup();
    const id = await f.offer();
    assert.equal((await f.state(id)).stock, T(1_000_000));
    assert.equal(await f.balance(f.loans.address), T(1_000_000));
    await f.accept(id);

    assert.equal((await f.release(id, T(30_000))).moved, T(30_000));
    assert.equal(await f.balance(f.w.venue.account.address), T(30_000));
    let s = await f.state(id);
    assert.deepEqual([s.stock, s.usedInWindow, s.released], [T(970_000), T(30_000), T(30_000)]);

    // The desk bought tokens back on the market and returns them.
    await f.fund(f.w.desk, 100_000n);
    assert.equal(await f.giveBack(id, T(10_000)), T(10_000));
    s = await f.state(id);
    assert.deepEqual([s.stock, s.released, s.returned], [T(980_000), T(30_000), T(10_000)]);

    await f.skip(30 * DAY);
    const before = await f.balance(f.w.project.account.address);
    await f.loans.write.close([id], { account: f.w.outsider.account });
    assert.equal((await f.balance(f.w.project.account.address)) - before, T(980_000));
    assert.equal(await f.balance(f.loans.address), 0n);

    assert.equal(await f.proveReturn(id), false);
    // After closing, returns go straight to the project.
    assert.equal(await f.giveBack(id, T(20_000)), T(20_000));
    assert.equal(await f.balance(f.loans.address), 0n);
    assert.equal((await f.balance(f.w.project.account.address)) - before, T(1_000_000));
    assert.equal(await f.proveReturn(id), true);
    assert.equal((await f.state(id)).raw.returnProven, true);
  });

  it('an offer can be cancelled until it is accepted, and only by the project', async () => {
    const f = await setup();
    const id = await f.offer();
    await reverts(f.loans.write.cancel([id], { account: f.w.desk.account }), 'NotProject');
    const before = await f.balance(f.w.project.account.address);
    await f.loans.write.cancel([id], { account: f.w.project.account });
    assert.equal((await f.balance(f.w.project.account.address)) - before, T(1_000_000));
    assert.equal((await f.state(id)).raw.status, STATUS.Cancelled);
    await reverts(f.accept(id), 'WrongStatus');
    const id2 = await f.active();
    await reverts(f.loans.write.cancel([id2], { account: f.w.project.account }), 'WrongStatus');
  });

  it('credits what really moved: an unfunded offer holds zero', async () => {
    const f = await setup();
    const id = await f.offer({ principal: T(900_000_000) });
    assert.equal((await f.state(id)).principal, 0n);
    assert.equal(await f.balance(f.loans.address), 0n);
  });

  it('pays an exchange deposit address in plain ERC-20', async () => {
    const f = await setup();
    const venue = f.w.venue2.account.address;
    const id = await f.active({ venues: [{ account: venue, erc20: true }] });
    const r = await f.release(id, T(12_345), venue);
    assert.equal(r.moved, T(12_345));
    const s = await f.state(id);
    assert.deepEqual([s.stock, s.usedInWindow], [T(1_000_000) - T(12_345), T(12_345)]);
    assert.equal(await f.erc20.read.balanceOf([venue]), 0n);
    const p = await f.fhevm.helpers.decryptPublicUint64WithSignatures({ euint64: r.handle });
    await f.token.write.finalizeUnwrap([r.handle, p.clearValue, p.checkSignaturesArgs.decryptionProof as Hex], {
      account: f.w.outsider.account,
    });
    assert.equal(formatEther((await f.erc20.read.balanceOf([venue])) as bigint), '12345');
    // Over quota on this route: an unwrap of zero.
    assert.equal((await f.release(id, T(60_000), venue)).moved, 0n);
    assert.equal((await f.state(id)).stopped, true);
  });

  it('rejects bad terms', async () => {
    const f = await setup();
    const v = { account: f.w.venue.account.address, erc20: false };
    await reverts(f.offer({ ceiling: 0n }), 'BadTerms');
    await reverts(f.offer({ windowSec: 599 }), 'BadTerms');
    await reverts(f.offer({ windowSec: DAY + 1 }), 'BadTerms');
    await reverts(f.offer({ windowSec: 8 * DAY }), 'BadTerms');
    await reverts(f.offer({ windowSec: DAY, termSec: DAY - 1 }), 'BadTerms');
    await reverts(f.offer({ termSec: 731 * DAY }), 'BadTerms');
    await reverts(f.offer({ venues: [] }), 'BadTerms');
    await reverts(f.offer({ venues: [v, v] }), 'BadTerms');
    await reverts(f.offer({ venues: [{ account: f.loans.address, erc20: false }] }), 'BadTerms');
    await reverts(f.offer({}, f.w.project, f.w.project), 'BadTerms');
  });

  it('keeps two loans of the same token apart', async () => {
    const f = await setup();
    const a = await f.active({ principal: T(10_000), quota: T(100_000) });
    const b = await f.active({ principal: T(1_000_000) });
    // Loan a cannot spend loan b's tokens even though the contract holds them.
    assert.equal((await f.release(a, T(10_001))).moved, 0n);
    assert.equal((await f.state(a)).stopped, false);
    assert.equal((await f.release(a, T(10_000))).moved, T(10_000));
    assert.equal((await f.state(b)).stock, T(1_000_000));
    assert.equal(await f.balance(f.loans.address), T(1_000_000));
  });
});
