"""Hình cho các chức năng mới (17/12/2026). Chạy: python -X utf8 tao_hinh_4.py"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
H = Path(__file__).parent/'hinh'; W = H/'web'; O = H/'bc'; R = Path(__file__).resolve().parents[2]
B = R/'benchmark/web-edit-2026-12-17'; S = R/'web-demo/public/samples'
F = lambda z: ImageFont.truetype('C:/Windows/Fonts/timesbd.ttf', z)
def shot(src, name, w=1900):
    im = Image.open(W/f'{src}.jpg').convert('RGB'); im.resize((w, round(im.height*w/im.width)), Image.LANCZOS).save(O/f'{name}.jpg', quality=85)
def cut(src, box): im = Image.open(W/f'{src}.jpg').convert('RGB'); return im.crop([int(v*(im.width if i % 2 == 0 else im.height)) for i, v in enumerate(box)])
def row(name, items, h, gap=26, size=30):
    ims = [(i.convert('RGB').resize((round(i.width*h/i.height), h), Image.LANCZOS), t) for i, t in items]; th = size+20
    out = Image.new('RGB', (sum(i.width for i, _ in ims)+gap*(len(ims)-1), h+th), 'white'); d = ImageDraw.Draw(out); x = 0
    for i, t in ims: d.text((x+i.width/2, th/2), t, font=F(size), fill='#111', anchor='mm'); out.paste(i, (x, th)); x += i.width+gap
    out.save(O/f'{name}.jpg', quality=86)
def noi(name, cases, h=430, gap=34): # ảnh gốc đặt đúng chỗ của nó trong khung mới, cạnh kết quả
    cells = []
    for src, res, t in cases:
        a, b = Image.open(src).convert('RGB'), Image.open(B/res).convert('RGB'); k = h/b.height
        bg = Image.new('RGB', b.size, '#d9dde5'); bg.paste(a, ((b.width-a.width)//2, (b.height-a.height)//2))
        cells.append(([i.resize((round(b.width*k), h), Image.LANCZOS) for i in (bg, b)], t))
    th = 46; width = max(sum(i.width for c in cells[r:r+2] for i in c[0])+8*2+gap for r in range(0, len(cells), 2))
    rows = [cells[i:i+2] for i in range(0, len(cells), 2)]; out = Image.new('RGB', (width, len(rows)*(h+th)+14*(len(rows)-1)), 'white'); d = ImageDraw.Draw(out); y = 0
    for r in rows:
        rw = sum(i.width for c in r for i in c[0])+8*len(r)+gap*(len(r)-1); x = (width-rw)//2
        for (a, b), t in r:
            d.text((x+a.width+4, y+th/2), t, font=F(30), fill='#111', anchor='mm'); out.paste(a, (x, y+th)); out.paste(b, (x+a.width+8, y+th)); x += a.width*2+8+gap
        y += h+th+14
    out.save(O/f'{name}.jpg', quality=86)
shot('n1_ba_vung', 'q1'); shot('n2_ket_qua', 'q2', 1300); shot('n5_de_xuat', 'q3')
noi('q4', [(S/'phong-khach.png', 'room-16x9.jpg', 'a) Phòng khách sang 16:9'), (S/'chan-dung.png', 'person-all.jpg', 'b) Chân dung, nới bốn phía'),
           (H/'kq/gen0.png', 'lighthouse-4x5.jpg', 'c) Ngọn hải đăng sang 4:5'), (S/'phong-khach.png', 'room-all.jpg', 'd) Phòng khách, nới bốn phía')])
D = (.728, .09, .982, .985)
row('q5', [(cut('n7_noi', D), 'a) Kế hoạch và chi phí'), (cut('c11_sua_y', D), 'b) Sửa lời'), (cut('c7_tu_choi', D), 'c) Từ chối, nói gián tiếp')], 1150, size=32)
K = H/'kq'
row('q6', [(Image.open(K/'do_sau.png'), 'a) Bản đồ độ sâu'), (Image.open(K/'do_bien.png'), 'b) Dò biên Canny'), (cut('r_svg', (.045, .1, .955, .92)), 'c) Chuyển SVG (nửa phải của khung so sánh)')], 480)
