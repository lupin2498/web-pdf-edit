// Modal dialogs, menus, toasts and busy indicators.
import { h, clear, focusKey, refocus, composing } from './dom.js';
import { icon } from './icons.js';
import { t } from '../i18n.js';

const openStack = [];
let dialogCount = 0;

// Whether the last thing the user did was pressing a key: a menu opened
// with the keyboard takes the focus, one opened with the mouse does not.
let keyboardUsed = false;
if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (e) => !['Shift', 'Control', 'Alt', 'Meta'].includes(e.key) && (keyboardUsed = true), true);
  document.addEventListener('pointerdown', () => (keyboardUsed = false), true);
}

export function openDialog({ title, content, buttons = [], width, onClose, className = '', closable = true, initialFocus = null, footerLeft = null }) {
  let resolveFn;
  const promise = new Promise((r) => (resolveFn = r));
  // Where the focus goes back to; the control itself may be redrawn meanwhile.
  const prevFocus = document.activeElement;
  const prevKey = focusKey(prevFocus);
  const body = h('div', { class: 'modal-body' }, content);
  const footer = buttons.length || footerLeft ? h('div', { class: 'modal-footer' }, footerLeft ? h('div', { class: 'mf-left' }, footerLeft) : null) : null;
  const titleId = `dialog-title-${++dialogCount}`;
  const modal = h(
    'div',
    // Named after its title; takes the focus itself when it has no field or main button to give it to.
    { class: `modal ${className}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabindex: '-1', style: width ? { width: `min(${width}px, calc(100vw - 40px))` } : null },
    h('div', { class: 'modal-header' }, h('span', { id: titleId }, title || ''), closable ? h('button', { class: 'icon-btn', title: t('common.close'), onclick: () => close(undefined) }, icon('close')) : null),
    body,
    footer,
  );
  const backdrop = h('div', { class: 'modal-backdrop' }, modal);
  let closed = false;
  const close = (value) => {
    if (closed) return;
    closed = true;
    backdrop.remove();
    const i = openStack.indexOf(api);
    if (i >= 0) openStack.splice(i, 1);
    document.removeEventListener('keydown', onKey, true);
    if (onClose) onClose(value);
    if (prevFocus && prevFocus.focus) refocus(prevFocus, prevKey, document, { still: true });
    resolveFn(value);
  };
  const btnEls = buttons.map((b) => {
    const el = h(
      'button',
      {
        class: `btn ${b.primary ? 'primary' : ''} ${b.danger ? 'danger' : ''}`,
        disabled: b.disabled,
        onclick: async () => {
          if (b.onClick) {
            const r = await b.onClick(api);
            if (r === false) return;
            if (r !== undefined) return close(r);
          }
          close(b.value);
        },
      },
      b.label,
    );
    if (b.id) el.dataset.id = b.id;
    return el;
  });
  if (footer) btnEls.forEach((b) => footer.appendChild(b));
  const onKey = (e) => {
    if (openStack[openStack.length - 1] !== api) return;
    if (composing(e)) return;
    // Tab and Shift+Tab stay inside the dialog (not on the editor behind it).
    if (e.key === 'Tab') {
      const items = [...modal.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((el) => !el.disabled && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
      if (!items.length) return e.preventDefault();
      const first = items[0];
      const last = items[items.length - 1];
      // (with the focus on the dialog itself, Tab goes to its first control)
      const inside = modal.contains(document.activeElement) && document.activeElement !== modal;
      if (e.shiftKey && (!inside || document.activeElement === first)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (!inside || document.activeElement === last)) {
        e.preventDefault();
        first.focus();
      }
      return;
    }
    if (e.key === 'Escape' && closable) {
      e.preventDefault();
      e.stopPropagation();
      close(undefined);
    } else if (e.key === 'Enter' && !e.shiftKey && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON') {
      const primary = buttons.findIndex((b) => b.primary);
      if (primary >= 0 && !btnEls[primary].disabled) {
        e.preventDefault();
        e.stopPropagation();
        btnEls[primary].click();
      }
    }
  };
  document.addEventListener('keydown', onKey, true);
  // A press beside a dialog without a main button closes it - but not the
  // second press of a double click on the button that opened it: the dialog
  // (the purchase dialog, for one) was gone again before it could be seen.
  const opened = performance.now();
  backdrop.addEventListener('mousedown', (e) => {
    if (e.detail > 1 || performance.now() - opened < 400) return;
    if (e.target === backdrop && closable && !buttons.some((b) => b.primary)) close(undefined);
  });
  document.body.appendChild(backdrop);
  const api = {
    el: modal,
    body,
    close,
    promise,
    buttons: btnEls,
    setButtonDisabled(i, d) {
      if (btnEls[i]) btnEls[i].disabled = d;
    },
  };
  openStack.push(api);
  // Keys go to the dialog from the first moment, not to the button behind it
  // that opened it (Enter would press that button again), and to its first
  // field when it has one: letters typed before the next frame were lost, and
  // Ctrl+A there selected the page. The rest is picked a frame later, when the
  // caller has filled the dialog in; a dialog without a field or a main button
  // keeps the focus on itself.
  const takeFocus = (target) => {
    target.focus();
    if (target.select && target.matches('input, textarea')) target.select();
  };
  const firstField = () => initialFocus || modal.querySelector('input:not([type=hidden]):not([disabled]), select, textarea');
  modal.focus();
  if (firstField()) takeFocus(firstField());
  requestAnimationFrame(() => {
    if (closed || (modal.contains(document.activeElement) && document.activeElement !== modal)) return;
    takeFocus(firstField() || btnEls.find((b) => b.classList.contains('primary')) || modal);
  });
  return api;
}

export function isDialogOpen() {
  return openStack.length > 0;
}

export function alertDialog(message, title = t('app.name')) {
  return openDialog({ title, content: h('div', { style: { whiteSpace: 'pre-wrap' } }, message), buttons: [{ label: t('common.ok'), primary: true, value: true }] }).promise;
}

export function confirmDialog(message, { title = t('app.name'), okLabel = t('common.ok'), cancelLabel = t('common.cancel'), danger = false } = {}) {
  return openDialog({
    title,
    content: h('div', { style: { whiteSpace: 'pre-wrap' } }, message),
    buttons: [
      { label: cancelLabel, value: false },
      { label: okLabel, primary: true, danger, value: true },
    ],
  }).promise.then((v) => v === true);
}

export function choiceDialog(message, choices, { title = t('app.name') } = {}) {
  return openDialog({
    title,
    content: h('div', { style: { whiteSpace: 'pre-wrap' } }, message),
    buttons: choices.map((c) => ({ label: c.label, value: c.value, primary: c.primary, danger: c.danger })),
  }).promise;
}

export function promptDialog(label, value = '', { title = t('app.name'), type = 'text', placeholder = '', okLabel = t('common.ok'), validate = null, multiline = false } = {}) {
  // (A text of several lines loses its line breaks in a field of one line.
  // The keyboard of a phone has no Shift+Enter: there Enter breaks the line.)
  const enterIsDone = multiline && !window.matchMedia('(pointer: coarse)').matches;
  const input = multiline ? h('textarea', { class: 'input', rows: 5, placeholder, style: { width: '100%' } }, value) : h('input', { class: 'input', type, value, placeholder, style: { width: '100%' } });
  const err = h('div', { class: 'error-text' });
  const dlg = openDialog({
    title,
    content: [h('div', { class: 'form-row' }, label ? h('label', null, label) : null, input, enterIsDone ? h('div', { class: 'hint' }, t('dialog.lineBreak')) : null), err],
    buttons: [
      { label: t('common.cancel'), value: null },
      {
        label: okLabel,
        primary: true,
        onClick: () => {
          if (validate) {
            const msg = validate(input.value);
            if (msg) {
              err.textContent = msg;
              return false;
            }
          }
          return input.value;
        },
      },
    ],
  });
  if (enterIsDone) {
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.shiftKey || composing(e)) return;
      e.preventDefault();
      dlg.buttons[1].click();
    });
  }
  return dlg.promise.then((v) => (v === undefined ? null : v));
}

export function passwordDialog(fileName, { retry = false } = {}) {
  const input = h('input', { class: 'input', type: 'password', style: { width: '100%' }, autocomplete: 'off' });
  return openDialog({
    title: t('password.title'),
    content: [
      h('div', null, t('password.prompt', { name: fileName })),
      retry ? h('div', { class: 'error-text' }, t('password.wrong')) : null,
      h('div', { class: 'form-row' }, input),
    ],
    buttons: [
      { label: t('common.cancel'), value: null },
      { label: t('common.open'), primary: true, onClick: () => input.value },
    ],
  }).promise.then((v) => (v === undefined ? null : v));
}

// --------------------------------------------------------------------------- busy

let busyEl = null;
let busyDepth = 0;
export function showBusy(label = t('common.working')) {
  busyDepth++;
  if (!busyEl) {
    const bar = h('div', { class: 'progress indeterminate' }, h('div'));
    const lbl = h('div', null, label);
    busyEl = h('div', { class: 'busy' }, h('div', { class: 'busy-card' }, lbl, bar));
    busyEl._label = lbl;
    busyEl._bar = bar;
    document.body.appendChild(busyEl);
    window.addEventListener('keydown', keepKeys, true);
  } else {
    busyEl._label.textContent = label;
  }
  const api = {
    set(fraction, text) {
      if (!busyEl) return;
      if (text) busyEl._label.textContent = text;
      if (fraction === null || fraction === undefined) {
        busyEl._bar.classList.add('indeterminate');
        busyEl._bar.firstChild.style.width = '';
      } else {
        busyEl._bar.classList.remove('indeterminate');
        busyEl._bar.firstChild.style.width = `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`;
      }
    },
    close() {
      busyDepth = Math.max(0, busyDepth - 1);
      if (busyDepth === 0 && busyEl) {
        busyEl.remove();
        busyEl = null;
        window.removeEventListener('keydown', keepKeys, true);
      }
    },
  };
  return api;
}

// The overlay keeps the mouse away from the document while something works on
// it, and this the keys: Ctrl+Z, Delete, or Enter on the button that was
// clicked last. What is typed into a field of the page goes on (people type on
// after Ctrl+S), and the keys of the browser itself (F5, Ctrl+R) are its own.
function keepKeys(e) {
  const command = e.ctrlKey || e.metaKey;
  const field = /^(INPUT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable;
  if (field && !command && e.key !== 'Enter' && !e.target.closest('.modal')) return;
  if (/^F\d+$/.test(e.key) || (command && /^[lnqrt]$/i.test(e.key))) return;
  e.preventDefault();
  e.stopPropagation();
}

export async function withBusy(label, fn) {
  const b = showBusy(label);
  // Let the overlay paint before heavy synchronous work.
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  try {
    return await fn(b);
  } finally {
    b.close();
  }
}

// --------------------------------------------------------------------------- toasts

let toastsEl = null;
export function toast(message, { type = 'info', timeout = 3200, action = null } = {}) {
  if (!toastsEl) {
    // Read out by screen readers as it changes.
    toastsEl = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.appendChild(toastsEl);
  }
  // The same message again replaces the previous toast instead of stacking.
  for (const old of toastsEl.querySelectorAll(`.toast.${type}`)) {
    if (old.firstChild && old.firstChild.textContent === message) old.remove();
  }
  // Only a toast with a button takes clicks; the others let clicks through to
  // the page below ("click on the page to place the picture").
  const el = h('div', { class: `toast ${type} ${action ? 'has-action' : ''}` }, h('span', null, message));
  if (action) el.appendChild(h('button', { onclick: () => { action.onClick(); el.remove(); } }, action.label));
  toastsEl.appendChild(el);
  setTimeout(() => el.remove(), timeout);
  return el;
}

// --------------------------------------------------------------------------- menus

let openMenu = null;
export function closeMenu() {
  if (openMenu) {
    openMenu.remove();
    openMenu = null;
  }
}

/**
 * items: [{label, icon, shortcut, disabled, checked, onClick, separator, title, submenu}]
 * anchor: Element (menu below it) or {x, y}
 */
export function showMenu(anchor, items, { align = 'left' } = {}) {
  closeMenu();
  const byKeyboard = keyboardUsed && anchor instanceof Element;
  const anchorKey = anchor instanceof Element ? focusKey(anchor) : null;
  const menu = h('div', { class: 'menu', role: 'menu' });
  const entries = (container) => [...container.querySelectorAll('.menu-item:not(.disabled)')];
  const focusIn = (container, index) => {
    const list = entries(container);
    if (list.length) list[((index % list.length) + list.length) % list.length].focus();
  };
  const build = (container, list) => {
    for (const it of list) {
      if (!it) continue;
      if (it.separator) {
        container.appendChild(h('div', { class: 'menu-sep' }));
        continue;
      }
      if (it.title) {
        container.appendChild(h('div', { class: 'menu-title' }, it.title));
        continue;
      }
      const el = h(
        'div',
        // Focusable for the arrow keys (see onKeys below), not a stop for Tab.
        { class: `menu-item ${it.disabled ? 'disabled' : ''}`, role: 'menuitem', tabindex: '-1', 'aria-disabled': it.disabled ? 'true' : null, 'aria-haspopup': it.submenu ? 'menu' : null },
        it.checked !== undefined ? (it.checked ? icon('check') : h('span', { style: { width: '16px' } })) : it.icon ? icon(it.icon) : null,
        h('span', { class: 'mi-label' }, it.label),
        it.shortcut ? h('span', { class: 'mi-shortcut' }, it.shortcut) : null,
        it.submenu ? icon('chevronRight') : null,
      );
      if (it.id) el.dataset.id = it.id;
      if (!it.disabled) {
        if (it.submenu) {
          el.openSub = () => showSubmenu(el, it.submenu);
          el.addEventListener('mouseenter', el.openSub);
        } else {
          el.addEventListener('mouseenter', () => closeSub());
          el.addEventListener('click', (e) => {
            e.stopPropagation();
            // Chosen with the keyboard: the focus goes back to the button of
            // the menu first, so that a dialog opened now returns it there.
            const hadFocus = menu.contains(document.activeElement) || (sub && sub.contains(document.activeElement));
            closeMenu();
            closeSub();
            if (hadFocus) refocus(anchor instanceof Element ? anchor : null, anchorKey, document, { still: true });
            it.onClick && it.onClick();
          });
        }
      }
      container.appendChild(el);
    }
  };
  let sub = null;
  let subParent = null;
  const closeSub = () => {
    if (sub) {
      sub.remove();
      sub = null;
    }
  };
  const showSubmenu = (parent, list) => {
    closeSub();
    const rect = parent.getBoundingClientRect();
    sub = h('div', { class: 'menu', role: 'menu' });
    subParent = parent;
    build(sub, list);
    document.body.appendChild(sub);
    place(sub, { x: rect.right - 2, y: rect.top - 4 });
  };
  build(menu, items);
  document.body.appendChild(menu);
  let pos;
  if (anchor instanceof Element) {
    const r = anchor.getBoundingClientRect();
    pos = { x: align === 'right' ? r.right - menu.offsetWidth : r.left, y: r.bottom + 4 };
  } else {
    pos = anchor;
  }
  place(menu, pos);
  openMenu = menu;
  const origRemove = menu.remove.bind(menu);
  menu.remove = () => {
    closeSub();
    origRemove();
    document.removeEventListener('mousedown', outside, true);
    document.removeEventListener('keydown', esc, true);
  };
  const outside = (e) => {
    if (!menu.contains(e.target) && !(sub && sub.contains(e.target))) closeMenu();
  };
  // The keys of a menu: arrows walk through it (right and left into and out
  // of a sub-menu), Enter or space choose, Escape closes it and gives the
  // focus back to its button, Tab closes it and moves on from there.
  const esc = (e) => {
    const inSub = !!sub && sub.contains(document.activeElement);
    const here = inSub ? sub : menu;
    const list = entries(here);
    const at = list.indexOf(document.activeElement);
    const backToButton = () => refocus(anchor instanceof Element ? anchor : null, anchorKey, document, { still: true });
    let handled = true;
    if (e.key === 'Escape' || (e.key === 'ArrowLeft' && sub)) {
      // (a sub-menu without anything to choose leaves the focus on its entry)
      if (inSub || (sub && e.key === 'ArrowLeft')) {
        closeSub();
        if (subParent && subParent.isConnected) subParent.focus();
      } else {
        const hadFocus = menu.contains(document.activeElement);
        closeMenu();
        if (hadFocus) backToButton();
      }
    } else if (e.key === 'Tab') {
      // Not handled: the browser moves the focus on from the button.
      const hadFocus = menu.contains(document.activeElement) || inSub;
      closeMenu();
      if (hadFocus) backToButton();
      return;
    } else if (e.key === 'ArrowDown') focusIn(here, at + 1);
    else if (e.key === 'ArrowUp') focusIn(here, at < 0 ? -1 : at - 1);
    else if (e.key === 'Home') focusIn(here, 0);
    else if (e.key === 'End') focusIn(here, -1);
    else if (at >= 0 && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight')) {
      const item = list[at];
      if (item.openSub) {
        item.openSub();
        focusIn(sub, 0);
      } else if (e.key !== 'ArrowRight') item.click();
    } else handled = false;
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  // Added at once: the click or key press that opened the menu is past the
  // capturing listeners of the document by now, so neither sees it. (Added
  // later, they missed keys that followed quickly, and stayed behind for
  // good when the menu was closed before they were added.)
  document.addEventListener('mousedown', outside, true);
  document.addEventListener('keydown', esc, true);
  if (byKeyboard) focusIn(menu, 0);
  return menu;
}

function place(el, { x, y }) {
  const w = el.offsetWidth;
  const hgt = el.offsetHeight;
  const maxX = window.innerWidth - w - 6;
  const maxY = window.innerHeight - hgt - 6;
  el.style.left = `${Math.max(6, Math.min(x, maxX))}px`;
  el.style.top = `${Math.max(6, Math.min(y, maxY))}px`;
}

// --------------------------------------------------------------------------- tooltips

let tipEl = null;
let tipTimer = null;
export function installTooltips(root = document) {
  root.addEventListener('mouseover', (e) => {
    const target = e.target.closest && e.target.closest('[data-tip]');
    clearTimeout(tipTimer);
    if (tipEl) {
      tipEl.remove();
      tipEl = null;
    }
    if (!target) return;
    tipTimer = setTimeout(() => {
      if (!document.body.contains(target)) return;
      tipEl = h('div', { class: 'tooltip' }, target.dataset.tip);
      document.body.appendChild(tipEl);
      const r = target.getBoundingClientRect();
      let x = r.left + r.width / 2 - tipEl.offsetWidth / 2;
      x = Math.max(4, Math.min(x, window.innerWidth - tipEl.offsetWidth - 4));
      let y = r.bottom + 6;
      if (y + tipEl.offsetHeight > window.innerHeight) y = r.top - tipEl.offsetHeight - 6;
      tipEl.style.left = `${x}px`;
      tipEl.style.top = `${y}px`;
    }, 450);
  });
  root.addEventListener('mousedown', () => {
    clearTimeout(tipTimer);
    if (tipEl) {
      tipEl.remove();
      tipEl = null;
    }
  });
}

export { clear };
