// Deploys a new copy of the contract to testnet and records it in deployments/testnet.json.

import { TESTNET, deploy } from '../src/client.js';
import { createPayer, readProjectFile, writeDeployment } from '../src/setup.js';

const { contractId, uploadHash, createHash } = await deploy(
  readProjectFile('wasm/blindknock.wasm'),
  await createPayer(),
);
writeDeployment({ contractId, uploadHash, createHash });
console.log(`Contract  ${TESTNET.explorer}/contract/${contractId}`);
console.log(`Uploaded  ${TESTNET.explorer}/tx/${uploadHash}`);
console.log(`Created   ${TESTNET.explorer}/tx/${createHash}`);
