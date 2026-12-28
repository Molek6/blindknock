// Fetches the site lists that rounds point to, and trusts only those that match.

import { bytesToHex } from '@noble/hashes/utils.js';
import { sha256 } from './protocol.js';

/**
 * Loads each list once. Returns a function that gives a round's site names, or
 * undefined when the list is missing or isn't the one the agency committed to.
 *
 * `fetchBytes(uri)` returns the file's bytes.
 */
export async function loadLists(rounds, fetchBytes) {
  const uris = new Map(rounds.map(({ plan }) => [listKey(plan), plan.list_uri]));
  const names = new Map();
  await Promise.all(
    [...uris].map(async ([key, uri]) => {
      try {
        names.set(key, readNames(await fetchBytes(uri)));
      } catch {
        // Left out, so the caller is told that this list can't be had.
      }
    }),
  );
  return ({ plan }) => {
    const list = names.get(listKey(plan));
    const matches = list?.hash === bytesToHex(plan.list_hash) && list.names.length === plan.site_count;
    return matches ? list.names : undefined;
  };
}

/** The fingerprint is part of the key, because a file can change at the same address. */
const listKey = (plan) => `${bytesToHex(plan.list_hash)} ${plan.list_uri}`;

function readNames(bytes) {
  const { sites } = JSON.parse(new TextDecoder().decode(bytes));
  return { hash: bytesToHex(sha256(bytes)), names: sites.map(({ name }) => String(name)) };
}
