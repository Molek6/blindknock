// The sections under the street: what happened, the checks and the raw values.

import { bytesToHex } from '@noble/hashes/utils.js';
import { drandRoundTime } from '../src/protocol.js';
import { el, externalLink } from './dom.js';

const formatTime = (seconds) =>
  new Date(Number(seconds) * 1000).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'long',
  });

/** `transactions` maps commit, draw, refused and reveal to explorer links, where known. */
export function timeline(round, transactions = {}) {
  const { plan } = round;
  const drawTime = drandRoundTime(plan.drand_round);
  const steps = [
    {
      title: 'Locked in',
      time: formatTime(round.committed_at),
      text: `The agency published fingerprints of its ${plan.site_count} sites and of a hidden secret.`,
      href: transactions.commit,
    },
    {
      title: 'Random number',
      time: `${drawTime * 1000 > Date.now() ? 'Due ' : ''}${formatTime(drawTime)}`,
      text: 'The public service drand releases it. With the secret, it decides the sites.',
      href: transactions.draw,
      waiting: !round.randomness,
    },
    {
      title: 'Time to visit',
      time: `Reveal due by ${formatTime(plan.reveal_deadline)}`,
      text: 'The agency can work out its sites. Nobody else can until it reveals the secret.',
      waiting: !round.randomness,
    },
    {
      title: 'Revealed',
      time: round.revealed_at ? formatTime(round.revealed_at) : 'Not yet',
      text: 'The contract repeats the draw and refuses any list but the real one.',
      href: transactions.reveal,
      waiting: !round.secret,
    },
  ];
  return el(
    'section',
    { class: 'band story' },
    el('h2', {}, round.secret ? `How round ${round.number} went` : `Round ${round.number} so far`),
    el(
      'ol',
      {},
      ...steps.map(({ title, time, text, href, waiting }) =>
        el(
          'li',
          { class: waiting ? 'waiting' : '' },
          el('h3', {}, title),
          el('p', { class: 'time' }, time),
          el('p', {}, text),
          ...(href ? [externalLink(href, 'See the transaction')] : []),
        ),
      ),
    ),
    ...(transactions.refused
      ? [
          el(
            'p',
            { class: 'refused' },
            el('strong', {}, 'The contract refused a rigged list. '),
            'Before the real reveal, the demo swapped one site for another and sent that instead. ',
            externalLink(transactions.refused, 'See the refusal'),
          ),
        ]
      : []),
  );
}

export function evidence(round, checkList) {
  const { plan } = round;
  const values = {
    'drand round': String(plan.drand_round),
    'Site list fingerprint': bytesToHex(plan.list_hash),
    'Secret fingerprint': bytesToHex(plan.secret_hash),
    'Random number': round.randomness ? bytesToHex(round.randomness) : 'Not submitted yet',
    Secret: round.secret ? bytesToHex(round.secret) : 'Still hidden',
  };
  return el(
    'section',
    { class: 'band evidence' },
    el(
      'div',
      {},
      el('h2', {}, 'Checked in your browser'),
      el('p', {}, "This page repeats the draw itself. It doesn't take the contract's word for it."),
      checkList,
    ),
    el(
      'div',
      {},
      el('h2', {}, 'On the ledger'),
      el(
        'dl',
        {},
        ...Object.entries(values).flatMap(([name, value]) => [el('dt', {}, name), el('dd', {}, value)]),
      ),
    ),
  );
}

export function checkRow({ label, ok }) {
  const [text, tone] =
    ok === null ? ["Can't check", 'unknown'] : ok ? ['Passed', 'good'] : ['Failed', 'bad'];
  return el('li', {}, el('strong', { class: tone }, text), el('span', {}, label));
}
