// Content stream interpreter: tracks graphics/text state and reports the
// placement of text glyphs, images, form XObjects and vector paths in user
// space. The result is used for text editing, redaction and image editing.
import { parseContentStream, PdfName, PdfString, PdfDictValue } from './content-stream.js';
import { multiply, applyPoint, IDENTITY, boundsOfPoints, intersectionRect, transformRect } from './matrix.js';
import { FontInfoCache, defaultFontInfo } from './font-info.js';
import { N, get, getDict, getArray, resolve, streamContents, nameOf, numberOf, refOf } from './pdf-objects.js';
import { PDFStream, PDFArray, PDFDict, PDFName as PDFLibName, PDFRef } from '@cantoo/pdf-lib';

const MAX_FORM_DEPTH = 12;

// (every value of the state is replaced, never changed in place)
const cloneState = (s) => ({ ...s });

function colorSpaceComponents(context, resources, name) {
  if (name === 'DeviceGray' || name === 'CalGray' || name === 'G') return { space: 'gray', n: 1 };
  if (name === 'DeviceRGB' || name === 'CalRGB' || name === 'RGB') return { space: 'rgb', n: 3 };
  if (name === 'DeviceCMYK' || name === 'CMYK') return { space: 'cmyk', n: 4 };
  if (name === 'Pattern') return { space: 'pattern', n: 0 };
  const csDict = resources ? getDict(context, resources, 'ColorSpace') : undefined;
  const cs = csDict ? get(context, csDict, name) : undefined;
  if (cs instanceof PDFArray) {
    const kind = nameOf(resolve(context, cs.get(0)));
    if (kind === 'ICCBased') {
      const s = resolve(context, cs.get(1));
      const n = s instanceof PDFStream ? numberOf(context, s.dict.get(N('N')), 3) : 3;
      return { space: n === 1 ? 'gray' : n === 4 ? 'cmyk' : 'rgb', n };
    }
    if (kind === 'CalRGB' || kind === 'Lab') return { space: 'rgb', n: 3 };
    if (kind === 'CalGray') return { space: 'gray', n: 1 };
    if (kind === 'Indexed') return { space: 'indexed', n: 1 };
    if (kind === 'Separation') return { space: 'separation', n: 1 };
    if (kind === 'DeviceN') return { space: 'devicen', n: 1 };
  } else if (cs instanceof PDFLibName) {
    return colorSpaceComponents(context, null, nameOf(cs));
  }
  return { space: 'other', n: 1 };
}

export function colorToRgb(space, comps) {
  const c = comps || [];
  switch (space) {
    case 'gray':
      return [c[0] ?? 0, c[0] ?? 0, c[0] ?? 0];
    case 'rgb':
      return [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0];
    case 'cmyk': {
      const k = c[3] ?? 1;
      return [(1 - (c[0] ?? 0)) * (1 - k), (1 - (c[1] ?? 0)) * (1 - k), (1 - (c[2] ?? 0)) * (1 - k)];
    }
    case 'separation':
      // Tint 1 = full ink; approximate as dark.
      return [1 - (c[0] ?? 1), 1 - (c[0] ?? 1), 1 - (c[0] ?? 1)];
    default:
      return [0, 0, 0];
  }
}

/**
 * Interprets a content stream.
 * @returns ContentModel {
 *   bytes, ops, resources,
 *   textRuns: [{opIndex, op, elements, glyphs, font, ...}],
 *   images: [{opIndex, name, ref, inline, ctm, quad, bbox}],
 *   forms: [{opIndex, name, ref, matrix, ctm, model}],
 *   paths: [{startOp, endOp, bbox, segments}],  segments: straight [x0, y0, x1, y1]
 * }
 */
export function interpretContent(opts) {
  const {
    context,
    bytes,
    resources,
    fontCache = new FontInfoCache(context),
    baseCtm = IDENTITY,
    initialState = null,
    depth = 0,
    formStack = [],
    collectPaths = true,
  } = opts;

  const ops = parseContentStream(bytes);
  const model = { bytes, ops, resources, textRuns: [], images: [], forms: [], paints: [], paths: [], clips: [], marked: [] };

  let gs = initialState
    ? { ...cloneState(initialState), ctm: baseCtm }
    : {
        ctm: baseCtm,
        fillSpace: 'gray',
        fill: [0],
        strokeSpace: 'gray',
        stroke: [0],
        fontRef: null,
        fontName: null,
        fontInfo: null,
        fontSize: 0,
        tc: 0,
        tw: 0,
        th: 1,
        tl: 0,
        rise: 0,
        render: 0,
        fillAlpha: 1,
        blend: false,
        // Bounds of what can be drawn on (null: everything), and the tiling
        // patterns painted with: entries of a model's `paints`.
        clip: null,
        fillPattern: null,
        strokePattern: null,
      };
  const stack = [];
  let tm = IDENTITY;
  let tlm = IDENTITY;
  const mcStack = [];
  let pathPoints = [];
  let pathStartOp = -1;
  // Straight segments of the current path (user space), e.g. table rules.
  let pathSegments = [];
  let lastPoint = null;
  let subpathStart = null;
  // The pieces of the current path: { startOp, endOp, bbox }; whether it
  // becomes the clipping path.
  let subpaths = [];
  let clipping = false;

  const fontDict = resources ? getDict(context, resources, 'Font') : undefined;
  const xobjDict = resources ? getDict(context, resources, 'XObject') : undefined;
  const extGStateDict = resources ? getDict(context, resources, 'ExtGState') : undefined;

  const setFont = (name, size) => {
    gs.fontName = name;
    gs.fontSize = size;
    const ref = fontDict ? fontDict.get(N(name)) : undefined;
    gs.fontRef = ref || null;
    gs.fontInfo = ref ? fontCache.get(ref) : defaultFontInfo();
  };

  const currentMc = () => (mcStack.length ? mcStack.map((m) => m) : null);

  // Reads content that is drawn by this one; null when that is not possible.
  const readInside = (stream, options) => {
    if (depth >= MAX_FORM_DEPTH) return null;
    try {
      return interpretContent({
        context,
        bytes: streamContents(stream),
        resources: getDict(context, stream.dict, 'Resources') || resources,
        fontCache,
        depth: depth + 1,
        formStack: [...formStack, stream],
        collectPaths,
        ...options,
      });
    } catch {
      return null;
    }
  };
  const matrixOf = (dict) => {
    const m = getArray(context, dict, 'Matrix');
    return m && m.size() >= 6 ? [0, 1, 2, 3, 4, 5].map((k) => numberOf(context, m.get(k), k === 0 || k === 3 ? 1 : 0)) : IDENTITY;
  };
  const boxOf = (dict) => {
    const b = getArray(context, dict, 'BBox');
    return b && b.size() >= 4 ? [0, 1, 2, 3].map((k) => numberOf(context, b.get(k), 0)) : null;
  };

  // The cell of a tiling pattern or the group of a soft mask: content that
  // is neither text nor a picture of the page and shows all the same. Read
  // by those who need to know (redaction), when they need it.
  const addPaint = (kind, opIndex, name, ref, stream, base, more = {}) => {
    if (!(stream instanceof PDFStream) || formStack.includes(stream)) return null;
    const matrix = multiply(matrixOf(stream.dict), base);
    let read;
    const paint = {
      kind,
      opIndex,
      name,
      ref: ref instanceof PDFRef ? ref : null,
      stream,
      matrix,
      bbox: boxOf(stream.dict),
      ...more,
      read: () => (read === undefined ? (read = readInside(stream, { baseCtm: matrix })) : read),
    };
    model.paints.push(paint);
    return paint;
  };
  const patternOf = (opIndex, name) => {
    const patterns = resources ? getDict(context, resources, 'Pattern') : undefined;
    const ref = patterns ? patterns.get(N(name)) : undefined;
    const stream = resolve(context, ref);
    if (!(stream instanceof PDFStream)) return null; // (a shading)
    const steps = { xstep: numberOf(context, stream.dict.get(N('XStep')), 0), ystep: numberOf(context, stream.dict.get(N('YStep')), 0) };
    return addPaint('pattern', opIndex, name, ref, stream, baseCtm, { ...steps, areas: [] });
  };
  const painted = (bbox, fill, stroke) => {
    if (!(fill && gs.fillPattern) && !(stroke && gs.strokePattern)) return;
    const area = gs.clip ? intersectionRect(gs.clip, bbox) : bbox;
    if (!area) return;
    if (fill && gs.fillPattern) gs.fillPattern.areas.push(area);
    if (stroke && gs.strokePattern) gs.strokePattern.areas.push(area);
  };
  const clipTo = (bbox) => {
    gs.clip = gs.clip ? intersectionRect(gs.clip, bbox) || [0, 0, 0, 0] : bbox;
  };

  const showText = (elements, opIndex, opName) => {
    const fi = gs.fontInfo || defaultFontInfo();
    const fs = gs.fontSize;
    const th = gs.th;
    const glyphs = [];
    const run = {
      opIndex,
      op: opName,
      elements,
      glyphs,
      font: fi,
      fontName: gs.fontName,
      fontRef: gs.fontRef,
      fontSize: fs,
      tc: gs.tc,
      tw: gs.tw,
      th,
      rise: gs.rise,
      render: gs.render,
      fillSpace: gs.fillSpace,
      fill: gs.fill,
      fillRgb: colorToRgb(gs.fillSpace, gs.fill),
      strokeRgb: colorToRgb(gs.strokeSpace, gs.stroke),
      fillAlpha: gs.fillAlpha,
      ctm: gs.ctm,
      tmStart: tm,
      mc: currentMc(),
      vertical: !!fi.vertical,
    };
    const asc = fi.ascent;
    const desc = fi.descent;
    for (let ei = 0; ei < elements.length; ei++) {
      const el = elements[ei];
      if (typeof el === 'number') {
        if (fi.vertical) tm = multiply([1, 0, 0, 1, 0, -(el / 1000) * fs], tm);
        else tm = multiply([1, 0, 0, 1, -(el / 1000) * fs * th, 0], tm);
        continue;
      }
      if (!(el instanceof PdfString)) continue;
      const b = el.bytes;
      let pos = 0;
      while (pos < b.length) {
        const [code, len] = fi.readCode(b, pos);
        const w0 = fi.width(code);
        const isSpace = fi.isSpace(code, len);
        const trm = multiply(multiply([fs * th, 0, 0, fs, 0, gs.rise], tm), gs.ctm);
        let corners;
        let adv;
        if (fi.vertical) {
          corners = [
            applyPoint(trm, -w0 / 2, -1),
            applyPoint(trm, w0 / 2, -1),
            applyPoint(trm, w0 / 2, 0),
            applyPoint(trm, -w0 / 2, 0),
          ];
          adv = -fs + gs.tc + (isSpace ? gs.tw : 0);
        } else {
          corners = [
            applyPoint(trm, 0, desc),
            applyPoint(trm, w0, desc),
            applyPoint(trm, w0, asc),
            applyPoint(trm, 0, asc),
          ];
          adv = (w0 * fs + gs.tc + (isSpace ? gs.tw : 0)) * th;
        }
        const center = fi.vertical ? applyPoint(trm, 0, -0.5) : applyPoint(trm, w0 / 2, (asc + desc) / 2);
        glyphs.push({
          ei,
          pos,
          len,
          code,
          w0,
          adv,
          isSpace,
          cx: center[0],
          cy: center[1],
          bbox: boundsOfPoints(corners),
          corners,
        });
        if (fi.vertical) tm = multiply([1, 0, 0, 1, 0, adv], tm);
        else tm = multiply([1, 0, 0, 1, adv, 0], tm);
        pos += len;
      }
    }
    if (glyphs.length) {
      let bb = null;
      for (const g of glyphs) {
        bb = bb
          ? [Math.min(bb[0], g.bbox[0]), Math.min(bb[1], g.bbox[1]), Math.max(bb[2], g.bbox[2]), Math.max(bb[3], g.bbox[3])]
          : g.bbox.slice();
      }
      run.bbox = bb;
      painted(bb, [0, 2, 4, 6].includes(gs.render), [1, 2, 5, 6].includes(gs.render));
    } else {
      run.bbox = null;
    }
    run.tmEnd = tm;
    model.textRuns.push(run);
  };

  const endPath = (opIndex = -1) => {
    if (clipping && pathPoints.length) {
      const bbox = boundsOfPoints(pathPoints);
      clipTo(bbox);
      if (collectPaths && opIndex >= 0) model.clips.push({ startOp: pathStartOp, endOp: opIndex, bbox, subpaths, kind: 'clip', clips: true });
    }
    clipping = false;
    pathPoints = [];
    pathStartOp = -1;
    pathSegments = [];
    subpaths = [];
    lastPoint = null;
    subpathStart = null;
  };

  const recordPath = (opIndex, kind) => {
    if (pathPoints.length) {
      const bbox = boundsOfPoints(pathPoints);
      painted(bbox, kind !== 'stroke', kind !== 'fill');
      if (collectPaths) {
        model.paths.push({
          startOp: pathStartOp,
          endOp: opIndex,
          bbox,
          segments: pathSegments,
          subpaths,
          kind,
          clips: clipping,
          ctm: gs.ctm,
          mc: currentMc(),
        });
      }
    }
    endPath();
  };

  const addPathPoint = (opIndex, x, y, starts = false) => {
    if (pathStartOp < 0) pathStartOp = opIndex;
    const p = applyPoint(gs.ctm, x, y);
    pathPoints.push(p);
    if (starts || !subpaths.length) subpaths.push({ startOp: opIndex, endOp: opIndex, bbox: [p[0], p[1], p[0], p[1]] });
    const sub = subpaths[subpaths.length - 1];
    sub.endOp = opIndex;
    sub.bbox = [Math.min(sub.bbox[0], p[0]), Math.min(sub.bbox[1], p[1]), Math.max(sub.bbox[2], p[0]), Math.max(sub.bbox[3], p[1])];
    return p;
  };
  const addSegment = (a, b) => {
    if (collectPaths && a && b && pathSegments.length < 2000) pathSegments.push([a[0], a[1], b[0], b[1]]);
  };

  for (let i = 0; i < ops.length; i++) {
    const { op, args } = ops[i];
    const num = (k, d = 0) => (typeof args[k] === 'number' ? args[k] : d);
    switch (op) {
      case 'q':
        stack.push(cloneState(gs));
        break;
      case 'Q':
        if (stack.length) gs = stack.pop();
        break;
      case 'cm':
        if (args.length >= 6) gs.ctm = multiply([num(0), num(1), num(2), num(3), num(4), num(5)], gs.ctm);
        break;
      case 'gs': {
        const n = args[0] instanceof PdfName ? args[0].name : null;
        const egs = n && extGStateDict ? getDict(context, extGStateDict, n) : undefined;
        if (egs) {
          const fontArr = get(context, egs, 'Font');
          if (fontArr instanceof PDFArray && fontArr.size() >= 2) {
            const ref = fontArr.get(0);
            gs.fontRef = ref;
            gs.fontName = null;
            gs.fontInfo = fontCache.get(ref);
            gs.fontSize = numberOf(context, fontArr.get(1), gs.fontSize);
          }
          const ca = get(context, egs, 'ca');
          if (ca && typeof ca.asNumber === 'function') gs.fillAlpha = ca.asNumber();
          const bm = get(context, egs, 'BM');
          if (bm) gs.blend = !/^\/(Normal|Compatible)$/.test(String(bm));
          const mask = get(context, egs, 'SMask');
          if (mask) gs.masked = String(mask) !== '/None';
          if (mask instanceof PDFDict) addPaint('mask', i, n, mask.get(N('G')), get(context, mask, 'G'), gs.ctm);
        }
        break;
      }
      case 'g':
        gs.fillPattern = null;
        gs.fillSpace = 'gray';
        gs.fill = [num(0)];
        break;
      case 'G':
        gs.strokePattern = null;
        gs.strokeSpace = 'gray';
        gs.stroke = [num(0)];
        break;
      case 'rg':
        gs.fillPattern = null;
        gs.fillSpace = 'rgb';
        gs.fill = [num(0), num(1), num(2)];
        break;
      case 'RG':
        gs.strokePattern = null;
        gs.strokeSpace = 'rgb';
        gs.stroke = [num(0), num(1), num(2)];
        break;
      case 'k':
        gs.fillPattern = null;
        gs.fillSpace = 'cmyk';
        gs.fill = [num(0), num(1), num(2), num(3)];
        break;
      case 'K':
        gs.strokePattern = null;
        gs.strokeSpace = 'cmyk';
        gs.stroke = [num(0), num(1), num(2), num(3)];
        break;
      case 'cs':
      case 'CS': {
        const n = args[0] instanceof PdfName ? args[0].name : 'DeviceGray';
        const info = colorSpaceComponents(context, resources, n);
        const init = info.space === 'cmyk' ? [0, 0, 0, 1] : info.space === 'rgb' ? [0, 0, 0] : [info.space === 'separation' ? 1 : 0];
        if (op === 'cs') {
          gs.fillPattern = null;
          gs.fillSpace = info.space;
          gs.fill = init;
        } else {
          gs.strokePattern = null;
          gs.strokeSpace = info.space;
          gs.stroke = init;
        }
        break;
      }
      case 'sc':
      case 'scn':
      case 'SC':
      case 'SCN': {
        const comps = args.filter((a) => typeof a === 'number');
        const named = args[args.length - 1];
        const pattern = named instanceof PdfName ? patternOf(i, named.name) : null;
        if (op === 'sc' || op === 'scn') gs.fillPattern = pattern;
        else gs.strokePattern = pattern;
        if (op === 'sc' || op === 'scn') {
          if (comps.length) {
            gs.fill = comps;
            if (gs.fillSpace === 'other' || gs.fillSpace === 'pattern') {
              gs.fillSpace = comps.length === 4 ? 'cmyk' : comps.length === 3 ? 'rgb' : 'gray';
            }
          }
        } else if (comps.length) {
          gs.stroke = comps;
        }
        break;
      }
      case 'BT':
        tm = IDENTITY;
        tlm = IDENTITY;
        break;
      case 'ET':
        break;
      case 'Tf':
        setFont(args[0] instanceof PdfName ? args[0].name : '', num(1, 0));
        break;
      case 'Tc':
        gs.tc = num(0);
        break;
      case 'Tw':
        gs.tw = num(0);
        break;
      case 'Tz':
        gs.th = num(0, 100) / 100;
        break;
      case 'TL':
        gs.tl = num(0);
        break;
      case 'Ts':
        gs.rise = num(0);
        break;
      case 'Tr':
        gs.render = num(0);
        break;
      case 'Td':
        tlm = multiply([1, 0, 0, 1, num(0), num(1)], tlm);
        tm = tlm;
        break;
      case 'TD':
        gs.tl = -num(1);
        tlm = multiply([1, 0, 0, 1, num(0), num(1)], tlm);
        tm = tlm;
        break;
      case 'Tm':
        tlm = [num(0, 1), num(1), num(2), num(3, 1), num(4), num(5)];
        tm = tlm;
        break;
      case 'T*':
        tlm = multiply([1, 0, 0, 1, 0, -gs.tl], tlm);
        tm = tlm;
        break;
      case 'Tj':
        showText(args[0] instanceof PdfString ? [args[0]] : [], i, op);
        break;
      case 'TJ':
        showText(Array.isArray(args[0]) ? args[0] : [], i, op);
        break;
      case "'":
        tlm = multiply([1, 0, 0, 1, 0, -gs.tl], tlm);
        tm = tlm;
        showText(args[0] instanceof PdfString ? [args[0]] : [], i, op);
        break;
      case '"':
        gs.tw = num(0);
        gs.tc = num(1);
        tlm = multiply([1, 0, 0, 1, 0, -gs.tl], tlm);
        tm = tlm;
        showText(args[2] instanceof PdfString ? [args[2]] : [], i, op);
        break;
      case 'BMC':
        mcStack.push({ tag: args[0] instanceof PdfName ? args[0].name : '', props: null, start: i });
        break;
      case 'BDC': {
        const tag = args[0] instanceof PdfName ? args[0].name : '';
        let props = null;
        if (args[1] instanceof PdfDictValue) {
          props = {};
          for (const [k, v] of args[1].map) props[k] = v instanceof PdfName ? v.name : v;
        } else if (args[1] instanceof PdfName) {
          props = { ref: args[1].name };
        }
        mcStack.push({ tag, props, start: i });
        break;
      }
      case 'EMC': {
        const mc = mcStack.pop();
        if (mc) model.marked.push({ startOp: mc.start, endOp: i, tag: mc.tag, props: mc.props });
        break;
      }
      case 'm':
        lastPoint = subpathStart = addPathPoint(i, num(0), num(1), true);
        break;
      case 'l': {
        const p = addPathPoint(i, num(0), num(1));
        addSegment(lastPoint, p);
        lastPoint = p;
        break;
      }
      case 'h':
        addSegment(lastPoint, subpathStart);
        lastPoint = subpathStart;
        if (subpaths.length) subpaths[subpaths.length - 1].endOp = i;
        break;
      case 'c':
        addPathPoint(i, num(0), num(1));
        addPathPoint(i, num(2), num(3));
        lastPoint = addPathPoint(i, num(4), num(5));
        break;
      case 'v':
      case 'y':
        addPathPoint(i, num(0), num(1));
        lastPoint = addPathPoint(i, num(2), num(3));
        break;
      case 're': {
        const x = num(0);
        const y = num(1);
        const w = num(2);
        const h = num(3);
        const a = addPathPoint(i, x, y, true);
        const c = addPathPoint(i, x + w, y + h);
        const b = addPathPoint(i, x + w, y);
        const d = addPathPoint(i, x, y + h);
        addSegment(a, b);
        addSegment(b, c);
        addSegment(c, d);
        addSegment(d, a);
        lastPoint = subpathStart = a;
        break;
      }
      case 'S':
      case 's':
        recordPath(i, 'stroke');
        break;
      case 'f':
      case 'F':
      case 'f*':
        recordPath(i, 'fill');
        break;
      case 'B':
      case 'B*':
      case 'b':
      case 'b*':
        recordPath(i, 'fillstroke');
        break;
      case 'n':
        endPath(i);
        break;
      case 'W':
      case 'W*':
        clipping = true;
        break;
      case 'BI': {
        const quad = [applyPoint(gs.ctm, 0, 0), applyPoint(gs.ctm, 1, 0), applyPoint(gs.ctm, 1, 1), applyPoint(gs.ctm, 0, 1)];
        painted(boundsOfPoints(quad), true, false);
        model.images.push({
          opIndex: i,
          name: null,
          ref: null,
          inline: true,
          ctm: gs.ctm,
          quad,
          bbox: boundsOfPoints(quad),
          mc: currentMc(),
        });
        break;
      }
      case 'Do': {
        const name = args[0] instanceof PdfName ? args[0].name : null;
        if (!name || !xobjDict) break;
        const ref = xobjDict.get(N(name));
        const xobj = resolve(context, ref);
        if (!(xobj instanceof PDFStream)) break;
        const subtype = nameOf(xobj.dict.get(N('Subtype')));
        if (subtype === 'Image') {
          const quad = [applyPoint(gs.ctm, 0, 0), applyPoint(gs.ctm, 1, 0), applyPoint(gs.ctm, 1, 1), applyPoint(gs.ctm, 0, 1)];
          if (String(get(context, xobj.dict, 'ImageMask')) === 'true') painted(boundsOfPoints(quad), true, false);
          model.images.push({
            opIndex: i,
            name,
            ref: ref instanceof PDFRef ? ref : null,
            stream: xobj,
            inline: false,
            ctm: gs.ctm,
            quad,
            bbox: boundsOfPoints(quad),
            mc: currentMc(),
            // Whatever was drawn below it cannot be seen any more.
            opaque: gs.fillAlpha === 1 && !gs.blend && !gs.masked && !['SMask', 'Mask'].some((k) => get(context, xobj.dict, k)) && String(get(context, xobj.dict, 'ImageMask')) !== 'true',
            width: numberOf(context, xobj.dict.get(N('Width')), 0),
            height: numberOf(context, xobj.dict.get(N('Height')), 0),
          });
        } else if (subtype === 'Form') {
          if (formStack.includes(xobj)) break;
          const matrix = matrixOf(xobj.dict);
          const ctm = multiply(matrix, gs.ctm);
          const box = boxOf(xobj.dict);
          const outside = gs;
          gs = cloneState(gs);
          if (box) clipTo(transformRect(ctm, box));
          const sub = readInside(xobj, { baseCtm: ctm, initialState: gs });
          gs = outside;
          model.forms.push({
            opIndex: i,
            name,
            ref: ref instanceof PDFRef ? ref : refOf(context, xobj),
            stream: xobj,
            matrix,
            ctm: gs.ctm,
            model: sub,
            ownResources: !!getDict(context, xobj.dict, 'Resources'),
            // (on the page)
            box: box && transformRect(ctm, box),
            mc: currentMc(),
          });
        }
        break;
      }
      default:
        break;
    }
  }
  return model;
}

// Flattens text runs of a content model including nested forms.
// Each entry: { run, path: [formOpIndex..., opIndex] }
export function allTextRuns(model, prefix = []) {
  const out = [];
  if (!model) return out;
  for (const run of model.textRuns) out.push({ run, path: [...prefix, run.opIndex] });
  for (const f of model.forms) out.push(...allTextRuns(f.model, [...prefix, f.opIndex]));
  return out;
}

export function allImages(model, prefix = []) {
  const out = [];
  if (!model) return out;
  for (const img of model.images) out.push({ image: img, path: [...prefix, img.opIndex] });
  for (const f of model.forms) out.push(...allImages(f.model, [...prefix, f.opIndex]));
  return out;
}

export function allPaths(model, prefix = []) {
  const out = [];
  if (!model) return out;
  for (const p of model.paths) out.push({ pathItem: p, path: [...prefix, p.endOp] });
  for (const f of model.forms) out.push(...allPaths(f.model, [...prefix, f.opIndex]));
  return out;
}

export function runText(run) {
  // Rough text decoding for debugging (single-byte codes as Latin-1).
  let s = '';
  for (const g of run.glyphs) s += g.len === 1 ? String.fromCharCode(g.code) : '�';
  return s;
}
