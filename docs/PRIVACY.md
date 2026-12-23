# Privacy and threats

## What is encrypted

Principal, quota, stock, used in this window, released, returned, and the `stopped` flag. All are `euint64` or `ebool`
handles in `Plimsoll`. The project, the desk and at most three readers chosen by the project can decrypt them.
Covered by `test/03-access.test.ts`.

## What is public

- Addresses of the project, the desk, the venues and the readers.
- Ceiling, window length, term, start time.
- That a release, a return, a pause or a close happened, and when.
- The amount wrapped into the sealed token, and any amount unwrapped from it.
- The amount of a release to an ERC-20 venue.
- Two proof bits, each only after someone asks for it.

## Threats

| Someone tries to | What happens | Test |
|---|---|---|
| Take more than the quota | An encrypted zero moves. The loan stops for good. | `02` allows exactly the quota |
| Take one quota late in a day and another early the next | Refused. The quota counts the last seven sixths of a window, so no period of that length sees two. | `02` a full quota on each side, `06` |
| Read another loan's secret through a crafted token | Refused. A foreign token could answer a transfer with someone else's ciphertext, and Plimsoll would share it. Only tokens from `SealedTokens` are accepted. | `09` a token that returns another loan's ciphertext |
| Write a quota above the public ceiling | It is cut down to the ceiling with `FHE.min` | `02` clamps the private quota |
| Overflow the counter with a huge request | The comparison is `amount <= quota - used`, which cannot wrap | `02` survives amounts near the uint64 edge |
| Send tokens to an address nobody approved | Reverts | `02` only approved venues |
| Reuse the desk's ciphertext from another account | The input proof is bound to the sender and the contract | `02` a ciphertext made for the desk |
| Credit a loan with tokens that never arrived | The loan books what the token says it moved | `01` credits what really moved |
| Tell a refused request from a paid one | Same status, logs, sizes and storage writes on the confidential route | `05` look the same |
| Read the desk's remaining quota | Possible with a plain quota, shown on `NaiveLoan`. Not possible here. | `05` a public quota |
| Probe the quota live through the proof | The proof covers finished slots only, a sixth of a window each. Closing ends the last one. | `04` never covers the running slot |
| Record a false answer | `FHE.checkSignatures` rejects it | `04` rejects a flipped answer |
| Reuse an answer from another loan | Rejected, the handle differs | `04` rejects a flipped answer |
| Block a proof by asking again and again | A pending answer cannot be replaced | `04` a pending answer |
| Keep reading after being removed as a reader | Later values are closed. Earlier ones stay readable. | `03` a reader gets terms and totals |
| Read what other venues receive | A venue can decrypt only its own transfers | `03` a venue learns only |
| Mix two loans of the same token | Each loan has its own stock | `01` keeps two loans apart, `06` |
| Create or lose tokens through some odd order of calls | 240 random steps match a plain model | `06` |
| Hold the project's tokens past the term | Anyone can close at maturity. The rest goes to the project. | `02` close |

## What Plimsoll does not protect against

- **Sales inside an exchange.** Plimsoll controls what leaves the vault.
- **Side deals.** Tokens lent outside Plimsoll are invisible to it.
- **The ERC-20 route.** Most exchange deposit addresses need plain ERC-20. The unwrap publishes the amount, so a refused
  request shows up as zero at once. Use the confidential route when that matters.
- **Slot timing.** A finished slot can be proven, so a breach can become public a sixth of a window after it happened.
  For a daily quota that is four hours.
- **Small groups.** If a desk has one loan and unwraps right after a release, an observer can link the two amounts.
- **A project that picks bad venues.** The desk's own wallet can be a venue. The list is public so holders can judge it.
- **A paused loan.** The project can pause at any time, in public. The term keeps running.

## Who you trust

- **Zama's key network.** Decryption needs a threshold of independent parties. If enough of them worked together they
  could read sealed values. They could not move tokens.
- **Zama's coprocessors** compute on the ciphertexts. If they stop, releases and proofs wait. Nobody gains access.
- **Not us.** Plimsoll has no owner, no fee, no pause and no upgrade path. The code that was deployed is the code that runs.

## The public demo reader

The demo loans add a reader whose key is `keccak256("plimsoll public demo reader v1")`. Everyone knows it, on purpose, so
judges can run a real decryption without a wallet. It holds nothing and can change nothing. Never add it to a real loan.

## About the numbers

The local tests use Zama's cleartext stack. Access rules, input proofs, signatures and compute limits are checked. The
encryption itself is not, and gas there is not chain gas. The equality in `05` covers the loan, token and access
contracts; the test stack's own plaintext store costs slightly less when it writes a zero, and it does not exist on a
real chain.

## How we looked for mistakes

| Method | Result |
|---|---|
| Tests | 46 contract and logic tests, 32 browser tests |
| Random runs | 4 seeds, 60 steps each, checked against a plain model and against the promise itself in seconds |
| Mutation | `npm run test:mutation` breaks the contract in 38 ways, one at a time. Every one is caught. |
| Static analysis | Slither 0.11.6. No finding we had to fix. What it lists: ignored return values of `FHE.allow`, time comparisons, events after calls. |
| Reading it as an attacker | Found the foreign token attack above. No tool reported it. |
