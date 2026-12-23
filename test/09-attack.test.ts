import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { Address, Hex } from 'viem';

import { DAY, reverts, setup } from './helpers.ts';

describe('foreign tokens', () => {
  /**
   * The attack: a token answers `confidentialTransferFrom` with the handle of someone else's quota. Plimsoll holds the
   * right to use that ciphertext, so sharing "the amount that moved" would hand the attacker the victim's secret.
   */
  it('a token that returns another loan’s ciphertext cannot be used, so nothing leaks', async () => {
    const f = await setup();
    const { quota } = (await f.loans.read.loanOf([await f.active()])) as unknown as { quota: Hex };
    const thief = f.w.outsider.account;
    const bad = await f.viem.deployContract('StealingToken');
    await bad.write.aim([quota]);
    const e = await f.encrypt([1n, 1n], thief.address);
    const terms = { token: bad.address, desk: f.w.desk2.account.address, ceiling: 1n, windowSec: DAY, termSec: DAY };
    const venues = [{ account: f.w.venue.account.address, erc20: false }];
    await reverts(f.loans.write.offer([terms, venues, e.h[0]!, e.h[1]!, e.proof], { account: thief }), 'UnknownToken');
    assert.equal(await f.isAllowed(quota, thief.address), false);

    // Wrapping the bad token does not help: the sealed version is our code, and never repeats a foreign answer.
    await assert.rejects(f.tokens.write.create([bad.address]));
    // A hand-made copy of the wrapper is refused too.
    const copy = await f.viem.deployContract('ConfidentialProjectToken', [f.erc20.address, 'x', 'x']);
    await reverts(
      f.loans.write.offer([{ ...terms, token: copy.address }, venues, e.h[0]!, e.h[1]!, e.proof], { account: thief }),
      'UnknownToken',
    );
  });

  it('each ERC-20 gets one sealed version, which anyone can create', async () => {
    const f = await setup();
    await reverts(f.tokens.write.create([f.erc20.address]), 'AlreadyCreated');
    await reverts(f.tokens.write.create([f.w.outsider.account.address]), 'NotAToken');
    const other = await f.viem.deployContract('TestProjectToken');
    await f.tokens.write.create([other.address], { account: f.w.outsider.account });
    const at = (await f.tokens.read.sealedOf([other.address])) as Address;
    assert.equal(await f.tokens.read.isSealed([at]), true);
    const t = await f.viem.getContractAt('ConfidentialProjectToken', at);
    assert.deepEqual([await t.read.symbol(), await t.read.name()], ['sDEMO', 'Sealed Plimsoll Demo Token']);
  });
});
