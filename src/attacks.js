// Ways to cheat, each tried against the live contracts.
//
// Refused calls are asked with Stellar's simulation: the real contract runs on the
// current ledger and gives its real answer, but nothing is sent or paid for. No
// wallet or key is needed, so anyone can repeat them.

import { randomBytes } from '@noble/hashes/utils.js';
import { nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { fetchDrand } from './agency.js';
import { BAD_SIGNATURE, ContractError } from './contract.js';
import { drandRoundAt, hexToBytes, pickSites, planToScVal, sha256, signedValues } from './protocol.js';

const bytes = (value) => xdr.ScVal.scvBytes(value);
const u32 = (value) => nativeToScVal(value, { type: 'u32' });
const now = () => Math.floor(Date.now() / 1000);

// These calls must be refused before the contract looks at the signature.
const NO_SIGNATURE = new Uint8Array(3309);

/**
 * `expected` is the only answer that means the cheat failed. `run` returns the
 * contract's answer. `practice` is described in `scripts/seed.js`.
 */
export const ATTACKS = [
  {
    id: 'secret',
    title: 'Change the secret',
    plan: 'After the draw, reveal a different secret that would have picked friendlier sites.',
    lesson: "Its fingerprint doesn't match the one locked in before the draw.",
    expected: 'WrongSecret',
    async run({ rounds, practice }) {
      const { agency, number } = drawnRound(practice);
      const { plan, randomness } = await rounds.getRound(agency, number);
      const other = randomBytes(32);
      const picks = pickSites(other, randomness, plan.site_count, plan.pick_count);
      return refusal(rounds.read('reveal', revealArguments(agency, number, other, picks)));
    },
  },
  {
    id: 'swap',
    title: 'Swap one site',
    plan: 'Keep the real secret, but report a different site in place of one that was drawn.',
    lesson: 'The contract repeats the draw and accepts only the sites it gives.',
    expected: 'WrongPicks',
    async run({ rounds, practice }) {
      const { agency, number, secret } = drawnRound(practice);
      const { plan, randomness } = await rounds.getRound(agency, number);
      const picks = pickSites(secret, randomness, plan.site_count, plan.pick_count);
      const other = Array.from({ length: plan.site_count }, (_, i) => i).find((i) => !picks.includes(i));
      return refusal(
        rounds.read('reveal', revealArguments(agency, number, secret, [other, ...picks.slice(1)])),
      );
    },
  },
  {
    id: 'random',
    title: 'Use another random number',
    plan: 'Submit a real drand number, but not the one the round named in advance.',
    lesson: "The contract checks drand's signature for the exact round the agency named.",
    expected: 'InvalidRandomness',
    async run({ rounds, practice }) {
      const signature = await fetchDrand(drandRoundAt(now()) - 5);
      return refusal(
        rounds.read('submit_randomness', [
          bytes(hexToBytes(practice.agency)),
          u32(practice.sealed.number),
          bytes(signature),
        ]),
      );
    },
  },
  {
    id: 'peek',
    title: 'Wait for the number first',
    plan: 'Lock in a secret after the random number is public, once you know what it will pick.',
    lesson: 'A round must name a number that is at least a minute in the future.',
    expected: 'DrandRoundTooSoon',
    async run({ rounds, practice }) {
      const agency = hexToBytes(practice.agency);
      const plan = await freshPlan(rounds, practice);
      const known = { ...plan, drand_round: BigInt(drandRoundAt(now()) - 5) };
      return refusal(rounds.read('commit', [bytes(agency), planToScVal(known), bytes(NO_SIGNATURE)]));
    },
  },
  {
    id: 'signature',
    title: 'Reuse a signature',
    plan: "Copy the agency's real signature from an earlier round and attach it to a new one.",
    lesson: 'Each signature covers one round number and one exact plan, so it works only once.',
    expected: BAD_SIGNATURE,
    async run({ rounds, practice }) {
      const agency = hexToBytes(practice.agency);
      const plan = await freshPlan(rounds, practice);
      const copied = hexToBytes(practice.sealed.signature);
      return refusal(rounds.read('commit', [bytes(agency), planToScVal(plan), bytes(copied)]));
    },
  },
  {
    id: 'late',
    title: 'Reveal late',
    plan: 'Miss the deadline, then reveal and hope that nobody notices.',
    lesson: 'The contract accepts it, but the round is marked late for good.',
    expected: 'RevealedLate',
    run: ({ rounds, example }) => rounds.getStatus(hexToBytes(example.agency), example.lateRound),
  },
  {
    id: 'abandon',
    title: 'Abandon a round',
    plan: "Start a round, dislike the sites it draws, then stay quiet and start another.",
    lesson: 'Rounds are numbered, so the gap shows. This one still counts as overdue.',
    expected: 'Overdue',
    run: ({ rounds, example }) => rounds.getStatus(hexToBytes(example.agency), example.overdueRound),
  },
  {
    id: 'receipt',
    title: 'Fake a visit receipt',
    plan: 'File a receipt for a friendly site that the draw never picked.',
    lesson: 'Receipts are only accepted for sites that the revealed round really drew.',
    expected: 'SiteNotDrawn',
    async run({ rounds, receipts, example }) {
      const agency = hexToBytes(example.agency);
      const { plan, picks, revealed_at: visited } = await rounds.getRound(agency, example.round);
      const site = Array.from({ length: plan.site_count }, (_, i) => i).find((i) => !picks.includes(i));
      const visit = { report_hash: randomBytes(32), visited_at: visited };
      const inspector = hexToBytes(example.inspector);
      return refusal(receipts.tryFile(agency, example.round, site, inspector, visit, NO_SIGNATURE));
    },
  },
];

/** Waits for a call that should be refused, and returns the reason. */
async function refusal(call) {
  try {
    await call;
  } catch (error) {
    if (error instanceof ContractError && error.reason) return error.reason;
    throw error;
  }
  return 'Accepted';
}

function drawnRound({ agency, drawn }) {
  return { agency: hexToBytes(agency), number: drawn.number, secret: hexToBytes(drawn.secret) };
}

/** The practice agency's sealed plan with a new secret, as if starting another round. */
async function freshPlan(rounds, practice) {
  const { plan } = await rounds.getRound(hexToBytes(practice.agency), practice.sealed.number);
  return { ...plan, secret_hash: sha256(randomBytes(32)) };
}

function revealArguments(agency, number, secret, picks) {
  return [...signedValues.reveal(agency, number, secret, picks), bytes(NO_SIGNATURE)];
}
