// What the editor can offer to install it as an app (src/web/pwa.js), with a
// window and a navigator small enough to read.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  // An iPad asks for pages as a Mac.
  ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  zalo: 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.0.0 Mobile Safari/537.36 Zalo android/12100753',
};

// The page's world: events, media queries and the navigator.
const win = new EventTarget();
const media = { standalone: false };
win.matchMedia = (q) => ({ matches: media.standalone && /display-mode: standalone/.test(q), addEventListener() {} });
const nav = { userAgent: UA.windows, maxTouchPoints: 0, platform: 'Win32', standalone: undefined };
Object.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true });
Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true, writable: true });

const pwa = await import('../../src/web/pwa.js');

/** The event Chrome hands to a page it could install. */
function installEvent(outcome = 'accepted') {
  const e = new Event('beforeinstallprompt', { cancelable: true });
  e.prompts = 0;
  e.prompt = async () => {
    e.prompts++;
  };
  e.userChoice = Promise.resolve({ outcome });
  return e;
}

test('the three kinds of device are told apart for the instructions', () => {
  assert.equal(pwa.devicePlatform(UA.iphone, 5, 'iPhone'), 'ios');
  assert.equal(pwa.devicePlatform(UA.ipad, 5, 'MacIntel'), 'ios', 'an iPad that says it is a Mac has a touch screen');
  assert.equal(pwa.devicePlatform(UA.ipad, 0, 'MacIntel'), 'desktop', 'a Mac has none');
  assert.equal(pwa.devicePlatform(UA.android, 5, 'Linux armv81'), 'android');
  assert.equal(pwa.devicePlatform(UA.windows, 0, 'Win32'), 'desktop');
  assert.equal(pwa.devicePlatform('', 0, ''), 'desktop');
});

test('the installed app and the browser inside another app are recognised', () => {
  assert.equal(pwa.installState(), 'manual');
  media.standalone = true;
  assert.equal(pwa.runsInstalled(), true);
  assert.equal(pwa.installState(), 'installed', 'the window of the installed app');
  media.standalone = false;
  // The site added to the home screen of an iPhone.
  nav.standalone = true;
  assert.equal(pwa.installState(), 'installed');
  nav.standalone = undefined;
  nav.userAgent = UA.zalo;
  assert.equal(pwa.installState(), 'none', 'the browser built into Zalo cannot install anything');
  nav.userAgent = UA.windows;
  assert.equal(pwa.installState(), 'manual');
});

test('from "use the menu of the browser" to the dialog of the browser to installed', async () => {
  pwa.initInstall();
  const seen = [];
  const stop = pwa.onInstallChange((why) => seen.push(why || pwa.installState()));
  assert.equal(pwa.installState(), 'manual', 'nothing offered by the browser yet');
  assert.equal(await pwa.promptInstall(), 'unavailable');

  // Chrome offers to install: the page keeps the offer for its own button.
  const refused = installEvent('dismissed');
  win.dispatchEvent(refused);
  assert.equal(refused.defaultPrevented, true, 'the banner of the browser is replaced by the button of the page');
  assert.equal(pwa.installState(), 'prompt');
  assert.equal(await pwa.promptInstall(), 'dismissed');
  assert.equal(refused.prompts, 1);
  assert.equal(pwa.installState(), 'manual', 'an offer opens its dialog once');
  assert.equal(await pwa.promptInstall(), 'unavailable');
  assert.equal(refused.prompts, 1);

  const accepted = installEvent('accepted');
  win.dispatchEvent(accepted);
  assert.equal(await pwa.promptInstall(), 'accepted');
  win.dispatchEvent(new Event('appinstalled'));
  assert.equal(pwa.installState(), 'installed');
  assert.deepEqual(seen, ['prompt', 'manual', 'prompt', 'manual', 'installed']);
  stop();
  win.dispatchEvent(installEvent());
  assert.equal(seen.length, 5, 'a listener that was stopped is not called');
});

test('a dialog of the browser that fails leaves the page with the instructions', async () => {
  // (the state is "installed" from the test above; the offer itself is what is tried here)
  const broken = installEvent();
  broken.prompt = async () => {
    throw new Error('not allowed without a click');
  };
  win.dispatchEvent(broken);
  assert.equal(await pwa.promptInstall(), 'unavailable');
});
