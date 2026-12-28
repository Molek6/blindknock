// An agency's whole history: its record, and how evenly it has covered its sites.

import {
  chanceWithin,
  countRounds,
  coverageCsv,
  isRevealed,
  isWaiting,
  picksNeeded,
  siteCoverage,
} from '../src/coverage.js';
import { el, formatDate } from './dom.js';

const DEFAULT_WAIT = 10;
const MAX_COLUMNS = 30;
const MAX_ROWS = 100;
const CELLS = {
  drawn: 'Drawn',
  passed: 'Not drawn',
  hidden: 'Overdue, so its sites are hidden',
  waiting: 'Not revealed yet',
};

/**
 * `rounds` are in number order. `started` is the agency's own count, which can be
 * higher if the ledger no longer holds old rounds. `receiptCount` is undefined when
 * this contract has no receipts.
 */
export function agencyProfile({ agencyId, name, started, rounds, namesFor, receiptCount, onRound }) {
  const counts = countRounds(rounds);
  const { sites, unreadable } = siteCoverage(rounds, namesFor);
  const revealed = rounds.filter(isRevealed);
  const visitsDue = revealed.reduce((sum, { picks }) => sum + picks.length, 0);
  const current = sites.filter(({ dropped }) => !dropped);
  const reached = current.filter(({ drawn }) => drawn > 0).length;
  const missing = started - rounds.length;

  const figures = [
    [counts.started, 'rounds started', 'How active it is'],
    [counts.onTime, 'revealed on time', 'How open it is'],
    [counts.late, 'revealed late', 'Marked for good'],
    [counts.overdue, 'overdue', 'Results still hidden'],
    ...(receiptCount === undefined
      ? []
      : [[`${receiptCount} of ${visitsDue}`, 'visits with a receipt', 'Signed by an inspector']]),
    ...(current.length
      ? [[`${reached} of ${current.length}`, 'sites drawn at least once', 'How far it has reached']]
      : []),
  ];

  const left = [
    ...(missing ? [`${missing} older rounds are not included.`] : []),
    ...(unreadable.length
      ? [`${unreadable.length} rounds are left out below, because their site list is missing or was changed.`]
      : []),
  ];
  return [
    el(
      'section',
      { class: 'band profile', id: 'agency' },
      el('h2', {}, `The record of ${name}`),
      el(
        'ul',
        { class: 'figures' },
        ...figures.map(([value, label, note]) =>
          el('li', {}, el('strong', {}, String(value)), el('span', {}, label), el('small', {}, note)),
        ),
      ),
      el(
        'p',
        { class: 'time' },
        ['There is no overall score. One number would hide which part to ask about.', ...left].join(' '),
      ),
    ),
    ...(revealed.length && sites.length ? [coverageSection({ agencyId, rounds, sites, counts, onRound })] : []),
  ];
}

function coverageSection({ agencyId, rounds, sites, counts, onRound }) {
  const signals = el('ul', { class: 'signals' });
  const advice = el('p', { class: 'advice' });
  const table = el('div', { class: 'grid', tabIndex: 0, role: 'region', 'aria-label': 'Sites by round' });
  const limit = el('input', { type: 'number', min: 1, max: 999, value: DEFAULT_WAIT, oninput: update });

  function update() {
    const wait = Number(limit.value);
    if (!Number.isInteger(wait) || wait < 1) return;
    const found = signalsFor(sites, counts, wait);
    signals.replaceChildren(
      ...(found.length ? found : [{ title: 'Nothing stands out', text: 'No site is waiting too long.' }]).map(
        ({ title, text }) => el('li', {}, el('strong', {}, title), el('span', {}, text)),
      ),
    );
    signals.classList.toggle('quiet', !found.length);
    advice.textContent = adviceFor(rounds.at(-1).plan, wait);
    table.replaceChildren(siteTable(rounds, sites, wait, onRound));
  }
  const download = () => {
    const file = new Blob([coverageCsv(sites, Number(limit.value) || DEFAULT_WAIT)], { type: 'text/csv' });
    const link = el('a', { href: URL.createObjectURL(file), download: `coverage-${agencyId.slice(0, 8)}.csv` });
    link.click();
    URL.revokeObjectURL(link.href);
  };
  update();

  return el(
    'section',
    { class: 'band coverage', id: 'coverage' },
    el('h2', {}, 'Is every site getting its turn?'),
    el(
      'p',
      {},
      'Each draw can be honest while the program is not fair. Luck can leave a site waiting, ' +
        'and an agency can hide the rounds it dislikes. This looks across all of them.',
    ),
    signals,
    el('p', { class: 'time' }, 'These are reasons to ask questions. They are not proof of cheating.'),
    el(
      'div',
      { class: 'standard' },
      el('label', {}, 'Flag a site after this many rounds without a draw', limit),
      advice,
      el('button', { type: 'button', onclick: download }, 'Download the report (CSV)'),
    ),
    el(
      'p',
      { class: 'legend', 'aria-hidden': 'true' },
      ...Object.entries(CELLS).map(([kind, label]) => el('span', {}, el('i', { class: kind }), label)),
    ),
    table,
  );
}

/** What is worth asking the agency about, most serious first. */
function signalsFor(sites, counts, wait) {
  const signals = [];
  for (const site of sites.filter(({ unusual }) => unusual)) {
    const often = site.unusual === 'few' ? 'rarely' : 'often';
    signals.push({
      title: `${site.name} is drawn unusually ${often}`,
      text:
        `It was ${times(site.drawn)} in ${site.seen} revealed rounds, where about ` +
        `${Math.round(site.expected)} would be normal. With honest draws, some site would look this ` +
        `odd ${oddsText(site.luck)}.`,
    });
  }
  if (counts.overdue) {
    signals.push({
      title: `${counts.overdue} of ${counts.started} rounds ${counts.overdue === 1 ? 'is' : 'are'} overdue`,
      text: 'Nobody can see which sites they drew. An agency that dislikes a result could hide it this way.',
    });
  }
  const waiting = sites.filter((site) => isWaiting(site, wait));
  if (waiting.length) {
    signals.push({
      title: `${waiting.length} ${waiting.length === 1 ? 'site has' : 'sites have'} waited ${wait} rounds or more`,
      text: `${listNames(waiting)}. Bad luck can do this, but someone should still visit.`,
    });
  }
  const dropped = sites.filter((site) => site.dropped);
  if (dropped.length) {
    signals.push({
      title: `${dropped.length} ${dropped.length === 1 ? 'site was' : 'sites were'} taken off the list`,
      text: `${listNames(dropped)}. A site that isn't on the list can't be drawn.`,
    });
  }
  return signals;
}

function adviceFor({ site_count: siteCount, pick_count: pickCount }, wait) {
  const chance = percent(chanceWithin(wait, siteCount, pickCount));
  const now =
    `The latest round draws ${pickCount} of ${siteCount} sites. At that rate, a site's chance of being ` +
    `drawn within ${wait} rounds is ${chance}.`;
  const needed = picksNeeded(wait, siteCount);
  if (!needed) return `${now} No single round is large enough to make that 95%, so split the list.`;
  if (needed <= pickCount) return `${now} That is enough to reach nearly every site in time.`;
  return `${now} Drawing ${needed} each round would make it at least 95%.`;
}

function siteTable(rounds, sites, wait, onRound) {
  const columns = rounds.slice(-MAX_COLUMNS);
  const concern = (site) => (site.unusual ? 2 : 0) + (isWaiting(site, wait) ? 1 : 0);
  const rows = [...sites].sort((a, b) => concern(b) - concern(a) || b.waited - a.waited);
  const cell = (site, { number }) => {
    const kind = site.cells.get(number);
    const text = kind ? CELLS[kind] : 'Not on the list';
    return el(
      'td',
      { title: `${site.name}, round ${number}: ${text}` },
      el('i', { class: kind ?? 'absent' }),
      el('span', { class: 'hidden-text' }, text),
    );
  };
  const table = el(
    'table',
    {},
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        el('th', { scope: 'col' }, 'Site'),
        el('th', { scope: 'col' }, 'Drawn'),
        el('th', { scope: 'col' }, 'Last drawn'),
        ...columns.map(({ number }) =>
          el(
            'th',
            { scope: 'col' },
            el('button', { type: 'button', title: `Open round ${number}`, onclick: () => onRound(number) }, String(number)),
          ),
        ),
        el('th', { scope: 'col', class: 'wide' }, 'Flags'),
      ),
    ),
    el(
      'tbody',
      {},
      ...rows.slice(0, MAX_ROWS).map((site) =>
        el(
          'tr',
          { class: concern(site) ? 'concern' : '' },
          el('th', { scope: 'row' }, site.name),
          el('td', {}, `${site.drawn} of ${site.seen}`),
          el('td', {}, site.last ? formatDate(site.last.time) : 'Never'),
          ...columns.map((round) => cell(site, round)),
          el('td', { class: 'wide flags' }, flagText(site, wait)),
        ),
      ),
    ),
  );
  const notes = [
    ...(columns.length < rounds.length ? [`Showing the latest ${columns.length} rounds.`] : []),
    ...(rows.length > MAX_ROWS ? [`Showing ${MAX_ROWS} of ${rows.length} sites. The report has them all.`] : []),
  ];
  if (notes.length) table.append(el('caption', {}, notes.join(' ')));
  return table;
}

function flagText(site, wait) {
  return [
    ...(site.unusual ? [site.unusual === 'few' ? 'Unusually rare' : 'Unusually often'] : []),
    ...(isWaiting(site, wait) ? [`Waiting ${site.waited} rounds`] : []),
    ...(site.dropped ? ['Off the list'] : []),
  ].join(', ');
}

function listNames(sites) {
  const names = sites.slice(0, 4).map(({ name }) => name);
  const rest = sites.length - names.length;
  return rest ? `${names.join(', ')} and ${rest} more` : new Intl.ListFormat('en').format(names);
}

const times = (count) => (count === 1 ? 'drawn once' : count ? `drawn ${count} times` : 'never drawn');

/** Rounds away from certainty, so that 99.6% isn't shown as 100%. */
const percent = (value) => `${Math.min(99, Math.round(value * 100))}%`;

function oddsText(luck) {
  const oneIn = Math.round(1 / luck);
  return oneIn > 10_000 ? 'less than 1 time in 10,000' : `about 1 time in ${oneIn.toLocaleString('en')}`;
}
