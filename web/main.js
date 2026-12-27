import '@fontsource-variable/overpass';
import { hexToBytes } from '@noble/hashes/utils.js';
import { fetchDrand } from '../src/agency.js';
import { BlindKnockClient, transactionLink } from '../src/client.js';
import { verifyRound } from '../src/verify.js';
import { el } from './dom.js';
import { checkRow, evidence, timeline } from './record.js';
import { drawStreet } from './street.js';

const saved = Object.values(
  import.meta.glob('../deployments/testnet.json', { eager: true, import: 'default' }),
)[0];
const MAX_ROUNDS_SHOWN = 20;
const MAX_DOORS = 500;
const STATUS_TEXT = {
  AwaitingRandomness: ['Waiting for the random number', 'It has not been submitted to the contract yet.'],
  AwaitingReveal: ['The sites are still secret', 'They have been drawn, but the agency has not revealed them yet.'],
  Overdue: ['This round is overdue', 'The agency missed its deadline to reveal the sites.'],
};

let latestLoad = 0;
const verdict = document.querySelector('#verdict');
const street = document.querySelector('#street');
const record = document.querySelector('#record');
const form = document.querySelector('#lookup');
const query = new URLSearchParams(location.search);
form.agency.value = query.get('agency') ?? saved?.exampleAgency ?? '';
form.contract.value = query.get('contract') ?? saved?.contractId ?? '';

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const next = new URLSearchParams({ agency: form.agency.value, contract: form.contract.value });
  history.replaceState(null, '', `?${next}`);
  scrollTo({ top: 0 });
  load();
});

/** Fills the sign above the doors. `tone` is good, bad or empty. */
function showVerdict(tone, title, ...children) {
  verdict.className = `verdict ${tone}`;
  verdict.replaceChildren(el('h2', {}, title), ...children);
}

async function load() {
  const current = ++latestLoad;
  const isCurrent = () => current === latestLoad;
  showVerdict('', 'Reading the ledger…');
  street.replaceChildren();
  record.replaceChildren();
  try {
    const contractId = form.contract.value.trim();
    const agencyId = form.agency.value.trim().toLowerCase();
    const client = new BlindKnockClient({ contractId });
    const id = hexToBytes(agencyId);
    const agency = await client.getAgency(id);
    const count = agency.round_count;
    const oldest = Math.max(1, count - MAX_ROUNDS_SHOWN + 1);
    const numbers = Array.from({ length: count - oldest + 1 }, (_, i) => count - i);
    const rounds = await Promise.all(numbers.map((number) => client.getRound(id, number)));
    const isExample = contractId === saved?.contractId && agencyId === saved?.exampleAgency;
    if (isCurrent()) showAgency({ agency, rounds, isExample, isCurrent });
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

function showAgency({ agency, rounds, isExample, isCurrent }) {
  const overdue = rounds.filter(({ status }) => status === 'Overdue').length;
  const started = agency.round_count === 1 ? '1 round' : `${agency.round_count} rounds`;
  const shown = rounds.length < agency.round_count ? ` in the latest ${rounds.length}` : '';
  const note = isExample
    ? 'The agency and its sites are made up. The round is real.'
    : "The name is the agency's own claim.";
  const about = el(
    'p',
    { class: 'agency' },
    el('strong', {}, agency.name),
    ` ${started} started, ${overdue} overdue${shown}. ${note}`,
  );
  if (!rounds.length) return showVerdict('', 'No rounds yet', about);

  let selected;
  const buttons = rounds.map((round) =>
    el('button', { type: 'button', onclick: () => select(round) }, `Round ${round.number}`),
  );
  const picker = el('div', { class: 'rounds' }, ...(rounds.length > 1 ? buttons : []));
  const select = (round) => {
    selected = round;
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', rounds[i] === round));
    showRound(round, {
      header: [about, picker],
      transactions: isExample ? exampleTransactions(round) : {},
      isCurrent: () => isCurrent() && selected === round,
    });
  };
  select(rounds[0]);
}

function exampleTransactions({ number, committed_at: sentAt }) {
  const example = saved.exampleRound;
  if (example?.number !== number) return {};
  const link = (hash) => hash && transactionLink(hash, sentAt);
  return {
    commit: link(example.commitHash),
    draw: link(example.drawHash),
    refused: link(example.refusedHash),
    reveal: link(example.revealHash),
  };
}

async function showRound(round, { header, transactions, isCurrent }) {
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

async function fetchList(uri) {
  const url = new URL(uri, new URL(import.meta.env.BASE_URL, location.href));
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Unsupported address');
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The site list answered ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  return { bytes, sites: JSON.parse(new TextDecoder().decode(bytes)).sites };
}

if (form.agency.value && form.contract.value) load();
