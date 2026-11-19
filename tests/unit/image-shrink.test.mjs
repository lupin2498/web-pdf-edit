// Shrinking pixels for a canvas that cannot hold a picture whole (iOS Safari
// draws nothing on a canvas above 4096 x 4096 pixels).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shrinkImageData, MAX_CANVAS_PIXELS } from '../../src/renderer/js/doc/image-tools.js';

/** RGBA pixels of a picture: left half red, right half blue. */
function halves(width, height) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set(x < width / 2 ? [255, 0, 0, 255] : [0, 0, 255, 255], (y * width + x) * 4);
  }
  return { width, height, data };
}
const pixel = (img, x, y) => [...img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];

test('each new pixel is the average of the pixels it covers', () => {
  const two = shrinkImageData(halves(4, 2), 2, 1);
  assert.deepEqual([two.width, two.height], [2, 1]);
  assert.deepEqual([pixel(two, 0, 0), pixel(two, 1, 0)], [[255, 0, 0, 255], [0, 0, 255, 255]]);
  // Three columns from four: the middle one mixes red and blue.
  const three = shrinkImageData(halves(4, 2), 3, 2);
  assert.deepEqual([pixel(three, 0, 1), pixel(three, 1, 1), pixel(three, 2, 1)], [[255, 0, 0, 255], [128, 0, 128, 255], [0, 0, 255, 255]]);
});

test('a 24 MP photo shrunk to the canvas limit keeps its look', () => {
  const [w, h] = [5712, 4284];
  const scale = Math.sqrt(MAX_CANVAS_PIXELS / (w * h));
  const [nw, nh] = [Math.floor(w * scale), Math.floor(h * scale)];
  assert.ok(nw * nh <= MAX_CANVAS_PIXELS);
  const out = shrinkImageData(halves(w, h), nw, nh);
  assert.deepEqual([out.width, out.height, out.data.length], [nw, nh, nw * nh * 4]);
  for (const y of [0, nh >> 1, nh - 1]) {
    assert.deepEqual(pixel(out, 0, y), [255, 0, 0, 255]);
    assert.deepEqual(pixel(out, nw - 1, y), [0, 0, 255, 255]);
  }
});
