import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DAY, T, reverts, setup } from './helpers.ts';

describe('limits', () => {
  it('allows exactly the quota, and one unit more moves nothing and stops the loan for good', async () => {
    const f = await setup();
    const id = await f.active();
    assert.equal((await f.release(id, T(20_000))).moved, T(20_000));
    assert.equal((await f.release(id, T(30_000))).moved, T(30_000));
    assert.equal((await f.state(id)).stopped, false);
    assert.equal((await f.release(id, 1n)).moved, 0n);
    assert.equal((await f.state(id)).stopped, true);
    await f.skip(DAY);
    assert.equal((await f.release(id, 1n)).moved, 0n, 'time does not lift the stop');
    assert.equal(await f.balance(f.w.venue.account.address), T(50_000));
  });

  it('frees the quota one window and a slot after it was used, not before', async () => {
    const f = await setup();
    const id = await f.active();
    const start = Number((await f.state(id)).raw.startedAt);
    const at = (sec: number) => f.networkHelpers.time.setNextBlockTimestamp(start + sec);
    await at(DAY / 6 - 10);
    assert.equal((await f.release(id, T(30_000))).slot, 0n);
    await at(DAY / 2);
    assert.equal((await f.release(id, T(20_000))).slot, 3n);
    assert.equal((await f.state(id)).usedInWindow, T(50_000));
    // Seven slots after slot 0, only the first release is forgotten.
    await at((7 * DAY) / 6);
    assert.deepEqual(
      [(await f.release(id, T(30_000))).moved, (await f.state(id)).usedInWindow],
      [T(30_000), T(50_000)],
    );
    await at((7 * DAY) / 6 + 60);
    assert.equal((await f.release(id, 1n)).moved, 0n);
  });

  it('a full quota on each side of any boundary is refused, so no day sees two', async () => {
    for (const early of [DAY / 6 - 5, DAY / 2, DAY - 5]) {
      const f = await setup();
      const id = await f.active();
      const start = Number((await f.state(id)).raw.startedAt);
      await f.networkHelpers.time.setNextBlockTimestamp(start + early);
      assert.equal((await f.release(id, T(50_000))).moved, T(50_000));
      await f.networkHelpers.time.setNextBlockTimestamp(start + early + DAY - 1);
      assert.equal((await f.release(id, T(50_000))).moved, 0n, `second quota within a day of ${early}`);
    }
  });

  it('is free again after any long break, and the costliest call stays inside the compute limit', async () => {
    const f = await setup();
    const id = await f.active({ venues: [{ account: f.w.exchange.account.address, erc20: true }] });
    for (const w of [f.w.outsider, f.w.venue, f.w.venue2]) {
      await f.loans.write.addReader([id, w.account.address], { account: f.w.project.account });
    }
    for (let i = 0; i < 7; i++) {
      await f.release(id, T(5_000), f.w.exchange.account.address);
      await f.skip(DAY / 6);
    }
    await f.skip(7 * DAY);
    // Every slot expires in this one call. The local stack enforces Zama's limits and would revert.
    const r = await f.release(id, T(50_000), f.w.exchange.account.address);
    assert.equal(r.moved, T(50_000));
    assert.equal((await f.state(id)).usedInWindow, T(50_000));
  });

  it('clamps the private quota to the public ceiling, so the ceiling always holds', async () => {
    const f = await setup();
    const id = await f.active({ quota: T(900_000), ceiling: T(100_000) });
    assert.equal((await f.state(id)).quota, T(100_000), 'both sides can decrypt the clamped value before accepting');
    assert.equal((await f.release(id, T(100_000))).moved, T(100_000));
    assert.equal((await f.release(id, 1n)).moved, 0n);
  });

  it('asking for more than the stock moves nothing but is not a breach', async () => {
    const f = await setup();
    const id = await f.active({ principal: T(10_000) });
    assert.equal((await f.release(id, T(20_000))).moved, 0n);
    const s = await f.state(id);
    assert.deepEqual([s.stopped, s.usedInWindow, s.stock], [false, 0n, T(10_000)]);
  });

  it('survives amounts near the uint64 edge', async () => {
    const f = await setup();
    const max = 2n ** 64n - 1n;
    const id = await f.active({ quota: max, ceiling: max });
    assert.equal((await f.release(id, max)).moved, 0n);
    assert.equal((await f.release(id, T(1))).moved, T(1));
    const s = await f.state(id);
    assert.deepEqual([s.stock, s.usedInWindow, s.stopped], [T(999_999), T(1), false]);
    // `amount + used` would wrap around to a small number here. It must still count as a breach.
    const b = await f.active();
    await f.release(b, T(10_000));
    assert.equal((await f.release(b, max)).moved, 0n);
    assert.equal((await f.state(b)).stopped, true);
  });

  it('only the desk, only approved venues, only while active, unpaused and in term', async () => {
    const f = await setup();
    const id = await f.offer();
    await reverts(f.release(id, 1n), 'WrongStatus');
    await reverts(f.accept(id, f.w.outsider), 'NotDesk');
    await f.accept(id);
    await reverts(f.release(id, 1n, f.w.venue.account.address, f.w.outsider), 'NotDesk');
    await reverts(f.release(id, 1n, f.w.venue.account.address, f.w.project), 'NotDesk');
    await reverts(f.release(id, 1n, f.w.desk.account.address), 'VenueNotApproved');
    await reverts(f.loans.write.setPaused([id, true], { account: f.w.desk.account }), 'NotProject');
    await f.loans.write.setPaused([id, true], { account: f.w.project.account });
    await reverts(f.release(id, 1n), 'LoanPaused');
    await f.loans.write.setPaused([id, false], { account: f.w.project.account });
    assert.equal((await f.release(id, 1n)).moved, 1n);
    await f.skip(30 * DAY);
    await reverts(f.release(id, 1n), 'LoanEnded');
  });

  it('a ciphertext made for the desk cannot be used by someone else', async () => {
    const f = await setup();
    const id = await f.active();
    const other = await f.offer({}, f.w.project, f.w.desk2);
    await f.accept(other, f.w.desk2);
    const e = await f.encrypt([T(5)], f.w.desk.account.address);
    await assert.rejects(
      f.loans.write.release([other, f.w.venue.account.address, e.h[0]!, e.proof], { account: f.w.desk2.account }),
    );
    assert.equal((await f.state(id)).released, 0n);
  });

  it('never takes back more than the desk owes', async () => {
    const f = await setup();
    const id = await f.active();
    await f.fund(f.w.desk, 100_000n);
    await f.release(id, T(30_000));
    assert.equal(await f.giveBack(id, T(99_000)), T(30_000));
    assert.equal(await f.giveBack(id, T(1)), 0n);
    await reverts(f.giveBack(id, 1n, f.w.outsider), 'NotDesk');
    const s = await f.state(id);
    assert.deepEqual([s.stock, s.released, s.returned], [T(1_000_000), T(30_000), T(30_000)]);
    // Returning does not refill the quota.
    assert.equal((await f.release(id, T(20_001))).moved, 0n);
  });

  it('close: anyone at maturity, the desk any time, the project early only after a proven breach', async () => {
    const f = await setup();
    const id = await f.active();
    await reverts(f.loans.write.close([id], { account: f.w.outsider.account }), 'TooEarly');
    await reverts(f.loans.write.close([id], { account: f.w.project.account }), 'TooEarly');
    await f.release(id, T(50_001));
    await reverts(f.loans.write.close([id], { account: f.w.project.account }), 'TooEarly');
    await f.skip(DAY);
    assert.equal(await f.proveConduct(id), true);
    await reverts(f.loans.write.close([id], { account: f.w.outsider.account }), 'TooEarly');
    await f.loans.write.close([id], { account: f.w.project.account });
    assert.equal(await f.balance(f.loans.address), 0n);

    const id2 = await f.active();
    await f.loans.write.close([id2], { account: f.w.desk.account });
    await reverts(f.release(id2, 1n), 'WrongStatus');
  });
});
