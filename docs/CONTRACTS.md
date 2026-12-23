# Contracts

`Plimsoll` holds the loans and `SealedTokens` makes the tokens. Neither has an owner. Many projects share both. Solidity 0.8.27, viaIR, 800 runs, cancun.

## States

```
Offered --accept (desk)--> Active --close--> Closed
   \--cancel (project)--> Cancelled
```

| Call | Who | Notes |
|---|---|---|
| `offer(terms, venues, principal, quota, proof)` | project | Pulls the tokens in. The project first calls `setOperator` on the token. |
| `cancel(id)` | project | Only before the desk accepts |
| `accept(id)` | desk | Terms are frozen from the offer on |
| `release(id, venue, amount, proof)` | desk | To an approved venue, while active, not paused and in term |
| `giveBack(id, amount, proof)` | desk | Capped at what it still owes. Refills the stock while active, goes to the project after closing. |
| `setPaused(id, paused)` | project | Public |
| `close(id)` | anyone at maturity; the desk any time; the project early once a breach is proven | Sends the stock to the project |
| `addReader(id, a)`, `removeReader(id, a)` | project | At most 3 |
| `requestConduct(id)`, `proveConduct(id, bit, proof)` | anyone | One bit for all finished slots |
| `requestReturnProof(id)`, `proveReturn(id, bit, proof)` | anyone | Only after closing |

Limits: window 10 minutes to 7 days and divisible by six, term at most 730 days, at most 8 venues.

`SealedTokens.create(erc20)` makes the sealed version of an ERC-20, once, by anyone. `offer` refuses every other token.

## The release rule

```solidity
withinQuota = amount <= quota - usedInWindow
ok          = withinQuota && amount <= stock && !stopped
moved       = transfer(ok ? amount : 0)
stopped     = stopped || !withinQuota
```

Every line runs on ciphertexts. There is no revert on an encrypted condition, because a revert would publish the answer.
Asking for more than the stock moves nothing but is not a breach. `usedInWindow`, `stock` and `released` change by what
the token reports as moved, not by what was asked.

## The rolling quota

A window is six slots. The contract keeps one encrypted sum per slot and counts the last seven slots. Any period as long
as a window touches at most seven slots, so it can never see more than the quota, wherever it starts. Used amounts free
up between one window and one window and a slot later.

Entering a new slot subtracts what has expired. It costs up to seven subtractions after a long break, and usually one.

## Venues

`erc20 = false` sends the sealed token. `erc20 = true` calls the wrapper's `unwrap`, and once the amount is decrypted
anyone can call `finalizeUnwrap` to pay out the plain ERC-20. The payout always goes to the venue in the request.

## Proof bits

`requestConduct` marks the `stopped` flag as it stood at the start of the current slot as publicly decryptable. Requests
in the running slot are never part of the answer. `proveConduct` takes the bit with the key network's signatures and
checks them against the stored handle. An over-limit bit is final. A clean bit moves `cleanThrough` forward.

## Compute

Zama allows 20,000,000 HCU per transaction and 5,000,000 in sequence. The local stack enforces both, and every call in
the tests passes. Gas on BSC Testnet is recorded by `npm run seed:testnet` in `deployments/bsc-testnet.json`.
