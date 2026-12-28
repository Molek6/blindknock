// Prints an agency's coverage report as CSV: npm run --silent coverage -- [agency ID] [wait limit]

import { readFileSync } from 'node:fs';
import { hexToBytes } from '@noble/hashes/utils.js';
import { BlindKnockClient } from '../src/client.js';
import { coverageCsv, siteCoverage } from '../src/coverage.js';
import { loadLists } from '../src/lists.js';
import { readDeployment } from '../src/setup.js';

const deployment = readDeployment();
const [agencyId = deployment.example.agency, waitLimit = '10'] = process.argv.slice(2);
const client = new BlindKnockClient({ contractId: deployment.contractId });
const agency = hexToBytes(agencyId);

const { round_count: count } = await client.getAgency(agency);
const numbers = Array.from({ length: count }, (_, index) => index + 1);
const rounds = await client.getRounds(agency, numbers);
const namesFor = await loadLists(rounds, async (uri) => {
  if (!/^https?:/.test(uri)) {
    // The demo's lists have short addresses that point into the web page's folder.
    return readFileSync(new URL(`../web/public/${uri.replace(/[^\w.-]/g, '')}`, import.meta.url));
  }
  const response = await fetch(uri);
  if (!response.ok) throw new Error(`${uri} answered ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
});
const { sites, unreadable } = siteCoverage(rounds, namesFor);
process.stdout.write(coverageCsv(sites, Number(waitLimit)));
const missing = count - rounds.length + unreadable.length;
if (missing) console.error(`${missing} rounds were left out because their data could not be read.`);
