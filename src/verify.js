// Repeats a finished round's checks without trusting the contract.

import { bytesToHex } from '@noble/hashes/utils.js';
import { drandRoundTime, pickSites, randomnessFrom, sha256, verifyDrand } from './protocol.js';

const equal = (a, b) => bytesToHex(a) === bytesToHex(b);

/**
 * Returns one result per check. `ok` is null when a check could not be made.
 *
 * `picks` are the sites being claimed, which defaults to the ones on the ledger.
 */
export function verifyRound({ round, listBytes, siteCount, drandSignature, picks = round.picks }) {
  const { plan } = round;
  const drawTime = drandRoundTime(plan.drand_round);
  const listMatches =
    listBytes && equal(sha256(listBytes), plan.list_hash) && siteCount === plan.site_count;
  const drandMatches =
    drandSignature &&
    verifyDrand(plan.drand_round, drandSignature) &&
    equal(randomnessFrom(drandSignature), round.randomness);
  const drawn = pickSites(round.secret, round.randomness, plan.site_count, plan.pick_count);

  return [
    {
      id: 'order',
      label: 'The agency committed before the random number existed',
      ok: Number(round.committed_at) < drawTime,
    },
    {
      id: 'list',
      label: 'The site list has not changed since then',
      ok: listBytes ? listMatches : null,
    },
    {
      id: 'secret',
      label: 'The revealed secret is the one it committed to',
      ok: equal(sha256(round.secret), plan.secret_hash),
    },
    {
      id: 'drand',
      label: 'The random number really came from drand',
      ok: drandSignature ? drandMatches : null,
    },
    {
      id: 'picks',
      label: 'Repeating the draw gives exactly these sites',
      ok: picks.length === drawn.length && picks.every((site, index) => site === drawn[index]),
    },
  ];
}
