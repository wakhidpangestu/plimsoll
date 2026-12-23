# Guide

Plimsoll is a vault for tokens that a project lends to its market maker, which we call the desk. The tokens stay in the
contract. The desk can only move them to venues fixed in the offer, and only within an encrypted quota over any rolling window. The
quota can never be larger than a public ceiling.

## Pick your side

| You are | You want | Start with |
|---|---|---|
| A token project | Liquidity without handing over your supply | [Offer a loan](#/new) |
| A desk | To show you kept the terms without showing the terms | The link the project sends you |
| An exchange or auditor | Live numbers instead of a PDF | An address you control, sent to the project |
| A holder | To know how many tokens can hit the market | [Check a token](#/loans) |

Reading needs no wallet. Writing needs a browser wallet on BNB Smart Chain Testnet (chain 97) and some test BNB from the
[BNB Chain faucet](https://www.bnbchain.org/en/testnet-faucet).

## For projects

### Choose the numbers

- **Tokens to lend** is sealed. Only you, the desk and your readers can see it.
- **Quota** is sealed. It is the most the desk can take in any window.
- **Ceiling** is public. Set it above the quota, so the gap hides the real number, but low enough that holders accept it
  as the worst case.
- **Window** is the period the quota covers. A day means any 24 hours, not a calendar day. It fits most loans.
- **Term** is how long the loan runs. After it ends, nothing can be released and anyone can close the loan.
- **Venues** are the only addresses tokens can go to, at most 8. Exchange deposit addresses need plain ERC-20, which
  makes each paid amount public. A desk wallet or a contract that supports ERC-7984 can take the confidential route.

Ask yourself what happens if the desk takes the full quota every day. The form shows how long moving everything takes.

### Make the offer

1. Open [Offer a loan](#/new) and pick DEMO or your own ERC-20.
2. Fill in the desk, the numbers and the venues. The panel on the right shows what holders will see.
3. Confirm each step in your wallet: approve, wrap, allow Plimsoll, offer. The first loan of a new token also creates its
   sealed version, once for everyone.
4. Send the desk the link of the loan page.

You can cancel until the desk accepts. After that the terms are fixed for both sides.

### While it runs

- **Pause releases** stops everything at once. It is public, and the term keeps running.
- **Add reader** lets an exchange or an auditor decrypt the terms and totals, now and later. At most 3.
- **Close** works at the end of the term. It works earlier once a breach is proven in public.

## For desks

1. Open the loan link, connect the wallet named in the offer, and press **Open with my wallet**. Your browser decrypts the
   terms. Nobody else sees that.
2. Check the amount, the quota, the venues and the term. Press **Accept these terms**. The term starts now.
3. Under **Release to a venue**, pick a venue and an amount. With the loan open, the page shows what is left for now and
   warns you before you go over. What you use frees up between one window and one window and a sixth later.
4. For an ERC-20 venue there is a second confirmation, after the key network has signed the amount.
5. **Give tokens back** refills the vault while the loan runs. After it closes, tokens go straight to the project.

A request over the quota moves nothing and stops the loan for good. There is no undo. A request for more than the vault
holds moves nothing and is not a breach.

Every few hours, anyone can prove your conduct, and so can you. The keeper does it once per window. A clean record is something you can show the
next project without showing this one's terms.

## For exchanges and auditors

1. Give the project an address you control and ask to be added as a reader.
2. Open the loan page, connect that address and press **Open with my wallet**.
3. You see the amount lent, the quota, what is left, what was released and returned, and whether the desk ever asked for
   too much. The numbers are live, not a report.

If you are removed later, you keep what you could already read and lose what comes after.

For a file, use **Copy a summary for an exchange** on the loan page. It holds public facts and a link, nothing sealed.

## For holders

Paste the token's address into [the check](#/loans). You get the most tokens that can leave all its Plimsoll vaults in any
24 hours, as a number and as a share of supply. It holds from any second to any second.

No result means no Plimsoll loan. It does not mean there is no loan.

## Read a loan from code

The public side is a normal contract read:

```ts
import { createPublicClient, http } from 'viem';
import { bscTestnet } from 'viem/chains';
import { plimsollAbi } from './core/abi/plimsoll.ts';

const client = createPublicClient({ chain: bscTestnet, transport: http() });
const loan = await client.readContract({
  address: PLIMSOLL, // deployments/bsc-testnet.json
  abi: plimsollAbi,
  functionName: 'loanOf',
  args: [1n],
});
loan.ceiling; // public, 6 decimals
loan.quota; // a 32-byte handle, not a number
```

A reader decrypts handles with Zama's SDK. `web/src/fhe.ts` has the full version:

```ts
const values = await sdk.decryption.decryptValues([{ encryptedValue: loan.quota, contractAddress: PLIMSOLL }]);
```

Watch `Released`, `ConductProven` and `Closed` for alerts. All calls and rules are in [Contracts](CONTRACTS.md).

## Public API

No key, no account, open to any site. Answers are cached for 30 seconds.

| Call | Answer |
|---|---|
| `GET /api/loans/1` | The public side of one loan, with the sealed fields named and never valued |
| `GET /api/check/0x…` | Every loan of a token, project or market maker, and the most that can leave in a day |
| `GET /api/badge/0x….svg` | The same number as an image. The token check has a button that copies the HTML. |

`core/index.ts` is the same reader as a small library with no dependencies. It takes any viem client.

## The keeper

Some steps are open to anyone and easy to forget: proving conduct, closing a loan at the end of its term, finishing an
ERC-20 payout after the desk closed its laptop. `npm run keeper` does one pass over all loans. Add `-- --watch` to keep
it running or `-- --dry` to only look. The workflow in `.github/workflows/keeper.yml` runs it twice an hour for free.

Its key holds test BNB for gas and nothing else. If the keeper stops, no token moves and no limit changes. Set
`ALERT_WEBHOOK` to a Slack or Discord webhook and it reports breaches, closings and returns.

## When something fails

| Message | What it means | What to do |
|---|---|---|
| Not enough test BNB for gas | The wallet cannot pay | Use the faucet above |
| This account is not on the list | You are not the project, the desk or a reader | Ask the project to add you |
| There is nothing new to prove yet | The current slot has not ended, or it is already proven | Wait a few hours |
| Plimsoll only takes sealed tokens it created itself | The address is a foreign confidential token | Enter the plain ERC-20 instead |
| The contract refused these terms | An address repeats, or a limit is out of range | Window 10 minutes to 7 days and divisible by six, term up to 730 days, desk different from project |
| The term is over | Nothing can be released any more | Close the loan |
| The loan cannot be closed yet | You are the project, and no breach is proven | Prove the conduct first, or wait for the term |
| Encryption takes minutes | The first use downloads Zama's public key | Keep the tab open. Later runs are fast |

## Questions

**Can the project see where tokens go?** Yes. Venue and time of every release are public. Amounts on the confidential
route are readable by the project, the desk and the readers.

**Can the desk run away with tokens?** It can keep what it released and never return it. That is at most one quota in
any window, and the return proof will say so in public. Plimsoll limits the loss. It does not insure it.

**Can Plimsoll freeze or upgrade anything?** No. There is no owner, no fee and no upgrade path.

**What does it cost?** Gas. Encrypted steps cost more than a normal transfer. Measured numbers are in
`deployments/bsc-testnet.json` once the demo has run on testnet.

**Can I use it with real money?** No. It is testnet software without an outside audit.
