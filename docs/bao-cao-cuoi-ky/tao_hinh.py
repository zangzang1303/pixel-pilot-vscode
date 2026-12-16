"""Vẽ sơ đồ và biểu đồ cho báo cáo cuối kỳ từ số liệu có trong repo. Chạy: python -X utf8 docs/bao-cao-cuoi-ky/tao_hinh.py"""
import json
from pathlib import Path
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch
from PIL import Image
ROOT = Path(__file__).resolve().parents[2]; OUT = Path(__file__).parent / 'hinh'
plt.rcParams.update({'font.family': 'Times New Roman', 'font.size': 12, 'axes.spines.top': False, 'axes.spines.right': False})
NAVY, TEAL, GOLD, GREY, PALE = '#2f66b0', '#1a9a78', '#c98a1b', '#8a94a3', '#eef2f7'
def box(ax, x, y, w, h, text, fc=PALE, ec=NAVY, size=11, bold=False, color='#111'):
    ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle='round,pad=0,rounding_size=0.9', fc=fc, ec=ec, lw=1.2))
    ax.text(x+w/2, y+h/2, text, ha='center', va='center', fontsize=size, weight='bold' if bold else 'normal', color=color, linespacing=1.25)
def arrow(ax, a, b, text='', off=(0, 0), style='-|>', ls='-'):
    ax.annotate('', b, a, arrowprops=dict(arrowstyle=style, color='#333', lw=1.2, ls=ls, shrinkA=0, shrinkB=0))
    if text: ax.text((a[0]+b[0])/2+off[0], (a[1]+b[1])/2+off[1], text, fontsize=10, ha='center', va='center', style='italic', bbox=dict(fc='white', ec='none', pad=1))
def canvas(w, h, hi):
    fig, ax = plt.subplots(figsize=(w, hi)); ax.set_xlim(0, w*10); ax.set_ylim(0, h); ax.axis('off'); return fig, ax
def save(fig, name): fig.savefig(OUT / name, dpi=200, bbox_inches='tight', facecolor='white'); plt.close(fig)

def architecture():
    fig, ax = canvas(8, 62, 6.2)
    box(ax, 0, 50, 37, 11, 'Giao diện trong VS Code\n(webview React: Sinh ảnh, Chỉnh sửa,\nDev Tools, Copilot)')
    box(ax, 43, 50, 37, 11, 'Bản dùng thử trên trình duyệt\n(HTML/JS + máy chủ Node.js)')
    box(ax, 0, 34, 37, 10, 'Extension host\n(điều phối, phiên làm việc, phân quyền)')
    box(ax, 43, 34, 37, 10, 'Máy chủ web\n(mã truy cập, ngân sách, kế hoạch)')
    arrow(ax, (18.5, 50), (18.5, 44), 'postMessage', (0, 0), '<|-|>'); arrow(ax, (61.5, 50), (61.5, 44), 'HTTP', (0, 0), '<|-|>')
    box(ax, 0, 19, 80, 10, 'Lõi dùng chung\nbộ máy hội thoại · phát hiện vùng · bộ điều hợp nhà cung cấp · xử lý ảnh', fc='#dfe9f5', bold=True, size=11.5)
    arrow(ax, (18.5, 34), (18.5, 29)); arrow(ax, (61.5, 34), (61.5, 29))
    for x, t in ((0, 'Xử lý tại máy\nSharp, ComfyUI,\nONNX'), (27.5, 'Google Gemini\nhiểu câu lệnh,\nkhoanh vùng, OCR'), (55, 'Runware\nFLUX.3 Klein, FLUX.1,\nBiRefNet')):
        box(ax, x, 1, 25, 12, t, fc='#fff' if x else '#e4f2ef', ec=TEAL if not x else GOLD); arrow(ax, (x+12.5, 19), (x+12.5, 13))
    ax.text(67.5+13, 16, '', fontsize=9); save(fig, 'h1_kien_truc.png')

def dialog():
    fig, ax = canvas(8, 92, 8.6)
    steps = [(80, 'Câu lệnh của người dùng + trạng thái hội thoại $S_t$', PALE), (66, '1. Lọc an toàn\n(đọc tệp, lấy khoá, bỏ qua quy tắc)', PALE), (51, '2. Giải ngữ cảnh\n(câu trả lời đang chờ, hoàn tác,\n"mạnh hơn", "nó", "@vùng")', PALE),
             (36, '3. Bộ luật\n(câu rõ ràng, đủ thông tin)', PALE), (21, '4. Mô hình ngôn ngữ lớn (Gemini)\ngọi hàm với danh sách công cụ cố định', '#fdf3df')]
    for i, (y, t, c) in enumerate(steps):
        box(ax, 0, y, 46, 9.5, t, fc=c, ec=GOLD if i == 4 else NAVY)
        if i: arrow(ax, (23, steps[i-1][0]), (23, y+9.5), ('', '', 'không nguy hiểm', 'chưa giải được', 'chưa chắc chắn')[i], (9.5, 0))
    for y, t, l in ((66, 'Từ chối', 'nguy hiểm'), (51, 'Hoàn tất yêu cầu,\nhoặc hoàn tác', 'giải được'), (36, 'Kế hoạch, vùng sửa\nhoặc câu hỏi lại', 'chắc chắn'), (21, 'Kế hoạch, vùng sửa,\ncâu hỏi lại, trả lời', 'hợp lệ')):
        box(ax, 57, y, 23, 9.5, t, fc='#e4f2ef', ec=TEAL); arrow(ax, (46, y+4.75), (57, y+4.75), l, (0, 2))
    box(ax, 0, 5, 46, 9.5, '5. Dự phòng: kết quả luật hoặc thẻ trợ giúp\n(ghi rõ "chế độ cơ bản")', ec=GREY); arrow(ax, (23, 21), (23, 14.5), 'lỗi, hết hạn mức, quá thời gian', (14, 0))
    box(ax, 57, 5, 23, 9.5, 'Người dùng duyệt\nrồi mới chạy', fc=NAVY, color='white', bold=True); arrow(ax, (68.5, 21), (68.5, 14.5))
    save(fig, 'h2_hoi_thoai.png')

def dag():
    fig, ax = canvas(8, 30, 2.9)
    n = {'a': (0, 11, '$v_0$\nẢnh gốc'), 'b': (22, 19, '$v_1$\nĐổi màu ghế'), 'c': (22, 3, '$v_2$\nTách nền'), 'd': (44, 19, '$v_3$\nXoá đèn'), 'e': (44, 3, '$v_4$\nNén WebP'), 'f': (66, 19, '$v_5$\nTăng nét')}
    for k, (x, y, t) in n.items(): box(ax, x, y, 14, 8.5, t, fc='#fdf3df' if k == 'b' else PALE, ec=GOLD if k == 'b' else NAVY)
    for p, q in ('ab', 'ac', 'bd', 'ce', 'df'): arrow(ax, (n[p][0]+14, n[p][1]+4.25), (n[q][0], n[q][1]+4.25))
    ax.text(29, 29, 'nút hiện tại sau khi hoàn tác', ha='center', fontsize=10, style='italic', color=GOLD); save(fig, 'h3_dag.png')

def evaluation():
    fig, ax = plt.subplots(figsize=(6.6, 2.9))
    rows = [('Chỉ mô hình', 87.1, 78.3, 92.6), ('Chỉ luật', 91.8, 84.0, 96.0), ('Kết hợp, lần 1', 97.6, 91.8, 99.4), ('Kết hợp, lần 2', 97.6, 91.8, 99.4)]
    for i, (l, p, lo, hi) in enumerate(rows):
        c = NAVY if 'Kết hợp' in l else GREY
        ax.plot([lo, hi], [i, i], color=c, lw=3, solid_capstyle='round'); ax.plot(p, i, 'o', color=c, ms=10); ax.text(p, i+.23, f'{p:.1f}%'.replace('.', ','), ha='center', fontsize=12, color=c)
    ax.set_yticks(range(4), [r[0] for r in rows]); ax.set_xlim(75, 101); ax.set_ylim(-.5, 3.7); ax.set_xlabel('Tỉ lệ lượt đúng (%), thanh ngang là khoảng tin cậy Wilson 95%'); ax.grid(axis='x', color='#ddd'); ax.set_axisbelow(True); save(fig, 'h4_danh_gia.png')

def outside(m):
    fig, ax = plt.subplots(figsize=(6.6, 3.1)); names = ['Đổi màu', 'Chất liệu', 'Hai vật', 'Di chuyển', 'Xoá', 'Kết hợp', 'Trang phục', 'Ảnh 4K']
    for i, r in enumerate(m['flux']):
        ax.plot([i, i], [r['ssim_inside'], r['ssim_outside']], color='#ccc', lw=2, zorder=1); ax.plot(i, r['ssim_outside'], 'o', color=NAVY, ms=9, label='Ngoài vùng' if not i else None); ax.plot(i, r['ssim_inside'], 's', color=GOLD, ms=8, label='Trong vùng' if not i else None)
    ax.set_xticks(range(8), names, rotation=18); ax.set_ylim(.3, 1.02); ax.set_ylabel('SSIM so với ảnh gốc'); ax.grid(axis='y', color='#ddd'); ax.legend(frameon=False, ncol=2, loc='lower left'); save(fig, 'h5_ngoai_vung.png')

def alpha(m):
    fig, axs = plt.subplots(1, 2, figsize=(7, 2.9), sharey=True)
    for ax, kf, kr, t in ((axs[0], 'soft_firefly', 'soft_birefnet', 'a) Mọi giá trị 0 < α < 1'), (axs[1], 'mid_firefly', 'mid_birefnet', 'b) Chỉ 0,1 ≤ α ≤ 0,9')):
        for i, r in enumerate(m['alpha']):
            for k, dx, c, l in ((kf, -.19, GOLD, 'Adobe Firefly'), (kr, .19, NAVY, 'BiRefNet')):
                ax.bar(i+dx, r[k], .36, color=c, label=l if not i else None); ax.text(i+dx, r[k]+1.5, f'{r[k]:.0f}' if r[k] >= 1 else '<1', ha='center', fontsize=10)
        ax.set_xticks(range(5), [r['id'] for r in m['alpha']]); ax.set_title(t, fontsize=12)
    axs[0].set_ylabel('% số điểm ảnh'); axs[0].legend(frameon=False); save(fig, 'h6_alpha.png')

def photos():
    src = ROOT / 'benchmark/flux-klein/2026-12-06T11-03-22'
    items = [('06-ket-hop-3-che-do-before', 'a) Ảnh gốc'), ('03-nhieu-doi-tuong-after', 'b) Sửa hai vật (ghế, tranh)'), ('05-xoa-after-v2', 'c) Xoá cây đèn'), ('06-ket-hop-3-che-do-after-v2', 'd) Sửa ghế + dời cốc + xoá tranh')]
    fig, axs = plt.subplots(2, 2, figsize=(7.2, 5.9))
    for ax, (f, t) in zip(axs.flat, items): ax.imshow(Image.open(src / f'{f}.png').convert('RGB').resize((820, 615))); ax.set_title(t, fontsize=12); ax.axis('off')
    fig.tight_layout(); fig.savefig(OUT / 'h7_flux.jpg', dpi=200, facecolor='white', pil_kwargs={'quality': 88}); plt.close(fig)
    fig, axs = plt.subplots(2, 3, figsize=(7.2, 4.6))
    for j, tc in enumerate(('TC1', 'TC3')):
        for ax, (p, t) in zip(axs[j], (('01_original/{}.jpg', 'Ảnh gốc'), ('02_adobe_firefly/{}.png', 'Adobe Firefly'), ('03_runware_birefnet/{}.png', 'BiRefNet'))):
            im = Image.open(ROOT / 'test_images' / p.format(tc)).convert('RGBA'); bg = Image.new('RGBA', im.size, '#5b7fa8'); bg.alpha_composite(im); im = bg.convert('RGB')
            if tc == 'TC1': im = im.crop((0, 0, im.width, int(im.height*.62)))
            ax.imshow(im); ax.set_title(f'{tc} · {t}', fontsize=12); ax.axis('off')
    fig.tight_layout(); fig.savefig(OUT / 'h8_tach_nen.jpg', dpi=200, facecolor='white', pil_kwargs={'quality': 88}); plt.close(fig)

m = json.loads((ROOT / 'benchmark/report-2026-12-16/offline_metrics.json').read_text(encoding='utf-8'))
architecture(); dialog(); dag(); evaluation(); outside(m); alpha(m); photos()
