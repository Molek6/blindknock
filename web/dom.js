/** Builds an element. Text is never read as HTML, because names come from the ledger. */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (name === 'class') node.className = value;
    else if (name.startsWith('aria-') || name === 'role' || name === 'scope') node.setAttribute(name, value);
    else node[name] = value;
  }
  node.append(...children);
  return node;
}

export function externalLink(href, text) {
  return el('a', { href, target: '_blank', rel: 'noopener' }, text);
}

export const formatTime = (seconds) =>
  new Date(Number(seconds) * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'long' });

export const formatDate = (seconds) =>
  new Date(Number(seconds) * 1000).toLocaleDateString(undefined, { dateStyle: 'medium' });
