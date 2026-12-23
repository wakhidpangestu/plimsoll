# Plan

## Decision

Plimsoll started as Kerb, a spending cap for AI agents. Its core was a private limit that a contract enforces. We moved
that core to a place where the hidden number has a buyer: loans from token projects to market makers.

**One sentence:** Plimsoll is a vault for market maker loans where the terms are encrypted and the worst case is public.

## Who needs it

| Who | Problem today | What they get |
|---|---|---|
| Token project | Hands over supply and hopes | Tokens stay in a contract, at a rate it set |
| Trading desk | Cannot prove it behaved without showing its hand | A signed clean record, updated every day |
| Exchange | Asks for terms it cannot check | Reader access to live numbers |
| Holder | Learns about the loan from the chart | A ceiling that cannot be broken |

## Must hold

1. Nothing above the public ceiling can leave in any window, wherever it starts.
2. Nothing above the private quota can leave, and trying is final.
3. The confidential route does not show whether a request was paid.
4. The public can get the two answers that matter, without anyone's permission.
5. No key of ours can move, freeze or read anything.
6. A judge can check all of it without a wallet.

## Left out on purpose

Fees and option strikes, price triggers, an admin, a token, yield on the stock, more than one desk per loan. Each adds
trust or explanation and none is needed for the six points above.

## Order of work

| Step | State |
|---|---|
| Contract and tests | done |
| Web app for project, desk, reader, public | done |
| Local end to end run in a browser | done |
| Public API, badge and keeper | done |
| Deploy and seed on BSC Testnet | needs the owner's keys: `npm run seed:testnet` |
| Verify on BscScan | `npm run verify:testnet` |
| Keeper key as a repository secret | after the deploy |
| Live demo, video, thread, submission | after the deploy |
| Talk to 5 projects or desks | open |

## What would prove us wrong

If desks refuse any on-chain custody of the loan, the product fails however good the privacy is. Ask that first in every
call. A second risk: if exchanges accept paper disclosure, the reader role loses its pull.
