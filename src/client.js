// Talks to the BlindKnock contract over Stellar RPC.

import {
  Account,
  Address,
  Contract,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';
import { signedValues, planToScVal } from './protocol.js';

export const TESTNET = {
  rpcUrl: 'https://soroban-testnet.stellar.org',
  passphrase: Networks.TESTNET,
  horizonUrl: 'https://horizon-testnet.stellar.org',
};

const LAB_NETWORK =
  '$=network$id=testnet&label=Testnet&horizonUrl=https:////horizon-testnet.stellar.org' +
  '&rpcUrl=https:////soroban-testnet.stellar.org' +
  '&passphrase=Test%20SDF%20Network%20/;%20September%202015;';
const LAB_KEEPS_SECONDS = 6 * 24 * 3600; // Lab loses transactions after about 7 days.

/** A page about a testnet contract, in Stellar Lab. */
export function contractLink(contractId) {
  return `https://lab.stellar.org/smart-contracts/contract-explorer?${LAB_NETWORK}&smartContracts$explorer$contractId=${contractId};;`;
}

/** A page about a testnet transaction: Stellar Lab, or its raw record once Lab has lost it. */
export function transactionLink(hash, sentAt = Date.now() / 1000) {
  if (Date.now() / 1000 - Number(sentAt) > LAB_KEEPS_SECONDS) {
    return `${TESTNET.horizonUrl}/transactions/${hash}`;
  }
  return `https://lab.stellar.org/transaction/dashboard?${LAB_NETWORK}&txDashboard$transactionHash=${hash};;`;
}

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

export class ContractError extends Error {
  constructor(message, { code, hash } = {}) {
    super(message);
    this.name = 'ContractError';
    this.code = code;
    this.reason = CONTRACT_ERRORS[code];
    /** Set when the refused transaction is on the ledger. */
    this.hash = hash;
  }
}

const FEE = '1000000'; // The most to pay on top of the resource fee, in stroops.
const TIMEOUT_SECONDS = 60;
// Simulating needs a source account, but it is never checked or charged.
const READER = new Account(Keypair.fromRawEd25519Seed(new Uint8Array(32)).publicKey(), '0');

const bytes = (value) => xdr.ScVal.scvBytes(value);
const u32 = (value) => nativeToScVal(value, { type: 'u32' });

export class BlindKnockClient {
  /** `payer` pays the fees. It has no special rights, and reading needs none. */
  constructor({ contractId, payer, network = TESTNET }) {
    this.network = network;
    this.contractId = contractId;
    this.payer = payer;
    this.server = new rpc.Server(network.rpcUrl);
  }

  register(name, publicKey, signature) {
    return this.#send('register', [...signedValues.register(name), bytes(publicKey), bytes(signature)]);
  }

  commit(agency, plan, signature) {
    return this.#send('commit', [bytes(agency), planToScVal(plan), bytes(signature)]);
  }

  submitRandomness(agency, number, drandSignature) {
    return this.#send('submit_randomness', [bytes(agency), u32(number), bytes(drandSignature)]);
  }

  reveal(agency, number, secret, picks, signature) {
    const values = signedValues.reveal(agency, number, secret, picks);
    return this.#send('reveal', [...values, bytes(signature)]);
  }

  /**
   * Sends a reveal that is expected to fail, so that the refusal is on the ledger.
   *
   * RPC will not prepare a transaction that fails, so this borrows the resource
   * limits of `honest`, a reveal of the same round that would succeed.
   */
  async sendRefusedReveal(refused, honest) {
    const call = ({ agency, number, secret, picks, signature }) =>
      this.#operation('reveal', [
        ...signedValues.reveal(agency, number, secret, picks),
        bytes(signature),
      ]);
    const simulation = await this.#simulate(call(honest));
    const source = await this.server.getAccount(this.payer.publicKey());
    const fee = String(BigInt(FEE) + BigInt(simulation.minResourceFee));
    const transaction = this.#build(source, call(refused), fee)
      .setSorobanData(simulation.transactionData.build())
      .build();
    return this.#submit(transaction);
  }

  async getAgency(agency) {
    return this.#read('get_agency', [bytes(agency)]);
  }

  async getRound(agency, number) {
    const args = [bytes(agency), u32(number)];
    const [round, status] = await Promise.all([
      this.#read('get_round', args),
      this.#read('status', args),
    ]);
    return { ...round, number, status: STATUSES[status] };
  }

  #operation(method, args) {
    return new Contract(this.contractId).call(method, ...args);
  }

  #build(source, operation, fee = FEE) {
    return new TransactionBuilder(source, { fee, networkPassphrase: this.network.passphrase })
      .addOperation(operation)
      .setTimeout(TIMEOUT_SECONDS);
  }

  async #simulate(operation) {
    const source = new Account(READER.accountId(), '0');
    const result = await this.server.simulateTransaction(this.#build(source, operation).build());
    if (rpc.Api.isSimulationError(result)) throw simulationError(result.error);
    return result;
  }

  async #read(method, args) {
    const { result } = await this.#simulate(this.#operation(method, args));
    return scValToNative(result.retval);
  }

  #send(method, args) {
    return this.sendOperation(this.#operation(method, args));
  }

  async sendOperation(operation) {
    const source = await this.server.getAccount(this.payer.publicKey());
    const transaction = this.#build(source, operation).build();
    const simulation = await this.server.simulateTransaction(transaction);
    if (rpc.Api.isSimulationError(simulation)) throw simulationError(simulation.error);
    return this.#submit(rpc.assembleTransaction(transaction, simulation).build());
  }

  async #submit(transaction) {
    transaction.sign(this.payer);
    const sent = await this.server.sendTransaction(transaction);
    if (sent.status !== 'PENDING') {
      const detail = sent.errorResult?.toXDR('base64') ?? '';
      throw new Error(`The network did not accept the transaction: ${sent.status} ${detail}`);
    }
    const result = await this.server.pollTransaction(sent.hash, { attempts: 40 });
    if (result.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      const value = result.returnValue && scValToNative(result.returnValue);
      return { hash: sent.hash, value };
    }
    if (result.status === rpc.Api.GetTransactionStatus.FAILED) {
      const code = rpc
        .inspectDiagnosticEvents(result)
        .flatMap(({ topics, data }) => [...topics, data])
        .find((value) => value?.type === 'contract')?.code;
      throw contractError(code, 'The transaction failed.', sent.hash);
    }
    throw new Error(`Transaction ${sent.hash} was not confirmed in time.`);
  }
}

/** Uploads the contract code and creates a new contract. */
export async function deploy(wasm, payer, network = TESTNET) {
  const client = new BlindKnockClient({ payer, network });
  const upload = await client.sendOperation(Operation.uploadContractWasm({ wasm }));
  const create = await client.sendOperation(
    Operation.createCustomContract({
      address: Address.fromString(payer.publicKey()),
      wasmHash: upload.value,
    }),
  );
  return { contractId: create.value, uploadHash: upload.hash, createHash: create.hash };
}

function simulationError(text) {
  return contractError(Number(text.match(/Error\(Contract, #(\d+)\)/)?.[1]) || undefined, text);
}

function contractError(code, fallback, hash) {
  const message = code ? `The contract refused this: ${CONTRACT_ERRORS[code]}` : fallback;
  return new ContractError(message, { code, hash });
}
