<img src="web/public/hole-720.webp" alt="" width="220">

# Plimsoll

**Private terms. Public limits.**

Plimsoll holds the tokens a project lends to its market maker. The contract terms stay encrypted. The worst case does not:
everyone can see how many tokens can leave in any 24 hours, and the contract enforces it.

The name comes from the Plimsoll line, the mark on a ship's hull: you cannot see the cargo, but you can see when it is
too much. The logo is a black hole for the same reason. Nobody sees inside. Everybody sees where the edge is.

Built for the BNB Privacy Hackathon, Zama track. BNB Smart Chain Testnet, `@fhevm/solidity`, ERC-7984.

<!-- live:start -->
**Status:** live on BSC Testnet. 33 demo transactions, 5 of 5 checks passed.

| Contract | Address |
|---|---|
| TestProjectToken | [`0xa4194d6f979f8575D0523440fb29B8d03c4adfb0`](https://testnet.bscscan.com/address/0xa4194d6f979f8575D0523440fb29B8d03c4adfb0#code) |
| SealedTokens | [`0x204244437755Ea4F9CD9fa76d003E5d869e8D4F2`](https://testnet.bscscan.com/address/0x204244437755Ea4F9CD9fa76d003E5d869e8D4F2#code) |
| Plimsoll | [`0x4cC44c0953e83e357ecc0d518E9a21b25664aC2C`](https://testnet.bscscan.com/address/0x4cC44c0953e83e357ecc0d518E9a21b25664aC2C#code) |
| ConfidentialProjectToken | [`0x1972cd6Bb37B06663aAc616add7e2293f5595154`](https://testnet.bscscan.com/address/0x1972cd6Bb37B06663aAc616add7e2293f5595154#code) |

| Demo step | Transaction | Gas |
|---|---|---|
| Release inside the quota | [0x5a415f0a…](https://testnet.bscscan.com/tx/0x5a415f0ab6d7a622c4f0253c22a0ae7b80435a8dda9fe809ffb6c48a939a531b) | 1,297,613 |
| Dump of 15,000,000, refused | [0xee58fe98…](https://testnet.bscscan.com/tx/0xee58fe9893a7740cf83cda9899507f049ff111b7afc998255e873b7a8207f283) | 1,328,186 |
| Breach proven in public | [0x45f119a1…](https://testnet.bscscan.com/tx/0x45f119a1d31dcdd4857a1ea3609a24165c8da1b08c0e0dc509521403bef4a699) | 368,494 |
| Clean loan, return proven | [0xa89ca723…](https://testnet.bscscan.com/tx/0xa89ca72345724d5a77550b5bf426124d7aed30b35f4a041e03a424895e91e443) | 367,982 |

Every step: [`deployments/bsc-testnet.json`](deployments/bsc-testnet.json).
<!-- live:end -->

## The problem

A new token needs liquidity, so the project lends part of its supply to a trading desk. Holders learn about that loan
when the price does. In the GPS case the market maker
[sold 70 million tokens within 21 hours of listing](https://panews.io/articles/019d2884-19c0-72e0-ac8b-765b0fe84075).

Exchanges have started to ask for the terms
([CoinDesk, March 2026](https://www.coindesk.com/business/2026/03/25/binance-tightens-market-maker-rules-tells-token-issuers-they-must-disclose-partners)).
Publishing them all is not a fix. A public daily quota tells every trader how much the desk has left to sell.

## What Plimsoll does

1. **Offer.** The project locks tokens. Amount and quota are encrypted in the browser. Ceiling, venues and term are public.
2. **Accept.** The desk decrypts the terms and accepts. After that nobody can change them, the project included.
3. **Release.** The desk moves tokens to an approved venue. A request over the quota moves an encrypted zero and stops
   the loan for good. On the confidential route it looks like any other request on-chain.
4. **Prove.** A few hours later, anyone can publish one signed bit: did the desk stay inside its quota? After the loan
   closes, one more: did everything come back?

| | Project and desk | Up to 3 chosen readers | Everyone |
|---|---|---|---|
| Amount lent, private quota | yes | yes | no |
| Left in the vault, used, released, returned | yes | yes | no |
| Amount of one release | yes | yes, from the day they are added | only on an ERC-20 payout |
| Did the desk ask for too much | yes | yes | one bit, a few hours later |
| Did everything come back | yes | yes | one bit, after closing |
| Ceiling, venues, term, addresses, timing | yes | yes | yes |

## What you can do in the app

| Who | What |
|---|---|
| Project | Lend a free test token or your own ERC-20, set limits, add readers, pause, close |
| Desk | Open the sealed terms, accept, release, give tokens back, prove a clean record |
| Exchange or auditor | Decrypt live numbers once added as a reader, or copy a public summary |
| Holder | Paste a token address and get the most that can leave its vaults in 24 hours |

The [guide](docs/GUIDE.md) walks through each side. The app shows the same file under Docs.

## Check it in two minutes, no wallet

1. Open the web app and press **See a dump get stopped**. That loan has a private quota of 1,000,000 and the desk asked
   for 15,000,000.
2. Look at the three release requests under **Seen on-chain**. Nothing on-chain tells you which one was the dump.
   The grey notes come from our own seed script.
3. Press **Open as the demo reviewer**. Your browser runs a real decryption with a reader key that is public on purpose.
   Released: 300,000. The dump moved nothing.
4. The public record already says it: *The desk asked for more than its quota.* That bit carries a signature from Zama's
   key network, checked by the contract.

## Why it needs FHE

The rule compares a hidden request with a hidden quota and updates a hidden balance, in a contract neither side controls.
A hash commitment can hide the terms but cannot enforce them. A zero-knowledge proof made by the desk would let the desk
simply not make one. Here the contract computes on the ciphertexts itself (`FHE.min`, `FHE.le`, `FHE.select`), so the
limit holds whether or not anyone cooperates.

## Run it

Node 22.23 or newer, npm only.

```bash
npm ci
npm run compile
npm test              # 46 tests on Zama's local FHE stack
```

The app against a local chain:

```bash
npm run node          # terminal 1
npm run seed:local    # terminal 2: deploys and plays four demo loans
cd web && npm ci && PLIMSOLL_PUBLIC_CHAIN=local npm run dev
npm run e2e           # in web/, the browser tests
```

BSC Testnet, with keys from `.env` (see `.env.example`). This spends testnet BNB:

```bash
npm run seed:testnet
npm run verify:testnet
```

## What is tested

| Layer | What runs | Result |
|---|---|---|
| Contracts | 46 tests, 240 random steps against a model | pass |
| Mutation | 38 deliberate bugs, one at a time | 38 caught |
| Whole product | 34 browser tests: every role, the API, the keeper | pass |
| Screens | 8 pages on 9 sizes, 320 to 2560 pixels wide | no overflow, no small targets |
| Accessibility | axe, WCAG 2.2 AA, 8 pages and the wallet menu, plus a keyboard-only run | 0 violations |
| Lighthouse | Home page, production build, served locally | desktop 100, phone 99 to 100 |

All of it runs in CI. Three tests worth opening first:

- `test/09-attack.test.ts` steals another loan's secret through a crafted token, and shows why it no longer works.
- `test/05-leakage.test.ts` runs the same rule with a plain quota and lets a stranger read what the desk has left. In
  Plimsoll, a paid and a refused request have the same status, logs, sizes and storage writes.
- `test/07-replay.test.ts` sends the GPS flow, 70 million tokens over 21 hours, at a loan. Zero leave.

Every threat in [docs/PRIVACY.md](docs/PRIVACY.md) names the test that covers it.

## Limits we know about

- Plimsoll cannot see inside an exchange. It limits how fast tokens reach one, not what is sold there.
- Tokens lent outside Plimsoll are outside Plimsoll.
- An ERC-20 payout shows its amount, so a refused request on that route is visible at once as a zero.
- Timing, addresses and the number of requests are public.
- Not audited. Testnet only.

## Layout

| Path | What it is |
|---|---|
| `contracts/Plimsoll.sol` | The loans. No owner, no upgrade path, no fee. |
| `contracts/SealedTokens.sol` | One ERC-7984 wrapper per ERC-20, created by anyone |
| `core/` | Reads the contracts. No dependencies. Shared by everything below. |
| `web/` | Vite and React app for the project, the desk, readers and holders. Its Docs page renders `docs/`. |
| `web/server/` | The public API and the badge: one stateless function, no database, no key |
| `keeper/` | Public chores and alerts, twice an hour from GitHub Actions |
| `scripts/` | Seed, verification, mutation test |
| `docs/` | [Guide](docs/GUIDE.md), [plan](docs/PLAN.md), [contracts](docs/CONTRACTS.md), [privacy and threats](docs/PRIVACY.md) |

There is no server to run and nothing to trust beside the contracts: the app and the API only read the chain.

MIT licensed.
