/** The web app's view of the chain. Nothing here signs anything. The reading itself lives in core/. */
import { createPublicClient, fallback, http, type Address, type Hex } from 'viem';

import {
  confidentialTokenAbi,
  plimsoll,
  plimsollAbi,
  type Loan,
  type Reader,
  type SealedKey,
} from '../../core/index.ts';
import { LOANS, LOCAL, RPCS, chain, deployment } from './config.ts';

export * from '../../core/index.ts';
export type Opened = Record<Exclude<SealedKey, 'stopped'>, bigint> & { stopped: boolean };

export const publicClient = createPublicClient({
  chain,
  transport: fallback(RPCS.map((u) => http(u, { timeout: 9000 }))),
  batch: { multicall: !LOCAL },
});

export const { getLoan, listLoans } = plimsoll(publicClient as unknown as Reader, LOANS);

export interface Activity {
  tx: Hex;
  text: string;
  block: bigint;
  /** What our demo script did in this transaction. The chain does not know it. */
  script?: string;
  /** Set when an ERC-20 payout may still need its second step. */
  payout?: { handle: Hex; token: Address };
}

const NAMES: Record<string, string> = {
  Offered: 'Project locked tokens and made the offer',
  Accepted: 'Desk accepted',
  Returned: 'Desk gave tokens back',
  Closed: 'Loan closed, the rest went to the project',
  Cancelled: 'Offer cancelled',
  ReaderAdded: 'Project added a reader',
  ReaderRemoved: 'Project removed a reader',
  ConductRequested: 'Someone asked for a conduct proof',
  ConductProven: 'Conduct proof recorded',
  ReturnRequested: 'Someone asked for a return proof',
  ReturnProven: 'Return proof recorded',
  Paused: 'Project changed the pause switch',
};

/** The public side of a recorded step: the same words any other loan gets. */
export const seenAs = (step: string) => {
  const k = (
    [
      [/offers the loan/, 'Offered'],
      [/reader added/, 'ReaderAdded'],
      [/accepts/, 'Accepted'],
      [/gives tokens back/, 'Returned'],
      [/closes/, 'Closed'],
      [/conduct proof requested/, 'ConductRequested'],
      [/conduct proof recorded/, 'ConductProven'],
      [/return proof requested/, 'ReturnRequested'],
      [/return proof recorded/, 'ReturnProven'],
    ] as const
  ).find(([re]) => re.test(step));
  if (k) return NAMES[k[1]]!;
  if (/receives plain/.test(step)) return 'ERC-20 payout finished';
  return /exchange/.test(step)
    ? 'Desk sent a release request (ERC-20 payout)'
    : 'Desk sent a release request (confidential)';
};

/** Recorded demo steps, plus recent events. Public RPCs only serve a limited range of logs. */
export async function activityOf(l: Loan): Promise<Activity[]> {
  const rows = new Map<string, Activity>();
  const key = Object.entries(deployment?.loans ?? {}).find(([, v]) => v === l.id.toString())?.[0];
  if (key && deployment)
    for (const [name, s] of Object.entries(deployment.steps))
      if (name.startsWith(`${key}: `)) {
        const script = name.slice(key.length + 2);
        rows.set(s.tx, {
          tx: s.tx,
          text: seenAs(script),
          block: BigInt(s.block),
          ...(/release|tries|gives/.test(script) ? { script } : {}),
        });
      }
  try {
    const head = await publicClient.getBlockNumber({ cacheTime: 0 });
    const logs = await publicClient.getContractEvents({
      address: LOANS,
      abi: plimsollAbi,
      args: { id: l.id } as never,
      fromBlock: head > 40_000n ? head - 40_000n : 0n,
      toBlock: head,
    } as never);
    for (const g of logs as unknown as {
      eventName: string;
      transactionHash: Hex;
      blockNumber: bigint;
      args: Record<string, unknown>;
    }[]) {
      const old = rows.get(g.transactionHash);
      const row: Activity = old ?? {
        tx: g.transactionHash,
        block: g.blockNumber,
        text: NAMES[g.eventName] ?? g.eventName,
      };
      if (g.eventName === 'Released') {
        if (!old) row.text = `Desk sent a release request (${g.args.erc20 ? 'ERC-20 payout' : 'confidential'})`;
        if (g.args.erc20) {
          const handle = g.args.amountHandle as Hex;
          const to = await publicClient.readContract({
            address: l.token,
            abi: confidentialTokenAbi,
            functionName: 'unwrapRequester',
            args: [handle],
          });
          if (!/^0x0+$/.test(to)) row.payout = { handle, token: l.token };
        }
      }
      rows.set(g.transactionHash, row);
    }
  } catch {
    /* the recorded steps still show */
  }
  return [...rows.values()].sort((a, b) => Number(b.block - a.block));
}
