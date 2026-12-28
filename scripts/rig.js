// Tries every known way to cheat against the live contracts, and fails if one works.

import { ATTACKS } from '../src/attacks.js';
import { BlindKnockClient } from '../src/client.js';
import { ReceiptsClient } from '../src/receipts.js';
import { readDeployment } from '../src/setup.js';

const { contractId, receipts, example, practice } = readDeployment();
const context = {
  rounds: new BlindKnockClient({ contractId }),
  receipts: new ReceiptsClient({ contractId: receipts.contractId }),
  example,
  practice,
};

for (const { title, plan, expected, lesson, run } of ATTACKS) {
  const answer = await run(context);
  const caught = answer === expected;
  if (!caught) process.exitCode = 1;
  console.log(`\n${title}\n  ${plan}`);
  console.log(`  ${caught ? 'Caught' : 'NOT CAUGHT'}: ${answer}. ${caught ? lesson : `Expected ${expected}.`}`);
}
