/**
 * Rehype step, runs after rehype-katex: ties an inline formula to the punctuation that touches it.
 * A browser treats a formula as a box and may break the line right after it, so that a line starts
 * with "，" or a full stop stands alone. The formula and the marks are put into <span class="keep">
 * (global.css: no break inside). A long formula must still be able to break where KaTeX allows it,
 * between its ".base" parts, so a <wbr> goes in there: that works in text that does not wrap.
 */
const CLOSING = /^[，。、；：！？）」』】》％,.;:!?)\]%’”]+/u;
const OPENING = /[（「『【《([‘“]+$/u;

/** @param {any} node @param {string} name */
const hasClass = (node, name) => {
  const c = node?.properties?.className;
  return Array.isArray(c) ? c.includes(name) : typeof c === 'string' && c.split(/\s+/).includes(name);
};

/** The formula with a <wbr> between its parts. @param {any} node @returns {any} */
function breakable(node) {
  const isBase = (/** @type {any} */ c) => hasClass(c, 'base');
  if (hasClass(node, 'katex')) return { ...node, children: node.children.map(breakable) };
  if (!hasClass(node, 'katex-html')) return node;
  const children = node.children.flatMap((/** @type {any} */ c, /** @type {number} */ i) =>
    i > 0 && isBase(c) && isBase(node.children[i - 1]) ? [{ type: 'element', tagName: 'wbr', properties: {}, children: [] }, c] : [c],
  );
  return { ...node, children };
}

/** @param {any} node */
function walk(node) {
  if (!Array.isArray(node.children) || hasClass(node, 'katex') || hasClass(node, 'katex-display') || hasClass(node, 'keep')) return;
  const out = [];
  const list = node.children;
  for (let i = 0; i < list.length; i++) {
    const child = list[i];
    if (!hasClass(child, 'katex')) {
      walk(child);
      out.push(child);
      continue;
    }
    const before = out[out.length - 1];
    const after = list[i + 1];
    const open = before?.type === 'text' ? (OPENING.exec(before.value)?.[0] ?? '') : '';
    const close = after?.type === 'text' ? (CLOSING.exec(after.value)?.[0] ?? '') : '';
    if (!open && !close) {
      out.push(child);
      continue;
    }
    // New text nodes: the input tree is not changed in place.
    if (open) out[out.length - 1] = { ...before, value: before.value.slice(0, -open.length) };
    if (close) list[i + 1] = { ...after, value: after.value.slice(close.length) };
    out.push({
      type: 'element',
      tagName: 'span',
      properties: { className: ['keep'] },
      children: [...(open ? [{ type: 'text', value: open }] : []), breakable(child), ...(close ? [{ type: 'text', value: close }] : [])],
    });
  }
  node.children = out.filter((c) => c.type !== 'text' || c.value !== '');
}

export default function rehypeKeepPunctuation() {
  /** @param {any} tree */
  return (tree) => walk(tree);
}
