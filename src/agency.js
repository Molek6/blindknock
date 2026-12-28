// What an inspection agency does, step by step.

import { randomBytes } from '@noble/hashes/utils.js';
import {
  DRAND,
  signingKeys,
  drandRoundAt,
  drandRoundTime,
  expandDrandSignature,
  pickSites,
  sha256,
  sign,
  signedValues,
  signingPayload,
  verifyDrand,
} from './protocol.js';

const DRAND_URL = 'https://api.drand.sh';

export class AgencyDesk {
  /** `seed` is the agency's 32-byte signing seed. Keep it private. */
  constructor(client, seed) {
    this.client = client;
    this.keys = signingKeys(seed);
    this.id = this.keys.id;
  }

  register(name) {
    const signature = this.#sign('register', signedValues.register(name));
    return this.client.register(name, this.keys.publicKey, signature);
  }

  /**
   * Prepares a round without sending it. Save `secret` before calling `commit`:
   * if it is lost, the round can never be revealed.
   */
  prepare({ listBytes, listUri, siteCount, pickCount, drawInSeconds, deadlineInSeconds }) {
    const now = Math.floor(Date.now() / 1000);
    const secret = randomBytes(32);
    const plan = {
      list_hash: sha256(listBytes),
      list_uri: listUri,
      site_count: siteCount,
      pick_count: pickCount,
      secret_hash: sha256(secret),
      drand_round: drandRoundAt(now + drawInSeconds),
      reveal_deadline: now + deadlineInSeconds,
    };
    return { plan, secret };
  }

  async commit(plan) {
    const { round_count: rounds } = await this.client.getAgency(this.id);
    return this.client.commit(this.id, plan, this.signCommit(rounds + 1, plan));
  }

  /** Signs a commit without sending it. `number` is the agency's next round number. */
  signCommit(number, plan) {
    return this.#sign('commit', signedValues.commit(this.id, number, plan));
  }

  /** Works out the chosen sites privately. Needs the random number to be on the ledger. */
  async privatePicks(number, secret) {
    const { plan, randomness } = await this.client.getRound(this.id, number);
    if (!randomness) throw new Error('The random number has not been submitted yet.');
    return pickSites(secret, randomness, plan.site_count, plan.pick_count);
  }

  /** Signs a reveal without sending it. */
  signReveal(number, secret, picks) {
    const values = signedValues.reveal(this.id, number, secret, picks);
    return { agency: this.id, number, secret, picks, signature: this.#sign('reveal', values) };
  }

  reveal(number, secret, picks) {
    const { signature } = this.signReveal(number, secret, picks);
    return this.client.reveal(this.id, number, secret, picks, signature);
  }

  #sign(action, values) {
    const { network, contractId } = this.client;
    return sign(this.keys.secretKey, action, signingPayload(network.passphrase, contractId, values));
  }
}

/** Waits for a drand round, then returns its checked 96-byte signature. */
export async function waitForDrand(round) {
  const wait = drandRoundTime(round) * 1000 - Date.now();
  if (wait > 0) await sleep(wait + 1000);
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetchDrand(round);
    } catch (error) {
      if (attempt === 10) throw error;
      await sleep(2000);
    }
  }
}

export async function fetchDrand(round) {
  const response = await fetch(`${DRAND_URL}/${DRAND.chainHash}/public/${round}`);
  if (!response.ok) throw new Error(`drand answered ${response.status} for round ${round}.`);
  const signature = expandDrandSignature((await response.json()).signature);
  if (!verifyDrand(round, signature)) throw new Error(`drand sent a bad signature for ${round}.`);
  return signature;
}

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
