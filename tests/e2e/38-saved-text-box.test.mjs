// A text box that was downloaded is an annotation of the file from then on.
// The words on the page are drawn by its appearance: changed in the dialog,
// the comments panel or the properties, they stayed the old ones on the page
// and in the file, where only the entry nobody sees had the new ones.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { launchApp, closeBrowser, ensureFixtures, FIXTURES, ACTIVE, openDoc, appErrors, downloadCount, waitNewDownload, waitUntil } from './launch.mjs';
import { text } from './scan-pages.mjs';
import { leftIn } from '../unit/node-env.mjs';

let ctx;
before(async () => {
  await ensureFixtures();
  ctx = await launchApp({ env: { FREE_PAGES: '500' } });
});
after(async () => {
  await ctx?.app.close();
  await closeBrowser();
});

const NAME = 'standard.pdf';
async function download(page) {
  const had = downloadCount(ctx, NAME);
  await page.keyboard.press('Control+s');
  const file = await waitNewDownload(ctx, NAME, had);
  await waitUntil(page, () => !window.__app.activeDoc.session.dirty && !document.querySelector('.busy'));
  return file;
}
const tab = (page, name) => page.click(`.ribbon-tab[data-rtab="${name}"]`);

async function typeBox(page, x, y, lines) {
  await tab(page, 'comment');
  await page.click('.rb-btn[data-cmd="freetext"]');
  const at = await page.locator(`${ACTIVE} .page`).first().boundingBox();
  await page.mouse.click(at.x + x, at.y + y);
  await page.waitForSelector(`${ACTIVE} .text-editor, ${ACTIVE} [contenteditable="true"]`);
  for (const [k, line] of lines.entries()) {
    if (k) await page.keyboard.press('Enter');
    await page.keyboard.type(line);
  }
  await tab(page, 'home');
  await page.click('.rb-btn[data-cmd="select"]');
  await waitUntil(page, () => !window.__app.activeDoc.overlay.editing);
}
// The middle of the box on the page that is an annotation of the file and says `words`.
// (Asked in one go: the boxes are drawn anew at every change.)
const savedBox = (page, words) =>
  waitUntil(
    page,
    (sel) => {
      const r = document.querySelector(sel)?.getBoundingClientRect();
      return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    },
    `${ACTIVE} .obj.existing-annot[title*="${words}"]`
  );
const objects = (page) => page.evaluate(() => window.__app.activeDoc.session.state.pages[0].objects.map((o) => [o.type, o.text ?? o.contents]));

async function hasOnly(file, now, before) {
  const shown = text(file);
  assert.ok(shown.includes(now), `"${now}" is shown`);
  assert.ok(!shown.includes(before), `"${before}" is not shown any more`);
  assert.deepEqual(await leftIn(fs.readFileSync(file), [before]), [], `"${before}" is not in the file`);
}

test('double click on a text box of the file: the new words are on the page and in the file, the old ones in neither', async () => {
  const { page } = ctx;
  await openDoc(page, path.join(FIXTURES, NAME));
  await typeBox(page, 150, 500, ['OLDFIRST box', 'OLDSECOND line']);
  let file = await download(page);
  assert.ok(text(file).includes('OLDFIRST'));
  const at = await savedBox(page, 'OLDFIRST');
  await page.mouse.dblclick(at.x, at.y, { delay: 60 });
  await page.waitForSelector('.modal textarea');
  assert.equal(await page.$eval('.modal textarea', (el) => el.value), 'OLDFIRST box\nOLDSECOND line', 'the text with its line breaks');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('NEWFIRST box');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('NEWSECOND line');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.modal', { state: 'detached' });
  await waitUntil(page, () => window.__app.activeDoc.session.state.pages[0].objects.length === 1);
  assert.deepEqual(await objects(page), [['freetext', 'NEWFIRST box\nNEWSECOND line']]);
  // One step: undone at once, with the old box back.
  await page.keyboard.press('Control+z');
  assert.deepEqual(await objects(page), []);
  assert.ok(await savedBox(page, 'OLDFIRST'));
  await page.keyboard.press('Control+y');
  file = await download(page);
  await hasOnly(file, 'NEWFIRST', 'OLDFIRST');
  await hasOnly(file, 'NEWSECOND', 'OLDSECOND');
});

test('the comments panel changes the text of a box, one just typed and one of the file', async () => {
  const { page } = ctx;
  const edit = async (old, now) => {
    // The list is drawn anew a moment after the document changed. A
    // card that is left from before a download is about an object that is gone.
    await waitUntil(
      page,
      ([sel, words]) => {
        const card = [...document.querySelectorAll('.comment-item')].find((el) => el.textContent.includes(words));
        const object = window.__app.activeDoc.session.state.pages[0].objects.find((o) => o.text === words);
        return card && card.dataset.item === (object ? object.id : document.querySelector(sel)?.dataset.annot);
      },
      [`${ACTIVE} .obj.existing-annot[title*="${old}"]`, old]
    );
    await page.locator('.comment-item', { hasText: old }).click({ button: 'right' });
    // The field takes the keys from the very moment the dialog is there, its
    // text selected: a frame later the first letters were gone.
    const start = await page.evaluate(() => {
      document.querySelector('.menu-item').click();
      const el = document.activeElement;
      return { field: el.matches('.modal textarea'), selected: el.value?.slice(el.selectionStart, el.selectionEnd) };
    });
    assert.equal(start.field, true, 'the field has the focus at once');
    assert.ok(start.selected.includes(old), 'and its text is selected');
    assert.ok((await page.$eval('.modal textarea', (el) => el.value)).includes(old), 'the dialog shows the text of the box');
    await page.keyboard.press('Control+a');
    await page.keyboard.type(now);
    await page.click('.modal .btn.primary');
    await page.waitForSelector('.modal', { state: 'detached' });
  };
  await typeBox(page, 150, 380, ['PANELONE']);
  await tab(page, 'comment');
  await page.click('.rb-btn[data-cmd="commentsPanel"]');
  await edit('PANELONE', 'PANELTWO');
  await waitUntil(page, () => window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.text === 'PANELTWO'));
  let file = await download(page);
  await hasOnly(file, 'PANELTWO', 'PANELONE');
  await savedBox(page, 'PANELTWO');
  await edit('PANELTWO', 'PANELTHREE');
  await waitUntil(page, () => window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.text === 'PANELTHREE'));
  file = await download(page);
  await hasOnly(file, 'PANELTHREE', 'PANELTWO');
  assert.ok(text(file).includes('NEWFIRST'), 'the other box is still there');
});

test('so do the properties, and an emptied box goes', async () => {
  const { page } = ctx;
  await tab(page, 'home');
  await page.click('.rb-btn[data-cmd="select"]');
  const change = async (old, now) => {
    const at = await savedBox(page, old);
    await page.mouse.click(at.x, at.y, { delay: 60 });
    const field = page.locator('.props-panel textarea, .props textarea').first();
    await field.waitFor();
    await field.fill(now);
    await field.press('Tab');
  };
  await change('PANELTHREE', 'PROPSFOUR');
  await waitUntil(page, () => window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.text === 'PROPSFOUR'));
  let file = await download(page);
  await hasOnly(file, 'PROPSFOUR', 'PANELTHREE');
  await change('PROPSFOUR', '');
  await waitUntil(page, () => Object.values(window.__app.activeDoc.session.state.pages[0].annotEdits || {}).some((e) => e.deleted));
  file = await download(page);
  await hasOnly(file, 'NEWFIRST', 'PROPSFOUR');
  assert.deepEqual(await objects(page), []);
});

test('no errors were logged', () => {
  assert.deepEqual(appErrors(ctx.logs), []);
});
