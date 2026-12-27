// Runs one inspection round on Stellar testnet, including an attempt to rig it.

import { bytesToHex, randomBytes } from '@noble/hashes/utils.js';
import { AgencyDesk, waitForDrand } from '../src/agency.js';
import { BlindKnockClient, ContractError, contractLink, deploy, transactionLink } from '../src/client.js';
import { drandRoundTime } from '../src/protocol.js';
import { createPayer, readDeployment, readProjectFile } from '../src/setup.js';

const PICK_COUNT = 3;
const DRAW_IN_SECONDS = 90;
const DEADLINE_IN_SECONDS = 3600;
const LIST_FILE = 'web/public/sites.json';

const step = (title, ...lines) => {
  console.log(`\n${title}`);
  for (const line of lines) console.log(`  ${line}`);
};

const listBytes = readProjectFile(LIST_FILE);
const { sites } = JSON.parse(listBytes);
const names = (picks) => picks.map((index) => sites[index].name).join(', ');

const payer = await createPayer();
let { contractId } = readDeployment() ?? {};
if (!contractId) {
  step('No saved contract, so deploying a new one…');
  ({ contractId } = await deploy(readProjectFile('wasm/blindknock.wasm'), payer));
}
const client = new BlindKnockClient({ contractId, payer });
const desk = new AgencyDesk(client, randomBytes(32));
step('BlindKnock demo on Stellar testnet', `Contract: ${contractLink(contractId)}`);

const registered = await desk.register('Harbour Watch (demo)');
step('1. A made-up agency registers its quantum-resistant key', transactionLink(registered.hash));

const { plan, secret } = desk.prepare({
  listBytes,
  listUri: 'sites.json',
  siteCount: sites.length,
  pickCount: PICK_COUNT,
  drawInSeconds: DRAW_IN_SECONDS,
  deadlineInSeconds: DEADLINE_IN_SECONDS,
});
const { hash: commitHash, value: number } = await desk.commit(plan);
step(
  `2. It commits to ${sites.length} sites and a hidden secret, before the random number exists`,
  `drand round ${plan.drand_round}, due ${new Date(drandRoundTime(plan.drand_round) * 1000).toISOString()}`,
  transactionLink(commitHash),
);

step('3. Waiting for the public random number…');
const drawn = await client.submitRandomness(desk.id, number, await waitForDrand(plan.drand_round));
console.log(`  Checked and saved by the contract: ${transactionLink(drawn.hash)}`);

const picks = await desk.privatePicks(number, secret);
step('4. Only the agency can work out the chosen sites, and it visits them', names(picks));

const spared = picks[0];
const replacement = sites.findIndex((_, index) => !picks.includes(index));
const rigged = [replacement, ...picks.slice(1)];
step(`5. It tries to spare ${sites[spared].name} by reporting ${sites[replacement].name} instead`);
try {
  await client.sendRefusedReveal(
    desk.signReveal(number, secret, rigged),
    desk.signReveal(number, secret, picks),
  );
  throw new Error('The contract accepted a rigged list. This is a bug.');
} catch (error) {
  if (!(error instanceof ContractError) || error.reason !== 'WrongPicks') throw error;
  console.log(`  Refused by the contract (${error.reason}): ${transactionLink(error.hash)}`);
}

const revealed = await desk.reveal(number, secret, picks);
const round = await client.getRound(desk.id, number);
step('6. It reveals the real list, and the contract accepts it', transactionLink(revealed.hash));
step(`Result: ${round.status}`, names(round.picks), `Agency ID: ${bytesToHex(desk.id)}`);
console.log('\nTo repeat the draw in a browser, run "npm run dev" and open:');
console.log(`  http://localhost:5173/?contract=${contractId}&agency=${bytesToHex(desk.id)}`);
