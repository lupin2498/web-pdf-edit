// Edit mode: edit existing text blocks and images of the page content.
import { h, clear, uid } from '../ui/dom.js';
import { viewRect, userRect } from './viewport.js';
import { buildTextBlocks } from '../doc/text-blocks.js';
import { allImages } from '../../../core/interpreter.js';
import { rectToRectMatrix, transformRect, multiply } from '../../../core/matrix.js';
import { getShaper, registry, loadSystemFonts } from '../pdf/fonts.js';
import { needsPreview } from '../doc/session.js';
import { ScanPages, scanKey } from '../scan/scan-page.js';
import { linesOf, lineRect, draftOf, sameLine } from '../scan/scan-edit.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/dialogs.js';
import { t, errorMessage } from '../i18n.js';

function previewKeyOf(entry) {
  return JSON.stringify([entry.removals, entry.imageEdits]);
}

/** A finger or a pen: pointers that scroll and zoom as well. */
const isFinger = (e) => !!e.pointerType && e.pointerType !== 'mouse';

/**
 * Calls `act` when the finger of a press is lifted where it was put down: not
 * when it scrolled, a second one came to zoom, or it was held for a menu.
 */
function whenLifted(e, act) {
  const types = ['pointerup', 'pointercancel', 'pointerdown', 'contextmenu'];
  const over = (ev) => {
    if (ev === e || (/^pointer(up|cancel)$/.test(ev.type) && ev.pointerId !== e.pointerId)) return;
    if (ev.type === 'contextmenu' && !ev.defaultPrevented) return;
    for (const type of types) window.removeEventListener(type, over);
    if (ev.type === 'pointerup' && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 12) act();
  };
  for (const type of types) window.addEventListener(type, over);
}

export class EditMode {
  constructor(docView) {
    this.docView = docView;
    this.active = false;
    this.lineMode = false;
    this.cache = new Map(); // pageUid -> {key, blocks, images}
    this.selectedImage = null; // {pageUid, path}
    // Scanned pages: their text is recognised when they are looked at in
    // Edit mode, and their lines are edited like text.
    this.scans = new ScanPages(docView.session, {
      changed: (uid) => this.refresh(new Set([uid])),
      progress: (uid, page) => this.showProgress(uid, page),
      wanted: (uid, key) => {
        const pv = this.viewer.pageViews.get(uid);
        const entry = this.session.page(uid);
        return this.active && !!pv && pv.visible && !!entry && scanKey(entry) === key;
      },
    });
    this.asked = new Set(); // pages that are read because the user asked for it
    this.noted = new Set(); // pages whose "no text found" was closed
    this.told = false; // the user was told what can be done with the lines
    this.press = 0; // counts presses on lines: only the last one opens its line
  }

  get session() {
    return this.docView.session;
  }

  get viewer() {
    return this.docView.viewer;
  }

  setActive(on) {
    this.active = on;
    if (!on) this.selectedImage = null;
    for (const pv of this.viewer.pageViews.values()) {
      pv.editDrawn = false;
      if (on && pv.visible) this.renderPage(pv);
      else clear(pv.editLayer);
    }
  }

  /** A page that was drawn before came into view again: what can be edited on it may be missing or out of date. */
  pageShown(pv) {
    if (this.active && !pv.editDrawn) this.renderPage(pv);
  }

  setLineMode(on) {
    this.lineMode = on;
    this.cache.clear();
    this.refresh();
  }

  refresh(uids = null) {
    if (!this.active) return;
    for (const pv of this.viewer.pageViews.values()) {
      if (uids && !uids.has(pv.entry.uid)) continue;
      pv.editDrawn = false;
      if (pv.visible) this.renderPage(pv);
    }
  }

  /**
   * The lines of a scanned page, or null for a page that is none. Reading
   * starts by itself; `state` says how far it is.
   */
  async scanData(entry) {
    if (this.session.restricted || (!this.asked.has(entry.uid) && !(await this.scans.isScan(entry)))) return null;
    const page = this.scans.get(entry) || (this.active ? this.scans.read(entry) : null);
    if (!page) return null;
    return { ...page, lines: linesOf(entry, page.lines).map((l, i) => ({ ...l, id: `scan${i}` })) };
  }

  async pageData(pv) {
    const entry = this.session.page(pv.entry.uid) || pv.entry;
    const data = await this.contentData(entry);
    const scan = entry.src ? await this.scanData(entry) : null;
    if (!scan) return { ...data, scan: null };
    // (the text a scanner put under the picture of the page is not seen)
    const blocks = data.blocks.filter((b) => !b.covered);
    return { ...data, blocks, scan: { ...scan, others: blocks.length > 0 } };
  }

  async contentData(entry) {
    const key = JSON.stringify([previewKeyOf(entry), this.lineMode, entry.src]);
    const cached = this.cache.get(entry.uid);
    if (cached && cached.key === key) return cached.promise;
    const promise = this.readContent(entry);
    this.cache.set(entry.uid, { key, promise });
    return promise;
  }

  async readContent(entry) {
    const result = { blocks: [], images: [] };
    if (!entry.src) return result;
    try {
      const [textContent, analysis] = await Promise.all([this.session.getTextContent(entry), this.session.analyze(entry)]);
      result.blocks = buildTextBlocks(textContent, { mode: this.lineMode ? 'line' : 'paragraph', analysis }).filter((b) => !b.invisible);
      const edits = new Map((entry.imageEdits || []).map((e) => [JSON.stringify(e.path), e]));
      result.images = allImages(analysis)
        .map(({ image, path }) => {
          const edit = edits.get(JSON.stringify(path));
          if (edit && edit.action === 'delete') return null;
          const bbox = edit && edit.matrix ? transformRect(edit.matrix, image.bbox) : image.bbox;
          return { path, image, bbox, origBBox: image.bbox, edit };
        })
        .filter((x) => x && x.bbox[2] - x.bbox[0] > 2 && x.bbox[3] - x.bbox[1] > 2);
    } catch (e) {
      console.warn('edit analysis failed', e);
    }
    return result;
  }

  async renderPage(pv) {
    if (!this.active) return;
    const token = (pv.editToken = (pv.editToken || 0) + 1);
    pv.editDrawn = true;
    const data = await this.pageData(pv);
    if (token !== pv.editToken || !this.active) return;
    const layer = pv.editLayer;
    clear(layer);
    const vp = pv.getViewport();
    for (const img of data.images) {
      const vr = viewRect(vp, img.bbox);
      const sel = this.selectedImage && this.selectedImage.pageUid === pv.entry.uid && JSON.stringify(this.selectedImage.path) === JSON.stringify(img.path);
      const el = h('div', {
        class: `edit-image ${sel ? 'selected' : ''} ${data.scan ? 'scanned' : ''}`,
        dataset: { path: JSON.stringify(img.path) },
        title: t('edit.imageHint'),
        style: { left: `${vr.left}px`, top: `${vr.top}px`, width: `${vr.width}px`, height: `${vr.height}px` },
      });
      layer.appendChild(el);
      if (sel) this.drawImageHandles(pv, el, img);
    }
    for (const b of data.blocks) {
      const vr = viewRect(vp, b.rect);
      layer.appendChild(
        h('div', {
          class: 'edit-block',
          dataset: { block: b.id },
          title: b.text.slice(0, 120),
          style: { left: `${vr.left - 1}px`, top: `${vr.top - 1}px`, width: `${vr.width + 2}px`, height: `${vr.height + 2}px` },
        }),
      );
    }
    pv.scan = data.scan;
    if (data.scan) {
      const [x0, y0, x1, y1] = pv.geometry.view;
      for (const l of data.scan.lines) {
        const rect = lineRect(l.line);
        // (cut off the page)
        if (rect[2] <= x0 || rect[0] >= x1 || (rect[1] + rect[3]) / 2 <= y0 || (rect[1] + rect[3]) / 2 >= y1) continue;
        const vr = viewRect(vp, rect);
        layer.appendChild(
          h('div', {
            class: `edit-block scan-block ${l.record ? 'changed' : ''}`,
            dataset: { line: l.id },
            title: l.text.slice(0, 120),
            style: { left: `${vr.left}px`, top: `${vr.top}px`, width: `${vr.width}px`, height: `${vr.height}px` },
          }),
        );
      }
      const chip = this.scanChip(pv, data.scan);
      if (chip) layer.appendChild(chip);
      if (data.scan.state === 'done' && data.scan.lines.length && !this.told) {
        this.told = true;
        toast(t('scan.ready'), { timeout: 7000 });
      }
    }
  }

  // ------------------------------------------------------------------ scanned pages

  /** What stands at the top of a scanned page: how far reading is, or what went wrong. */
  scanChip(pv, scan) {
    const uid = pv.entry.uid;
    const redraw = () => this.refresh(new Set([uid]));
    // (data-state, no class names: `busy` is the dialog that covers the app)
    const chip = (...content) => h('div', { class: 'scan-chip', dataset: { state: scan.state }, role: 'status' }, ...content);
    if (scan.state === 'waiting' || scan.state === 'reading') {
      return chip(h('span', { class: 'spinner', 'aria-hidden': 'true' }), h('span', { class: 'scan-progress' }, this.progressText(scan)));
    }
    if (scan.state === 'failed') {
      const retry = () => {
        this.scans.read(this.session.page(uid));
        redraw();
      };
      return chip(h('span', null, errorMessage(scan.error)), h('button', { class: 'btn small', onclick: retry }, t('common.retry')));
    }
    // (a page that also has real text may be a picture without any)
    if (scan.lines.length || scan.others || this.noted.has(uid)) return null;
    const close = () => {
      this.noted.add(uid);
      redraw();
    };
    return chip(h('span', null, t('scan.nothingFound')), h('button', { class: 'icon-btn', 'aria-label': t('common.close'), onclick: close }, icon('close')));
  }

  progressText(page) {
    return page.state === 'reading' && page.progress > 0 ? t('scan.reading', { percent: Math.round(page.progress * 100) }) : t('scan.starting');
  }

  showProgress(uid, page) {
    const pv = this.viewer.pageViews.get(uid);
    const el = pv && pv.editLayer.querySelector('.scan-progress');
    if (el) el.textContent = this.progressText(page);
  }

  /** Whether the selected picture is on a page whose pictures were not read. */
  canRead() {
    const pv = this.selectedImage && this.viewer.pageViews.get(this.selectedImage.pageUid);
    return !!pv && !pv.scan && !this.session.restricted;
  }

  /** Reads the text in the pictures of a page that is no scan as a whole. */
  readPictures(uid) {
    this.asked.add(uid);
    this.selectedImage = null;
    this.docView.selectionChanged();
    this.refresh(new Set([uid]));
  }

  /** Opens a line of a scanned page for typing. `id`: the line that was pressed, as it is drawn. */
  async editLine(pv, id, e) {
    const pageUid = pv.entry.uid;
    const pressed = pv.scan && pv.scan.lines.find((l) => l.id === id);
    if (!pressed) return;
    const press = ++this.press;
    // The line that was open before may still be on its way into the
    // document (its words are measured with their font): the page is another
    // one afterwards, and so are the numbers of its lines.
    for (let round = 0; round < 3; round++) {
      await this.session.settled();
      const entry = this.session.page(pageUid);
      const scan = entry && (await this.scanData(entry));
      const line = scan && scan.lines.find((l) => sameLine(l.line, pressed.line));
      if (!line) return;
      const draft = await draftOf(line, entry);
      const view = this.viewer.pageViews.get(pageUid);
      if (!this.active || press !== this.press || !view) return;
      if (this.session.page(pageUid) !== entry) continue;
      this.session.setDraft(pageUid, draft);
      Object.assign(this.session.draft, { before: draft, line });
      this.docView.overlay.startEditing(view, draft, e);
      return;
    }
  }

  /**
   * What a press is on: a line of a scan, a block of the text of the page, a
   * picture (the elements), or text that was typed or changed before (`own`,
   * the object). Typed text lies over everything else; a finger also gets it
   * from a little beside it, unless other text is there.
   */
  pressed(e, pv) {
    const under = document.elementsFromPoint(e.clientX, e.clientY).filter((el) => pv.el.contains(el));
    const first = (selector) => under.map((el) => el.closest(selector)).find(Boolean) || null;
    const line = first('.scan-block');
    const block = line ? null : first('.edit-block');
    const typed = first('.text-obj[data-id]:not(.from-scan)');
    const own = typed && (this.session.page(pv.entry.uid)?.objects || []).find((o) => o.id === typed.dataset.id);
    if (own) {
      const r = typed.getBoundingClientRect();
      const on = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (on || !(line || block)) return { own };
    }
    if (line || block) return { line, block };
    return { image: first('.edit-image') };
  }

  pointerDown(e, pv) {
    if (e.target.closest('.handle, .scan-chip')) return;
    const { own, line, block, image } = this.pressed(e, pv);
    // A finger on a text or a picture may be about to scroll or to zoom: they
    // open when it is lifted again. (A selected picture is dragged at once,
    // but not the one that is the whole scanned page.)
    if (isFinger(e) && !(image && image.classList.contains('selected') && !pv.scan)) {
      if (own || line || block || image) e.preventDefault();
      whenLifted(e, () => {
        if (this.active && pv.el.isConnected) this.pressOn(e, pv);
      });
      return;
    }
    this.pressOn(e, pv);
  }

  async pressOn(e, pv) {
    const { own, line: lineEl, block: blockEl, image: imgEl } = this.pressed(e, pv);
    if (this.docView.isReadOnly()) {
      if (own || lineEl || blockEl || imgEl) this.docView.warnReadOnly();
      return;
    }
    if (own || lineEl || blockEl) e.preventDefault();
    if (own) {
      if (this.selectedImage) {
        this.selectedImage = null;
        this.renderPage(pv);
      }
      this.docView.overlay.startEditing(pv, own, e);
      return;
    }
    // A press that is kept from the browser takes the focus from nothing: the
    // box that is open is closed here. (For a block that comes with opening it.)
    if (!blockEl) this.docView.overlay.commitEditing();
    if (lineEl) return this.editLine(pv, lineEl.dataset.line, e);
    const data = await this.pageData(pv);
    if (imgEl) {
      e.preventDefault();
      const path = JSON.parse(imgEl.dataset.path);
      const img = data.images.find((i) => JSON.stringify(i.path) === JSON.stringify(path));
      if (!img) return;
      this.docView.overlay.clearSelection();
      const was = this.selectedImage;
      this.selectedImage = { pageUid: pv.entry.uid, path };
      this.renderPage(pv);
      this.docView.selectionChanged();
      // The picture of a scanned page lies behind its lines: whoever misses a
      // line must not push the whole page aside. It moves once it is selected,
      // but not with a finger: that is how the page is scrolled. Any other
      // picture has to be selected before a finger can drag it, too (the
      // finger that selects it is off the screen by now).
      const again = !!was && was.pageUid === pv.entry.uid && JSON.stringify(was.path) === JSON.stringify(path);
      const finger = isFinger(e);
      if (data.scan ? finger || !again : finger && !again) return;
      this.startImageDrag(e, pv, img, 'move');
      return;
    }
    if (blockEl) {
      e.preventDefault();
      const block = data.blocks.find((b) => b.id === blockEl.dataset.block);
      if (block) await this.editBlock(pv, block, e);
      return;
    }
    if (this.selectedImage) {
      this.selectedImage = null;
      this.renderPage(pv);
      this.docView.selectionChanged();
    }
    this.docView.overlay.clearSelection();
  }

  async editBlock(pv, block, e) {
    // Match against installed fonts too (they load shortly after startup).
    await loadSystemFonts();
    const font = { family: registry.matchFamily(block.font?.name || '', block.font || {}), bold: !!block.font?.bold, italic: !!block.font?.italic };
    const size = Math.round(block.size * 10) / 10;
    const shaper = await getShaper(font, block.text);
    const lineHeight = Math.round(block.lineHeight * 100) / 100;
    // Place the new box so its first baseline matches the original one.
    const [u0, , u1, v1] = block.localRect;
    const firstBaseline = v1 - block.firstBaselineOffset;
    const lh = lineHeight * size;
    const halfLeading = (lh - (shaper.metrics.ascent - shaper.metrics.descent) * size) / 2;
    const topV = firstBaseline + halfLeading + shaper.metrics.ascent * size;
    const width = u1 - u0;
    const tolerance = Math.max(2, width * 0.03);
    const nLines = block.lineTexts.length;
    const local = [u0, topV - nLines * lh, u1 + tolerance, topV];
    const rect = localToUserRect(block.orientation, local);
    const pad = 0.6;
    const region = [block.rect[0] - pad, block.rect[1] - pad, block.rect[2] + pad, block.rect[3] + pad];
    const objId = uid('o');
    const removalId = uid('r');
    const now = new Date().toISOString();
    const obj = {
      id: objId,
      type: 'text',
      rect,
      rot: block.rot,
      text: block.text,
      size,
      font,
      color: block.color || [0, 0, 0],
      align: block.align,
      lineHeight,
      // A single line grows sideways while typing (like the original line);
      // paragraphs keep their width and wrap.
      wrap: nLines > 1,
      fromBlock: removalId,
      created: now,
      modified: now,
    };
    const ok = this.session.updatePage(pv.entry.uid, 'editText', (p) => {
      p.removals = p.removals || [];
      p.removals.push({ id: removalId, region, kind: 'text', objectId: objId });
      p.objects = p.objects || [];
      p.objects.push(obj);
    });
    if (!ok) return;
    this.docView.markTransient(objId, { original: block.text, style: JSON.stringify([obj.font, obj.size, obj.color]) });
    this.docView.overlay.startEditing(pv, obj, e);
  }

  // ------------------------------------------------------------------ images

  drawImageHandles(pv, el, img) {
    for (const name of ['nw', 'ne', 'se', 'sw']) {
      const pos = { nw: [0, 0], ne: [1, 0], se: [1, 1], sw: [0, 1] }[name];
      const hd = h('div', { class: `handle ${name}`, style: { position: 'absolute', left: `${pos[0] * 100}%`, top: `${pos[1] * 100}%`, width: '9px', height: '9px', margin: '-5px 0 0 -5px', background: '#fff', border: '1.5px solid var(--selection)', borderRadius: '2px' } });
      hd.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        this.startImageDrag(e, pv, img, name);
      });
      el.appendChild(hd);
    }
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.docView.imageContextMenu(e, pv, img);
    });
  }

  startImageDrag(e, pv, img, mode) {
    const target = e.target;
    target.setPointerCapture && target.setPointerCapture(e.pointerId);
    const vp = pv.getViewport();
    const r = pv.el.getBoundingClientRect();
    const start = [e.clientX - r.left, e.clientY - r.top];
    const vb = viewRect(vp, img.bbox);
    let newRect = null;
    const move = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      // (released where the page could not see it, or before this began)
      if (ev.pointerType === 'mouse' && ev.buttons === 0) {
        up(ev);
        return;
      }
      const cur = [ev.clientX - r.left, ev.clientY - r.top];
      const dx = cur[0] - start[0];
      const dy = cur[1] - start[1];
      if (Math.abs(dx) + Math.abs(dy) < 2 && !newRect) return;
      let { left, top, width, height } = vb;
      if (mode === 'move') {
        left += dx;
        top += dy;
      } else {
        let right = left + width;
        let bottom = top + height;
        if (mode.includes('w')) left += dx;
        if (mode.includes('e')) right += dx;
        if (mode.includes('n')) top += dy;
        if (mode.includes('s')) bottom += dy;
        if (!ev.altKey) {
          const ratio = width / height;
          let nw = Math.abs(right - left);
          let nh = Math.abs(bottom - top);
          if (nw / nh > ratio) nw = nh * ratio;
          else nh = nw / ratio;
          if (mode.includes('w')) left = right - nw;
          else right = left + nw;
          if (mode.includes('n')) top = bottom - nh;
          else bottom = top + nh;
        }
        width = Math.max(4, Math.abs(right - left));
        height = Math.max(4, Math.abs(bottom - top));
        left = Math.min(left, right);
        top = Math.min(top, bottom);
      }
      newRect = { left, top, width, height };
      // (the layer is drawn anew when the picture is selected by this press)
      const el = pv.editLayer.querySelector(`.edit-image[data-path='${JSON.stringify(img.path)}']`);
      if (el) Object.assign(el.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
    };
    const up = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (!newRect) return;
      // (the browser took the finger to scroll or to zoom)
      if (ev.type === 'pointercancel') {
        this.renderPage(pv);
        return;
      }
      const to = userRect(vp, newRect.left, newRect.top, newRect.width, newRect.height);
      const matrix = rectToRectMatrix(img.origBBox, to);
      this.setImageEdit(pv.entry.uid, img.path, { action: img.edit && img.edit.action === 'replace' ? 'replace' : 'transform', matrix, asset: img.edit && img.edit.asset });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  setImageEdit(pageUid, path, edit) {
    const key = JSON.stringify(path);
    this.session.updatePage(pageUid, edit.action === 'delete' ? 'deleteImage' : 'editImage', (p) => {
      p.imageEdits = (p.imageEdits || []).filter((x) => JSON.stringify(x.path) !== key);
      p.imageEdits.push({ path, ...edit });
    });
  }

  deselectImage() {
    if (!this.selectedImage) return;
    const { pageUid } = this.selectedImage;
    this.selectedImage = null;
    this.refresh(new Set([pageUid]));
  }

  deleteSelectedImage() {
    if (!this.selectedImage) return false;
    const { pageUid, path } = this.selectedImage;
    this.selectedImage = null;
    this.setImageEdit(pageUid, path, { action: 'delete' });
    this.docView.selectionChanged();
    return true;
  }

  async selectedImageData() {
    if (!this.selectedImage) return null;
    const pv = this.viewer.pageViews.get(this.selectedImage.pageUid);
    if (!pv) return null;
    const data = await this.pageData(pv);
    return { pv, img: data.images.find((i) => JSON.stringify(i.path) === JSON.stringify(this.selectedImage.path)) };
  }
}

function localToUserRect(o, r) {
  const from = (u, v) => {
    switch (o) {
      case 90:
        return [-v, u];
      case 180:
        return [-u, -v];
      case 270:
        return [v, -u];
      default:
        return [u, v];
    }
  };
  const a = from(r[0], r[1]);
  const b = from(r[2], r[3]);
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
}

export { multiply, needsPreview };
