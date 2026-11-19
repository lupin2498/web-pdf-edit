# web-pdf-edit

PDF editor in the browser (`src/renderer`, `src/core`), web layer with page metering and payments (`src/web`), public site (`src/site`), Node 22 + SQLite server (`server/`). See README.md (Vietnamese) for features and configuration.

## Tests
- `npm ci` first. `npm test` = unit (`tests/unit`) + API (`tests/server`), about 20 s.
- `npm run test:e2e` builds `dist/` then runs the browser tests (`tests/e2e`, Playwright on Chromium; `tests/e2e/launch.mjs` uses `/opt/pw-browsers/chromium` or `PW_CHROMIUM` when present). One file: `npm run build` then `node --test --test-concurrency=1 tests/e2e/<file>.test.mjs`.
- Some checks need `pdftotext` (poppler-utils); LibreOffice tests run only when `soffice` exists.
- CI: `.github/workflows/ci.yml` runs on pushes to `ccr-*` branches (jobs `test` and `docker`).
- Test notebook of the QA agent: `.test-fix-bug/SO-TAY.md`.

## Rules that keep the page allowance working
- A file that costs pages is handed over only after the server confirmed the charge: every export goes through `authorize()` and `await ticket.commit()` (`src/web/billing.js`) right before `window.api.file.write` / `folder.commit` / printing. Offline, such exports stop with a message.
- Pages are identified by their page entry (`entry.uid`): a copy of a page is charged again, rotating/moving/editing is not.
- `window.__app` and `window.api.test` exist only when the server was created with `createApp(config, { testHooks: true })` (the e2e harness passes it); never expose export functions globally in production code.
- `PAYMENTS_TEST_MODE` is refused with `NODE_ENV=production`.
