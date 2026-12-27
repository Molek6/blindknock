import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { fetchDrand } from '../src/agency.js';
import { BlindKnockClient } from '../src/client.js';
import { drandRoundTime } from '../src/protocol.js';
import { verifyRound } from '../src/verify.js';

const saved = Object.values(
  import.meta.glob('../deployments/testnet.json', { eager: true, import: 'default' }),
)[0];
const MAX_ROUNDS_SHOWN = 20;
const STATUS_TEXT = {
  AwaitingRandomness: 'Waiting for the random number',
  AwaitingReveal: 'Sites drawn. The agency has not revealed them yet',
  Overdue: 'Overdue. The agency missed its deadline to reveal',
  Revealed: 'Revealed on time',
  RevealedLate: 'Revealed after the deadline',
};

let latestLoad = 0;
const app = document.querySelector('#app');
const form = document.querySelector('#lookup');
const query = new URLSearchParams(location.search);
form.agency.value = query.get('agency') ?? saved?.exampleAgency ?? '';
form.contract.value = query.get('contract') ?? saved?.contractId ?? '';

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const next = new URLSearchParams({ agency: form.agency.value, contract: form.contract.value });
  history.replaceState(null, '', `?${next}`);
  load();
});
/** Builds an element. Text is never read as HTML, because names come from the ledger. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (name === 'class') node.className = value;
    else if (name.startsWith('aria-')) node.setAttribute(name, value);
    else node[name] = value;
  }
  node.append(...children);
  return node;
}

async function load() {
  const current = ++latestLoad;
  app.replaceChildren(el('p', {}, 'Reading the ledger…'));
  try {
    const client = new BlindKnockClient({ contractId: form.contract.value.trim() });
    const id = hexToBytes(form.agency.value.trim());
    const agency = await client.getAgency(id);
    const count = agency.round_count;
    const oldest = Math.max(1, count - MAX_ROUNDS_SHOWN + 1);
    const numbers = Array.from({ length: count - oldest + 1 }, (_, i) => count - i);
    const rounds = await Promise.all(numbers.map((number) => client.getRound(id, number)));
    if (current === latestLoad) showAgency(agency, rounds);
  } catch (error) {
    if (current !== latestLoad) return;
    const missing = error.reason === 'AgencyNotFound';
    const text = missing
      ? 'This contract has no agency with that ID.'
      : `Could not read the ledger. ${error.message}`;
    app.replaceChildren(el('p', { class: 'status bad' }, text));
  }
}

function showAgency(agency, rounds) {
  const detail = el('section', { class: 'card' });
  const buttons = rounds.map((round) =>
    el('button', { type: 'button', onclick: () => select(round) }, `Round ${round.number}`),
  );
  const select = (round) => {
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', rounds[i] === round));
    showRound(detail, round);
  };
  const unrevealed = rounds.filter(({ status }) => status === 'Overdue').length;
  const started = agency.round_count === 1 ? '1 round' : `${agency.round_count} rounds`;
  const summary = `${started} started, ${unrevealed} overdue`;
  app.replaceChildren(
    el('h2', {}, agency.name),
    el('p', { class: 'status' }, `${summary}. The name is the agency's own claim.`),
    el('div', { class: 'rounds' }, ...buttons),
  );
  if (!rounds.length) return;
  app.append(detail);
  select(rounds[0]);
}

async function showRound(detail, round) {
  const { plan } = round;
  const bad = ['Overdue', 'RevealedLate'].includes(round.status);
  const time = (seconds) => new Date(Number(seconds) * 1000).toLocaleString();
  const body = el('div', {}, el('p', {}, 'Loading the site list…'));
  detail.replaceChildren(
    el('h2', {}, `Round ${round.number}: ${plan.pick_count} of ${plan.site_count} sites`),
    el('p', { class: bad ? 'status bad' : 'status' }, `${STATUS_TEXT[round.status]}.`),
    body,
    el('h3', {}, 'On the ledger'),
    facts({
      Committed: time(round.committed_at),
      'Random number due': `${time(drandRoundTime(plan.drand_round))} (drand round ${plan.drand_round})`,
      'Reveal deadline': time(plan.reveal_deadline),
      'Site list fingerprint': bytesToHex(plan.list_hash),
      'Secret fingerprint': bytesToHex(plan.secret_hash),
      'Random number': round.randomness ? bytesToHex(round.randomness) : 'Not submitted yet',
      Secret: round.secret ? bytesToHex(round.secret) : 'Still hidden',
    }),
  );

  const [list, drandSignature] = await Promise.all([
    fetchList(plan.list_uri).catch(() => undefined),
    round.secret ? fetchDrand(plan.drand_round).catch(() => undefined) : undefined,
  ]);
  const names = Array.from(
    { length: Math.min(plan.site_count, 500) },
    (_, index) => list?.sites[index]?.name ?? `Site ${index + 1}`,
  );
  if (round.secret) showDraw(body, { round, list, drandSignature, names });
  else body.replaceChildren(doors(names, []));
}

function showDraw(body, { round, list, drandSignature, names }) {
  let claimed = [...round.picks];
  const render = () => {
    const checks = verifyRound({
      round,
      listBytes: list?.bytes,
      siteCount: list?.sites.length,
      drandSignature,
      picks: claimed,
    });
    const changed = claimed.some((site, index) => site !== round.picks[index]);
    body.replaceChildren(
      doors(names, claimed, swap),
      el(
        'div',
        { class: 'row' },
        el('span', {}, changed ? 'You changed the list.' : 'Try to rig it: click any other door.'),
        ...(changed ? [el('button', { type: 'button', class: 'plain', onclick: reset }, 'Undo')] : []),
      ),
      el('h3', {}, 'Checked in your browser'),
      el('ul', { class: 'checks' }, ...checks.map(checkRow)),
    );
  };
  const swap = (site) => {
    if (claimed.includes(site)) return;
    claimed = [site, ...round.picks.slice(1)];
    render();
  };
  const reset = () => {
    claimed = [...round.picks];
    render();
  };
  render();
}

function doors(names, picked, onPick) {
  return el(
    'div',
    { class: 'doors' },
    ...names.map((name, index) =>
      el(
        'button',
        {
          type: 'button',
          class: 'door',
          disabled: !onPick,
          'aria-pressed': picked.includes(index),
          onclick: () => onPick?.(index),
        },
        name,
      ),
    ),
  );
}

function checkRow({ label, ok }) {
  const [text, tone] =
    ok === null ? ["Can't check", 'unknown'] : ok ? ['Passed', 'good'] : ['Failed', 'bad'];
  return el('li', {}, el('strong', { class: tone }, text), el('span', {}, label));
}

function facts(entries) {
  const rows = Object.entries(entries).flatMap(([name, value]) => [
    el('dt', {}, name),
    el('dd', {}, value),
  ]);
  return el('dl', {}, ...rows);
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
