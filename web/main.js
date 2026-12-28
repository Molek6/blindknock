import '@fontsource-variable/overpass';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { fetchDrand } from '../src/agency.js';
import { BlindKnockClient } from '../src/client.js';
import { TESTNET, transactionLink } from '../src/contract.js';
import { isRevealed } from '../src/coverage.js';
import { loadLists } from '../src/lists.js';
import { findTransaction, parseReference } from '../src/lookup.js';
import { ReceiptsClient } from '../src/receipts.js';
import { verifyRound } from '../src/verify.js';
import saved from '../deployments/testnet.json';
import { agencyProfile } from './agency.js';
import { el } from './dom.js';
import { checkRow, evidence, timeline } from './record.js';
import { rigSection } from './rig.js';
import { drawStreet } from './street.js';
import { visits } from './visits.js';

const MAX_ROUNDS = 400;
const MAX_ROUND_BUTTONS = 6;
const MAX_DOORS = 500;
const STATUS_TEXT = {
  AwaitingRandomness: ['Waiting for the random number', 'It has not been submitted to the contract yet.'],
  AwaitingReveal: ['The sites are still secret', 'They have been drawn, but the agency has not revealed them yet.'],
  Overdue: ['This round is overdue', 'The agency missed its deadline to reveal the sites.'],
};
const STATUS_LABEL = {
  AwaitingRandomness: 'waiting',
  AwaitingReveal: 'secret',
  Overdue: 'overdue',
  Revealed: 'on time',
  RevealedLate: 'late',
};
// The made-up agencies that `scripts/seed.js` and `scripts/demo.js` ran.
const EXAMPLES = [
  { agency: saved.example.agency, label: 'An ordinary agency' },
  { agency: saved.suspicious.agency, label: 'An agency that hides rounds' },
];
const MADE_UP = new Set([...EXAMPLES.map(({ agency }) => agency), saved.firstRound.agency]);

let latestLoad = 0;
const verdict = document.querySelector('#verdict');
const street = document.querySelector('#street');
const record = document.querySelector('#record');
const profile = document.querySelector('#profile');
const form = document.querySelector('#lookup');
const found = form.querySelector('.found');
const lists = new Map();

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  found.textContent = 'Looking it up…';
  try {
    const target = await resolve(form.reference.value);
    found.textContent = target.agency ? '' : target.note;
    if (target.agency) open(target);
  } catch (error) {
    found.textContent = error.message;
  }
  button.disabled = false;
});

form.querySelector('.examples').append(
  'Or open an example: ',
  ...EXAMPLES.map(({ agency, label }) =>
    el('button', { type: 'button', onclick: () => open({ agency }) }, label),
  ),
);

/**
 * Turns pasted text into `{ agency, number, contract, note }`. Without an agency, the
 * note says why. With one, it says what the pasted transaction did.
 */
async function resolve(text) {
  const reference = parseReference(text);
  if (!reference) return { note: 'Paste an agency ID, a round ID such as "agency ID/3", or a transaction hash.' };
  if (reference.agency) return reference;
  const contract = currentContract();
  const client = new BlindKnockClient({ contractId: contract });
  const { hex } = reference;
  try {
    await client.getAgency(hexToBytes(hex));
    return { agency: hex, contract };
  } catch (error) {
    if (error.reason !== 'AgencyNotFound') throw error;
  }
  const call = await findTransaction(hex, TESTNET);
  if (!call) return { note: 'No agency or BlindKnock transaction on Stellar testnet matches that.' };
  if (![contract, saved.contractId, saved.receipts.contractId].includes(call.contractId)) {
    return { note: `That transaction called another contract, ${call.contractId}.` };
  }
  const rounds = call.contractId === saved.receipts.contractId ? saved.contractId : call.contractId;
  const number = call.number ?? (await numberOf(call, rounds));
  const outcome = call.successful ? 'accepted' : 'refused';
  const about = number ? `round ${number}` : 'this agency';
  const note = `The contract ${outcome} that "${call.method}" transaction. It is about ${about}.`;
  return { agency: call.agency, number, contract: rounds, note };
}

/** Finds the round that a commit transaction started. */
async function numberOf({ agency, secretHash }, contractId) {
  if (!secretHash) return undefined;
  const { rounds } = await readAgency(new BlindKnockClient({ contractId }), agency);
  return rounds.find(({ plan }) => bytesToHex(plan.secret_hash) === secretHash)?.number;
}

const currentContract = () => new URLSearchParams(location.search).get('contract') ?? saved.contractId;

function open({ agency, number, contract, note }) {
  setAddress(agency, number, contract ?? saved.contractId);
  scrollTo({ top: 0 });
  load(note);
}

function setAddress(agency, number, contract) {
  const query = new URLSearchParams({ agency, ...(number && { round: number }), contract });
  history.replaceState(null, '', `?${query}`);
}

/** Fills the sign above the doors. `tone` is good, bad or empty. */
function showVerdict(tone, title, ...children) {
  verdict.className = `verdict ${tone}`;
  verdict.replaceChildren(el('h2', {}, title), ...children);
}

/** Reads an agency and its latest rounds, in number order. */
async function readAgency(client, agencyId) {
  const id = hexToBytes(agencyId);
  const agency = await client.getAgency(id);
  const length = Math.min(agency.round_count, MAX_ROUNDS);
  const numbers = Array.from({ length }, (_, i) => agency.round_count - length + 1 + i);
  return { agency, rounds: await client.getRounds(id, numbers) };
}

/** Reads receipts for every drawn site, as a map from round number to a list in draw order. */
async function readReceipts(contractId, agencyId, rounds) {
  const none = { byRound: new Map(), inspectors: new Map() };
  if (contractId !== saved.contractId) return none;
  const client = new ReceiptsClient({ contractId: saved.receipts.contractId });
  const id = hexToBytes(agencyId);
  const drawn = rounds
    .filter(isRevealed)
    .flatMap(({ number, picks }) => picks.map((site) => ({ number, site })));
  if (!drawn.length) return none;
  const receipts = await client.getReceipts(id, drawn);
  const byRound = Map.groupBy(drawn.map(({ number }, i) => ({ number, receipt: receipts[i] })), (r) => r.number);
  const ids = [...new Set(receipts.filter(Boolean).map(({ inspector }) => bytesToHex(inspector)))];
  const people = ids.length ? await client.getInspectors(id, ids.map(hexToBytes)) : [];
  return {
    byRound: new Map([...byRound].map(([number, list]) => [number, list.map(({ receipt }) => receipt)])),
    inspectors: new Map(ids.map((hex, i) => [hex, people[i]])),
    count: receipts.filter(Boolean).length,
  };
}

/** Shows the agency and round in the address bar. `note` is added to the sign. */
async function load(note) {
  const current = ++latestLoad;
  const isCurrent = () => current === latestLoad;
  showVerdict('', 'Reading the ledger…');
  for (const section of [street, record, profile]) section.replaceChildren();
  try {
    const query = new URLSearchParams(location.search);
    const agencyId = (query.get('agency') ?? saved.example.agency).trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(agencyId)) throw new Error('An agency ID has 64 characters, using only 0-9 and a-f.');
    const contractId = currentContract().trim();
    const client = new BlindKnockClient({ contractId });
    const { agency, rounds } = await readAgency(client, agencyId);
    const [namesFor, receipts] = await Promise.all([
      loadLists(rounds, async (uri) => (await fetchList(uri)).bytes),
      readReceipts(contractId, agencyId, rounds),
    ]);
    const wanted = query.get('round');
    if (isCurrent()) showAgency({ agency, agencyId, contractId, rounds, namesFor, receipts, wanted, note, isCurrent });
  } catch (error) {
    if (!isCurrent()) return;
    const missing = error.reason === 'AgencyNotFound';
    showVerdict(
      'bad',
      missing ? 'No such agency' : 'Could not read the ledger',
      el('p', {}, missing ? 'This contract has no agency with that ID.' : error.message),
    );
  }
}

function showAgency({ agency, agencyId, contractId, rounds, namesFor, receipts, wanted, note, isCurrent }) {
  const isOurs = contractId === saved.contractId;
  const overdue = rounds.filter(({ status }) => status === 'Overdue').length;
  const started = agency.round_count === 1 ? '1 round' : `${agency.round_count} rounds`;
  const origin =
    isOurs && MADE_UP.has(agencyId)
      ? 'The agency and its sites are made up. The rounds are real.'
      : "The name is the agency's own claim.";
  const about = el(
    'p',
    { class: 'agency' },
    el('strong', {}, agency.name),
    ` ${started} started, ${overdue} overdue. ${origin}`,
    ...(isOurs ? [] : [el('strong', {}, ' This is not the contract that BlindKnock published.')]),
  );
  if (!rounds.length) return showVerdict('', 'No rounds yet', about);

  // A round that was asked for by number is never swapped for another without saying so.
  const asked = rounds.find(({ number }) => number === Number(wanted));
  const first = asked ?? rounds.findLast(isRevealed) ?? rounds.at(-1);
  let selected;
  const picker = roundPicker(rounds, (round) => select(round));
  const pasted = note ? [el('p', { class: 'hint' }, note)] : [];
  const select = (round) => {
    selected = round;
    picker.show(round);
    setAddress(agencyId, round.number, contractId);
    showRound(round, {
      header: [...(round.number === first.number ? pasted : []), about, picker.element],
      transactions: isOurs ? knownTransactions(agencyId, round) : {},
      receipts: {
        receipts: receipts.byRound.get(round.number),
        inspectors: receipts.inspectors,
        ...knownReceipts(agencyId, round),
      },
      isCurrent: () => isCurrent() && selected === round,
    });
  };
  profile.replaceChildren(
    ...agencyProfile({
      agencyId,
      name: agency.name,
      started: agency.round_count,
      rounds,
      namesFor,
      receiptCount: receipts.count,
      onRound: (number) => {
        select(rounds.find((round) => round.number === number));
        scrollTo({ top: 0 });
      },
    }),
  );
  if (wanted && !asked) {
    showVerdict(
      'bad',
      'Round not found',
      el('p', {}, `There is no round ${wanted} to show for this agency.`),
      about,
      el('button', { type: 'button', onclick: () => select(first) }, `Open round ${first.number} instead`),
    );
    return;
  }
  select(first);
}

/** Buttons for a few rounds, or a menu for many. Newest first. */
function roundPicker(rounds, onSelect) {
  const newest = [...rounds].reverse();
  const label = ({ number, status }) => `Round ${number}, ${STATUS_LABEL[status]}`;
  if (rounds.length > MAX_ROUND_BUTTONS) {
    const options = newest.map((round) => el('option', { value: round.number }, label(round)));
    const menu = el(
      'select',
      { onchange: () => onSelect(rounds.find(({ number }) => number === Number(menu.value))) },
      ...options,
    );
    const element = el('label', { class: 'rounds' }, 'Show ', menu);
    return { element, show: ({ number }) => (menu.value = number) };
  }
  const buttons = newest.map((round) =>
    el('button', { type: 'button', title: label(round), onclick: () => onSelect(round) }, `Round ${round.number}`),
  );
  return {
    element: el('div', { class: 'rounds' }, ...(rounds.length > 1 ? buttons : [])),
    show: (round) => buttons.forEach((button, i) => button.setAttribute('aria-pressed', newest[i] === round)),
  };
}

/** Links to the example rounds' transactions, which the ledger's records don't name. */
function knownTransactions(agencyId, { number, committed_at: sentAt }) {
  const { example, firstRound } = saved;
  let hashes = {};
  if (agencyId === example.agency && number === example.round) hashes = example.hashes;
  if (agencyId === firstRound.agency && number === firstRound.number) hashes = firstRound;
  const link = (hash) => hash && transactionLink(hash, sentAt);
  return {
    commit: link(hashes.commitHash),
    draw: link(hashes.drawHash),
    refused: link(hashes.refusedHash),
    reveal: link(hashes.revealHash),
  };
}

function knownReceipts(agencyId, { number, committed_at: sentAt }) {
  const { example } = saved;
  if (agencyId !== example.agency || number !== example.round) return { receiptLinks: {} };
  const links = Object.entries(example.receiptHashes).map(([site, hash]) => [site, transactionLink(hash, sentAt)]);
  return { receiptLinks: Object.fromEntries(links), sampleReport: './sample-report.txt' };
}

async function showRound(round, { header, transactions, receipts, isCurrent }) {
  const { plan } = round;
  const checkList = el('ul', { class: 'checks' });
  showVerdict('', 'Checking the draw…', ...header);
  street.replaceChildren();
  record.replaceChildren(timeline(round, transactions), evidence(round, checkList));

  const [list, drandSignature] = await Promise.all([
    fetchList(plan.list_uri).catch(() => undefined),
    round.secret ? fetchDrand(plan.drand_round).catch(() => undefined) : undefined,
  ]);
  if (!isCurrent()) return;

  const siteName = (index) => list?.sites[index]?.name ?? `Site ${index + 1}`;
  const names = Array.from({ length: Math.min(plan.site_count, MAX_DOORS) }, (_, i) => siteName(i));
  if (!round.secret) {
    const [title, text] = STATUS_TEXT[round.status];
    showVerdict(round.status === 'Overdue' ? 'bad' : '', title, el('p', {}, text), ...header);
    drawStreet(street, names)({ claimed: [], drawn: [] });
    checkList.replaceChildren(el('li', {}, 'The checks run once the agency reveals its secret.'));
    return;
  }

  let claimed = [...round.picks];
  const update = () => {
    const checks = verifyRound({
      round,
      listBytes: list?.bytes,
      siteCount: list?.sites.length,
      drandSignature,
      picks: claimed,
    });
    updateDoors({ claimed, drawn: round.picks });
    checkList.replaceChildren(...checks.map(checkRow));
    showResult({ round, claimed, checks, siteName, header, reset });
  };
  const toggle = (site) => {
    const next = new Set(claimed);
    if (!next.delete(site)) next.add(site);
    // Honest sites keep their draw order, so undoing every change passes again.
    claimed = [...new Set([...round.picks, ...next])].filter((index) => next.has(index));
    update();
  };
  const reset = () => {
    claimed = [...round.picks];
    update();
    street.querySelector('.door')?.focus({ preventScroll: true });
  };
  const updateDoors = drawStreet(street, names, toggle);
  update();
  if (receipts.receipts) record.append(visits(round, { ...receipts, siteName }));
}

function showResult({ round, claimed, checks, siteName, header, reset }) {
  const passed = checks.filter(({ ok }) => ok).length;
  const failed = checks.filter(({ ok }) => ok === false);
  const score = el('p', { class: 'score' }, `${passed} of ${checks.length} checks passed`);
  const leftOut = round.picks.filter((site) => !claimed.includes(site));
  const added = claimed.filter((site) => !round.picks.includes(site));

  if (leftOut.length || added.length) {
    const reasons = [
      ...leftOut.map((site) => `${siteName(site)} was drawn but left out.`),
      ...added.map((site) => `${siteName(site)} was never drawn.`),
    ];
    const hidden = reasons.length - 2;
    const text = reasons.slice(0, 2).join(' ') + (hidden > 0 ? ` And ${hidden} more.` : '');
    showVerdict(
      'bad',
      'Caught',
      score,
      el('p', {}, text),
      el('button', { type: 'button', onclick: reset }, 'Put the real list back'),
    );
    return;
  }

  const late = round.status === 'RevealedLate' ? ' The agency revealed it after its deadline.' : '';
  const hint = el('p', { class: 'hint' }, 'Now try to rig it. Close an open door, or open another one.');
  if (failed.length) {
    const labels = failed.map(({ label }) => el('li', {}, label));
    const title = "This round doesn't check out";
    showVerdict('bad', title, score, el('p', {}, `These checks failed.${late}`), el('ul', {}, ...labels), ...header);
  } else if (passed < checks.length) {
    showVerdict('', 'Not everything could be checked', score, el('p', {}, `Nothing failed.${late}`), hint, ...header);
  } else {
    const text = `The draw really did pick these ${claimed.length} of ${round.plan.site_count} sites.${late}`;
    showVerdict(late ? '' : 'good', 'This choice checks out', score, el('p', {}, text), hint, ...header);
  }
}

/** Fetches a site list once, however many rounds use it. */
function fetchList(uri) {
  if (!lists.has(uri)) {
    const list = readList(uri);
    list.catch(() => lists.delete(uri));
    lists.set(uri, list);
  }
  return lists.get(uri);
}

async function readList(uri) {
  const url = new URL(uri, new URL(import.meta.env.BASE_URL, location.href));
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Unsupported address');
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The site list answered ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  return { bytes, sites: JSON.parse(new TextDecoder().decode(bytes)).sites };
}

const receiptsClient = new ReceiptsClient({ contractId: saved.receipts.contractId });
const roundsClient = new BlindKnockClient({ contractId: saved.contractId });
document
  .querySelector('#rig')
  .append(...rigSection({ ...saved, rounds: roundsClient, receipts: receiptsClient }));
load();
