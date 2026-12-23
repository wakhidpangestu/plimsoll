import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DAY, T, setup } from './helpers.ts';

/** Deterministic PRNG so a failure can be replayed from its seed. */
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

describe('random runs against a plain model', () => {
  for (const seed of [1, 7, 42, 1337]) {
    it(`seed ${seed}: 60 steps, state always matches and tokens are conserved`, async () => {
      const f = await setup();
      const r = rng(seed);
      const pick = (max: number) => T(Math.floor(r() * max));
      await f.fund(f.w.desk, 1_000_000n);
      const quota = T(20_000) + pick(40_000);
      const ceiling = T(30_000) + pick(40_000);
      const id = await f.active({ principal: T(300_000), quota, ceiling, termSec: 700 * DAY });
      const q = quota < ceiling ? quota : ceiling;
      const m = { stock: T(300_000), used: 0n, released: 0n, returned: 0n, stopped: false };
      const start = await f.networkHelpers.time.latest();
      const sent: { at: number; slot: number; amount: bigint }[] = [];
      const usedAt = (slot: number) => sent.filter((x) => x.slot > slot - 7).reduce((s, x) => s + x.amount, 0n);
      for (let i = 0; i < 60; i++) {
        const dice = r();
        if (dice < 0.62) {
          const amount = pick(m.stopped ? 30_000 : 22_000);
          const res = await f.release(id, amount);
          const slot = Number(res.slot);
          m.used = usedAt(slot);
          const within = amount <= q - m.used;
          const moved = within && amount <= m.stock && !m.stopped ? amount : 0n;
          assert.equal(res.moved, moved, `step ${i}`);
          m.stopped ||= !within;
          m.used += moved;
          m.stock -= moved;
          m.released += moved;
          const { timestamp } = await f.publicClient.getBlock({ blockNumber: res.receipt.blockNumber });
          sent.push({ at: Number(timestamp), slot, amount: moved });
        } else if (dice < 0.8) {
          const amount = pick(60_000);
          const owed = m.released - m.returned;
          const moved = amount < owed ? amount : owed;
          assert.equal(await f.giveBack(id, amount), moved, `step ${i}`);
          m.returned += moved;
          m.stock += moved;
        } else await f.skip(Math.floor(r() * (r() < 0.2 ? 3 : 0.4) * DAY));

        const s = await f.state(id);
        assert.deepEqual(
          [s.stock, s.usedInWindow, s.released, s.returned, s.stopped],
          [m.stock, m.used, m.released, m.returned, m.stopped],
          `step ${i}`,
        );
        assert.equal(s.stock + s.released - s.returned, s.principal);
        assert.equal(await f.balance(f.loans.address), s.stock);
      }
      assert.ok(start > 0);
      // The promise itself, checked in seconds and without slots: no 24 hours see more than the quota.
      for (const x of sent) {
        const day = sent.filter((y) => y.at >= x.at && y.at < x.at + DAY).reduce((s, y) => s + y.amount, 0n);
        assert.ok(day <= q && day <= ceiling, `24 hours from ${x.at}`);
      }
    });
  }
});
