"""Sơ đồ cho báo cáo cá nhân phần 2. Chạy: python -X utf8 tao_hinh_5.py"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import math
H = Path(__file__).parent/'hinh'
F = lambda z, b=False: ImageFont.truetype('C:/Windows/Fonts/times%s.ttf' % ('bd' if b else ''), z)
def box(d, x, y, w, h, t, fill='#eef3fb', out='#2f4a7a', z=30, b=True):
    d.rounded_rectangle([x-w/2, y-h/2, x+w/2, y+h/2], 18, fill=fill, outline=out, width=4)
    lines = t.split('\n'); lh = z*1.2
    for i, s in enumerate(lines): d.text((x, y+(i-(len(lines)-1)/2)*lh), s, font=F(z, b and i == 0), fill='#111', anchor='mm')
def arrow(d, a, b, t='', col='#333', z=24, off=(0, -22), dash=False):
    (x1, y1), (x2, y2) = a, b
    if dash:
        n = int(math.hypot(x2-x1, y2-y1)/22)
        for i in range(0, n, 2): d.line([x1+(x2-x1)*i/n, y1+(y2-y1)*i/n, x1+(x2-x1)*(i+1)/n, y1+(y2-y1)*(i+1)/n], fill=col, width=4)
    else: d.line([a, b], fill=col, width=4)
    ang = math.atan2(y2-y1, x2-x1); L = 22
    d.polygon([(x2, y2), (x2-L*math.cos(ang-.4), y2-L*math.sin(ang-.4)), (x2-L*math.cos(ang+.4), y2-L*math.sin(ang+.4))], fill=col)
    if t: d.text(((x1+x2)/2+off[0], (y1+y2)/2+off[1]), t, font=F(z), fill='#222', anchor='mm')
# 1. Vòng đời một yêu cầu Canvas
im = Image.new('RGB', (2200, 1150), 'white'); d = ImageDraw.Draw(im)
box(d, 300, 230, 340, 150, 'begin(requestId,\nvân tay SHA-256)', '#f4f4f4', '#666', 34)
box(d, 350, 560, 240, 120, 'existing', '#f4f4f4', '#666'); box(d, 300, 880, 300, 120, 'conflict', '#fdecea', '#a33')
box(d, 900, 230, 330, 130, 'running\nđang gọi dịch vụ', z=36)
box(d, 1480, 230, 380, 130, 'commit đã khoá\n(lockCommit)', '#fff6e0', '#a77a12', 34)
box(d, 1480, 600, 380, 130, 'awaiting_apply\nchờ người dùng duyệt', '#fff6e0', '#a77a12', 34)
box(d, 1990, 230, 300, 120, 'succeeded', '#e8f5e9', '#2e7d32'); box(d, 1080, 880, 300, 120, 'cancelled', '#ececec', '#555')
box(d, 700, 880, 280, 120, 'failed', '#fdecea', '#a33')
arrow(d, (470, 230), (730, 230), 'mới', z=34, off=(0,-30))
arrow(d, (350, 305), (350, 495)); d.text((370, 400), 'cùng id, cùng vân tay', font=F(34), fill='#222', anchor='lm')
arrow(d, (175, 305), (175, 815)); d.text((195, 740), 'cùng id,\nkhác vân tay', font=F(34), fill='#222', anchor='lm')
arrow(d, (1065, 230), (1285, 230), 'hết cửa sổ huỷ', z=30, off=(0,-30)); arrow(d, (1670, 230), (1835, 230), 'ghi lịch sử', z=30, off=(0, -34))
arrow(d, (1480, 295), (1480, 530)); d.text((1500, 410), 'xem trước', font=F(34), fill='#222', anchor='lm')
arrow(d, (1670, 560), (1990, 295)); d.text((1850, 450), 'áp dụng', font=F(34), fill='#222', anchor='lm')
arrow(d, (960, 295), (1060, 815)); d.text((1030, 560), 'cancel()', font=F(34), fill='#222', anchor='lm')
arrow(d, (840, 295), (720, 815)); d.text((760, 560), 'lỗi', font=F(34), fill='#222', anchor='rm')
arrow(d, (1290, 650), (1230, 830)); d.text((1275, 760), 'bỏ qua', font=F(34), fill='#222', anchor='lm')
d.text((1100, 1080), 'Biên nhận chỉ lưu trong bộ nhớ, giữ tối đa 256 mục; khi đầy, bỏ mục đã kết thúc cũ nhất.', font=F(36), fill='#333', anchor='mm')
im.save(H/'m15_vong_doi.png')
# 2. Ghi và nạp kho phiên
im = Image.new('RGB', (2200, 1000), 'white'); d = ImageDraw.Draw(im)
d.text((470, 60), 'Ghi', font=F(40, True), fill='#111', anchor='mm'); d.text((1650, 60), 'Nạp', font=F(40, True), fill='#111', anchor='mm')
for i, t in enumerate(['Sửa đồ thị trong bộ nhớ', 'Ghi .pixelpilot_sessions.json.tmp\n(schemaVersion = 2)', 'Đổi tên đè lên .pixelpilot_sessions.json\n(thao tác nguyên tử)', 'Xong']):
    box(d, 470, 180+i*200, 640, 130, t, '#e8f5e9' if i == 3 else '#eef3fb')
    if i: arrow(d, (470, 180+(i-1)*200+65), (470, 180+i*200-65))
box(d, 1000, 380, 260, 150, 'Lỗi ghi\n→ hoàn tác\nbộ nhớ', '#fdecea', '#a33', 26); arrow(d, (790, 380), (870, 380), '', '#a33')
steps = [('Đọc .pixelpilot_sessions.json', '#eef3fb'), ('schema > 2 ?', '#fff6e0'), ('JSON hỏng ?', '#fff6e0'), ('schema < 2 ?', '#fff6e0'), ('Kiểm tra cha, chu trình\n→ dùng được', '#e8f5e9')]
for i, (t, c) in enumerate(steps):
    box(d, 1450, 150+i*175, 520, 120, t, c, z=28)
    if i: arrow(d, (1450, 150+(i-1)*175+60), (1450, 150+i*175-60), 'không', off=(-60, 0))
side = [('Từ chối, không đụng tệp', '#fdecea'), ('Đổi tên → .corrupt.<thời điểm>', '#fdecea'), ('Lưu .v1.bak rồi nâng cấp', '#fff6e0')]
for i, (t, c) in enumerate(side):
    y = 150+(i+1)*175; box(d, 1960, y, 430, 110, t, c, z=26, b=False); arrow(d, (1710, y), (1745, y), '')
    d.text((1727, y-34), 'có', font=F(24), fill='#222', anchor='mm')
im.save(H/'m16_luu_phien.png')
# 3. CI
im = Image.new('RGB', (2200, 760), 'white'); d = ImageDraw.Draw(im)
d.text((80, 120), 'Linux', font=F(36, True), fill='#111', anchor='lm'); d.text((80, 470), 'Windows', font=F(36, True), fill='#111', anchor='lm')
L = ['npm ci\n(Host, webview)', 'npm audit\n--audit-level=moderate', 'lint', 'npm run check\n(277 ca)', 'Đóng gói\nthử']
W = ['Build', 'Đóng gói\nVSIX', 'E2E trong\nExtension Host', 'Studio UI smoke\n(DevTools)', 'E2E bản VSIX\nđã cài']
for row, (y, items) in enumerate([(230, L), (580, W)]):
    for i, t in enumerate(items):
        x = 300+i*410; box(d, x, y, 350, 140, t, '#eef3fb', z=28)
        if i: arrow(d, (x-410+175, y), (x-175, y))
d.text((1100, 400), 'Mỗi lần đẩy mã lên kho chạy hai công việc song song; một bước lỗi làm cả lần chạy đỏ.', font=F(28), fill='#333', anchor='mm')
im.save(H/'m17_ci.png')
