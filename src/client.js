// Talks to the BlindKnock contract.

import { nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { ContractClient } from './contract.js';
import { planToScVal, roundStatus, signedValues } from './protocol.js';

/** Matches `Error` in contracts/blindknock/src/types.rs. */
export const CONTRACT_ERRORS = {
  1: 'AgencyExists',
  2: 'AgencyNotFound',
  3: 'RoundNotFound',
  4: 'InvalidText',
  5: 'InvalidCounts',
  6: 'DrandRoundTooSoon',
  7: 'InvalidDeadline',
  8: 'SecretReused',
  9: 'RandomnessAlreadySet',
  10: 'InvalidRandomness',
  11: 'RandomnessMissing',
  12: 'AlreadyRevealed',
  13: 'WrongSecret',
  14: 'WrongPicks',
};

/** Matches `Status` in contracts/blindknock/src/types.rs. */
export const STATUSES = [
  'AwaitingRandomness',
  'AwaitingReveal',
  'Overdue',
  'Revealed',
  'RevealedLate',
];

const bytes = (value) => xdr.ScVal.scvBytes(value);
const u32 = (value) => nativeToScVal(value, { type: 'u32' });

export class BlindKnockClient extends ContractClient {
  constructor(options) {
    super({ ...options, errors: CONTRACT_ERRORS });
  }

  register(name, publicKey, signature) {
    return this.send('register', [...signedValues.register(name), bytes(publicKey), bytes(signature)]);
  }

  commit(agency, plan, signature) {
    return this.send('commit', [bytes(agency), planToScVal(plan), bytes(signature)]);
  }

  submitRandomness(agency, number, drandSignature) {
    return this.send('submit_randomness', [bytes(agency), u32(number), bytes(drandSignature)]);
  }

  reveal(agency, number, secret, picks, signature) {
    const values = signedValues.reveal(agency, number, secret, picks);
    return this.send('reveal', [...values, bytes(signature)]);
  }

  /** Sends a reveal that is expected to fail. `honest` is one that would succeed. */
  sendRefusedReveal(refused, honest) {
    const call = ({ agency, number, secret, picks, signature }) =>
      this.operation('reveal', [
        ...signedValues.reveal(agency, number, secret, picks),
        bytes(signature),
      ]);
    return this.sendRefused(call(refused), call(honest));
  }

  async getAgency(agency) {
    return this.read('get_agency', [bytes(agency)]);
  }

  async getRound(agency, number) {
    const args = [bytes(agency), u32(number)];
    const [round, status] = await Promise.all([
      this.read('get_round', args),
      this.getStatus(agency, number),
    ]);
    return { ...round, number, status };
  }

  /** The contract's own answer about a round's state. */
  async getStatus(agency, number) {
    return STATUSES[await this.read('status', [bytes(agency), u32(number)])];
  }

  /** Reads several rounds at once. Rounds that the ledger no longer holds are left out. */
  async getRounds(agency, numbers) {
    const keys = numbers.map((number) =>
      xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Round'), bytes(agency), u32(number)]),
    );
    const rounds = await this.readRecords(keys);
    return rounds.flatMap((round, i) =>
      round ? [{ ...round, number: numbers[i], status: roundStatus(round) }] : [],
    );
  }
}
