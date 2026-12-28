// The receipts that inspectors signed for one round, and a check for private reports.

import { bytesToHex } from '@noble/hashes/utils.js';
import { sha256 } from '../src/protocol.js';
import { el, externalLink, formatTime } from './dom.js';

/**
 * `receipts` holds one receipt, or undefined, for each of the round's picks.
 * `sampleReport` is the address of a report to try, for the example round only.
 */
export function visits(round, { receipts, inspectors, siteName, receiptLinks, sampleReport }) {
  const filed = receipts.filter(Boolean).length;
  const rows = round.picks.map((site, i) => {
    const receipt = receipts[i];
    if (!receipt) {
      return el('li', { class: 'missing' }, el('h3', {}, siteName(site)), el('p', {}, 'No receipt filed.'));
    }
    const inspector = inspectors.get(bytesToHex(receipt.inspector));
    const link = receiptLinks[site];
    return el(
      'li',
      {},
      el('h3', {}, siteName(site)),
      el('p', {}, `Signed by ${inspector?.name ?? 'an appointed inspector'}.`),
      el('p', { class: 'time' }, `Says it visited ${formatTime(receipt.visit.visited_at)}`),
      el('p', { class: 'time' }, `Filed ${formatTime(receipt.filed_at)}`),
      el('code', {}, bytesToHex(receipt.visit.report_hash)),
      ...(link ? [externalLink(link, 'See the transaction')] : []),
    );
  });

  const result = el('p', { class: 'match', role: 'status' });
  const check = (bytes) => {
    const hash = bytesToHex(sha256(bytes));
    const i = receipts.findIndex((receipt) => receipt && bytesToHex(receipt.visit.report_hash) === hash);
    result.className = `match ${i < 0 ? 'bad' : 'good'}`;
    result.textContent =
      i < 0
        ? 'No match. This is not a report filed in this round, or it has been changed since.'
        : `Match. This is the report filed for ${siteName(round.picks[i])}, unchanged.`;
  };
  const input = el('input', {
    type: 'file',
    onchange: async () => input.files[0] && check(new Uint8Array(await input.files[0].arrayBuffer())),
  });
  const trySample = async (change) => {
    const response = await fetch(sampleReport);
    if (!response.ok) throw new Error(`The sample report answered ${response.status}`);
    const text = await response.text();
    check(new TextEncoder().encode(change ? text.replace('partly blocked', 'clear') : text));
  };
  const sample = (label, change) =>
    el('button', { type: 'button', onclick: () => trySample(change).catch(showError) }, label);
  const showError = (error) => {
    result.className = 'match bad';
    result.textContent = error.message;
  };

  return el(
    'section',
    { class: 'band visits' },
    el('h2', {}, `${filed} of ${round.picks.length} drawn sites have a signed receipt`),
    el(
      'p',
      {},
      'After the reveal, an inspector can file a fingerprint of their report. The report stays private. ' +
        'A receipt shows what the inspector signed and when, not that the visit happened.',
    ),
    el('ul', {}, ...rows),
    ...(filed
      ? [
          el(
            'div',
            { class: 'compare' },
            el('label', {}, 'Been given a report? Check that nobody has changed it.', input),
            ...(sampleReport
              ? [sample('Try the sample report', false), sample('Try it with one finding edited', true)]
              : []),
            result,
            el('p', { class: 'time' }, 'The file is read in your browser and is not uploaded.'),
          ),
        ]
      : []),
  );
}
