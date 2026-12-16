"""Ghép ảnh chụp bản web và kết quả chạy thật thành hình cho báo cáo. Chạy: python -X utf8 tao_hinh_3.py"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
H = Path(__file__).parent / 'hinh'; K = H/'kq'; W = H/'web'; O = H/'bc'; O.mkdir(exist_ok=True)
F = lambda z: ImageFont.truetype('C:/Windows/Fonts/timesbd.ttf', z)
op = lambda p: Image.open(p).convert('RGBA')
def flat(im, c='#ffffff'): b = Image.new('RGBA', im.size, c); b.alpha_composite(im); return b.convert('RGB')
def grid(name, items, cols, w=620, h=None, size=30, gap=16, bg=None):
    cell = []
    for f, t in items:
        im = flat(op(f) if not isinstance(f, Image.Image) else f.convert('RGBA'), bg or '#ffffff')
        if h: # cắt giữa theo tỉ lệ ô
            r = w/h; iw, ih = im.size
            if iw/ih > r: nw = int(ih*r); im = im.crop(((iw-nw)//2, 0, (iw+nw)//2, ih))
            else: nh = int(iw/r); im = im.crop((0, 0, iw, nh))
            im = im.resize((w, h), Image.LANCZOS)
        else: im = im.resize((w, round(im.height*w/im.width)), Image.LANCZOS)
        cell.append((im, t))
    rows = [cell[i:i+cols] for i in range(0, len(cell), cols)]; th = size+22
    out = Image.new('RGB', (cols*w+(cols-1)*gap, sum(max(i.height for i, _ in r)+th for r in rows)+gap*(len(rows)-1)), 'white'); d = ImageDraw.Draw(out); y = 0
    for r in rows:
        x = (out.width-(len(r)*w+(len(r)-1)*gap))//2
        for im, t in r:
            d.text((x+w/2, y+th/2), t, font=F(size), fill='#111', anchor='mm'); out.paste(im, (x, y+th)); x += w+gap
        y += max(i.height for i, _ in r)+th+gap
    out.save(O/f'{name}.jpg', quality=86)
def shot(src, name, box=None, w=1900):
    im = Image.open(W/f'{src}.jpg').convert('RGB')
    if box: im = im.crop([int(v*(im.width if i % 2 == 0 else im.height)) for i, v in enumerate(box)])
    if im.width > w: im = im.resize((w, round(im.height*w/im.width)), Image.LANCZOS)
    im.save(O/f'{name}.jpg', quality=85)
def cut(src, box): im = Image.open(W/f'{src}.jpg'); return im.crop([int(v*(im.width if i % 2 == 0 else im.height)) for i, v in enumerate(box)])
S = Path(__file__).resolve().parents[2]/'web-demo/public/samples'
shot('w02_tong_quan', 't1'); shot('w04_sinh_anh', 't2'); shot('w03_ba_vung', 't3'); shot('w05_so_sanh', 't4', w=1400)
grid('t5', [(S/'phong-khach.png', 'a) Ảnh gốc'), (K/'flux3.png', 'b) FLUX.3 Klein: ba thao tác, một lần gọi'), (K/'inpaint.png', 'c) Inpaint FLUX.1 theo mặt nạ: chỉ vùng ghế')], 3, 640)
grid('t6', [(K/f'gen{i}.png', f'seed {2026+i}') for i in range(4)]+[], 4, 480, size=26)
grid('t7', [(K/f'cao_{s}0.png', t) for s, t in (('photorealistic','Photorealistic'),('anime','Anime/Manga'),('pixel','Pixel Art'),('cyberpunk','Cyberpunk'),('icon','Vector Icon'))], 5, 380, size=26)
grid('t8', [(S/'chan-dung.png', 'Ảnh gốc')]+[(K/f'style_{s}.png', t) for s, t in (('anime','Anime'),('3d_pixar','3D Pixar'),('pixel_art','Pixel art'),('cyberpunk','Cyberpunk'),('oil_painting','Tranh sơn dầu'),('sketch','Phác thảo chì'))]+[(K/'thay_nen.png','Thay nền: bãi biển')], 4, 460, 560, size=28)
grid('t9', [(S/'chan-dung.png', 'a) Ảnh gốc'), (flat(op(K/'tach_nen.png'), '#5b7fa8'), 'b) Tách nền'), (K/'tang_net.png', 'c) Tăng nét và tương phản'), (K/'thay_nen.png', 'd) Thay nền')], 4, 460, 560, size=28)
grid('t10', [(K/'do_sau.png', 'a) Bản đồ độ sâu'), (K/'do_bien.png', 'b) Dò biên Canny'), (cut('r_svg', (.045,.1,.955,.92)), 'c) Chuyển SVG (nửa phải)'), (K/'mo_rong.png', 'd) Mở rộng khung')], 2, 700, 525, size=30)
shot('w06_nen', 't11'); 
grid('t12', [(W/'w07_icon.jpg', 'a) Xuất bộ icon'), (W/'w10_hang_loat.jpg', 'b) Nén hàng loạt')], 2, 820, size=32)
shot('w09_ocr', 't13')
grid('t14', [(K/'the-goi-dich-vu.png', 'a) Ảnh giao diện mẫu'), (K/'code_render.png', 'b) Trang dựng từ mã HTML + CSS do hệ thống sinh')], 2, 900, size=32)
shot('c1_hoi_lai', 'p1'); shot('c2_de_xuat', 'p2'); shot('c3_ap_dung', 'p3'); shot('c4_hoan_tac', 'p4'); shot('c5_ke_hoach', 'p5'); shot('c6_chay_xong', 'p6'); shot('c9_vung', 'p9'); shot('c10_vung_kq', 'p10', w=1300); shot('c11_sua_y', 'p11')
D = (.718, .085, .975, .99)
grid('p7', [(cut('c1_hoi_lai', D), 'a) Hỏi lại khi thiếu màu'), (cut('c4_hoan_tac', D), 'b) Hoàn tác'), (cut('c7_tu_choi', D), 'c) Từ chối và câu nói gián tiếp')], 3, 620, size=30)
grid('p8', [(W/'m1_dien_thoai.jpg', 'a) Khung làm việc'), (W/'m2_dien_thoai.jpg', 'b) Copilot dạng ngăn kéo')], 2, 560, size=28)
grid('e1', [(K/'cu/loi_dich_gen0.png', 'a) Gemini quá tải, câu không được dịch'), (K/'gen0.png', 'b) Câu đã dịch sang tiếng Anh')], 2, 800, size=32)
grid('e2', [(K/'cu/style_anime.png', 'Anime, trước khi sửa'), (K/'style_anime.png', 'Anime, sau khi sửa'), (K/'cu/thay_nen.png', 'Nền biển, trước khi sửa'), (K/'thay_nen.png', 'Nền biển, sau khi sửa')], 4, 460, 560, size=28)
im = Image.open(W/'w01_cong.jpg'); im.crop((int(im.width*.3), int(im.height*.3), int(im.width*.7), int(im.height*.7))).resize((1100, 688)).save(O/'t0.jpg', quality=86)
