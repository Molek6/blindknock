// Works out how fairly an agency's rounds have covered its sites.
//
// Every number comes from the ledger and the site lists fingerprinted on it. An
// honest draw can still leave a site waiting for years, and an agency can hide
// rounds it dislikes, so each round being fair doesn't make the program fair.

import { MAX_PICKS, drandRoundTime } from './protocol.js';

/** How unlikely a pattern must be, across all of an agency's sites, to be flagged. */
export const UNUSUAL_BELOW = 0.05;

export const isRevealed = ({ status }) => status === 'Revealed' || status === 'RevealedLate';

/** Counts an agency's rounds by status. */
export function countRounds(rounds) {
  const count = (status) => rounds.filter((round) => round.status === status).length;
  return {
    started: rounds.length,
    onTime: count('Revealed'),
    late: count('RevealedLate'),
    overdue: count('Overdue'),
    waiting: count('AwaitingRandomness') + count('AwaitingReveal'),
  };
}

/**
 * Follows each site through an agency's rounds.
 *
 * `rounds` are in number order. `namesFor(round)` returns the round's checked site
 * names, or undefined if its list can't be had. Those rounds are left out and
 * returned in `unreadable`. Sites are matched between lists by name.
 */
export function siteCoverage(rounds, namesFor) {
  const sites = new Map();
  const unreadable = [];
  let latestNames = [];

  for (const round of rounds) {
    const names = namesFor(round);
    if (!names) {
      unreadable.push(round.number);
      continue;
    }
    latestNames = names;
    const chance = round.plan.pick_count / round.plan.site_count;
    const drawn = new Set(round.picks);
    names.forEach((name, index) => {
      if (!sites.has(name)) sites.set(name, { name, cells: new Map(), chances: [], drawn: 0, waited: 0 });
      const site = sites.get(name);
      if (!isRevealed(round)) {
        site.cells.set(round.number, round.status === 'Overdue' ? 'hidden' : 'waiting');
        return;
      }
      site.chances.push(chance);
      site.cells.set(round.number, drawn.has(index) ? 'drawn' : 'passed');
      if (drawn.has(index)) {
        site.drawn += 1;
        site.waited = 0;
        site.last = { number: round.number, time: drawTime(round) };
      } else {
        site.waited += 1;
      }
    });
  }

  const current = new Set(latestNames);
  const list = [...sites.values()].map(({ chances, ...site }) => {
    const expected = chances.reduce((sum, chance) => sum + chance, 0);
    // Doubled because both too many and too few count, then multiplied by the
    // number of sites, because one of many sites is bound to look odd.
    const luck = Math.min(1, 2 * tail(chances, site.drawn) * sites.size);
    return {
      ...site,
      seen: chances.length,
      expected,
      luck,
      unusual: luck < UNUSUAL_BELOW ? (site.drawn < expected ? 'few' : 'many') : null,
      dropped: !current.has(site.name),
    };
  });
  return { sites: list, unreadable };
}

/**
 * The chance of a result at least as far from average as `count`, on the same side,
 * when round i has chance `chances[i]` of drawing the site.
 */
export function tail(chances, count) {
  let odds = [1]; // odds[n] is the chance of exactly n draws so far.
  for (const chance of chances) {
    const next = new Array(odds.length + 1).fill(0);
    odds.forEach((value, n) => {
      next[n] += value * (1 - chance);
      next[n + 1] += value * chance;
    });
    odds = next;
  }
  const expected = chances.reduce((sum, chance) => sum + chance, 0);
  const side = count < expected ? odds.slice(0, count + 1) : odds.slice(count);
  return Math.min(1, side.reduce((sum, value) => sum + value, 0));
}

/** The chance that a site is drawn at least once in `rounds` rounds. */
export function chanceWithin(rounds, siteCount, pickCount) {
  return 1 - (1 - pickCount / siteCount) ** rounds;
}

/**
 * The fewest picks a round that give every site a `sureness` chance of being drawn
 * at least once in `rounds` rounds, or undefined if no single round allows that many.
 */
export function picksNeeded(rounds, siteCount, sureness = 0.95) {
  const most = Math.min(MAX_PICKS, siteCount - 1);
  for (let picks = 1; picks <= most; picks++) {
    if (chanceWithin(rounds, siteCount, picks) >= sureness) return picks;
  }
  return undefined;
}

/** The coverage report as a CSV file, for auditors who want to work with the numbers. */
export function coverageCsv(sites, waitLimit) {
  const header = [
    'Site', 'On the latest list', 'Revealed rounds it was in', 'Times drawn', 'Expected draws',
    'Last drawn in round', 'Last drawn at (UTC)', 'Rounds since', 'Waiting too long', 'Unusual pattern',
  ];
  const rows = sites.map((site) => [
    site.name,
    site.dropped ? 'no' : 'yes',
    site.seen,
    site.drawn,
    site.expected.toFixed(2),
    site.last?.number ?? 'never',
    site.last ? new Date(site.last.time * 1000).toISOString() : 'never',
    site.waited,
    isWaiting(site, waitLimit) ? 'yes' : 'no',
    site.unusual ? `drawn unusually ${site.unusual === 'few' ? 'rarely' : 'often'}` : '',
  ]);
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export const isWaiting = (site, waitLimit) => !site.dropped && site.waited >= waitLimit;

/** Quotes a cell. Names come from the agency, so none may run as a spreadsheet formula. */
function csvCell(value) {
  const text = String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

const drawTime = (round) => drandRoundTime(round.plan.drand_round);
