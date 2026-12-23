// Editor entry point (browser).
import { installWebApi } from '../../web/api.js';
import { App } from './app.js';
import { loadSettings, saveSettings, settings } from './settings.js';
import { setLanguage, overrideString } from './i18n.js';
import { readConfig } from '../../web/config.js';
import { initInstall, registerServiceWorker } from '../../web/pwa.js';
import { installTooltips } from './ui/dialogs.js';
import { loadSystemFonts } from './pdf/fonts.js';

async function main() {
  // The browser may offer to install the app before the editor is ready.
  initInstall();
  installWebApi({ version: __APP_VERSION__ });
  await loadSettings();
  // Language: ?lang= (set by the landing pages), then the saved choice, then
  // the browser's language.
  const asked = new URLSearchParams(location.search).get('lang');
  let lang = /^(vi|en)$/.test(asked || '') ? asked : settings.language;
  if (!lang) lang = /^vi/i.test(navigator.language || 'vi') ? 'vi' : 'en';
  if (asked && lang !== settings.language) saveSettings({ language: lang });
  setLanguage(lang);
  // The brand shown in the editor follows the SITE_NAME setting.
  const { siteName } = readConfig();
  if (siteName) overrideString('app.name', siteName);
  // Theme: the saved choice, else the system preference.
  const dark = settings.theme ? settings.theme === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.body.classList.toggle('hide-form-highlight', settings.showFormHighlight === false);
  installTooltips();
  const app = new App(document.getElementById('app'));
  // The browser tests drive the editor through this handle. It would also
  // let anyone call the export functions directly, so it only exists when
  // the server started by the test suite asks for it.
  if (readConfig().testHooks === true) window.__app = app;
  await app.init();
  // The editor is up: keep a copy of it for starting without a connection.
  registerServiceWorker();
  // Enumerate installed fonts in the background.
  setTimeout(() => loadSystemFonts(), 1500);
}

main().catch((e) => {
  console.error(e);
  document.body.textContent = `Startup error: ${e && e.message ? e.message : e}`;
});
