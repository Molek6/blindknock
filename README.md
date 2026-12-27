# BlindKnock

**Surprise inspections nobody can rig, on Stellar.**

Inspectors of factories, care homes or schools can quietly skip a friend's site and call the choice random. BlindKnock lets an agency prove that its choice really was random, without revealing the chosen sites until the visits are over.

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

To repeat a draw in your browser, run `npm run dev` and open the address that the demo prints. Click another door to see the check fail.

## On testnet

<!-- TESTNET -->
Contract: [`CCHE2XFEL5OHTDS3R3ZJZZFNEKXR57W42FPXRNNR25I4Y4SCLLPABC2Z`](https://stellar.expert/explorer/testnet/contract/CCHE2XFEL5OHTDS3R3ZJZZFNEKXR57W42FPXRNNR25I4Y4SCLLPABC2Z)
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
