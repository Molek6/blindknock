# BlindKnock

**Surprise inspections nobody can rig, on Stellar.**

Inspectors of factories, care homes or schools can quietly skip a friend's site and call the choice random. BlindKnock lets an agency prove that its choice really was random, without revealing the chosen sites until the visits are over.

**[Open the live page](https://molek6.github.io/blindknock/)** to check a real testnet round in your browser, then try to rig it. There is nothing to install.

It is for watchdog groups and brands that inspect their suppliers, and later for public regulators.

> Hackathon project for Stellar Hacks: Full Orbit. It runs on testnet and has not been audited.

## How it works

1. **Commit.** The agency publishes a fingerprint of its site list and of a random secret. It also names a future round of [drand](https://docs.drand.love/), a public service that releases a random number every 3 seconds.
2. **Draw.** When that number is out, anyone can submit it. The contract checks drand's signature. The secret and the number together decide the sites, so the agency can work them out and nobody else can.
3. **Visit.** The agency inspects the chosen sites.
4. **Reveal.** The agency publishes its secret and the sites. The contract repeats the draw and refuses any other list.

Rounds are numbered. If an agency starts several and reveals only the one it likes, the others stay visible as overdue.

The agency signs each step with ML-DSA-65, a quantum-resistant signature that Stellar contracts can check since Protocol 30. Inspection records may need to be trusted for decades.

## How to run

You need Node.js 22.12 or later. You don't need Rust, a wallet or any keys.

```sh
npm install
npm run demo
```

The demo takes about two minutes. It creates a free testnet account, runs a full round, tries to rig it, and prints a link for each transaction.

To repeat a draw in your browser, run `npm run dev` and open the address that the demo prints. Close an open door, or open another one, to see the check fail.

## On testnet

<!-- TESTNET -->
Contract: [`CCHE2XFEL5OHTDS3R3ZJZZFNEKXR57W42FPXRNNR25I4Y4SCLLPABC2Z`](https://lab.stellar.org/smart-contracts/contract-explorer?$=network$id=testnet&label=Testnet&horizonUrl=https:////horizon-testnet.stellar.org&rpcUrl=https:////soroban-testnet.stellar.org&passphrase=Test%20SDF%20Network%20/;%20September%202015;&smartContracts$explorer$contractId=CCHE2XFEL5OHTDS3R3ZJZZFNEKXR57W42FPXRNNR25I4Y4SCLLPABC2Z;;)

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

Submitting drand's number, the heaviest step, reserved 28.6 million instructions. The contract on the ledger is the file `wasm/blindknock.wasm`, with SHA-256 `5e458b3a7f37f649e14b6ab217f86b92707a715c09a0eff85632a714385a9ff8`.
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

A missed deadline shows as `Overdue`. A late reveal is accepted but marked `RevealedLate` for good.

## Limits

- Someone inside the agency who knows the secret can still warn a site. BlindKnock stops rigged choices, not every leak.
- It can't prove that a visit happened, or that the site list was complete.
- An agency can refuse to reveal. The contract can only show that it is overdue.
- An agency's name is its own claim. Compare the agency ID with one the agency publishes itself.
- drand is trusted not to have enough dishonest operators to predict its numbers.
- Only the agency's signatures are quantum-resistant. drand's signatures and the account paying the fee are not.
- The demo's agency and sites are made up.

## The code

| Path | What it holds |
| --- | --- |
| `contracts/blindknock` | The Soroban contract and its tests |
| `src/protocol.js` | The same rules in JavaScript: the draw, drand checks and signing |
| `src/agency.js` | What an agency does in each step |
| `src/client.js` | Calls to the contract |
| `src/verify.js` | Repeats a finished round's checks without trusting the contract |
| `web` | The page for checking rounds |
| `wasm` | The built contract, so that the demo doesn't need Rust |

## Development

```sh
npm test                 # JavaScript tests
cargo test               # contract tests
npm run build:contract   # needs Rust 1.84+, wasm32v1-none and stellar-cli 30
npm run deploy           # deploys a new copy to testnet
```

The contract and JavaScript tests share a real drand round, a draw and a signature, so the two versions can't drift apart unnoticed.

## License

MIT
