import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as protocol from '../src/protocol.js';
import { verifyRound } from '../src/verify.js';

const DRAND_ROUND = 28832419;
const drandSignature = protocol.expandDrandSignature(
  'acab0748f165c5f961538d5e4b400a989db7af6f389072dcfc230af10ddddb3173213cd049bc39e2279b0bf9e15adb88',
);
const secret = new Uint8Array(32).fill(42);
const listBytes = new TextEncoder().encode('twenty sites');

function input(changes = {}) {
  const round = {
    committed_at: 1779300500n,
    randomness: protocol.randomnessFrom(drandSignature),
    secret,
    picks: [8, 14, 4],
    plan: {
      list_hash: protocol.sha256(listBytes),
      secret_hash: protocol.sha256(secret),
      drand_round: BigInt(DRAND_ROUND),
      site_count: 20,
      pick_count: 3,
    },
    ...changes.round,
  };
  return { round, listBytes, siteCount: 20, drandSignature, ...changes.rest };
}

const failed = (value) => verifyRound(value).filter(({ ok }) => !ok).map(({ id }) => id);

test('an honest round passes every check', () => {
  assert.deepEqual(failed(input()), []);
});

test('each kind of cheating fails its own check', () => {
  const other = new Uint8Array(32).fill(1);
  assert.deepEqual(failed(input({ rest: { picks: [0, 14, 4] } })), ['picks']);
  assert.deepEqual(failed(input({ rest: { picks: [8, 14] } })), ['picks']);
  assert.deepEqual(failed(input({ rest: { listBytes: other } })), ['list']);
  assert.deepEqual(failed(input({ round: { committed_at: 1779300621n } })), ['order']);
  assert.deepEqual(failed(input({ round: { secret: other } })), ['secret', 'picks']);
  assert.deepEqual(failed(input({ round: { randomness: other } })), ['drand', 'picks']);
});

test('missing evidence is reported as unknown, not as a pass', () => {
  const results = verifyRound(input({ rest: { listBytes: undefined, drandSignature: undefined } }));
  assert.equal(results.find(({ id }) => id === 'list').ok, null);
  assert.equal(results.find(({ id }) => id === 'drand').ok, null);
});
