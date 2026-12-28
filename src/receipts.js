// Talks to the receipts contract, and does what an inspector does.

import { nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { ContractClient } from './contract.js';
import { sign, signedValues, signingKeys, signingPayload, visitToScVal } from './protocol.js';

/** Matches `Error` in contracts/receipts/src/types.rs. */
export const RECEIPT_ERRORS = {
  1: 'AgencyNotFound',
  2: 'RoundNotFound',
  3: 'InspectorNotFound',
  4: 'InspectorExists',
  5: 'InspectorDismissed',
  6: 'InvalidText',
  7: 'RoundNotRevealed',
  8: 'SiteNotDrawn',
  9: 'VisitOutsideRound',
  10: 'ReceiptExists',
  11: 'ReceiptNotFound',
};

const bytes = (value) => xdr.ScVal.scvBytes(value);
const u32 = (value) => nativeToScVal(value, { type: 'u32' });
const record = (kind, ...values) => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(kind), ...values]);

export class ReceiptsClient extends ContractClient {
  constructor(options) {
    super({ ...options, errors: RECEIPT_ERRORS });
  }

  /** Appoints an inspector. `agencyKeys` come from `signingKeys`. */
  appoint(agencyKeys, name, publicKey) {
    const values = signedValues.appoint(agencyKeys.id, name, publicKey);
    return this.send('appoint', [...values, bytes(this.sign(agencyKeys, 'appoint', values))]);
  }

  dismiss(agencyKeys, inspector) {
    const values = signedValues.dismiss(agencyKeys.id, inspector);
    return this.send('dismiss', [...values, bytes(this.sign(agencyKeys, 'dismiss', values))]);
  }

  file(agency, number, site, inspector, visit, signature) {
    return this.send('file', fileArguments(agency, number, site, inspector, visit, signature));
  }

  /** Asks whether a receipt would be accepted, without filing it. */
  tryFile(agency, number, site, inspector, visit, signature) {
    return this.read('file', fileArguments(agency, number, site, inspector, visit, signature));
  }

  /** The receipts for some `{ number, site }` visits. A missing one is undefined. */
  async getReceipts(agency, visits) {
    const keys = visits.map(({ number, site }) =>
      record('Receipt', bytes(agency), u32(number), u32(site)),
    );
    return this.readRecords(keys);
  }

  async getInspectors(agency, ids) {
    return this.readRecords(ids.map((id) => record('Inspector', bytes(agency), bytes(id))));
  }

  sign(keys, action, values) {
    const payload = signingPayload(this.network.passphrase, this.contractId, values);
    return sign(keys.secretKey, action, payload);
  }
}

export class InspectorDesk {
  /** `seed` is the inspector's 32-byte signing seed. Keep it private. */
  constructor(client, agency, seed) {
    this.client = client;
    this.agency = agency;
    this.keys = signingKeys(seed);
    this.id = this.keys.id;
  }

  /** Files a receipt. `reportHash` is the SHA-256 of the report, which stays private. */
  file(number, site, reportHash, visitedAt) {
    const visit = { report_hash: reportHash, visited_at: visitedAt };
    const values = signedValues.file(this.agency, number, site, visit);
    const signature = this.client.sign(this.keys, 'file', values);
    return this.client.file(this.agency, number, site, this.id, visit, signature);
  }
}

function fileArguments(agency, number, site, inspector, visit, signature) {
  return [bytes(agency), u32(number), u32(site), bytes(inspector), visitToScVal(visit), bytes(signature)];
}
