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
  const { secretKey, publicKey, id } = protocol.agencyKeys(filled(7));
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
