import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { canProveConduct, cleanUntil, publicJson, publicSummary, worstDay, type Loan } from '../core/index.ts';
import { plan } from '../keeper/plan.ts';
import { DAY, T } from './helpers.ts';

const NO = `0x${'0'.repeat(64)}` as const;
const YES = `0x${'1'.repeat(64)}` as const;
const A = (n: number) => `0x${String(n).repeat(40)}` as const;
const loan = (o: Partial<Loan> = {}): Loan => ({
  id: 1n,
  token: A(1),
  underlying: A(2),
  symbol: 'DEMO',
  supply: T(1_000_000_000),
  project: A(3),
  desk: A(4),
  ceiling: T(1_500_000),
  windowSec: DAY,
  termSec: 90 * DAY,
  status: 'Active',
  paused: false,
  overLimitProven: false,
  returnProven: false,
  startedAt: 1000,
  maturity: 1000 + 90 * DAY,
  lastSlot: 0n,
  slot: 0n,
  cleanThrough: 0n,
  sealed: {} as Loan['sealed'],
  venues: [{ account: A(5), erc20: true }],
  readers: [],
  pending: { conduct: NO, through: 0n, fullReturn: NO },
  ...o,
});
const now = 1000 + DAY;

describe('keeper', () => {
  it('asks once per window, then records the answer', () => {
    assert.equal(plan(loan({ slot: 5n }), now), undefined);
    assert.equal(plan(loan({ slot: 6n }), now)?.do, 'requestConduct');
    assert.equal(
      plan(loan({ slot: 6n, pending: { conduct: YES, through: 6n, fullReturn: NO } }), now)?.do,
      'proveConduct',
    );
    assert.equal(plan(loan({ slot: 8n, cleanThrough: 6n }), now), undefined);
  });

  it('closes at maturity, settles the record at once, and records a return someone asked for', () => {
    assert.equal(plan(loan(), 1000 + 90 * DAY - 1), undefined);
    assert.equal(plan(loan(), 1000 + 90 * DAY)?.do, 'close');
    assert.equal(plan(loan({ status: 'Closed', lastSlot: 1n }), now)?.do, 'requestConduct');
    const closed = loan({ status: 'Closed', lastSlot: 1n, cleanThrough: 1n });
    assert.equal(plan(closed, now), undefined, 'the desk may still be giving tokens back, so the keeper does not ask');
    assert.equal(plan({ ...closed, pending: { conduct: NO, through: 0n, fullReturn: YES } }, now)?.do, 'proveReturn');
  });

  it('leaves offers, cancelled loans and proven breaches alone', () => {
    for (const status of ['Offered', 'Cancelled'] as const)
      assert.equal(plan(loan({ status, slot: 9n }), now), undefined);
    assert.equal(plan(loan({ slot: 60n, overLimitProven: true }), now), undefined);
  });
});

describe('what the public is told', () => {
  it('worst day: adds running loans, scales short windows, skips stopped and finished ones', () => {
    assert.equal(worstDay([loan()], now), T(1_500_000));
    assert.equal(worstDay([loan({ windowSec: 7 * DAY })], now), T(1_500_000));
    assert.equal(worstDay([loan({ windowSec: 3600 })], now), T(36_000_000));
    assert.equal(worstDay([loan(), loan({ paused: true })], now), T(3_000_000), 'a pause can be lifted');
    assert.equal(
      worstDay([loan({ overLimitProven: true }), loan({ status: 'Closed' }), loan({ maturity: now })], now),
      0n,
    );
  });

  it('clean until: counts finished slots and never passes the end of the term', () => {
    assert.equal(cleanUntil(loan({ cleanThrough: 6n })), 1000 + DAY);
    assert.equal(cleanUntil(loan({ cleanThrough: 9_999n })), 1000 + 90 * DAY);
    assert.equal(canProveConduct(loan({ slot: 6n, cleanThrough: 6n })), false);
  });

  it('never carries a sealed value or its handle', () => {
    const l = loan({
      sealed: { principal: YES, quota: YES, stock: YES, usedInWindow: YES, released: YES, returned: YES, stopped: YES },
    });
    assert.ok(!JSON.stringify(publicJson(l)).includes(YES));
    assert.ok(!publicSummary(l, 'https://x', 'y').includes(YES));
  });
});
