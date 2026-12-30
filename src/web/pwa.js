// The editor as an installed app (PWA): the service worker that lets it start
// without a connection, and what can be offered to install it.
//
// Browsers differ: Chrome, Edge and Samsung Internet hand the page an event
// with which it can open their install dialog; Safari on iPhone and iPad and
// the others only install from their own menu, so the user is told where.
import { readConfig } from './config.js';
import { inAppBrowser } from './inapp.js';

// The install dialog of the browser, kept until the user asks for it.
let deferred = null;
// Installed during this visit (the window is still the browser's).
let installedNow = false;
const listeners = new Set();

function changed(why) {
  for (const fn of listeners) {
    try {
      fn(why);
    } catch {
      /* a listener of the interface */
    }
  }
}

/**
 * Calls `fn` whenever installState() may have changed; with 'installed' when
 * the browser reports that the app was installed just now. Returns a
 * function that stops it.
 */
export function onInstallChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const DISPLAY_MODES = ['standalone', 'minimal-ui', 'fullscreen', 'window-controls-overlay'];

/** True in the window of the installed app. */
export function runsInstalled() {
  try {
    if (navigator.standalone === true) return true;
    return DISPLAY_MODES.some((mode) => window.matchMedia(`(display-mode: ${mode})`).matches);
  } catch {
    return false;
  }
}

/**
 * The kind of device, for the instructions: 'ios', 'android' or 'desktop'.
 * An iPad asks for pages as a Mac; it is told apart by its touch screen.
 */
export function devicePlatform(
  ua = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  touchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0,
  platform = typeof navigator !== 'undefined' ? navigator.platform || '' : '',
) {
  const s = String(ua || '');
  if (/\b(iPhone|iPad|iPod)\b/.test(s) || (/^Mac/.test(platform) && touchPoints > 1)) return 'ios';
  if (/Android/i.test(s)) return 'android';
  return 'desktop';
}

/**
 * What can be offered here:
 *   'installed'  this is the installed app, or it was installed a moment ago
 *   'prompt'     the browser installs it when asked (promptInstall)
 *   'manual'     the user installs it from the menu of the browser
 *   'none'       not possible: the browser built into another app
 */
export function installState() {
  if (installedNow || runsInstalled()) return 'installed';
  if (inAppBrowser() !== null) return 'none';
  return deferred ? 'prompt' : 'manual';
}

/**
 * Opens the install dialog of the browser. Resolves to 'accepted',
 * 'dismissed' or, when the browser gave no dialog to open, 'unavailable'.
 * Must be called from a click.
 */
export async function promptInstall() {
  const event = deferred;
  if (!event) return 'unavailable';
  // The event opens its dialog once.
  deferred = null;
  let outcome = 'dismissed';
  try {
    await event.prompt();
    const choice = await event.userChoice;
    if (choice && choice.outcome === 'accepted') outcome = 'accepted';
  } catch {
    outcome = 'unavailable';
  }
  changed();
  return outcome;
}

/** Starts listening to what the browser says about installing. Call once. */
export function initInstall() {
  window.addEventListener('beforeinstallprompt', (e) => {
    // The page shows its own button instead of the banner of the browser.
    e.preventDefault();
    deferred = e;
    changed();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installedNow = true;
    changed('installed');
  });
  try {
    const mq = window.matchMedia('(display-mode: standalone)');
    if (mq.addEventListener) mq.addEventListener('change', () => changed());
  } catch {
    /* no media queries: the state is read when it is needed */
  }
}

/**
 * Registers the service worker of the editor (/app/sw.js, see sw.js). With
 * OFFLINE_APP=0 nothing is registered and what an earlier visit left is
 * taken out. Never throws and never logs: private windows and some embedded
 * browsers refuse service workers, and the editor works without one.
 */
export function registerServiceWorker() {
  let container;
  try {
    container = navigator.serviceWorker;
  } catch {
    return;
  }
  if (!container || window.isSecureContext === false) return;
  const { base, offlineApp } = readConfig();
  const scope = `${base}app/`;
  if (offlineApp === false) {
    Promise.resolve()
      .then(() => container.getRegistrations())
      .then((list) => Promise.all(list.filter((r) => new URL(r.scope).pathname === scope).map((r) => r.unregister())))
      // The worker the server hands out instead (server/app.mjs) would delete
      // what was kept, but a registration that is taken out never starts it.
      // (While this page is open the old worker may keep a file again: the
      // next visit deletes that too.)
      .then(() => caches.keys())
      .then((names) => Promise.all(names.filter((name) => name.startsWith('pdfedit-')).map((name) => caches.delete(name))))
      .catch(() => {});
    return;
  }
  const go = () => {
    Promise.resolve()
      .then(() => container.register(`${scope}sw.js`, { scope }))
      .catch(() => {});
  };
  // After the page has loaded: the first visit does not share its connection with the worker.
  if (document.readyState === 'complete') go();
  else window.addEventListener('load', go, { once: true });
}
