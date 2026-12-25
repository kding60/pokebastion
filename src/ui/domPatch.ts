/**
 * Updates `host` in place so it matches `html`.
 *
 * The HUD re-renders up to ten times a second in combat. Replacing `innerHTML`
 * would drop focus, scroll position and any click whose press and release
 * straddle a render, so nodes are reused by position instead.
 */
export function patchHtml(host: HTMLElement, html: string): void {
  const tpl = document.createElement('template');
  tpl.innerHTML = html.trim();
  patchChildren(host, tpl.content);
}

function patchChildren(from: Node, to: Node): void {
  const oldNodes = Array.from(from.childNodes);
  const newNodes = Array.from(to.childNodes);
  newNodes.forEach((next, i) => {
    const prev = oldNodes[i];
    if (!prev) {
      from.appendChild(next);
    } else if (!isSameKind(prev, next)) {
      from.replaceChild(next, prev);
    } else if (prev instanceof Element && next instanceof Element) {
      patchAttributes(prev, next);
      patchChildren(prev, next);
    } else if (prev.nodeValue !== next.nodeValue) {
      prev.nodeValue = next.nodeValue;
    }
  });
  for (const extra of oldNodes.slice(newNodes.length)) {
    from.removeChild(extra);
  }
}

function isSameKind(a: Node, b: Node): boolean {
  if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) return false;
  if (a instanceof HTMLElement && b instanceof HTMLElement) {
    // A keyed node has its own identity (for example one tab of a panel).
    return a.dataset.key === b.dataset.key;
  }
  return true;
}

function patchAttributes(prev: Element, next: Element): void {
  for (const { name } of Array.from(prev.attributes)) {
    // The player owns whether a <details> is open.
    if (name === 'open' && prev instanceof HTMLDetailsElement) continue;
    if (!next.hasAttribute(name)) prev.removeAttribute(name);
  }
  for (const { name, value } of Array.from(next.attributes)) {
    if (prev.getAttribute(name) !== value) prev.setAttribute(name, value);
  }
  if (prev instanceof HTMLInputElement && next instanceof HTMLInputElement) {
    prev.checked = next.checked;
  }
  if (prev instanceof HTMLOptionElement && next instanceof HTMLOptionElement) {
    prev.selected = next.defaultSelected;
  }
}
