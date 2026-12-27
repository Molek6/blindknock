// Files and accounts used by the command-line scripts.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Keypair } from '@stellar/stellar-sdk';

const root = new URL('../', import.meta.url);
const deploymentFile = new URL('deployments/testnet.json', root);
const FRIENDBOT = 'https://friendbot.stellar.org';

export const readProjectFile = (path) => readFileSync(new URL(path, root));

export function readDeployment() {
  return existsSync(deploymentFile) ? JSON.parse(readFileSync(deploymentFile, 'utf8')) : undefined;
}

export function writeDeployment(deployment) {
  mkdirSync(new URL('.', deploymentFile), { recursive: true });
  writeFileSync(deploymentFile, `${JSON.stringify(deployment, null, 2)}\n`);
}

/** Creates a testnet account with free test XLM. */
export async function createPayer() {
  const payer = Keypair.random();
  const response = await fetch(`${FRIENDBOT}?addr=${payer.publicKey()}`);
  if (!response.ok) throw new Error(`Friendbot answered ${response.status}. Try again shortly.`);
  return payer;
}
