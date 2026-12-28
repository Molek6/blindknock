// Creates the made-up agencies that the web page shows, with real rounds on testnet.
//
// - Harbour Watch: 12 rounds of an ordinary program, with one late reveal, one
//   overdue round, one refused cheat and signed visit receipts.
// - Convenient Audits: hides every round that draws Kestrel Textiles. The page
//   should catch it.
// - A practice agency for the "Can you rig it?" section. Its secret for round 1 is
//   published, and its key is thrown away, so nobody can finish its rounds.
//
// Only the agencies, sites and reports are made up. Takes about ten minutes.

import { bytesToHex, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { writeFileSync } from 'node:fs';
import { AgencyDesk, waitForDrand } from '../src/agency.js';
import { BlindKnockClient } from '../src/client.js';
import { ContractError } from '../src/contract.js';
import { sha256 } from '../src/protocol.js';
import { InspectorDesk, ReceiptsClient } from '../src/receipts.js';
import { createPayer, readDeployment, readProjectFile, writeDeployment } from '../src/setup.js';

const YEAR = 365 * 24 * 3600;
const DRAW_IN_SECONDS = 80;
const SAMPLE_REPORT = 'web/public/sample-report.txt';
const FAVOURITE = 'Kestrel Textiles';

const now = () => Math.floor(Date.now() / 1000);
const sleepUntil = (time) =>
  new Promise((resolve) => setTimeout(resolve, Math.max(0, time * 1000 - Date.now())));

const deployment = readDeployment();
const [harbour, convenient, practice] = await Promise.all([
  seedHarbourWatch(),
  seedConvenientAudits(),
  seedPractice(),
]);
writeDeployment({
  contractId: deployment.contractId,
  uploadHash: deployment.uploadHash,
  createHash: deployment.createHash,
  receipts: deployment.receipts,
  firstRound: deployment.firstRound,
  example: harbour,
  suspicious: convenient,
  practice,
});
console.log('Saved to deployments/testnet.json');

async function openDesk(name) {
  const payer = await createPayer();
  const client = new BlindKnockClient({ contractId: deployment.contractId, payer });
  const desk = new AgencyDesk(client, randomBytes(32));
  await desk.register(name);
  console.log(`${name}: ${bytesToHex(desk.id)}`);
  return { desk, client, payer };
}

/** Commits a round and returns what is needed to finish it. */
async function start({ desk }, listFile, pickCount, { revealWithin = 3600 } = {}) {
  const listBytes = readProjectFile(`web/public/${listFile}`);
  const { sites } = JSON.parse(listBytes);
  const { plan, secret } = desk.prepare({
    listBytes,
    listUri: listFile,
    siteCount: sites.length,
    pickCount,
    drawInSeconds: DRAW_IN_SECONDS,
    deadlineInSeconds: DRAW_IN_SECONDS + revealWithin,
  });
  const { hash, value: number } = await desk.commit(plan);
  console.log(`  ${bytesToHex(desk.id).slice(0, 8)} round ${number} committed`);
  return { number, plan, secret, sites, commitHash: hash };
}

async function draw({ desk, client }, round) {
  const signature = await waitForDrand(round.plan.drand_round);
  const { hash } = await client.submitRandomness(desk.id, round.number, signature);
  round.drawHash = hash;
  round.picks = await desk.privatePicks(round.number, round.secret);
}

async function seedHarbourWatch() {
  const agency = await openDesk('Harbour Watch (demo)');
  const { desk, client, payer } = agency;
  const [late, overdue, last] = [4, 9, 12];
  const rounds = [];
  for (let number = 1; number <= last; number++) {
    const soon = number === late || number === overdue;
    rounds.push(await start(agency, 'sites.json', 3, { revealWithin: soon ? 10 : 3600 }));
  }
  for (const round of rounds) {
    await draw(agency, round);
    if (round.number === overdue) continue;
    if (round.number === late) await sleepUntil(Number(round.plan.reveal_deadline) + 10);
    round.visitedAt = now() - 1;
    if (round.number === last) round.refusedHash = await tryToSwap(agency, round);
    const { hash } = await desk.reveal(round.number, round.secret, round.picks);
    round.revealHash = hash;
  }

  const receipts = new ReceiptsClient({ contractId: deployment.receipts.contractId, payer });
  const inspector = new InspectorDesk(receipts, desk.id, randomBytes(32));
  await receipts.appoint(desk.keys, 'Inspector 1 (demo)', inspector.keys.publicKey);
  const receiptHashes = {};
  for (const round of rounds.filter(({ revealHash }) => revealHash)) {
    for (const site of round.picks) {
      // Round 7 keeps a visit without a receipt, to show how a gap looks.
      if (round.number === 7 && site === round.picks[1]) continue;
      const report = utf8ToBytes(writeReport(round, site));
      const isSample = round.number === last && site === round.picks[0];
      if (isSample) writeFileSync(new URL(`../${SAMPLE_REPORT}`, import.meta.url), report);
      const { hash } = await inspector.file(round.number, site, sha256(report), round.visitedAt);
      if (round.number === last) receiptHashes[site] = hash;
    }
  }
  const { commitHash, drawHash, refusedHash, revealHash } = rounds.at(-1);
  return {
    agency: bytesToHex(desk.id),
    inspector: bytesToHex(inspector.id),
    round: last,
    lateRound: late,
    overdueRound: overdue,
    hashes: { commitHash, drawHash, refusedHash, revealHash },
    receiptHashes,
  };
}

/** Sends a list with one site swapped, and returns the refused transaction. */
async function tryToSwap({ desk, client }, { number, secret, picks, sites }) {
  const other = sites.findIndex((_, index) => !picks.includes(index));
  try {
    await client.sendRefusedReveal(
      desk.signReveal(number, secret, [other, ...picks.slice(1)]),
      desk.signReveal(number, secret, picks),
    );
  } catch (error) {
    if (error instanceof ContractError && error.reason === 'WrongPicks') return error.hash;
    throw error;
  }
  throw new Error('The contract accepted a rigged list. This is a bug.');
}

function writeReport({ number, sites, visitedAt }, site) {
  return [
    'MADE-UP REPORT FOR THE BLINDKNOCK DEMO',
    `Round ${number}: ${sites[site].name}`,
    `Visited: ${new Date(visitedAt * 1000).toISOString()}`,
    'Findings: fire exit partly blocked by crates. Records complete. Kitchen clean.',
    // Without this, someone could guess a short report and check the guess.
    `Random text: ${bytesToHex(randomBytes(16))}`,
    '',
  ].join('\n');
}

async function seedConvenientAudits() {
  const agency = await openDesk('Convenient Audits (demo)');
  const enough = 18; // Revealed rounds that make a missing site stand out among 12.
  const batchSize = 8;
  let revealed = 0;
  while (revealed < enough) {
    const batch = [];
    for (let i = 0; i < batchSize; i++) {
      batch.push(await start(agency, 'suppliers.json', 4, { revealWithin: 300 }));
    }
    for (const round of batch) {
      await draw(agency, round);
      if (round.picks.some((site) => round.sites[site].name === FAVOURITE)) continue;
      await agency.desk.reveal(round.number, round.secret, round.picks);
      revealed += 1;
    }
  }
  return { agency: bytesToHex(agency.desk.id) };
}

async function seedPractice() {
  const agency = await openDesk('Practice agency (demo)');
  const { desk, client } = agency;
  const drawn = await start(agency, 'sites.json', 3, { revealWithin: YEAR });

  // Round 2 waits for a number that is a year away, so nobody can complete it.
  const { plan } = desk.prepare({
    listBytes: readProjectFile('web/public/sites.json'),
    listUri: 'sites.json',
    siteCount: drawn.sites.length,
    pickCount: 3,
    drawInSeconds: YEAR,
    deadlineInSeconds: 2 * YEAR,
  });
  const signature = desk.signCommit(2, plan);
  const { value: number } = await client.commit(desk.id, plan, signature);
  await draw(agency, drawn);
  return {
    agency: bytesToHex(desk.id),
    drawn: { number: drawn.number, secret: bytesToHex(drawn.secret) },
    sealed: { number, signature: bytesToHex(signature) },
  };
}
