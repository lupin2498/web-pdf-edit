# web-pdf-edit

PDF editor in the browser (`src/renderer`, `src/core`), web layer with page metering and payments (`src/web`), public site (`src/site`), Node 22 + SQLite server (`server/`). See README.md (Vietnamese) for features and configuration.

## Tests
- `npm ci` first. `npm test` = unit (`tests/unit`) + API (`tests/server`), about 30 s.
- `npm run test:e2e` builds `dist/` then runs the browser tests (`tests/e2e`, Playwright on Chromium; `tests/e2e/launch.mjs` uses `/opt/pw-browsers/chromium` or `PW_CHROMIUM` when present). One file: `npm run build` then `node --test --test-concurrency=1 tests/e2e/<file>.test.mjs`.
- Some checks need `pdftotext` (poppler-utils); LibreOffice tests run only when `soffice` exists; `tests/e2e/23-webkit.test.mjs` (the main flows in WebKit, over WebDriver) runs only when WebKitGTK is installed (`apt install webkit2gtk-driver xvfb`, named `webkitgtk-webdriver` in newer Ubuntu releases; CI installs it). Never run `playwright install` for it.
- CI: `.github/workflows/ci.yml` runs on pushes to `ccr-*` branches (jobs `test` and `docker`).
- Test notebook of the QA agent: `.test-fix-bug/SO-TAY.md`. Report of the test rounds: `TEST_REPORT.md`.
- Test data that is generated: `tests/fixtures/odd-pdfs.mjs` (damaged, strange and large PDFs), `tests/fixtures/hostile.mjs` (a PDF made to attack the page), `fillBusyShop()` in `tests/server/helpers.mjs` (a database of 30,000 orders).
- A fix that makes something stricter is tried on the path the user or the operator really takes (the documented steps, the real dialog), not only on the unit it changes.

## Rules that keep the page allowance working
- A file that costs pages is handed over only after the server confirmed the charge: every export goes through `authorize()` and `await ticket.commit()` (`src/web/billing.js`) right before `window.api.file.write` / `folder.commit` / printing. Offline, such exports stop with a message.
- Pages are identified by their page entry (`entry.uid`): a copy of a page is charged again, rotating/moving/editing is not.
- `window.__app` and `window.api.test` exist only when the server was created with `createApp(config, { testHooks: true })` (the e2e harness passes it); never expose export functions globally in production code.
- `PAYMENTS_TEST_MODE` is refused with `NODE_ENV=production`.
- After anything awaited, the document may have been edited or its tab closed: compare `session.changeStamp()` before replacing the state of a session (`saveNow`), and check that the tab is still in `app.tabs` before touching it (`openBytes`). After a download the session is read back from the built file (`finishSave` → `replaceWithBytes({ stamp, beforeReplace })`): that waits until no pointer is pressed (`pointersReleased()` in `src/renderer/js/app.js`) and compares the stamp again (`tests/e2e/14-billing-guards.test.mjs`).

## Rules for the operator's path
- `.env.example` works as copied: with it alone the server starts in production. Sample values are never fatal and never used (sample bank account: bank transfer off; sample `SITE_URL`: ignored); each is reported as `CẢNH BÁO` at start-up and in red on `/admin/` (`config.warnings`).
- A setting the server cannot use throws `ConfigError` (`server/config.mjs`); `server/index.mjs` prints `LỖI: ...` naming the variable and what to change, and exits with code 78 (the systemd unit in README has `RestartPreventExitStatus=78`). What an operator reads (start-up, `/admin/`) is in Vietnamese.
- The README blocks marked `<!-- deploy:env -->`, `<!-- deploy:unit -->` and `<!-- deploy:bank -->` are the input of `tests/server/deploy.test.mjs`, which starts the real server the way README says: change README and code together.
- `/healthz` answers 503 when the database cannot be written or its disk is almost full.
- Wrong admin tokens and SePay keys are counted per IP and refused at the limit before the secret is compared (`guessLimit` in `server/app.mjs`). Without `TRUST_PROXY` behind a proxy on the same machine they are counted by the address that proxy appended (`guessAddress`), so one visitor cannot lock out SePay or the owner; that misconfiguration is reported on `/admin/` (`runtimeWarnings`). The request log never shows restore codes or payment tokens (`loggedUrl`).
- Lists of the admin API hold the newest 200 rows and say `more`; anything older is found by its code (`/api/admin/orders?code=`).

## Files never leave the computer
- With ad or analytics scripts configured (`thirdParty` in the page configuration) nothing about the open document may be where such scripts look: the tab title carries no file name, links of a PDF have `href="#"`, and every download is clicked inside a closed shadow root (`downloadBytes` in `src/web/api.js`). `tests/e2e/18-third-party.test.mjs` records every request of a session.
- A document view that is closed lets go of its document: whatever it registered outside itself (ad slot, observers, listeners on `window`, `document` or `billing`) is removed in `destroy()`, and a loading task that failed is destroyed (`openPdfjs`). `tests/e2e/22-odd-files.test.mjs` measures the memory after closing.

## Errors, keyboard, touch
- Errors shown to a user go through `errorMessage()` (`src/renderer/js/i18n.js`): the message of a library appears only as a technical detail after a sentence in the page language. Errors the editor raises with translated text are made with `localError()`.
- A key pressed while an input method composes a word (`composing(e)` in `src/renderer/js/ui/dom.js`: Telex of macOS, CJK keyboards) is not a command: Enter and Escape handlers of dialogs, the text box, notes and search check it (`tests/e2e/25-text-box.test.mjs` composes through CDP `Input.imeSetComposition`).
- Tabs of documents, menus (`showMenu`) and dialogs (`openDialog`) work with the keyboard alone, and `tests/e2e/16-accessibility.test.mjs` goes through them with keys only. A new control is a focusable element (or gets `tabindex`, a role and key handling); controls that are redrawn keep the focus through `focusKey()` / `refocus()` (`src/renderer/js/ui/dom.js`).
- On touch screens nothing to tap is smaller than 24 px either way (`tests/e2e/12-mobile.test.mjs`).
- A whiteout only covers: the first time in a document that it covers text the user is told the text stays in the file (`whiteout.textStays`); redaction is what removes content.
- Many people double click every button. The second click of a double click (`secondClick(e)` in `src/renderer/js/app.js`: `e.detail > 1`) is ignored by tool buttons and by commands that hand over a file at once (`once: true` in the ribbon configuration), by Download and by the close button of a tab; a dialog ignores a press beside it that is the second click of a double click or comes within 0.4 s of its opening. Commands that are meant to be repeated (zoom, rotate, undo) take every click. `tests/e2e/26-double-click.test.mjs` double clicks the way a browser reports it (`mouse.down({ clickCount: 2 })` for the second press).
- Every tab of the ribbon has one height: a button is as tall as one with a label on two lines, a label takes at most two lines (one under the caret of a menu, `has-menu`), so the document never moves when the tab changes (`tests/e2e/28-more-tools.test.mjs`, both languages, 700–1400 px).
- A strip that is drawn anew (ribbon, tabs of documents) keeps its sideways scroll position, and the focus is given back without scrolling (`refocus(..., { still: true })`): removing the focused button makes the browser lay out the half empty strip. The body of the purchase dialog is drawn anew at every choice; `keepFocus()` in `src/web/paywall.js` puts the focus on the twin of the control that was used or on the main control of the new step.

## Moving things on a page, fingers
- A page is drawn anew at every step of a drag (`renderPage()` in `src/renderer/js/view/overlay.js`), and the element that was pressed goes with the old drawing: a drag never listens on that element and never lets it hold the pointer. `startDrag()` gives the pointer to the layer of the page and listens on `window`; a drag is not begun after the release (`tools.js`), and a mouse that comes back with no button down ends it. `tests/e2e/27-move-resize.test.mjs` drags through the interface (a test that calls the session directly proves nothing about this).
- With a marker tool (highlight, underline, strike out, squiggly, redact text) a mouse marks by selecting text; a finger or a pen marks what it is dragged over (`startTouchMarkup()`), and text spans have `touch-action: none` while such a tool is on.
- For a pointer that is not precise (`(pointer: coarse)`): the band that catches a line or a border is 24 px, a line of text, a picture and the area an object is dragged by reach 8 px further out, and the handles of a selection sit outside it, 24 px each (`src/web/web.css`). `tests/e2e/12-mobile.test.mjs` uses real touch events (CDP `Input.dispatchTouchEvent`, 70 ms taps).
- The arrow keys move a selected object the way they point on the screen, whatever the rotation of the page (`nudgeSelection()`). On the box around a selection the context menu is the one of the object, never the one of the page.

## Typing on the page
- The ribbon and the strip of tabs are redrawn after every change of the document. A redraw that falls into a mouse press waits for the release (`holdRedraws()` in `src/renderer/js/app.js`): a button replaced between mouse down and mouse up never gets its click. Tests of mouse actions that follow typing press for 90 ms like a hand (`tests/e2e/24-first-click.test.mjs`); a test tool's instant click hides a lost click.
- The text of a text box is stored after it was measured with its font, which may still be loading. That work is registered with `session.track()`, and whatever needs the document as the user sees it awaits `session.settled()`: `buildBytes()` does (every export builds through it), and `saveNow()` does before it decides what to charge (`tests/e2e/25-text-box.test.mjs` holds the font files back).
- A text box stays open while a control of the properties panel is used and gets the focus back afterwards (`applyEditorStyle()` in `src/renderer/js/view/overlay.js`). The panel never starts a drawing inside another one (`PropertiesPanel.update()` queues it), and a field applies a value once: removing a focused field makes the browser report its value again in the middle of the removal.
- Fields inside the document view keep plain keys and let Ctrl/Cmd shortcuts reach the app (`keepPlainKeys` in `src/renderer/js/ui/dom.js`); the text box on the page lets Ctrl+S, Ctrl+P and Ctrl+O through.
- The fonts are fetched when first needed. A fetch that fails is not kept (`FontRegistry.getBytes`) and the text of a box is stored even when it cannot be measured (the user is told, `text.fontUnavailable`); every `getShaper(...).then` has a `.catch` (`tests/e2e/25-text-box.test.mjs` refuses the font files).
- Characters that none of the bundled fonts can draw are not in the built file: the shaper lists them (`uncovered`) and the user is told when the text is stored (`text.uncovered`).

## Browser support
- The build targets Chrome 100, Firefox 100 and Safari 15.4: esbuild lowers syntax only, not APIs. Use `createCanvas()` / `canvasBitmap()` from `src/renderer/js/doc/image-tools.js`, never `new OffscreenCanvas()` (Safari 16.4+ only).
- Picture files go through `prepareImageFile()` (EXIF rotation, formats pdf-lib cannot embed); its errors carry `code: 'imageUnsupported'`.
- A canvas sized to a picture or a page (not a thumbnail) comes from `drawableCanvas()`: iOS Safari silently draws nothing above 4096 x 4096 pixels, so it may return a smaller canvas (`scale`). JPEG bytes taken out of a PDF go through `jpegAsStored()` before they are decoded or handed out (PDF viewers ignore EXIF, browsers do not).
- The editor page uses `viewport-fit=cover`: keep controls inside `env(safe-area-inset-*)` (see the end of `src/web/web.css`).
- The pdf.js worker is not bundled: `scripts/build.mjs` passes it through esbuild with the same targets (as shipped it has a class static block that Safari before 16.4 cannot parse). `tests/e2e/20-browser-support.test.mjs` fails when a shipped script uses newer syntax, when the site's own code names an API newer than the targets, or when an API of a library or a CSS feature is not on its reviewed list.
