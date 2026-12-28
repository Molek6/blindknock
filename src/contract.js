// Sends calls to a contract and reads its records over Stellar RPC.

import {
  Account,
  Address,
  Contract,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';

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

/** The reason given when Stellar itself rejects a signature, before the contract can answer. */
export const BAD_SIGNATURE = 'BadSignature';

export class ContractError extends Error {
  constructor(message, { reason, hash } = {}) {
    super(message);
    this.name = 'ContractError';
    /** The contract's name for the error, or `BAD_SIGNATURE`. */
    this.reason = reason;
    /** Set when the refused transaction is on the ledger. */
    this.hash = hash;
  }
}

const FEE = '1000000'; // The most to pay on top of the resource fee, in stroops.
const TIMEOUT_SECONDS = 60;
// Simulating needs a source account, but it is never checked or charged.
const READER = new Account(Keypair.fromRawEd25519Seed(new Uint8Array(32)).publicKey(), '0');

const ENTRIES_PER_REQUEST = 200; // RPC's own limit.
const RPC_BUSY = -32004;

/** Repeats a read when the public RPC server says it is busy. Never use it to send. */
async function whenFree(request, attempts = 6) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await request();
    } catch (error) {
      if (error.code !== RPC_BUSY || attempt === attempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    }
  }
}

/** What the clients for both contracts share. */
export class ContractClient {
  /**
   * `payer` pays the fees. It has no special rights, and reading needs none.
   * `errors` maps the contract's error codes to their names.
   */
  constructor({ contractId, payer, network = TESTNET, errors = {} }) {
    this.network = network;
    this.contractId = contractId;
    this.payer = payer;
    this.errors = errors;
    this.server = new rpc.Server(network.rpcUrl);
  }

  operation(method, args) {
    return new Contract(this.contractId).call(method, ...args);
  }

  #build(source, operation, fee = FEE) {
    return new TransactionBuilder(source, { fee, networkPassphrase: this.network.passphrase })
      .addOperation(operation)
      .setTimeout(TIMEOUT_SECONDS);
  }

  /** Asks the network what a call would do, without sending it or paying for it. */
  async simulate(operation) {
    const source = new Account(READER.accountId(), '0');
    const transaction = this.#build(source, operation).build();
    const result = await whenFree(() => this.server.simulateTransaction(transaction));
    if (rpc.Api.isSimulationError(result)) throw this.#simulationError(result.error);
    return result;
  }

  /** Runs a call without sending it, and returns its answer. */
  async read(method, args) {
    const { result } = await this.simulate(this.operation(method, args));
    return scValToNative(result.retval);
  }

  send(method, args) {
    return this.sendOperation(this.operation(method, args));
  }

  async sendOperation(operation) {
    const source = await this.#payerAccount();
    const transaction = this.#build(source, operation).build();
    const simulation = await whenFree(() => this.server.simulateTransaction(transaction));
    if (rpc.Api.isSimulationError(simulation)) throw this.#simulationError(simulation.error);
    return this.#submit(rpc.assembleTransaction(transaction, simulation).build());
  }

  /**
   * Sends a call that is expected to fail, so that the refusal is on the ledger.
   *
   * RPC will not prepare a transaction that fails, so this borrows the resource
   * limits of `honest`, a similar call that would succeed.
   */
  async sendRefused(refused, honest) {
    const simulation = await this.simulate(honest);
    const source = await this.#payerAccount();
    const fee = String(BigInt(FEE) + BigInt(simulation.minResourceFee));
    const transaction = this.#build(source, refused, fee)
      .setSorobanData(simulation.transactionData.build())
      .build();
    return this.#submit(transaction);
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
      throw this.#contractError(code, 'The transaction failed.', sent.hash);
    }
    throw new Error(`Transaction ${sent.hash} was not confirmed in time.`);
  }

  /** Reads stored records without running the contract. A missing record is undefined. */
  async readRecords(keys) {
    const contract = Address.fromString(this.contractId).toScAddress();
    const durability = xdr.ContractDataDurability.persistent;
    const ledgerKeys = keys.map((key) =>
      xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract, key, durability })),
    );
    const found = new Map();
    for (let start = 0; start < ledgerKeys.length; start += ENTRIES_PER_REQUEST) {
      const batch = ledgerKeys.slice(start, start + ENTRIES_PER_REQUEST);
      const { entries } = await whenFree(() => this.server.getLedgerEntries(...batch));
      for (const { val } of entries) {
        found.set(val.contractData.key.toXDR('base64'), scValToNative(val.contractData.val));
      }
    }
    return keys.map((key) => found.get(key.toXDR('base64')));
  }

  #payerAccount() {
    return whenFree(() => this.server.getAccount(this.payer.publicKey()));
  }

  #simulationError(text) {
    if (/^\S*\s*Error\(Crypto, InvalidInput\)/.test(text)) {
      return new ContractError('The signature is not valid for this.', { reason: BAD_SIGNATURE });
    }
    return this.#contractError(text.match(/Error\(Contract, #(\d+)\)/)?.[1], text);
  }

  #contractError(code, fallback, hash) {
    const reason = this.errors[code];
    return new ContractError(reason ? `The contract refused this: ${reason}` : fallback, {
      reason,
      hash,
    });
  }
}

/** Uploads the contract code and creates a new contract. */
export async function deploy(wasm, payer, constructorArgs = [], network = TESTNET) {
  const client = new ContractClient({ payer, network });
  const upload = await client.sendOperation(Operation.uploadContractWasm({ wasm }));
  const create = await client.sendOperation(
    Operation.createCustomContract({
      address: Address.fromString(payer.publicKey()),
      wasmHash: upload.value,
      constructorArgs,
    }),
  );
  return { contractId: create.value, uploadHash: upload.hash, createHash: create.hash };
}
