// The BlindKnock rules, written independently of the contract.
//
// Everything here must match contracts/blindknock. The page uses it to repeat a
// draw without trusting the contract, and agencies and inspectors use it to sign.

import { bls12_381 } from '@noble/curves/bls12-381.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { concatBytes, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { Address, nativeToScVal, xdr } from '@stellar/stellar-sdk';

/** The most sites one round can draw. Matches the contract. */
export const MAX_PICKS = 50;

const DRAW_DOMAIN = utf8ToBytes('blindknock:draw:v1');

export const ACTIONS = {
  register: utf8ToBytes('blindknock:register:v1'),
  commit: utf8ToBytes('blindknock:commit:v1'),
  reveal: utf8ToBytes('blindknock:reveal:v1'),
  appoint: utf8ToBytes('blindknock:appoint:v1'),
  dismiss: utf8ToBytes('blindknock:dismiss:v1'),
  file: utf8ToBytes('blindknock:file:v1'),
};

// ---- Draw ----

/** Picks `pickCount` different indexes from 0 to `siteCount - 1`, in draw order. */
export function pickSites(secret, randomness, siteCount, pickCount) {
  const seed = sha256(concatBytes(DRAW_DOMAIN, secret, randomness));
  const sites = Array.from({ length: siteCount }, (_, index) => index);
  for (let step = 0; step < pickCount; step++) {
    const hash = sha256(concatBytes(seed, uint32(step)));
    const number = new DataView(hash.buffer, hash.byteOffset).getBigUint64(0);
    const chosen = step + Number(number % BigInt(siteCount - step));
    [sites[step], sites[chosen]] = [sites[chosen], sites[step]];
  }
  return sites.slice(0, pickCount);
}

function uint32(value) {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value);
  return bytes;
}

// ---- Round state ----

/** A round's state at a Unix time. Matches `status` in the contract. */
export function roundStatus(round, now = Date.now() / 1000) {
  const deadline = Number(round.plan.reveal_deadline);
  if (round.revealed_at) return Number(round.revealed_at) > deadline ? 'RevealedLate' : 'Revealed';
  if (now > deadline) return 'Overdue';
  return round.randomness ? 'AwaitingReveal' : 'AwaitingRandomness';
}

// ---- drand quicknet ----

export const DRAND = {
  chainHash: '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971',
  publicKey:
    '83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a',
  genesisTime: 1692803367,
  period: 3,
  dst: 'BLS_SIG_BLS12381G1_XMD:SHA-256_SSWU_RO_NUL_',
};

/** Unix time at which a drand round is published. */
export function drandRoundTime(round) {
  return DRAND.genesisTime + (Number(round) - 1) * DRAND.period;
}

/** The first drand round published at or after a Unix time. */
export function drandRoundAt(unixTime) {
  return Math.max(1, Math.ceil((unixTime - DRAND.genesisTime) / DRAND.period) + 1);
}

/** Turns drand's 48-byte signature into the 96-byte form Stellar accepts. */
export function expandDrandSignature(hex) {
  return bls12_381.G1.Point.fromHex(hex).toBytes(false);
}

/** Checks a drand signature without the contract. `signature` is either form. */
export function verifyDrand(round, signature) {
  const message = new Uint8Array(8);
  new DataView(message.buffer).setBigUint64(0, BigInt(round));
  const { G1, G2, fields, pairingBatch } = bls12_381;
  const point = G1.hashToCurve(sha256(message), { DST: DRAND.dst });
  const result = pairingBatch([
    { g1: G1.Point.fromBytes(signature).negate(), g2: G2.Point.BASE },
    { g1: point, g2: G2.Point.fromHex(DRAND.publicKey) },
  ]);
  return fields.Fp12.eql(result, fields.Fp12.ONE);
}

/** The contract's random number: SHA-256 of the 96-byte signature. */
export function randomnessFrom(expandedSignature) {
  return sha256(expandedSignature);
}

// ---- Signing ----

const bytes = (value) => xdr.ScVal.scvBytes(value);
const u32 = (value) => nativeToScVal(value, { type: 'u32' });
const u64 = (value) => nativeToScVal(BigInt(value), { type: 'u64' });
const string = (value) => nativeToScVal(value, { type: 'string' });

/** A plan as the contract stores it: a map sorted by field name. */
export function planToScVal(plan) {
  const fields = {
    drand_round: u64(plan.drand_round),
    list_hash: bytes(plan.list_hash),
    list_uri: string(plan.list_uri),
    pick_count: u32(plan.pick_count),
    reveal_deadline: u64(plan.reveal_deadline),
    secret_hash: bytes(plan.secret_hash),
    site_count: u32(plan.site_count),
  };
  return structToScVal(fields);
}

/** An inspector's visit, as the receipts contract stores it. */
export function visitToScVal(visit) {
  return structToScVal({
    report_hash: bytes(visit.report_hash),
    visited_at: u64(visit.visited_at),
  });
}

/** `fields` must be in alphabetical order, as the contracts expect. */
function structToScVal(fields) {
  return xdr.ScVal.scvMap(
    Object.entries(fields).map(
      ([name, val]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(name), val }),
    ),
  );
}

export const signedValues = {
  register: (name) => [string(name)],
  commit: (agency, number, plan) => [bytes(agency), u32(number), planToScVal(plan)],
  reveal: (agency, number, secret, picks) => [
    bytes(agency),
    u32(number),
    bytes(secret),
    xdr.ScVal.scvVec(picks.map(u32)),
  ],
  appoint: (agency, name, publicKey) => [bytes(agency), string(name), bytes(publicKey)],
  dismiss: (agency, inspector) => [bytes(agency), bytes(inspector)],
  file: (agency, number, site, visit) => [bytes(agency), u32(number), u32(site), visitToScVal(visit)],
};

/** The exact bytes an agency signs. See `signing_payload` in the contract. */
export function signingPayload(networkPassphrase, contractId, values) {
  return payloadFor(sha256(utf8ToBytes(networkPassphrase)), contractId, values);
}

export function payloadFor(networkId, contractId, values) {
  const payload = xdr.ScVal.scvVec([
    bytes(networkId),
    Address.fromString(contractId).toScVal(),
    xdr.ScVal.scvVec(values),
  ]);
  return new Uint8Array(payload.toXDR());
}

/** Makes an ML-DSA-65 key pair from a 32-byte seed. Whoever has the seed can sign. */
export function signingKeys(seed) {
  const { publicKey, secretKey } = ml_dsa65.keygen(seed);
  return { publicKey, secretKey, id: sha256(publicKey) };
}

export function sign(secretKey, action, payload) {
  return ml_dsa65.sign(payload, secretKey, { context: ACTIONS[action] });
}

export { hexToBytes, sha256 };
