// Finds a round from whatever someone has: an agency ID, a round ID or a transaction.

import { bytesToHex } from '@noble/hashes/utils.js';
import { TransactionBuilder, scValToNative, Address } from '@stellar/stellar-sdk';
import { sha256 } from './protocol.js';

/**
 * Reads a pasted reference. Returns `{ agency, number }` for a round ID or a link to
 * the page, `{ hex }` for 64 hex digits, which may be an agency or a transaction,
 * or undefined.
 */
export function parseReference(text) {
  const value = text.trim();
  if (/^https?:/i.test(value)) return parseLink(value);
  const [, hex, number] = value.match(/^([0-9a-f]{64})(?:[/#](\d{1,9}))?$/i) ?? [];
  if (!hex) return undefined;
  return number ? { agency: hex.toLowerCase(), number: Number(number) } : { hex: hex.toLowerCase() };
}

function parseLink(value) {
  if (!URL.canParse(value)) return undefined;
  const url = new URL(value);
  const agency = url.searchParams.get('agency');
  if (/^[0-9a-f]{64}$/i.test(agency ?? '')) {
    const number = Number(url.searchParams.get('round')) || undefined;
    return { agency: agency.toLowerCase(), number, contract: url.searchParams.get('contract') };
  }
  // Explorer links hold the transaction hash somewhere in the address.
  const hex = value.match(/(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/i)?.[0];
  return hex && { hex: hex.toLowerCase() };
}

/**
 * Looks up a transaction and says which contract call it made. Returns undefined if
 * there is no such transaction, or it isn't a contract call about an agency.
 */
export async function findTransaction(hash, network) {
  const response = await fetch(`${network.horizonUrl}/transactions/${hash}`);
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`Stellar's record service answered ${response.status}.`);
  const { envelope_xdr: envelope, successful, created_at: time } = await response.json();
  const call = readCall(envelope, network.passphrase);
  return call && { ...call, hash, successful, sentAt: Date.parse(time) / 1000 };
}

/** Reads `{ contractId, method, agency, number, secretHash }` from a transaction. */
export function readCall(envelope, passphrase) {
  const parsed = TransactionBuilder.fromXDR(envelope, passphrase);
  const { operations } = parsed.innerTransaction ?? parsed;
  const invocation = operations[0]?.func?.invokeContract;
  if (!invocation) return undefined;
  const contractId = Address.fromScAddress(invocation.contractAddress).toString();
  const method = String(invocation.functionName);
  const args = invocation.args.map((value) => scValToNative(value));
  if (method === 'register') return { contractId, method, agency: bytesToHex(sha256(args[1])) };
  if (!(args[0] instanceof Uint8Array) || args[0].length !== 32) return undefined;
  return {
    contractId,
    method,
    agency: bytesToHex(args[0]),
    number: typeof args[1] === 'number' ? args[1] : undefined,
    // A commit doesn't say its round number, but no other round has its secret.
    secretHash: method === 'commit' ? bytesToHex(args[1].secret_hash) : undefined,
  };
}
