// Filling in a form through the page and looking at the file that is handed
// over with another reader (poppler): drop-downs and lists whose options have
// a value of their own, long text, combs, radio buttons and check boxes of
// one name, two places of one field; and what happens when the font for the
// text cannot be fetched.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { PDFArray, PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { launchApp, closeBrowser, openDoc, ensureFixtures, waitNewDownload, downloadCount, waitUntil, ACTIVE, FIXTURES, ROOT } from './launch.mjs';
import { formFieldsPdf } from '../fixtures/form-fields.mjs';

const LAYER = `${ACTIVE} .annotationLayer`;
const field = (name) => `${LAYER} [name="${name}"]`;
const quota = (page) => page.$eval('.quota-pill', (e) => e.textContent.trim());
let form;

before(async () => {
  await ensureFixtures();
  // (not in OUT: a download has the name of its document)
  const work = path.join(ROOT, 'tests', 'output', 'form-fields');
  fs.mkdirSync(work, { recursive: true });
  form = path.join(work, 'form-fields.pdf');
  fs.writeFileSync(form, await formFieldsPdf());
});
after(closeBrowser);

/** Ctrl+S, and the file it hands over. */
async function saved(ctx, name) {
  const n = downloadCount(ctx, name);
  await ctx.page.keyboard.press('Control+s');
  return waitNewDownload(ctx, name, n);
}

/** What the fields of the file hold: value (V) and chosen lines (I). */
async function values(file) {
  const lib = await PDFDocument.load(fs.readFileSync(file), { updateMetadata: false });
  const plain = (o) => (o === undefined ? undefined : o.decodeText ? o.decodeText() : String(o));
  return Object.fromEntries(
    lib.getForm().getFields().map((f) => {
      const v = lib.context.lookup(f.acroField.dict.get(PDFName.of('V')));
      return [f.getName(), v instanceof PDFArray ? v.asArray().map(plain) : plain(v)];
    })
  );
}
const drawn = (file) => execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' });

test('what is chosen and typed in a form is in the file, and on the page after the download', async () => {
  const ctx = await launchApp({ env: { FREE_PAGES: '50' } });
  const { page } = ctx;
  try {
    await openDoc(page, form);
    await page.waitForSelector(`${LAYER} input`);
    // Only the fields that are used: the others keep what the file says.
    await page.selectOption(field('combo'), { label: 'Sài Gòn' });
    await page.selectOption(field('multi'), [{ label: 'Hà Nội' }, { label: 'Sài Gòn' }]);
    await page.selectOption(field('group.many'), { label: 'Đà Nẵng' });
    await page.fill(field('rich'), 'Chữ mới');
    await page.fill(field('comb'), '0123456789');
    await page.fill(field('noda'), 'Không có phông');
    await page.fill(field('multiline'), 'Dòng một\nDòng hai');
    await page.locator(field('twice')).first().fill('Hai nơi');
    await page.locator(field('radio')).nth(1).check();
    await page.locator(field('checks')).nth(1).check();
    const file = await saved(ctx, 'form-fields.pdf');
    assert.deepEqual(await values(file), {
      combo: 'SG',
      comboedit: undefined,
      comboother: 'khac',
      list: 'DN',
      multi: ['HN', 'SG'],
      rich: 'Chữ mới',
      comb: '0123456789',
      noda: 'Không có phông',
      multiline: 'Dòng một\nDòng hai',
      'group.many': 'DN',
      twice: 'Hai nơi',
      radio: 'r2',
      checks: 'two',
    });
    const text = drawn(file);
    assert.match(text, /combo +Sài Gòn/);
    assert.match(text, /rich +Chữ mới/);
    assert.match(text, /comb +0 *1 *2 *3 *4 *5 *6 *7 *8 *9/);
    assert.match(text, /Không +có +phông/);
    assert.equal(text.match(/Hai nơi/g).length, 2);
    // The page shows the file that was handed over: nothing went back.
    await waitUntil(page, () => !window.__app.activeDoc.session.dirty);
    // (pdf.js writes the spaces of a choice as no-break spaces)
    const chosen = (sel) => [...(document.querySelector(sel)?.selectedOptions ?? [])].map((o) => o.textContent.replaceAll('\u00a0', ' ')).join();
    assert.equal(await waitUntil(page, chosen, field('combo')), 'Sài Gòn');
    assert.equal(await page.evaluate(chosen, field('multi')), 'Hà Nội,Sài Gòn');
    assert.equal(await page.inputValue(field('rich')), 'Chữ mới');
    assert.equal(await page.locator(field('radio')).nth(1).isChecked(), true);
    assert.equal(await page.locator('.toast.error').count(), 0);

    // Another choice in the same field takes the place of the first.
    await page.selectOption(field('combo'), { label: 'Đà Nẵng' });
    assert.equal((await values(await saved(ctx, 'form-fields.pdf'))).combo, 'DN');
  } finally {
    await ctx.close();
  }
});

test('without the font no file with the old text is handed over: the user is told, nothing is charged, and it works later', async () => {
  const ctx = await launchApp({ env: { FREE_PAGES: '50' } });
  const { page } = ctx;
  let refuse = true;
  try {
    await ctx.context.route(/assets\/fonts\/.*\.ttf/, (route) => (refuse ? route.abort() : route.continue()));
    await openDoc(page, path.join(FIXTURES, 'forms.pdf'));
    const input = `${LAYER} .textWidgetAnnotation input`;
    await page.waitForSelector(input);
    const before = await quota(page);
    await page.fill(input, 'Nguyễn Thị Mới');
    await page.keyboard.press('Control+s');
    const told = page.locator('.modal');
    await told.filter({ hasText: 'phông chữ' }).waitFor({ timeout: 20000 });
    assert.match(await told.textContent(), /Chưa có trang nào bị trừ/);
    await told.locator('.btn.primary').click();
    assert.equal(downloadCount(ctx, 'forms.pdf'), 0, 'no file');
    assert.equal(await quota(page), before, 'nothing charged');
    assert.equal(await page.inputValue(input), 'Nguyễn Thị Mới');
    refuse = false;
    const file = await saved(ctx, 'forms.pdf');
    assert.match(drawn(file), /Nguyễn Thị Mới/);
  } finally {
    await ctx.close();
  }
});
