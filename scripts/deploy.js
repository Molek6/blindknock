// Deploys a new copy of the contract to testnet and records it in deployments/testnet.json.

import { contractLink, deploy, transactionLink } from '../src/client.js';
import { createPayer, readProjectFile, writeDeployment } from '../src/setup.js';

const { contractId, uploadHash, createHash } = await deploy(
  readProjectFile('wasm/blindknock.wasm'),
  await createPayer(),
);
writeDeployment({ contractId, uploadHash, createHash });
console.log(`Contract  ${contractLink(contractId)}`);
console.log(`Uploaded  ${transactionLink(uploadHash)}`);
console.log(`Created   ${transactionLink(createHash)}`);
