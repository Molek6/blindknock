// "Can you rig it?": every known cheat, tried against the live contracts.

import { ATTACKS } from '../src/attacks.js';
import { el } from './dom.js';

/** Builds the section. `context` is what `ATTACKS` need to run. */
export function rigSection(context) {
  const cards = ATTACKS.map((attack) => attackCard(attack, context));
  const all = el('button', { type: 'button', class: 'all', onclick: runAll }, 'Try them all');
  async function runAll() {
    all.disabled = true;
    for (const { run } of cards) await run();
    all.disabled = false;
  }
  return [
    el('h2', {}, 'Can you rig it?'),
    el(
      'p',
      {},
      'Pick a way to cheat. Each button asks the live contract on Stellar testnet and shows its real ' +
        'answer. Nothing is sent or paid for, so you need no wallet.',
    ),
    all,
    el('ul', { class: 'attacks' }, ...cards.map(({ card }) => card)),
  ];
}

function attackCard({ title, plan, lesson, expected, run: attempt }, context) {
  const result = el('div', { class: 'answer', role: 'status' });
  const button = el('button', { type: 'button', 'aria-label': `Try it: ${title}`, onclick: run }, 'Try it');
  const card = el('li', {}, el('h3', {}, title), el('p', {}, plan), button, result);

  async function run() {
    button.disabled = true;
    result.className = 'answer';
    result.replaceChildren('Asking the contract…');
    try {
      const answer = await attempt(context);
      const caught = answer === expected;
      result.className = `answer ${caught ? 'caught' : 'bad'}`;
      result.replaceChildren(
        el('strong', {}, caught ? 'Caught' : 'Not the expected answer'),
        ' ',
        el('code', {}, answer),
        el('p', {}, caught ? lesson : `The contract should have answered ${expected}.`),
      );
    } catch (error) {
      result.className = 'answer bad';
      result.replaceChildren(el('strong', {}, 'Could not ask'), el('p', {}, error.message));
    }
    button.disabled = false;
    button.textContent = 'Try again';
  }
  return { card, run };
}
