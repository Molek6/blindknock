import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Account, Contract, Keypair, Networks, TransactionBuilder } from '@stellar/stellar-sdk';
import { bytesToHex } from '@noble/hashes/utils.js';
import { parseReference, readCall } from '../src/lookup.js';
import { signedValues } from '../src/protocol.js';

const HEX = 'ab'.repeat(32);
const CONTRACT = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
const filled = (value) => new Uint8Array(32).fill(value);

test('reads what people paste', () => {
  assert.deepEqual(parseReference(` ${HEX.toUpperCase()} `), { hex: HEX });
  assert.deepEqual(parseReference(`${HEX}/12`), { agency: HEX, number: 12 });
  assert.deepEqual(parseReference(`https://x.test/?agency=${HEX}&round=3&contract=${CONTRACT}`), {
    agency: HEX,
    number: 3,
    contract: CONTRACT,
  });
  assert.deepEqual(parseReference(`https://lab.test/?$a=b&txDashboard$transactionHash=${HEX};;`), { hex: HEX });
  for (const text of ['', 'hello', `${HEX}a`, 'https://', 'https://x.test/']) {
    assert.equal(parseReference(text), undefined);
  }
});

function envelope(method, args) {
  const source = new Account(Keypair.fromRawEd25519Seed(filled(1)).publicKey(), '1');
  return new TransactionBuilder(source, { fee: '100', networkPassphrase: Networks.TESTNET })
    .addOperation(new Contract(CONTRACT).call(method, ...args))
    .setTimeout(0)
    .build()
    .toXDR();
}

test('reads the round out of a transaction', () => {
  const reveal = envelope('reveal', signedValues.reveal(filled(171), 7, filled(2), [1, 2]));
  const { contractId, agency, number, method } = readCall(reveal, Networks.TESTNET);
  assert.deepEqual({ contractId, agency, number, method }, {
    contractId: CONTRACT,
    agency: HEX,
    number: 7,
    method: 'reveal',
  });

  const plan = {
    list_hash: filled(1), list_uri: 'x', site_count: 5, pick_count: 1,
    secret_hash: filled(9), drand_round: 1, reveal_deadline: 2,
  };
  const [agencyValue, , planValue] = signedValues.commit(filled(171), 1, plan);
  const commit = readCall(envelope('commit', [agencyValue, planValue]), Networks.TESTNET);
  assert.equal(commit.number, undefined);
  assert.equal(commit.secretHash, bytesToHex(filled(9)));
});

test('ignores calls that are not about an agency', () => {
  assert.equal(readCall(envelope('hello', []), Networks.TESTNET), undefined);
});
