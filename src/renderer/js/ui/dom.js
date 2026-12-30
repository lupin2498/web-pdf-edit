// Small DOM helpers.

export function h(tag, props = null, ...children) {
  const el = tag === 'svg' || tag === 'path' || tag === 'g' ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class' || k === 'className') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else if (k === 'disabled') el.disabled = !!v;
      else if (k === 'selected') el.selected = !!v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(el, children);
  // Icon-only controls get their tooltip as accessible name (screen readers,
  // voice control and tests find them by it).
  if (props && props['data-tip'] && !props['aria-label'] && !props.title && !el.textContent.trim()) el.setAttribute('aria-label', String(props['data-tip']));
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

/**
 * A selector that finds a control again after the part of the page it is in
 * was drawn anew (the ribbon and the tabs are rebuilt after every command).
 */
export function focusKey(el) {
  if (!el || !el.getAttribute || el === document.body) return null;
  for (const attr of ['data-cmd', 'data-rtab', 'data-panel', 'data-action', 'data-tab']) {
    const v = el.getAttribute(attr);
    if (v) return `${el.tagName.toLowerCase()}[${attr}="${CSS.escape(v)}"]`;
  }
  return el.id ? `#${CSS.escape(el.id)}` : null;
}

/**
 * Puts the keyboard focus back on `el`, or on the control `key` finds when
 * `el` is gone. With `still`, nothing is scrolled for it: a strip of buttons
 * that was drawn anew must not move under the finger that just tapped one
 * of them (focus() alone scrolls a half visible button into view).
 */
export function refocus(el, key, root = document, { still = false } = {}) {
  const options = still ? { preventScroll: true } : undefined;
  if (el && el.isConnected && !el.disabled) return el.focus(options);
  const again = key ? [...root.querySelectorAll(key)].find((e) => e.getClientRects().length && !e.disabled) : null;
  if (again) again.focus(options);
}

export function svgEl(tag, attrs = {}) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) el.setAttribute(k, String(v));
  return el;
}

export function on(el, type, fn, opts) {
  el.addEventListener(type, fn, opts);
  return () => el.removeEventListener(type, fn, opts);
}

/** The place in a text that is under a point of the window: { node, offset } or null. */
export function caretAt(x, y) {
  if (document.caretPositionFromPoint) {
    const p = document.caretPositionFromPoint(x, y);
    return p && p.offsetNode ? { node: p.offsetNode, offset: p.offset } : null;
  }
  // (Chrome before 128, Safari before 18.4)
  const r = document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : null;
  return r ? { node: r.startContainer, offset: r.startOffset } : null;
}

/**
 * A key pressed while an input method (the Vietnamese Telex of macOS, the
 * keyboards of Chinese, Japanese, Korean...) is composing a word: Enter
 * then accepts the word and Escape drops it, they are not commands.
 */
export function composing(e) {
  return !!e && (e.isComposing || e.keyCode === 229);
}

// keydown handler for text fields inside the document view: plain keys stay
// in the field, Ctrl/Cmd shortcuts (save, open, print...) reach the app.
export function keepPlainKeys(e) {
  if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
}

export function debounce(fn, ms) {
  let t = null;
  const wrapped = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
  wrapped.cancel = () => clearTimeout(t);
  return wrapped;
}

export function throttleRaf(fn) {
  let scheduled = false;
  let lastArgs = null;
  return (...args) => {
    lastArgs = args;
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      fn(...lastArgs);
    });
  };
}

export function formatBytes(n) {
  if (!Number.isFinite(n)) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export function basename(p) {
  return String(p || '').split(/[\\/]/).pop();
}

export function dirname(p) {
  const s = String(p || '');
  const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  return i >= 0 ? s.slice(0, i) : '';
}

export function joinPath(dir, name) {
  if (!dir) return name;
  const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
  return dir.replace(/[\\/]+$/, '') + sep + name;
}

export function stripExt(name) {
  return String(name || '').replace(/\.[^.\\/]+$/, '');
}

export function uid(prefix = 'o') {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function clamp(v, a, b) {
  return Math.min(b, Math.max(a, v));
}

export function rgbToHex(c) {
  if (!c) return null;
  return '#' + c.slice(0, 3).map((v) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
}

export function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function cssColor(c, alpha = 1) {
  if (!c) return 'transparent';
  const [r, g, b] = c.map((v) => Math.round(clamp(v, 0, 1) * 255));
  return alpha < 1 ? `rgba(${r},${g},${b},${alpha})` : `rgb(${r},${g},${b})`;
}

export function isMac() {
  return navigator.platform.toUpperCase().includes('MAC');
}

export function nextFrame() {
  return new Promise((r) => requestAnimationFrame(() => r()));
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
