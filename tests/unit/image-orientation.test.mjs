// EXIF orientation of JPEG files (phone photos store their rotation there).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { jpegOrientation, jpegAsStored } from '../../src/renderer/js/doc/image-tools.js';
import { ROOT } from './helpers.mjs';

const SOI = [0xff, 0xd8];
const SOS = [0xff, 0xda, 0x00, 0x02];

function segment(marker, payload) {
  const len = payload.length + 2;
  return [0xff, marker, len >> 8, len & 255, ...payload];
}

/** APP1 Exif segment with an IFD0 holding the given tags ([tag, value] pairs). */
function exif(tags, { littleEndian = false, prefixTags = [] } = {}) {
  const u16 = (v) => (littleEndian ? [v & 255, v >> 8] : [v >> 8, v & 255]);
  const u32 = (v) => (littleEndian ? [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24] : [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255]);
  const all = [...prefixTags, ...tags];
  const entries = all.flatMap(([tag, value]) => [...u16(tag), ...u16(3), ...u32(1), ...u16(value), 0, 0]);
  const tiff = [...(littleEndian ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8), ...u16(all.length), ...entries, ...u32(0)];
  return segment(0xe1, [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]);
}

const jpeg = (...segments) => new Uint8Array([...SOI, ...segments.flat(), ...SOS, 1, 2, 3, 0xff, 0xd9]);
const jfif = segment(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);

test('reads the orientation in both byte orders, after other segments and tags', () => {
  for (const v of [1, 2, 3, 4, 5, 6, 7, 8]) {
    assert.equal(jpegOrientation(jpeg(exif([[0x0112, v]]))), v, `big endian ${v}`);
    assert.equal(jpegOrientation(jpeg(jfif, exif([[0x0112, v]], { littleEndian: true }))), v, `little endian ${v}`);
  }
  // Make and model tags before the orientation.
  assert.equal(jpegOrientation(jpeg(jfif, exif([[0x0112, 6]], { prefixTags: [[0x010f, 0], [0x0110, 0]] }))), 6);
});

test('files without a usable orientation count as upright', () => {
  assert.equal(jpegOrientation(jpeg(jfif)), 1);
  assert.equal(jpegOrientation(jpeg(exif([[0x0100, 640]]))), 1);
  assert.equal(jpegOrientation(jpeg(exif([[0x0112, 9]]))), 1);
  assert.equal(jpegOrientation(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), 1);
  assert.equal(jpegOrientation(new Uint8Array([])), 1);
  // Cut off in the middle of the EXIF block.
  assert.equal(jpegOrientation(jpeg(exif([[0x0112, 6]])).subarray(0, 20)), 1);
  // The fixture photo of the test suite.
  assert.equal(jpegOrientation(new Uint8Array(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'sample.jpg')))), 1);
});

test('a JPEG taken out of a PDF is marked to be shown as stored', () => {
  for (const littleEndian of [false, true]) {
    const src = jpeg(jfif, exif([[0x0112, 6]], { littleEndian, prefixTags: [[0x010f, 0]] }));
    const out = jpegAsStored(src);
    assert.equal(jpegOrientation(out), 1);
    assert.equal(jpegOrientation(src), 6, 'the original bytes are left alone');
    // Only the orientation value changes.
    assert.equal(out.length, src.length);
    assert.equal([...out].filter((b, i) => b !== src[i]).length, 1);
  }
  const plain = jpeg(jfif);
  assert.equal(jpegAsStored(plain), plain);
  assert.equal(jpegAsStored(jpeg(exif([[0x0112, 1]]))).length, jpeg(exif([[0x0112, 1]])).length);
});
