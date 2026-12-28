import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import * as protocol from '../src/protocol.js';

// A real quicknet round. The contract's tests use the same one.
const ROUND = 28832419;
const SIGNATURE = protocol.expandDrandSignature(
  'acab0748f165c5f961538d5e4b400a989db7af6f389072dcfc230af10ddddb3173213cd049bc39e2279b0bf9e15adb88',
);
const filled = (value) => new Uint8Array(32).fill(value);

test('accepts a real drand round and no other', () => {
  assert.equal(protocol.verifyDrand(ROUND, SIGNATURE), true);
  assert.equal(protocol.verifyDrand(ROUND + 1, SIGNATURE), false);
});

test('converts between drand rounds and times', () => {
  const time = protocol.drandRoundTime(ROUND);
  assert.equal(time, 1779300621);
  assert.equal(protocol.drandRoundAt(time), ROUND);
  assert.equal(protocol.drandRoundAt(time + 1), ROUND + 1);
  assert.equal(protocol.drandRoundAt(0), 1);
});

test('draw matches the contract', () => {
  const picks = protocol.pickSites(filled(42), protocol.randomnessFrom(SIGNATURE), 20, 3);
  assert.deepEqual(picks, [8, 14, 4]);
});

test('signature matches the contract', () => {
  const { secretKey, publicKey, id } = protocol.signingKeys(filled(7));
  const plan = {
    list_hash: filled(1),
    list_uri: 'sites.json',
    site_count: 20,
    pick_count: 3,
    secret_hash: protocol.sha256(filled(42)),
    drand_round: ROUND,
    reveal_deadline: 1779300621 + 86400,
  };
  const payload = protocol.payloadFor(
    new Uint8Array(32),
    'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',
    protocol.signedValues.commit(id, 1, plan),
  );
  const context = protocol.ACTIONS.commit;
  const fixed = ml_dsa65.sign(payload, secretKey, { context, extraEntropy: false });
  assert.equal(bytesToHex(protocol.sha256(fixed)), '67ec1de0c7b59535634e45d46096cf77746673d562e576ebeed87c6153df59cc');

  const signature = protocol.sign(secretKey, 'commit', payload);
  assert.equal(ml_dsa65.verify(signature, payload, publicKey, { context }), true);
});

test('receipt signature matches the contract', () => {
  const { secretKey } = protocol.signingKeys(filled(9));
  const agency = protocol.signingKeys(filled(7)).id;
  const visit = { report_hash: filled(5), visited_at: 1779300621 + 60 };
  const payload = protocol.payloadFor(
    new Uint8Array(32),
    'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',
    protocol.signedValues.file(agency, 1, 14, visit),
  );
  const context = protocol.ACTIONS.file;
  const fixed = ml_dsa65.sign(payload, secretKey, { context, extraEntropy: false });
  assert.equal(bytesToHex(protocol.sha256(fixed)), 'fa2eb3cac5ca53f6ceae694231abb7e93728b32efff40d85d498b6c033deab9a');
});

test('round status matches the contract', () => {
  const round = (changes) => ({ plan: { reveal_deadline: 100n }, ...changes });
  assert.equal(protocol.roundStatus(round(), 100), 'AwaitingRandomness');
  assert.equal(protocol.roundStatus(round({ randomness: filled(1) }), 100), 'AwaitingReveal');
  assert.equal(protocol.roundStatus(round({ randomness: filled(1) }), 101), 'Overdue');
  assert.equal(protocol.roundStatus(round({ revealed_at: 100n }), 500), 'Revealed');
  assert.equal(protocol.roundStatus(round({ revealed_at: 101n }), 500), 'RevealedLate');
});
