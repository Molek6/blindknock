# BlindKnock

**Surprise inspections nobody can rig, built on Stellar.**

Say an inspector has a friend who runs a factory. Every month the agency "randomly" picks which factories to visit, and every month the friend's factory isn't on the list. Is that luck, or is someone protecting it? From the outside, you can't tell.

BlindKnock makes that question answerable. The agency locks in its list of sites before the draw, a public random number nobody controls decides who gets visited, and a Stellar contract refuses any result that doesn't match. The chosen sites stay secret until the visits are over, so it's still a surprise.

**[Try it in your browser](https://molek6.github.io/blindknock/)**. There's nothing to install and you don't need a wallet. Open a door that wasn't drawn and see what happens.

Prefer to watch first? Here's the [demo video](https://youtu.be/UA6tMYljNrc).

[![Twenty doors, one for each site. The three that were drawn stand open.](docs/draw.png)](https://molek6.github.io/blindknock/)

It's meant first for watchdog groups and for brands that inspect their suppliers. Public regulators could use it later, but they take longer to adopt new tools.

> Built for Stellar Hacks: Full Orbit. It runs on testnet, it hasn't been audited, and the agencies and sites you'll see are made up. The transactions are real.

## How to run

You need Node.js 22.12 or newer. That's all: no Rust, no wallet, no keys and no environment variables.

```sh
git clone https://github.com/Molek6/blindknock.git
cd blindknock
npm install
npm run demo
```

The demo takes about two minutes, and part of that is waiting for a random number that doesn't exist yet. It runs a whole inspection round on testnet, tries to cheat halfway through, gets refused, and then finishes honestly. Every step prints a link to its transaction.

Want to do the cheating yourself? This tries eight different ways against the live contracts and prints what they answer:

```sh
npm run rig
```

You can do the same on the page, under "Can you rig it?".

## How it works

1. **Lock it in.** The agency publishes a fingerprint (a SHA-256 hash) of its site list and of a random secret. It also names a future number from [drand](https://docs.drand.love/), a public service that puts out a new random number every 3 seconds.
2. **Draw.** Once that number is out, anyone can submit it, and the contract checks drand's signature. The number and the secret together decide the sites. Only the agency knows the secret, so only the agency knows where it's going.
3. **Visit.** Inspectors knock on the doors that were drawn.
4. **Reveal.** The agency publishes its secret and the sites. The contract repeats the draw and refuses any other list.
5. **Sign for it.** Inspectors can file a signed receipt for each visit, with the fingerprint of their private report. If someone edits that report later, it no longer matches.

What if an agency runs several rounds and only shows the one it likes? Rounds are numbered, so the ones it skipped sit there marked overdue for everyone to see.

### Why Stellar?

Agencies and inspectors sign with ML-DSA-65, a signature designed to hold up against quantum computers. Stellar contracts can check it directly since Protocol 30. That matters here because someone may need to trust an inspection record decades from now.

## One honest draw isn't enough

Every draw can be honest while the program as a whole still isn't fair. So BlindKnock also follows each site across all of an agency's rounds.

Here's a made-up agency that hides every round that picks one supplier, Kestrel Textiles. Each round it does reveal passes every check. Look at them together, though, and the gap is hard to miss:

[![Kestrel Textiles was never drawn in 21 revealed rounds, where about 7 would be normal. 11 of 32 rounds are overdue.](docs/coverage.png)](https://molek6.github.io/blindknock/?agency=276aeff99295cd9868b024a945d31955d3c2e95e131e53eec67b7d03d68506fe)

[Open this agency on the page](https://molek6.github.io/blindknock/?agency=276aeff99295cd9868b024a945d31955d3c2e95e131e53eec67b7d03d68506fe) to look around. It flags four things:

- **Hidden rounds**, which are overdue, so nobody can see what they drew.
- **Odd patterns**, where a site comes up far more or less often than chance allows. The odds are exact and allow for the number of sites, so fewer than 1 in 20 honest agencies should be flagged.
- **Long waits**, where a site has gone too many rounds without a visit. You set the limit, and the page tells you how many sites to draw each round to meet it.
- **Dropped sites**, which were taken off the list and can't be drawn any more.

A flag is a reason to ask a question. It isn't proof that anyone cheated. We left out an overall trust score on purpose, because a single number hides the part you should be asking about.

To get the same report as a CSV file:

```sh
npm run --silent coverage -- <agency ID> > report.csv
```

## See it on testnet

| Contract | Address |
| --- | --- |
| Rounds | [`CCHE2XFEL5OHTDS3R3ZJZZFNEKXR57W42FPXRNNR25I4Y4SCLLPABC2Z`][rounds] |
| Visit receipts | [`CCMJWDZGEYJVTV52HG722VWPJZRTFNYKOBTHVNBAG6LZP44M6XKUN6W2`][receipts] |

This is one full round from December 27, 2026, including an attempt to cheat:

| Step | Result | Stellar Lab | Raw record |
| --- | --- | --- | --- |
| Deploy the contract | Accepted | [`63bade92…`][tx1] | [Horizon](https://horizon-testnet.stellar.org/transactions/63bade926fd807d2ba7388c3a8463bc292ad5563444f0c783ea7f98c1a3d5339) |
| Register the agency | Accepted | [`e5162e9f…`][tx2] | [Horizon](https://horizon-testnet.stellar.org/transactions/e5162e9ff9f9e0acf74837a508287c77e42dc02eb505e1a3de1c1cae892dd54f) |
| Lock in the site list and secret | Accepted | [`5865aee6…`][tx3] | [Horizon](https://horizon-testnet.stellar.org/transactions/5865aee6ae664c04206bb23fd568cb143a186ecb815f5b9fa9374fc137061fad) |
| Submit drand's number | Accepted | [`65554886…`][tx4] | [Horizon](https://horizon-testnet.stellar.org/transactions/6555488664191834273deae0d4413f18c742062dcdfffc9a8044d7942e36fe5b) |
| Reveal a rigged list | **Refused**, `WrongPicks` | [`670ae330…`][tx5] | [Horizon](https://horizon-testnet.stellar.org/transactions/670ae3301f13d5a0ef18efa6f0543baa621b20005cf139daed6a5a0b87b9e6bf) |
| Reveal the honest list | Accepted | [`44b70c9f…`][tx6] | [Horizon](https://horizon-testnet.stellar.org/transactions/44b70c9fc097cfb788e26f2fe4339248f2223b1af5d90a637bbf793adde5ea2b) |

Stellar Lab only shows a transaction for about a week. The Horizon records last until Stellar next resets testnet.

The page's example agencies came from `npm run seed` on December 28, 2026. Their rounds ran minutes apart instead of months, and their names, sites and reports are invented. The rounds, signatures and refusals all happened on testnet.

If you want to check that the deployed contracts are the ones in this repository, compare these SHA-256 hashes:

| File | SHA-256 |
| --- | --- |
| `wasm/blindknock.wasm` | `5e458b3a7f37f649e14b6ab217f86b92707a715c09a0eff85632a714385a9ff8` |
| `wasm/blindknock_receipts.wasm` | `1b7edd68713ee394fa3c1b0817ece4b6001f8db6abc1f0148bf05229701767d8` |

The heaviest step is checking drand's number, which reserved 28.6 million instructions.

## What happens if you cheat

| If you try to… | The contract says |
| --- | --- |
| Lock in a round when the random number is already out, or less than a minute away | `DrandRoundTooSoon` |
| Submit a number that isn't drand's for that round | `InvalidRandomness` |
| Reveal a different secret | `WrongSecret` |
| Swap, add or leave out a site | `WrongPicks` |
| Use the same secret twice | `SecretReused` |
| Sign with someone else's key, or reuse a signature | The transaction fails |
| File a receipt before the reveal, which would give the site away | `RoundNotRevealed` |
| File a receipt for a site that wasn't drawn | `SiteNotDrawn` |
| Claim a visit from before the draw or after the reveal | `VisitOutsideRound` |
| Replace a receipt that's already filed | `ReceiptExists` |
| File a receipt as a dismissed inspector | `InspectorDismissed` |

Missing the reveal deadline isn't blocked, but it shows. The round reads `Overdue`, and if the agency reveals later, it stays marked `RevealedLate` for good.

## What it can't do

BlindKnock stops rigged choices. It doesn't stop every kind of dishonesty, and you should know where it ends:

- Someone inside the agency who knows the secret can still warn a site.
- It can't prove that a visit happened. A receipt shows what an inspector signed and when, and nothing more.
- It can't tell you if a site was missing from the list to begin with.
- It can't force an agency to reveal. It can only show that the agency didn't.
- An agency can call itself anything. Check its ID against one the agency publishes itself.
- Sites are matched by name, so renaming one restarts its history. The old name shows up as dropped.
- There's no list of all agencies. You need an agency's ID, a round ID or a transaction hash to look something up.
- We trust drand's operators not to team up and predict their own numbers.
- Only the agency's and inspectors' signatures are quantum-resistant. drand's signatures and the account that pays the fees aren't.

## Finding your way around the code

| Path | What's in it |
| --- | --- |
| `contracts/blindknock` | The Soroban contract that runs the rounds, with its tests |
| `contracts/receipts` | The contract for visit receipts, which reads rounds from the first one |
| `src/protocol.js` | The same rules in JavaScript: the draw, the drand checks and the signing |
| `src/agency.js` | What an agency does at each step |
| `src/client.js`, `src/receipts.js` | Calls to the two contracts, built on `src/contract.js` |
| `src/verify.js` | Rechecks a finished round without taking the contract's word for it |
| `src/coverage.js` | Follows each site across rounds and works out the odds |
| `src/attacks.js` | The eight ways to cheat |
| `src/lookup.js` | Finds a round from an ID or a transaction hash |
| `web` | The page |
| `wasm` | The built contracts, so you don't need Rust to run the demo |

## Working on it

```sh
npm run dev              # the page, on your machine
npm test                 # JavaScript tests
cargo test               # contract tests
npm run build:contract   # needs Rust 1.84+, wasm32v1-none and stellar-cli 30
npm run deploy           # puts new copies of the contracts on testnet
npm run seed             # makes new example agencies, in about ten minutes
```

The draw exists twice, once in Rust and once in JavaScript. Both sets of tests use the same real drand round, draw and signatures, so if one version drifts from the other, a test fails.

## License

MIT

[rounds]: https://lab.stellar.org/smart-contracts/contract-explorer?$=network$id=testnet&label=Testnet&horizonUrl=https:////horizon-testnet.stellar.org&rpcUrl=https:////soroban-testnet.stellar.org&passphrase=Test%20SDF%20Network%20/;%20September%202015;&smartContracts$explorer$contractId=CCHE2XFEL5OHTDS3R3ZJZZFNEKXR57W42FPXRNNR25I4Y4SCLLPABC2Z;;
[receipts]: https://lab.stellar.org/smart-contracts/contract-explorer?$=network$id=testnet&label=Testnet&horizonUrl=https:////horizon-testnet.stellar.org&rpcUrl=https:////soroban-testnet.stellar.org&passphrase=Test%20SDF%20Network%20/;%20September%202015;&smartContracts$explorer$contractId=CCMJWDZGEYJVTV52HG722VWPJZRTFNYKOBTHVNBAG6LZP44M6XKUN6W2;;
[tx1]: https://lab.stellar.org/transaction/dashboard?$=network$id=testnet&label=Testnet&horizonUrl=https:////horizon-testnet.stellar.org&rpcUrl=https:////soroban-testnet.stellar.org&passphrase=Test%20SDF%20Network%20/;%20September%202015;&txDashboard$transactionHash=63bade926fd807d2ba7388c3a8463bc292ad5563444f0c783ea7f98c1a3d5339;;
[tx2]: https://lab.stellar.org/transaction/dashboard?$=network$id=testnet&label=Testnet&horizonUrl=https:////horizon-testnet.stellar.org&rpcUrl=https:////soroban-testnet.stellar.org&passphrase=Test%20SDF%20Network%20/;%20September%202015;&txDashboard$transactionHash=e5162e9ff9f9e0acf74837a508287c77e42dc02eb505e1a3de1c1cae892dd54f;;
[tx3]: https://lab.stellar.org/transaction/dashboard?$=network$id=testnet&label=Testnet&horizonUrl=https:////horizon-testnet.stellar.org&rpcUrl=https:////soroban-testnet.stellar.org&passphrase=Test%20SDF%20Network%20/;%20September%202015;&txDashboard$transactionHash=5865aee6ae664c04206bb23fd568cb143a186ecb815f5b9fa9374fc137061fad;;
[tx4]: https://lab.stellar.org/transaction/dashboard?$=network$id=testnet&label=Testnet&horizonUrl=https:////horizon-testnet.stellar.org&rpcUrl=https:////soroban-testnet.stellar.org&passphrase=Test%20SDF%20Network%20/;%20September%202015;&txDashboard$transactionHash=6555488664191834273deae0d4413f18c742062dcdfffc9a8044d7942e36fe5b;;
[tx5]: https://lab.stellar.org/transaction/dashboard?$=network$id=testnet&label=Testnet&horizonUrl=https:////horizon-testnet.stellar.org&rpcUrl=https:////soroban-testnet.stellar.org&passphrase=Test%20SDF%20Network%20/;%20September%202015;&txDashboard$transactionHash=670ae3301f13d5a0ef18efa6f0543baa621b20005cf139daed6a5a0b87b9e6bf;;
[tx6]: https://lab.stellar.org/transaction/dashboard?$=network$id=testnet&label=Testnet&horizonUrl=https:////horizon-testnet.stellar.org&rpcUrl=https:////soroban-testnet.stellar.org&passphrase=Test%20SDF%20Network%20/;%20September%202015;&txDashboard$transactionHash=44b70c9fc097cfb788e26f2fe4339248f2223b1af5d90a637bbf793adde5ea2b;;
