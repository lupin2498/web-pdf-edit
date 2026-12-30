#!/usr/bin/env python3
"""Draws the scanned test page and stores it the ways scanners do.

    python3 tests/fixtures/make-scans.py        (Pillow; jbig2enc's `jbig2`)
    python3 tests/fixtures/make-scans.py form   (only the form; Pillow)

The pages are made up: no real document, person or number. The files are
committed (tests/fixtures/scan-*.pdf), the tests do not run this script.

scan-bw.pdf      black and white, CCITT group 4 (/ImageMask false)
scan-color.pdf   tinted paper and a red stamp, a JPEG inside Flate
scan-jbig2.pdf   black and white, JBIG2
scan-jpx.pdf     JPEG 2000
scan-form.pdf    a form with dotted lines and a table of single digits, CCITT
"""
import io
import random
import struct
import subprocess
import sys
import tempfile
import zlib
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
FONTS = HERE.parent.parent / 'src' / 'assets' / 'fonts'
DPI = 200
W_PT, H_PT = 480, 372
FORM_H = 206
S = 3  # drawn larger, then shrunk: soft edges as from a scanner


def px(pt):
    return pt * DPI / 72 * S


def font(style, size):
    return ImageFont.truetype(str(FONTS / f'LiberationSerif-{style}.ttf'), round(px(size)))


def draw_page():
    img = Image.new('L', (round(px(W_PT)), round(px(H_PT))), 0)
    d = ImageDraw.Draw(img)

    def text(x, y, s, style='Regular', size=12, anchor='ls'):
        d.text((px(x), px(y)), s, font=font(style, size), fill=255, anchor=anchor)

    def justified(x0, x1, y, s, style='Regular', size=12):
        f = font(style, size)
        words = s.split(' ')
        gap = (px(x1 - x0) - sum(f.getlength(w) for w in words)) / (len(words) - 1)
        x = px(x0)
        for w in words:
            d.text((x, px(y)), w, font=f, fill=255, anchor='ls')
            x += f.getlength(w) + gap

    text(240, 34, 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', 'Bold', 12, 'ms')
    text(240, 52, 'Độc lập - Tự do - Hạnh phúc', 'Bold', 13, 'ms')
    d.line([(px(165), px(57)), (px(315), px(57))], fill=255, width=round(px(0.6)))
    text(40, 82, 'Số: 125/QĐ-VP')
    text(440, 82, 'Hà Nội, ngày 12 tháng 3 năm 2024', 'Italic', 12, 'rs')
    text(240, 112, 'QUYẾT ĐỊNH', 'Bold', 14, 'ms')
    text(64, 138, 'Căn cứ Quy chế làm việc ngày 19 tháng 6 năm 2015;', 'Italic')
    text(64, 162, 'Điều 1. Nội dung', 'Bold')
    justified(64, 440, 184, 'Phê duyệt dự toán kinh phí mua sắm thiết bị văn phòng với tổng')
    justified(40, 440, 202, 'số tiền là 25.000.000 đồng, thời gian thực hiện trong quý II, nguồn')
    text(40, 220, 'vốn lấy từ quỹ phát triển của đơn vị.')
    text(64, 244, 'Điều 2. Hiệu lực thi hành', 'Bold')
    # A small table.
    xs, ys = [40, 80, 290, 440], [262, 284, 306, 328]
    for y in ys:
        d.line([(px(xs[0]), px(y)), (px(xs[-1]), px(y))], fill=255, width=round(px(0.5)))
    for x in xs:
        d.line([(px(x), px(ys[0])), (px(x), px(ys[-1]))], fill=255, width=round(px(0.5)))
    for x, s in ((60, 'STT'), (185, 'Tên thiết bị'), (365, 'Số lượng')):
        text(x, 277, s, 'Bold', 12, 'ms')
    for y, row in ((299, ('01', 'Máy in khổ lớn', '02 chiếc')), (321, ('02', 'Bàn làm việc', '15 chiếc'))):
        text(60, y, row[0], anchor='ms')
        text(88, y, row[1])
        text(365, y, row[2], anchor='ms')
    text(240, 352, '- 1 -', 'Regular', 11, 'ms')
    return img


def draw_form():
    img = Image.new('L', (round(px(W_PT)), round(px(FORM_H))), 0)
    d = ImageDraw.Draw(img)

    def text(x, y, s, style='Regular', size=12, anchor='ls'):
        d.text((px(x), px(y)), s, font=font(style, size), fill=255, anchor=anchor)

    def field(x0, x1, y, label):
        """A label and dots up to x1."""
        f = font('Regular', 12)
        text(x0, y, label)
        x, dot = px(x0) + f.getlength(label + ' '), f.getlength('.')
        text(x / px(1), y, '.' * int((px(x1) - x) / dot))

    text(240, 34, 'GIẤY ĐỀ NGHỊ CẤP VẬT TƯ', 'Bold', 14, 'ms')
    field(40, 440, 64, 'Họ và tên:')
    field(40, 230, 84, 'Ngày sinh:')
    field(236, 440, 84, 'Đơn vị:')
    field(40, 440, 104, 'Lý do:')
    xs, ys = [40, 80, 290, 440], [122, 144, 166, 188]
    for y in ys:
        d.line([(px(xs[0]), px(y)), (px(xs[-1]), px(y))], fill=255, width=round(px(0.5)))
    for x in xs:
        d.line([(px(x), px(ys[0])), (px(x), px(ys[-1]))], fill=255, width=round(px(0.5)))
    for x, s in ((60, 'STT'), (185, 'Tên vật tư'), (365, 'Số lượng')):
        text(x, 137, s, 'Bold', 12, 'ms')
    for y, row in ((159, ('1', 'Giấy in khổ nhỏ', '5')), (181, ('2', 'Bút bi màu xanh', '8'))):
        text(60, y, row[0], anchor='ms')
        text(88, y, row[1])
        text(365, y, row[2], anchor='ms')
    return img


def scanned(ink, height=H_PT):
    """Turned by a quarter of a degree, shrunk to 200 dpi, a little blurred."""
    ink = ink.rotate(0.25, Image.BICUBIC)
    ink = ink.resize((round(W_PT * DPI / 72), round(height * DPI / 72)), Image.LANCZOS)
    return ink.filter(ImageFilter.GaussianBlur(0.6))


def noise(size, spread, seed):
    rnd = random.Random(seed)
    data = bytes(max(0, min(255, round(rnd.gauss(128, spread)))) for _ in range(size[0] * size[1]))
    return Image.frombytes('L', size, data).filter(ImageFilter.GaussianBlur(0.7))


def pdf(path, image_dict, data, height=H_PT):
    objs = [
        b'<< /Type /Catalog /Pages 2 0 R >>',
        b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {W_PT} {height}] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>'.encode(),
    ]
    content = f'q {W_PT} 0 0 {height} 0 0 cm /Im0 Do Q'.encode()
    objs.append(b'<< /Length %d >>\nstream\n' % len(content) + content + b'\nendstream')
    objs.append(f'<< /Type /XObject /Subtype /Image {image_dict} /Length {len(data)} >>\nstream\n'.encode() + data + b'\nendstream')
    out = io.BytesIO()
    out.write(b'%PDF-1.6\n%\xe2\xe3\xcf\xd3\n')
    offsets = []
    for i, o in enumerate(objs):
        offsets.append(out.tell())
        out.write(b'%d 0 obj\n' % (i + 1) + o + b'\nendobj\n')
    start = out.tell()
    out.write(b'xref\n0 %d\n0000000000 65535 f \n' % (len(objs) + 1))
    for o in offsets:
        out.write(b'%010d 00000 n \n' % o)
    out.write(b'trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n' % (len(objs) + 1, start))
    Path(path).write_bytes(out.getvalue())
    print(path, len(out.getvalue()))


def group4(img):
    """The strip of a TIFF file written by libtiff is the bare CCITT data."""
    buf = io.BytesIO()
    img.save(buf, 'TIFF', compression='group4', strip_size=1 << 30)
    tif = Image.open(io.BytesIO(buf.getvalue()))
    off, size = tif.tag_v2[273], tif.tag_v2[279]
    assert len(off) == 1
    raw = buf.getvalue()[off[0]:off[0] + size[0]]
    if tif.tag_v2.get(266, 1) == 2:
        raw = bytes(int(f'{b:08b}'[::-1], 2) for b in raw)
    return raw, tif.tag_v2[262]


def black_and_white(path, ink, height=H_PT):
    w, h = ink.size
    grain = noise(ink.size, 26, 7)
    bw = ImageChops.add(ink, grain, 1, -128).point(lambda v: 0 if v > 118 else 255).convert('1', dither=Image.NONE)
    raw, photometric = group4(bw)
    black = 'true' if photometric == 1 else 'false'
    pdf(path, f'/Width {w} /Height {h} /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /CCITTFaxDecode /DecodeParms << /K -1 /Columns {w} /Rows {h} /BlackIs1 {black} >>', raw, height)
    return bw


def main():
    black_and_white(HERE / 'scan-form.pdf', scanned(draw_form(), FORM_H), FORM_H)
    if sys.argv[1:] == ['form']:
        return
    ink = scanned(draw_page())
    w, h = ink.size
    size = f'/Width {w} /Height {h}'
    bw = black_and_white(HERE / 'scan-bw.pdf', ink)
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp) / 'page.pbm'
        bw.save(p)
        data = subprocess.run(['jbig2', '-p', str(p)], check=True, capture_output=True).stdout
    pdf(HERE / 'scan-jbig2.pdf', f'{size} /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /JBIG2Decode', data)
    # In colour: paper that is not white, a grey ink, a red stamp over a line.
    paper = Image.new('RGB', ink.size, (244, 240, 228))
    shade = noise(ink.size, 9, 3)
    page = Image.composite(Image.new('RGB', ink.size, (38, 38, 44)), paper, ink)
    stamp = Image.new('L', (w * 2, h * 2), 0)
    d = ImageDraw.Draw(stamp)
    k = DPI / 72 * 2
    cx, cy, r = 395 * k, 300 * k, 36 * k
    for rr, width in ((r, 2.2 * k), (r - 5 * k, 1 * k)):
        d.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), outline=255, width=round(width))
    star = ImageFont.truetype(str(FONTS / 'LiberationSans-Bold.ttf'), round(9 * k))
    d.text((cx, cy), 'ĐƠN VỊ MẪU', font=star, fill=255, anchor='mm')
    stamp = stamp.rotate(-12, center=(cx, cy)).resize((w, h), Image.LANCZOS)
    page = ImageChops.multiply(page, Image.composite(Image.new('RGB', page.size, (214, 40, 52)), Image.new('RGB', page.size, (255, 255, 255)), stamp))
    page = ImageChops.add(page, Image.merge('RGB', (shade, shade, shade)), 1, -128)
    buf = io.BytesIO()
    page.save(buf, 'JPEG', quality=72, subsampling=2)
    pdf(HERE / 'scan-color.pdf', f'{size} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/FlateDecode /DCTDecode]', zlib.compress(buf.getvalue(), 9))
    buf = io.BytesIO()
    page.save(buf, 'JPEG2000', quality_mode='rates', quality_layers=[24], irreversible=True)
    pdf(HERE / 'scan-jpx.pdf', f'{size} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /JPXDecode', buf.getvalue())


if __name__ == '__main__':
    main()
