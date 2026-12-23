/** What is there to do for one loan right now? Pure, so it can be tested without a chain. */
import { canProveConduct, isZero, type Loan } from '../core/index.ts';

export type Job = {
  do: 'requestConduct' | 'proveConduct' | 'close' | 'requestReturnProof' | 'proveReturn';
  id: bigint;
};

const HOUR = 3600;

/**
 * At most one step per loan and run. A step makes the next one possible, and the next run picks it up.
 * `every` keeps the cost down: a running loan gets a new conduct proof once per window, not once per slot.
 */
export function plan(l: Loan, now: number, every = l.windowSec): Job | undefined {
  if (l.status !== 'Active' && l.status !== 'Closed') return undefined;
  const { id } = l;
  if (!isZero(l.pending.conduct) && !l.overLimitProven) return { do: 'proveConduct', id };
  if (l.status === 'Active' && now >= l.maturity) return { do: 'close', id };
  if (canProveConduct(l)) {
    const slotSec = l.windowSec / 6;
    const unproven = Number((l.status === 'Closed' ? l.lastSlot : l.slot) - l.cleanThrough) * slotSec;
    if (l.status === 'Closed' || unproven >= Math.max(every, slotSec)) return { do: 'requestConduct', id };
  }
  if (l.status === 'Closed' && !l.returnProven && !isZero(l.pending.fullReturn)) return { do: 'proveReturn', id };
  return undefined;
}

/** Payouts left half way for this long get finished by the keeper. Before that the desk is probably on it. */
export const PAYOUT_GRACE = HOUR / 6;
