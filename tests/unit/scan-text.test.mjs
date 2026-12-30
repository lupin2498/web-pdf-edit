// Editing a line of a scanned page: which words are written anew and where
// the words of the line go (src/core/scan-text.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffWords, isDots, layoutEdit, lineAlignment, splitLine, splitWords } from '../../src/core/scan-text.js';

// Letters 10 wide with 1 of white on either side, "i" half of it, spaces 5.
const EM = 20;
const SPACE = 5;
const advance = (t) => [...t].reduce((s, c) => s + (c === ' ' ? SPACE : c === 'i' ? 5 : 10), 0);
const ink = (t) => ({ left: 1, width: advance(t) - 2, right: 1, style: 's' });
function lineOf(text, { gap = SPACE, left = 100, limit = 1000, align = 'left', ...more } = {}) {
  let u = left;
  const words = splitWords(text).map((t) => {
    const w = isDots(t) ? { t, u0: u, u1: u + t.length * 4 } : { t, u0: u + 1, u1: u + advance(t) - 1 };
    u = (isDots(t) ? w.u1 : w.u1 + 1) + gap;
    return w;
  });
  return { words, em: EM, space: SPACE, slope: 0, align, limit, ...more };
}
const change = (line, text, more) => layoutEdit(line, text, ink, more);
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.01, `${what || ''} ${a} is not ${b}`);
/** What is on the paper after a plan: [{ t, u0, u1 }] from left to right. */
const written = (line, plan) =>
  plan.order.map((o) => {
    if (typeof o === 'number') {
      const du = new Map(plan.move).get(o) || 0;
      return { t: line.words[o].t, u0: line.words[o].u0 + du, u1: line.words[o].u1 + du };
    }
    if (o.dots !== undefined) return { t: '.'.repeat(o.n), dots: o.dots };
    const p = plan.pieces[o.piece];
    return { t: p.text, u0: p.u, u1: p.u + p.width };
  });
const read = (line, plan) => written(line, plan).map((w) => w.t).join(' ');

test('a text that was not changed changes nothing', () => {
  const line = lineOf('Số tiền là 25 đồng');
  assert.equal(change(line, 'Số tiền là 25 đồng'), null);
  // (nor do other spaces, or letters with their accents written apart)
  assert.equal(change(line, ' Số  tiền\u00a0là 25\nđồng '.normalize('NFD')), null);
});

test('only the word that was changed is written anew', () => {
  const line = lineOf('Số tiền là 25 đồng');
  const plan = change(line, 'Số tiền là 26 đồng');
  assert.deepEqual([plan.erase, plan.move, plan.cut, plan.order], [[3], [], [], [0, 1, 2, { piece: 0 }, 4]]);
  assert.deepEqual(plan.pieces, [{ text: '26', origin: line.words[3].u0 - 1, u: line.words[3].u0, width: 18, style: 's' }]);
  assert.equal(plan.overflow, 0);
  // One that is a little narrower: the gaps beside it take up the difference.
  const narrow = change(line, 'Số tiền là 2i đồng');
  assert.deepEqual(narrow.move, []);
  near(narrow.pieces[0].origin, line.words[3].u0 - 1 + 2.5);
});

test('words after a longer or shorter one move, their gaps stay', () => {
  const line = lineOf('Số tiền là 25 đồng chẵn');
  assert.deepEqual(change(line, 'Số tiền là 25.000 đồng chẵn').move, [[4, 40], [5, 40]]);
  assert.deepEqual(change(line, 'Số tiền là 2 đồng chẵn').move, [[4, -10], [5, -10]]);
  assert.deepEqual(change(line, 'Số tiền là đồng chẵn').move, [[4, -25], [5, -25]]);
  // Words put in, at the start as well.
  const more = change(line, 'Tổng số tiền là 25 đồng chẵn');
  assert.deepEqual([more.erase, more.pieces.map((p) => p.text)], [[0], ['Tổng số']]);
  near(more.left, line.words[0].u0);
  const end = change(line, 'Số tiền là 25 đồng chẵn /.');
  assert.deepEqual([end.erase, end.move, end.pieces.map((p) => p.text)], [[], [], ['/.']]);
  near(end.pieces[0].origin, line.words[5].u1 + 1 + SPACE);
});

test('a line can be emptied', () => {
  const plan = change(lineOf('Số tiền'), '');
  assert.deepEqual([plan.erase, plan.order, plan.pieces, plan.overflow], [[0, 1], [], [], 0]);
});

test('a justified line ends where it ended', () => {
  const line = lineOf('các bên thống nhất ký hợp đồng này', { gap: 10, align: 'justify' });
  line.limit = line.words[7].u1;
  for (const text of ['các bên thống nhất và ký hợp đồng này', 'các bên nhất trí ký hợp đồng này', 'các bên thống nhất ký hợp đồng', 'hai bên thống nhất ký hợp đồng ii', 'bên thống nhất ký hợp đồng này']) {
    const plan = change(line, text);
    assert.equal(read(line, plan), text);
    near(plan.left, line.words[0].u0, text);
    near(plan.right, line.words[7].u1, text);
    near(plan.overflow, 0, text);
  }
  // What cannot fit is told, and the words are not pushed into each other.
  const long = change(line, 'các bên thống nhất ký kết thêm hợp đồng này');
  const at = written(line, long);
  assert.ok(long.overflow > 10);
  for (let i = 1; i < at.length; i++) assert.ok(at[i].u0 > at[i - 1].u1);
});

test('a centred line stays in the middle, one at the right at the right', () => {
  const title = lineOf('BIÊN BẢN HỌP', { align: 'center', left: 300, start: 100, limit: 700 });
  const middle = (title.words[0].u0 + title.words[2].u1) / 2;
  for (const text of ['BIÊN BẢN HỌP GIAO BAN THÁNG', 'BIÊN BẢN', 'BIÊN BẢN GIAO HÀNG']) {
    const plan = change(title, text);
    near((plan.left + plan.right) / 2, middle, text);
    assert.equal(plan.overflow, 0);
  }
  // Longer than the room on one side: it is moved into the page.
  const long = change(title, 'BIÊN BẢN HỌP GIAO BAN THÁNG MƯỜI HAI NĂM HAI NGHÌN KHÔNG TRĂM');
  assert.ok(long.left >= 100 && long.right <= 700.01, `${long.left} ${long.right}`);
  const date = lineOf('ngày 5 tháng 6', { align: 'right', left: 500, start: 100 });
  for (const text of ['ngày 15 tháng 10', 'ngày 5', 'tháng 6']) near(change(date, text).right, date.words[3].u1, text);
  // One at the left starts where it started.
  const item = lineOf('- Số tiền là 25 đồng');
  for (const text of ['Số tiền là 25 đồng', '- Số tiền là 25', '1. Số tiền']) near(change(item, text).left, item.words[0].u0, text);
});

test('a text too long for its place says by how much', () => {
  const cell = lineOf('02 chiếc', { limit: 190 });
  assert.equal(change(cell, '12 chiếc').overflow, 0);
  const plan = change(cell, '02 chiếc máy bơm');
  near(plan.overflow, plan.right - 190);
  assert.ok(plan.overflow > 20);
});

test('a changed style writes the whole line anew', () => {
  const plan = change(lineOf('Số tiền là 25 đồng'), 'Số tiền là 25 đồng', { whole: true });
  assert.deepEqual([plan.erase, plan.move, plan.pieces.map((p) => p.text)], [[0, 1, 2, 3, 4], [], ['Số tiền là 25 đồng']]);
  // On a page that was scanned at an angle a long text is cut into parts.
  const leaning = change(lineOf('Số tiền là 25 đồng', { slope: 0.02 }), 'Số tiền là 25 đồng', { whole: true });
  assert.ok(leaning.pieces.length > 1);
  assert.equal(leaning.pieces.map((p) => p.text).join(' '), 'Số tiền là 25 đồng');
});

test('whatever is typed is what the line says then, from left to right', () => {
  let seed = 7;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const some = ['Ông', 'Bà', 'là', '25', 'chiếc', 'i', 'đồng', 'ngày', '1.000.000', 'và'];
  const list = (n) => Array.from({ length: n }, () => some[random(some.length)]);
  for (let round = 0; round < 400; round++) {
    const words = list(1 + random(9));
    const line = lineOf(words.join(' '), { align: ['left', 'justify', 'center', 'right'][random(4)], gap: 4 + random(6), start: 20 });
    const now = words.flatMap((w) => (random(5) ? [w] : random(2) ? [] : list(1 + random(2))));
    const plan = change(line, now.join(' '));
    if (!plan) {
      assert.equal(now.join(' '), words.join(' '));
      continue;
    }
    const at = written(line, plan);
    assert.equal(at.map((w) => w.t).join(' '), now.join(' '));
    for (let i = 1; i < at.length; i++) assert.ok(at[i].u0 > at[i - 1].u1 - 0.01, `${words.join(' ')} -> ${now.join(' ')}`);
    // Every old word is kept, moved or erased, once.
    assert.deepEqual([...plan.erase, ...plan.order.filter((o) => typeof o === 'number')].sort((a, b) => a - b), words.map((_, i) => i));
  }
});

const FORM = `Họ và tên: ${'.'.repeat(50)} Ngày sinh: ${'.'.repeat(20)}`;

test('what is typed in front of a dotted line is written on it, and what follows stays', () => {
  const line = lineOf(FORM);
  const [name, birth] = [line.words[3], line.words[6]];
  const plan = change(line, FORM.replace(': .', ': Nam .'));
  assert.deepEqual([plan.erase, plan.move, plan.pieces.map((p) => p.text)], [[], [], ['Nam']]);
  assert.ok(plan.pieces[0].u >= name.u0 && plan.pieces[0].u < name.u0 + EM * 0.3);
  // The dots go where the name stands, the rest of them is still there.
  const [[index, from, to]] = plan.cut;
  assert.equal(plan.cut.length, 1);
  assert.equal(index, 3);
  near(from, name.u0);
  assert.ok(to >= plan.pieces[0].u + plan.pieces[0].width && to < name.u1);
  assert.match(read(line, plan), /^Họ và tên: Nam \.{30,45} Ngày sinh: \.{20}$/);
  // Both at once; the dots that were typed over may have been deleted or not.
  for (const text of ['Họ và tên: Nguyễn Văn An .... Ngày sinh: 1/2 ....', FORM.replace(': .', ': Nguyễn Văn An .').replace('sinh: ', 'sinh: 1/2 ')]) {
    const both = change(line, text);
    assert.match(read(line, both), /^Họ và tên: Nguyễn Văn An \.+ Ngày sinh: 1\/2 \.+$/);
    assert.ok(both.pieces[1].u >= birth.u0);
    assert.deepEqual([both.erase, both.move], [[], []]);
  }
  // A name longer than the dots pushes what follows.
  const long = change(line, 'Họ và tên: Công Tằng Tôn Nữ Thị Kim Ngân Ngày sinh: ....................');
  const at = written(line, long);
  assert.equal(read(line, long).replace(/\.{4,}/, '…'), 'Họ và tên: Công Tằng Tôn Nữ Thị Kim Ngân Ngày sinh: …');
  assert.ok(at[4].u0 > at[3].u1);
});

test('text typed into the middle of the dots stands there', () => {
  const line = lineOf('Tên: ....................');
  const dots = line.words[1];
  const plan = change(line, 'Tên: ......Nam..............');
  const pitch = (dots.u1 - dots.u0) / 19.4;
  assert.ok(Math.abs(plan.pieces[0].u - (dots.u0 + 6 * pitch)) < EM * 0.3);
  assert.equal(plan.cut.length, 1);
  assert.match(read(line, plan), /^Tên: \.{6} Nam \.{4,}$/);
  assert.equal(change(line, 'Tên: ....................'), null);
});

test('the words of two lists are compared', () => {
  const [a, b] = ['các bên cùng ký hợp đồng này'.split(' '), 'hai bên ký hợp đồng này hôm nay'.split(' ')];
  const parts = diffWords(a, b);
  assert.deepEqual(parts, [
    { drop: [0, 1], add: [0, 1] },
    { keep: [1, 2], at: [1, 2] },
    { drop: [2, 3], add: [2, 2] },
    { keep: [3, 7], at: [2, 6] },
    { drop: [7, 7], add: [6, 8] },
  ]);
  assert.deepEqual(diffWords([], []), []);
});

test('a line over several columns is several lines', () => {
  const cut = (words, rules) => splitLine(words, { em: EM, rules }).map((p) => p.map((w) => w.t).join(' '));
  const { words } = lineOf('Bơm nước');
  const next = lineOf('02 chiếc', { left: 260 }).words;
  assert.deepEqual(cut([...words, ...next]), ['Bơm nước', '02 chiếc']);
  // The rule of a table cuts also where the words are close to each other.
  const close = lineOf('Bơm nước 02 chiếc').words;
  assert.deepEqual(cut(close), ['Bơm nước 02 chiếc']);
  assert.deepEqual(cut(close, [(close[1].u1 + close[2].u0) / 2]), ['Bơm nước', '02 chiếc']);
  // The wide gaps of a justified line do not.
  assert.deepEqual(cut(lineOf('nhất là khi nó thưa', { gap: 36 }).words), ['nhất là khi nó thưa']);
});

test('how a line stands in its column', () => {
  const page = { left: 100, right: 700 };
  const full = { left: 100, right: 700 };
  assert.equal(lineAlignment(full, [{ left: 130, right: 700 }, { left: 100, right: 400 }], EM, page), 'justify');
  assert.equal(lineAlignment({ left: 100, right: 400 }, [full, full], EM, page), 'left');
  assert.equal(lineAlignment({ left: 300, right: 500 }, [], EM, page), 'center');
  assert.equal(lineAlignment({ left: 300, right: 420 }, [], EM, page), 'left');
  assert.equal(lineAlignment({ left: 480, right: 620 }, [{ left: 450, right: 650 }], EM, page), 'center');
});
