import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chanceWithin, countRounds, coverageCsv, picksNeeded, siteCoverage, tail } from '../src/coverage.js';

const NAMES = ['Anchor', 'Birch', 'Cedar', 'Dale'];
const round = (number, picks, status = 'Revealed') => ({
  number,
  status,
  picks,
  plan: { pick_count: 1, site_count: 4, drand_round: BigInt(1000 + number) },
});
const siteNamed = (coverage, name) => coverage.sites.find((site) => site.name === name);

test('follows each site through the rounds', () => {
  const rounds = [round(1, [0]), round(2, [1]), round(3, [], 'Overdue'), round(4, [1], 'RevealedLate')];
  const coverage = siteCoverage(rounds, () => NAMES);
  const anchor = siteNamed(coverage, 'Anchor');
  assert.equal(anchor.drawn, 1);
  assert.equal(anchor.last.number, 1);
  assert.equal(anchor.waited, 2);
  assert.equal(anchor.expected, 0.75);
  assert.deepEqual([...anchor.cells.values()], ['drawn', 'passed', 'hidden', 'passed']);
  assert.equal(siteNamed(coverage, 'Cedar').last, undefined);
  assert.deepEqual(countRounds(rounds), { started: 4, onTime: 2, late: 1, overdue: 1, waiting: 0 });
});

test('matches sites by name when the list changes, and notices dropped ones', () => {
  const lists = { 1: NAMES, 2: ['Birch', 'Cedar', 'Dale', 'Elm'] };
  const coverage = siteCoverage([round(1, [1]), round(2, [0])], ({ number }) => lists[number]);
  assert.equal(siteNamed(coverage, 'Birch').drawn, 2);
  assert.equal(siteNamed(coverage, 'Anchor').dropped, true);
  assert.equal(siteNamed(coverage, 'Elm').seen, 1);
});

test('leaves out rounds whose list cannot be checked', () => {
  const coverage = siteCoverage([round(1, [0]), round(2, [0])], ({ number }) =>
    number === 1 ? NAMES : undefined,
  );
  assert.deepEqual(coverage.unreadable, [2]);
  assert.equal(siteNamed(coverage, 'Anchor').drawn, 1);
});

test('works out exact chances', () => {
  assert.equal(tail([0.5, 0.5, 0.5], 0), 0.125);
  assert.equal(tail([0.5, 0.5, 0.5], 3), 0.125);
  assert.ok(Math.abs(tail([0.1, 0.4], 0) - 0.54) < 1e-12);
  assert.equal(tail([], 0), 1);
});

test('flags a site that is missing far too often, but not ordinary luck', () => {
  const rotate = (skipped) =>
    Array.from({ length: 30 }, (_, i) => round(i + 1, [skipped ? i % 3 : i % 4]));
  const fair = siteCoverage(rotate(false), () => NAMES);
  assert.ok(fair.sites.every(({ unusual }) => unusual === null));
  const skewed = siteCoverage(rotate(true), () => NAMES);
  assert.equal(siteNamed(skewed, 'Dale').unusual, 'few');
  assert.equal(siteNamed(skewed, 'Anchor').unusual, null);
});

/** A flag must stay rare for honest agencies, however many sites they have. */
test('honest draws are rarely flagged', () => {
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const names = Array.from({ length: 12 }, (_, i) => `Site ${i}`);
  let flagged = 0;
  for (let trial = 0; trial < 400; trial++) {
    const rounds = Array.from({ length: 18 }, (_, i) => {
      const pool = names.map((_, index) => index);
      const picks = Array.from({ length: 4 }, () => pool.splice(Math.floor(random() * pool.length), 1)[0]);
      return { ...round(i + 1, picks), plan: { pick_count: 4, site_count: 12, drand_round: 1n } };
    });
    if (siteCoverage(rounds, () => names).sites.some(({ unusual }) => unusual)) flagged += 1;
  }
  assert.ok(flagged / 400 < 0.05, `${flagged} of 400 honest agencies were flagged`);
});

test('recommends enough picks for a waiting limit', () => {
  const picks = picksNeeded(10, 20);
  assert.equal(picks, 6);
  assert.ok(chanceWithin(10, 20, picks) >= 0.95);
  assert.ok(chanceWithin(10, 20, picks - 1) < 0.95);
  assert.equal(picksNeeded(1, 100), undefined);
  assert.equal(picksNeeded(2, 10_000), undefined);
});

test('the report is safe to open in a spreadsheet', () => {
  const { sites } = siteCoverage([round(1, [0])], () => ['=HYPERLINK("x")', 'B, "C"', 'Cedar', 'Dale']);
  const lines = coverageCsv(sites, 10).split('\r\n');
  assert.ok(lines[1].startsWith(`"'=HYPERLINK(""x"")"`));
  assert.ok(lines[2].startsWith('"B, ""C"""'));
});
