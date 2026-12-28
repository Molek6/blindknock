# BlindKnock

**Surprise inspections nobody can rig, on Stellar.**

Inspectors of factories, care homes or schools can quietly skip a friend's site and call the choice random. BlindKnock lets an agency prove that its choice really was random, without revealing the chosen sites until the visits are over.

It also looks across all of an agency's rounds. Each draw can be honest while a program is still unfair, so it shows which sites keep missing out and which results an agency is hiding.

**[Open the live page](https://molek6.github.io/blindknock/)** to check a real testnet round in your browser, then try to rig it. There is nothing to install.

It is for watchdog groups and brands that inspect their suppliers, and later for public regulators.

> Hackathon project for Stellar Hacks: Full Orbit. It runs on testnet and has not been audited.

## How it works

1. **Commit.** The agency publishes a fingerprint of its site list and of a random secret. It also names a future round of [drand](https://docs.drand.love/), a public service that releases a random number every 3 seconds.
2. **Draw.** When that number is out, anyone can submit it. The contract checks drand's signature. The secret and the number together decide the sites, so the agency can work them out and nobody else can.
3. **Visit.** The agency inspects the chosen sites.
4. **Reveal.** The agency publishes its secret and the sites. The contract repeats the draw and refuses any other list.
5. **Report.** An inspector files a signed receipt for each visit, with the fingerprint of a private report. A second contract accepts it only for sites that were really drawn.

Rounds are numbered. If an agency starts several and reveals only the one it likes, the others stay visible as overdue.

Agencies and inspectors sign each step with ML-DSA-65, a quantum-resistant signature that Stellar contracts can check since Protocol 30. Inspection records may need to be trusted for decades.

## Is every site getting its turn?

The page follows each site through every round of an agency and flags what is worth asking about:

- **Hidden rounds.** Overdue rounds, whose sites nobody can see.
- **Unusual patterns.** Sites drawn far less or more often than chance allows. The page works out the exact odds and corrects for the number of sites, so fewer than 1 in 20 honest agencies should be flagged.
- **Long waits.** Sites that have gone too many rounds without a draw. You choose the limit, and the page says how many sites to draw each round to meet it.
- **Dropped sites.** Sites taken off the list, which can no longer be drawn.

These are reasons to ask questions, not proof of cheating. There is no overall trust score, because one number would hide which part to ask about.

For an example, open [an agency that hides every round that draws one supplier](https://molek6.github.io/blindknock/?agency=276aeff99295cd9868b024a945d31955d3c2e95e131e53eec67b7d03d68506fe). Each of its revealed rounds passes every check. The pattern across them gives it away.

`npm run --silent coverage -- <agency ID>` prints the same report as CSV.

## How to run

You need Node.js 22.12 or later. You don't need Rust, a wallet or any keys.

```sh
npm install
npm run demo
```

The demo takes about two minutes. It creates a free testnet account, runs a full round, tries to rig it, files a visit receipt, and prints a link for each transaction.

`npm run rig` tries eight ways to cheat against the live contracts and prints their answers. The page has the same eight under "Can you rig it?".

To repeat a draw in your browser, run `npm run dev` and open the address that the demo prints. Close an open door, or open another one, to see the check fail.

## On testnet

<!-- TESTNET -->
BlindKnock contract: [`CCHE2XFEL5OHTDS3R3ZJZZFNEKXR57W42FPXRNNR25I4Y4SCLLPABC2Z`](https://lab.stellar.org/smart-contracts/contract-explorer?$=network$id=testnet&label=Testnet&horizonUrl=https:////horizon-testnet.stellar.org&rpcUrl=https:////soroban-testnet.stellar.org&passphrase=Test%20SDF%20Network%20/;%20September%202015;&smartContracts$explorer$contractId=CCHE2XFEL5OHTDS3R3ZJZZFNEKXR57W42FPXRNNR25I4Y4SCLLPABC2Z;;)

Receipts contract: [`CCMJWDZGEYJVTV52HG722VWPJZRTFNYKOBTHVNBAG6LZP44M6XKUN6W2`](https://lab.stellar.org/smart-contracts/contract-explorer?$=network$id=testnet&label=Testnet&horizonUrl=https:////horizon-testnet.stellar.org&rpcUrl=https:////soroban-testnet.stellar.org&passphrase=Test%20SDF%20Network%20/;%20September%202015;&smartContracts$explorer$contractId=CCMJWDZGEYJVTV52HG722VWPJZRTFNYKOBTHVNBAG6LZP44M6XKUN6W2;;)

One full round, run on December 27, 2026:

| Step | Result | Transaction | Raw record |
| --- | --- | --- | --- |
| Deploy the contract | Accepted | [`63bade92…`](https://lab.stellar.org/transaction/dashboard?$=network$id=testnet&label=Testnet&horizonUrl=https:////horizon-testnet.stellar.org&rpcUrl=https:////soroban-testnet.stellar.org&passphrase=Test%20SDF%20Network%20/;%20September%202015;&txDashboard$transactionHash=63bade926fd807d2ba7388c3a8463bc292ad5563444f0c783ea7f98c1a3d5339;;) | [Record](https://horizon-testnet.stellar.org/transactions/63bade926fd807d2ba7388c3a8463bc292ad5563444f0c783ea7f98c1a3d5339) |
| Register the agency | Accepted | [`e5162e9f…`](https://lab.stellar.org/transaction/dashboard?$=network$id=testnet&label=Testnet&horizonUrl=https:////horizon-testnet.stellar.org&rpcUrl=https:////soroban-testnet.stellar.org&passphrase=Test%20SDF%20Network%20/;%20September%202015;&txDashboard$transactionHash=e5162e9ff9f9e0acf74837a508287c77e42dc02eb505e1a3de1c1cae892dd54f;;) | [Record](https://horizon-testnet.stellar.org/transactions/e5162e9ff9f9e0acf74837a508287c77e42dc02eb505e1a3de1c1cae892dd54f) |
| Commit to the site list and secret | Accepted | [`5865aee6…`](https://lab.stellar.org/transaction/dashboard?$=network$id=testnet&label=Testnet&horizonUrl=https:////horizon-testnet.stellar.org&rpcUrl=https:////soroban-testnet.stellar.org&passphrase=Test%20SDF%20Network%20/;%20September%202015;&txDashboard$transactionHash=5865aee6ae664c04206bb23fd568cb143a186ecb815f5b9fa9374fc137061fad;;) | [Record](https://horizon-testnet.stellar.org/transactions/5865aee6ae664c04206bb23fd568cb143a186ecb815f5b9fa9374fc137061fad) |
| Submit drand's number | Accepted | [`65554886…`](https://lab.stellar.org/transaction/dashboard?$=network$id=testnet&label=Testnet&horizonUrl=https:////horizon-testnet.stellar.org&rpcUrl=https:////soroban-testnet.stellar.org&passphrase=Test%20SDF%20Network%20/;%20September%202015;&txDashboard$transactionHash=6555488664191834273deae0d4413f18c742062dcdfffc9a8044d7942e36fe5b;;) | [Record](https://horizon-testnet.stellar.org/transactions/6555488664191834273deae0d4413f18c742062dcdfffc9a8044d7942e36fe5b) |
| Reveal a rigged site list | Refused with `WrongPicks` | [`670ae330…`](https://lab.stellar.org/transaction/dashboard?$=network$id=testnet&label=Testnet&horizonUrl=https:////horizon-testnet.stellar.org&rpcUrl=https:////soroban-testnet.stellar.org&passphrase=Test%20SDF%20Network%20/;%20September%202015;&txDashboard$transactionHash=670ae3301f13d5a0ef18efa6f0543baa621b20005cf139daed6a5a0b87b9e6bf;;) | [Record](https://horizon-testnet.stellar.org/transactions/670ae3301f13d5a0ef18efa6f0543baa621b20005cf139daed6a5a0b87b9e6bf) |
| Reveal the honest site list | Accepted | [`44b70c9f…`](https://lab.stellar.org/transaction/dashboard?$=network$id=testnet&label=Testnet&horizonUrl=https:////horizon-testnet.stellar.org&rpcUrl=https:////soroban-testnet.stellar.org&passphrase=Test%20SDF%20Network%20/;%20September%202015;&txDashboard$transactionHash=44b70c9fc097cfb788e26f2fe4339248f2223b1af5d90a637bbf793adde5ea2b;;) | [Record](https://horizon-testnet.stellar.org/transactions/44b70c9fc097cfb788e26f2fe4339248f2223b1af5d90a637bbf793adde5ea2b) |

The transaction links open in Stellar Lab, which shows them for about a week. The raw records stay available after that, until Stellar next resets testnet.

Submitting drand's number, the heaviest step, reserved 28.6 million instructions.

The contracts on the ledger are these files:

| File | SHA-256 |
| --- | --- |
| `wasm/blindknock.wasm` | `5e458b3a7f37f649e14b6ab217f86b92707a715c09a0eff85632a714385a9ff8` |
| `wasm/blindknock_receipts.wasm` | `1b7edd68713ee394fa3c1b0817ece4b6001f8db6abc1f0148bf05229701767d8` |

The page's example agencies were run with `npm run seed` on December 28, 2026. Their names, sites and reports are made up, and their rounds ran minutes apart instead of months. Every round, signature and refusal is a real testnet transaction.
<!-- /TESTNET -->

## What the contract refuses

| Attempt | Result |
| --- | --- |
| Commit when the random number is less than a minute away, or already public | `DrandRoundTooSoon` |
| Submit a number that isn't drand's for that round | `InvalidRandomness` |
| Reveal a different secret | `WrongSecret` |
| Swap, add or leave out a site | `WrongPicks` |
| Reuse a secret | `SecretReused` |
| Sign with another key, or reuse a signature | The transaction fails |

The receipts contract refuses these:

| Attempt | Result |
| --- | --- |
| File a receipt before the reveal, which would give a site away | `RoundNotRevealed` |
| File one for a site that wasn't drawn | `SiteNotDrawn` |
| Claim a visit before the draw or after the reveal | `VisitOutsideRound` |
| Replace a receipt | `ReceiptExists` |
| File as a dismissed inspector | `InspectorDismissed` |

A missed deadline shows as `Overdue`. A late reveal is accepted but marked `RevealedLate` for good.

## Limits

- Someone inside the agency who knows the secret can still warn a site. BlindKnock stops rigged choices, not every leak.
- It can't prove that a visit happened. A receipt shows only what an inspector signed and when.
- It can't prove that the site list was complete.
- Sites are matched between lists by name, so renaming a site restarts its history. The old name shows as dropped.
- The page needs an agency's ID or a transaction. It can't list every agency, because the contract keeps no index of them.
- An agency can refuse to reveal. The contract can only show that it is overdue.
- An agency's name is its own claim. Compare the agency ID with one the agency publishes itself.
- drand is trusted not to have enough dishonest operators to predict its numbers.
- Only the agency's and inspectors' signatures are quantum-resistant. drand's signatures and the account paying the fee are not.
- The demo's agency and sites are made up.

## The code

| Path | What it holds |
| --- | --- |
| `contracts/blindknock` | The Soroban contract for rounds, and its tests |
| `contracts/receipts` | The contract for visit receipts, which reads rounds from the first one |
| `src/protocol.js` | The same rules in JavaScript: the draw, drand checks and signing |
| `src/agency.js` | What an agency does in each step |
| `src/client.js`, `src/receipts.js` | Calls to the two contracts, on top of `src/contract.js` |
| `src/verify.js` | Repeats a finished round's checks without trusting the contract |
| `src/coverage.js` | Follows each site across rounds and works out the odds |
| `src/attacks.js` | The eight ways to cheat |
| `src/lookup.js` | Finds a round from an ID or a transaction hash |
| `web` | The page for checking rounds |
| `wasm` | The built contracts, so that the demo doesn't need Rust |

## Development

```sh
npm test                 # JavaScript tests
cargo test               # contract tests
npm run build:contract   # needs Rust 1.84+, wasm32v1-none and stellar-cli 30
npm run deploy           # deploys new copies to testnet
npm run seed             # runs the page's example agencies, in about ten minutes
```

The contract and JavaScript tests share a real drand round, a draw and signatures, so the two versions can't drift apart unnoticed.

## License

MIT
