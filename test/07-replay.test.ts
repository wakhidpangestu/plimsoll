import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DAY, T, setup } from './helpers.ts';

/**
 * The GPS case, as reported by PANews on 2026-03-25: the market maker sold 70 million tokens within 21 hours of the
 * listing and never bought. The hourly split and the loan terms below are ours; only the total and the time are reported.
 */
describe('replay: 70 million tokens in 21 hours', () => {
  it('the same order flow is stopped at the first order, the tokens go home, and the public learns why', async () => {
    const f = await setup();
    const id = await f.active({ principal: T(70_000_000), quota: T(2_500_000), ceiling: T(5_000_000) });
    const perHour = T(70_000_000) / 21n;
    let out = 0n;
    for (let h = 0; h < 21; h++) {
      out += (await f.release(id, perHour)).moved;
      await f.skip(3600);
    }
    assert.equal(out, 0n, 'the first hourly order is already over the quota, so the loan stops before anything leaves');
    await f.skip(DAY);
    assert.equal(await f.proveConduct(id), true);
    const before = await f.balance(f.w.project.account.address);
    await f.loans.write.close([id], { account: f.w.project.account });
    assert.equal((await f.balance(f.w.project.account.address)) - before, T(70_000_000));
  });

  it('a patient desk that stays inside the quota moves at most one quota in that time', async () => {
    const f = await setup();
    const id = await f.active({ principal: T(70_000_000), quota: T(2_500_000), ceiling: T(5_000_000) });
    let out = 0n;
    for (let h = 0; h < 21; h++) {
      if (out < T(2_500_000)) out += (await f.release(id, T(125_000))).moved;
      await f.skip(3600);
    }
    assert.equal(out, T(2_500_000));
    assert.equal((await f.state(id)).stock, T(67_500_000));
  });
});
