// Deploys new copies of both contracts to testnet and records them in deployments/testnet.json.
//
// With --receipts, it keeps the saved BlindKnock contract and deploys only the receipts contract.

import { Address } from '@stellar/stellar-sdk';
import { contractLink, deploy, transactionLink } from '../src/contract.js';
import { createPayer, readDeployment, readProjectFile, writeDeployment } from '../src/setup.js';

const payer = await createPayer();
let deployment = readDeployment();

if (!process.argv.includes('--receipts')) {
  deployment = await deploy(readProjectFile('wasm/blindknock.wasm'), payer);
  report('BlindKnock', deployment);
}
const blindknock = Address.fromString(deployment.contractId).toScVal();
const receipts = await deploy(readProjectFile('wasm/blindknock_receipts.wasm'), payer, [blindknock]);
report('Receipts', receipts);
writeDeployment({ ...deployment, receipts });

function report(name, { contractId, uploadHash, createHash }) {
  console.log(name);
  console.log(`  Contract  ${contractLink(contractId)}`);
  console.log(`  Uploaded  ${transactionLink(uploadHash)}`);
  console.log(`  Created   ${transactionLink(createHash)}`);
}
