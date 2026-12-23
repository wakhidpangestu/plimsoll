import type { WalletClient } from 'viem';

import { SEALED, type Loan, type Opened } from './plimsoll.ts';

/** Decrypts every sealed value of a loan for this wallet, or for the public demo reader when none is given. */
export async function openLoan(l: Loan, wallet?: WalletClient): Promise<Opened> {
  const fhe = await import('./fhe.ts');
  const values = await fhe.decrypt(
    wallet ?? fhe.publicReader,
    SEALED.map((k) => l.sealed[k]),
  );
  return Object.fromEntries(
    SEALED.map((k, i) => [k, k === 'stopped' ? Boolean(values[i]) : BigInt(values[i] as bigint)]),
  ) as Opened;
}
