import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parseEther, type Hex } from 'viem';

import { DAY, LOCAL_ACL, T, setup } from './helpers.ts';

/** Gas spent on SSTORE in one transaction, per contract. */
async function storageCost(f: Awaited<ReturnType<typeof setup>>, hash: Hex) {
  type Step = { op: string; depth: number; gasCost: number; stack: string[] };
  const { structLogs } = (await f.publicClient.request({
    method: 'debug_traceTransaction',
    params: [hash, {}],
  } as never)) as {
    structLogs: Step[];
  };
  const out: Record<string, number> = {};
  const at: string[] = [f.loans.address.toLowerCase()];
  for (const s of structLogs) {
    at.length = s.depth;
    if (s.op === 'CALL' || s.op === 'STATICCALL')
      at[s.depth] = `0x${s.stack.at(-2)!.replace(/^0x/, '').padStart(40, '0').slice(-40)}`;
    if (s.op === 'DELEGATECALL') at[s.depth] = at[s.depth - 1]!;
    if (s.op === 'SSTORE') out[at[s.depth - 1]!] = (out[at[s.depth - 1]!] ?? 0) + Number(s.gasCost);
  }
  return out;
}

describe('what an observer can tell', () => {
  it('a public quota hands the desk’s remaining ammunition to anyone who reads the chain', async () => {
    const f = await setup();
    const naive = await f.viem.deployContract('NaiveLoan', [
      f.erc20.address,
      f.w.desk.account.address,
      parseEther('50000'),
      BigInt(DAY),
    ]);
    await f.erc20.write.transfer([naive.address, parseEther('1000000')]);
    await naive.write.release([f.w.venue.account.address, parseEther('41250')], { account: f.w.desk.account });
    // The hunter is a stranger with a block explorer.
    const left = ((await naive.read.quota()) as bigint) - ((await naive.read.used([0n])) as bigint);
    assert.equal(left, parseEther('8750'));
    // And a refused order announces itself.
    await assert.rejects(
      naive.write.release([f.w.venue.account.address, parseEther('8751')], { account: f.w.desk.account }),
      /over quota/,
    );
  });

  it('in Plimsoll a paid request and a refused one look the same: status, logs, sizes, storage writes', async () => {
    const f = await setup();
    const id = await f.active();
    await f.release(id, T(1_000));
    const paid = await f.release(id, T(1_000));
    const refused = await f.release(id, T(60_000));
    const after = await f.release(id, T(1_000));
    assert.deepEqual([paid.moved, refused.moved, after.moved], [T(1_000), 0n, 0n]);
    const shape = (r: typeof paid) => r.receipt.logs.map((l) => `${l.address}:${l.topics[0]}:${l.data.length}`);
    assert.deepEqual(shape(paid), shape(refused));
    assert.deepEqual(shape(paid), shape(after));
    assert.equal(paid.receipt.status, refused.receipt.status);
    // Compare storage writes contract by contract. The mock also keeps every plaintext in a CleartextDB, where writing a
    // zero is cheaper. That contract does not exist on a real chain, so it must explain the whole gas difference.
    const costs = await Promise.all([paid, refused, after].map((r) => storageCost(f, r.receipt.transactionHash)));
    for (const c of costs.slice(1)) {
      for (const real of [f.loans.address, f.token.address, LOCAL_ACL]) {
        const k = real.toLowerCase();
        assert.ok(costs[0]![k]! > 0);
        assert.equal(c[k], costs[0]![k], `storage writes in ${real}`);
      }
      assert.equal(
        Object.keys(costs[0]!).filter((k) => c[k] !== costs[0]![k]).length,
        1,
        'only the mock plaintext store differs',
      );
    }
  });
});
