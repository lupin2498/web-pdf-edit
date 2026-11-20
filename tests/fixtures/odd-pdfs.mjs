// PDF files that are damaged, strange or very large, written byte by byte
// (a PDF library would refuse to produce most of them).
import zlib from 'node:zlib';

const enc = (s) => Buffer.from(s, 'latin1');

/**
 * Puts objects (numbered from 1) together into a PDF file with a correct
 * cross-reference table, or with one that is wrong on purpose:
 *   xref  'ok' | 'none' | 'bad-offsets' | 'bad-startxref'
 */
export function rawPdf(objects, { xref = 'ok', trailer = '', root = 1 } = {}) {
  const parts = [enc('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n')];
  let pos = parts[0].length;
  const offsets = [];
  objects.forEach((body, i) => {
    offsets.push(pos);
    const chunk = Buffer.concat([enc(`${i + 1} 0 obj\n`), Buffer.isBuffer(body) ? body : enc(body), enc('\nendobj\n')]);
    parts.push(chunk);
    pos += chunk.length;
  });
  if (xref === 'none') return Buffer.concat(parts);
  const n = objects.length + 1;
  let table = `xref\n0 ${n}\n0000000000 65535 f \n`;
  for (const o of offsets) table += `${String(xref === 'bad-offsets' ? o + 7 : o).padStart(10, '0')} 00000 n \n`;
  const start = xref === 'bad-startxref' ? pos + 100000 : pos;
  parts.push(enc(`${table}trailer\n<< /Size ${n} /Root ${root} 0 R ${trailer}>>\nstartxref\n${start}\n%%EOF\n`));
  return Buffer.concat(parts);
}

export const stream = (data, dict = '') => {
  const d = Buffer.isBuffer(data) ? data : enc(data);
  return Buffer.concat([enc(`<< /Length ${d.length} ${dict}>>\nstream\n`), d, enc('\nendstream')]);
};

const FONT = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
export const TEXT = 'Readable text';
const DRAW = `BT /F1 24 Tf 72 720 Td (${TEXT}) Tj ET`;
const page = (extra = '', box = '[0 0 595 842]') => `<< /Type /Page /Parent 2 0 R /MediaBox ${box} /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> ${extra}>>`;
/** One page with a line of text; `over` replaces objects by number, `more` adds objects from number 6. */
const base = (over = {}) => [over[1] || '<< /Type /Catalog /Pages 2 0 R >>', over[2] || '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', over[3] || page(), over[4] || stream(DRAW), over[5] || FONT, ...(over.more || [])];

/** A valid file of `count` pages of text ("Page 7 of 1500"). */
export function manyPages(count) {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '', FONT];
  const kids = [];
  for (let i = 0; i < count; i++) {
    kids.push(`${objs.length + 1} 0 R`);
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${objs.length + 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
    objs.push(stream(`BT /F1 24 Tf 72 720 Td (Page ${i + 1} of ${count}) Tj ET`));
  }
  objs[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${count} >>`;
  return rawPdf(objs);
}

/**
 * A valid file that looks like a scan: every page is one uncompressed gray
 * picture of `side` x `side` pixels (about side * side bytes a page).
 */
export function scanLike(count, side = 1448) {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '', FONT];
  const kids = [];
  for (let i = 0; i < count; i++) {
    const no = objs.length + 1;
    kids.push(`${no} 0 R`);
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${no + 1} 0 R /Resources << /Font << /F1 3 0 R >> /XObject << /Im ${no + 2} 0 R >> >> >>`);
    objs.push(stream(`q 595 0 0 842 0 0 cm /Im Do Q BT /F1 24 Tf 72 720 Td (Scan ${i + 1}) Tj ET`));
    const img = Buffer.alloc(side * side, 200 + (i % 50));
    for (let k = 0; k < img.length; k += 997) img[k] = (k * 31 + i) & 0xff;
    objs.push(stream(img, `/Type /XObject /Subtype /Image /Width ${side} /Height ${side} /ColorSpace /DeviceGray /BitsPerComponent 8 `));
  }
  objs[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${count} >>`;
  return rawPdf(objs);
}

/** A page whose drawing takes pdf.js a very long time (50,000 graphics states that are never closed). */
export const slowPage = () => rawPdf(base({ 4: stream('q '.repeat(50000) + DRAW) }));

const ID = '/ID [<00112233445566778899aabbccddeeff> <00112233445566778899aabbccddeeff>] ';

/** Files no PDF reader can do anything with: name -> bytes. */
export function notPdf() {
  const ten = manyPages(10);
  return {
    'empty.pdf': Buffer.alloc(0),
    'text-renamed.pdf': enc('Day la mot tep van ban, khong phai PDF.\n'.repeat(50)),
    'header-only.pdf': enc('%PDF-1.7\n'),
    'zip-renamed.pdf': Buffer.concat([enc('PK\x03\x04'), Buffer.alloc(2000, 7)]),
    'cut-in-the-middle.pdf': ten.subarray(0, Math.floor(ten.length / 2)),
    'cut-before-the-end.pdf': ten.subarray(0, ten.length - 300),
    'no-xref-no-trailer.pdf': rawPdf(base(), { xref: 'none' }),
    'no-page-tree.pdf': rawPdf(base({ 1: '<< /Type /Catalog >>' })),
    'no-catalog.pdf': rawPdf(base(), { root: 99 }),
  };
}

/** Files with a structure pdf.js gives up on (it reports them as unknown errors). */
export function unreadable() {
  return {
    'page-tree-loop.pdf': rawPdf(base({ 2: '<< /Type /Pages /Kids [2 0 R 3 0 R] /Count 2 >>' })),
    'page-tree-parent-loop.pdf': rawPdf(base({ 2: '<< /Type /Pages /Kids [6 0 R] /Count 1 >>', more: ['<< /Type /Pages /Parent 2 0 R /Kids [2 0 R 3 0 R] /Count 1 >>'] })),
    'unknown-encryption.pdf': rawPdf(base({ more: ['<< /Filter /FooSecurity /V 9 /R 9 /Length 512 >>'] }), { trailer: `/Encrypt 6 0 R ${ID}` }),
  };
}

/** Files that say they have no pages. */
export function noPages() {
  return {
    'zero-pages.pdf': rawPdf(base({ 2: '<< /Type /Pages /Kids [] /Count 0 >>' })),
    'negative-page-count.pdf': rawPdf(base({ 2: '<< /Type /Pages /Kids [3 0 R] /Count -5 >>' })),
  };
}

/** Damaged or strange files that still open: they must be editable and downloadable. */
export function repairable() {
  const good = rawPdf(base());
  const prev = good.lastIndexOf('xref\n0 ');
  const deep = '['.repeat(200000) + ']'.repeat(200000);
  const withXObject = (res) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> /XObject << ${res} >> >> >>`;
  return {
    // cross-reference table
    'startxref-points-nowhere.pdf': rawPdf(base(), { xref: 'bad-startxref' }),
    'xref-offsets-wrong.pdf': rawPdf(base(), { xref: 'bad-offsets' }),
    'xref-prev-points-to-itself.pdf': rawPdf(base(), { trailer: `/Prev ${prev} ` }),
    'junk-before-header.pdf': Buffer.concat([enc(`${'\r\n'.repeat(300)}junk junk\n`), good]),
    'zeros-after-the-end.pdf': Buffer.concat([good, Buffer.alloc(8192)]),
    'web-page-after-the-end.pdf': Buffer.concat([good, enc('<!DOCTYPE html>\n<html><head><title>502 Bad Gateway</title></head><body><h1>Bad Gateway</h1></body></html>\n')]),
    // page tree and page sizes
    'page-count-two-billion.pdf': rawPdf(base({ 2: '<< /Type /Pages /Kids [3 0 R] /Count 2000000000 >>' })),
    'page-200-inch-times-1000.pdf': rawPdf(base({ 3: page('', '[0 0 14400000 14400000]') })),
    'page-huge-user-unit.pdf': rawPdf(base({ 3: page('/UserUnit 75000 ', '[0 0 14400 14400]') })),
    'page-box-upside-down.pdf': rawPdf(base({ 3: page('', '[595 842 0 0]') })),
    'page-box-negative-origin.pdf': rawPdf(base({ 3: page('', '[-1000 -1000 -405 -158]') })),
    'page-box-empty.pdf': rawPdf(base({ 3: page('', '[0 0 0 0]') })),
    'page-hair-thin.pdf': rawPdf(base({ 3: page('', '[0 0 0.01 842]') })),
    'page-rotated-45.pdf': rawPdf(base({ 3: page('/Rotate 45 ') })),
    // content
    'unknown-stream-filter.pdf': rawPdf(base({ 4: stream(DRAW, '/Filter /FooDecode ') })),
    'compressed-stream-is-garbage.pdf': rawPdf(base({ 4: stream(Buffer.alloc(300, 0xab), '/Filter /FlateDecode ') })),
    'stream-length-lies.pdf': rawPdf(base({ 4: enc(`<< /Length 999999999 >>\nstream\n${DRAW}\nendstream`) })),
    'content-is-noise.pdf': rawPdf(base({ 4: stream(Buffer.from(Array.from({ length: 4000 }, (_, i) => (i * 131 + 17) % 256))) })),
    'arrays-nested-200000-deep.pdf': rawPdf(base({ 4: stream(`${deep} TJ ${DRAW}`) })),
    'dictionaries-nested-20000-deep.pdf': rawPdf(base({ more: [`${'<< /A '.repeat(20000)}1${' >>'.repeat(20000)}`] })),
    'form-draws-itself.pdf': rawPdf(base({ 3: withXObject('/X 6 0 R'), 4: stream(`${DRAW} /X Do`), more: [stream('/X Do', '/Type /XObject /Subtype /Form /BBox [0 0 595 842] /Resources << /XObject << /X 6 0 R >> >> ')] })),
    'image-claims-60000x60000.pdf': rawPdf(
      base({ 3: withXObject('/I 6 0 R'), 4: stream(`${DRAW} q 500 0 0 500 40 100 cm /I Do Q`), more: [stream(zlib.deflateSync(Buffer.alloc(1000)), '/Type /XObject /Subtype /Image /Width 60000 /Height 60000 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode ')] }),
    ),
    'font-file-is-garbage.pdf': rawPdf(
      base({
        5: '<< /Type /Font /Subtype /TrueType /BaseFont /Broken /FirstChar 32 /LastChar 126 /Widths [] /FontDescriptor 6 0 R >>',
        more: ['<< /Type /FontDescriptor /FontName /Broken /Flags 32 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 /FontFile2 7 0 R >>', stream(Buffer.alloc(2000, 0x5a))],
      }),
    ),
    // bookmarks and notes that point at themselves or at nothing
    'bookmark-is-its-own-child.pdf': rawPdf(base({ 1: '<< /Type /Catalog /Pages 2 0 R /Outlines 6 0 R >>', more: ['<< /Type /Outlines /First 7 0 R /Last 7 0 R /Count 1 >>', '<< /Title (Loop) /Parent 6 0 R /Next 7 0 R /First 7 0 R /Last 7 0 R /Dest [3 0 R /Fit] >>'] })),
    'annotations-are-garbage.pdf': rawPdf(base({ 3: page('/Annots [6 0 R 6 0 R 99 0 R (text) 12] '), more: ['<< /Type /Annot /Subtype /Link /Rect [0 0 1e9 (x)] /A << /S /URI /URI 55 >> >>'] })),
  };
}

/** Files that open (pdf.js repairs what it reads) but cannot be written back by the PDF library. */
export function unwritable() {
  const good = rawPdf(base());
  return {
    'second-broken-trailer-after-the-end.pdf': Buffer.concat([good, enc('\ntrailer junk junk\n')]),
    'page-missing-from-the-file.pdf': rawPdf(base({ 2: '<< /Type /Pages /Kids [3 0 R 77 0 R] /Count 2 >>' })),
    'page-box-is-not-numbers.pdf': rawPdf(base({ 3: page('', '[0 (abc) null /Name]') })),
    'page-without-a-size.pdf': rawPdf(base({ 3: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>' })),
  };
}
