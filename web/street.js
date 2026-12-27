import { el } from './dom.js';

/**
 * Draws one door for each site and returns a function that updates them.
 *
 * The doors stay in place between updates, so that keyboard focus isn't lost.
 */
export function drawStreet(street, names, onToggle) {
  const doors = names.map((name, index) => {
    const tag = el('span', { class: 'tag' });
    const button = el(
      'button',
      { type: 'button', class: 'door', disabled: !onToggle, onclick: () => onToggle?.(index) },
      el(
        'span',
        { class: 'wall', 'aria-hidden': 'true' },
        el('span', { class: 'frame' }, el('span', { class: 'leaf' })),
      ),
      el('span', { class: 'name' }, name),
      tag,
    );
    return { button, tag };
  });
  street.replaceChildren(...doors.map(({ button }) => button));

  return ({ claimed, drawn }) => {
    doors.forEach(({ button, tag }, index) => {
      const open = claimed.includes(index);
      const wrong = open !== drawn.includes(index);
      button.setAttribute('aria-pressed', open);
      button.classList.toggle('wrong', wrong);
      tag.textContent = wrong ? (open ? 'Not drawn' : 'Left out') : open ? 'Drawn' : '';
    });
  };
}
