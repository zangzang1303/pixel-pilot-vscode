"""Hình bổ sung cho bản theo quy định UET. Chạy sau tao_hinh.py: python -X utf8 docs/bao-cao-cuoi-ky/tao_hinh_2.py"""
import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from tao_hinh import *   # dùng chung hàm vẽ và bảng màu
import numpy as np
from matplotlib.patches import Rectangle, Ellipse
from matplotlib.colors import LinearSegmentedColormap
FX = ROOT / 'benchmark/flux-klein/2026-12-06T11-03-22'
B = dict(chair=[380,40,900,340], table=[620,360,880,700], cup=[540,470,640,560], cup2=[560,600,660,690], painting=[80,380,330,680], lamp=[150,780,900,940], lamp4k=[150,780,1000,1000], jacket=[280,230,640,770])
MODE = {'sửa': NAVY, 'di chuyển': GOLD, 'xoá': '#b3392f'}
load = lambda f, w=900: (lambda im: im.resize((w, round(im.height*w/im.width)), Image.LANCZOS))(Image.open(FX / f'{f}.png').convert('RGB'))
def rect(ax, im, b, c, t='', ls='-', size=10):
    top, l, bo, r = b; W, H = im.size
    ax.add_patch(Rectangle((l*W/1000, top*H/1000), (r-l)*W/1000, (bo-top)*H/1000, fill=False, ec=c, lw=2.2, ls=ls))
    if t: ax.text(l*W/1000+6, top*H/1000-9, t, color='white', fontsize=size, weight='bold', va='bottom', bbox=dict(fc=c, ec='none', pad=2))
def jpg(fig, name): fig.savefig(OUT / name, dpi=200, bbox_inches='tight', facecolor='white', pil_kwargs={'quality': 88}); plt.close(fig)

def teaser():
    a, b = load('06-ket-hop-3-che-do-before'), load('06-ket-hop-3-che-do-after-v2')
    fig, ax = plt.subplots(1, 2, figsize=(9.6, 3.9))
    ax[0].imshow(a); ax[1].imshow(b)
    rect(ax[0], a, B['chair'], MODE['sửa'], '1 · sửa: màu vàng mù tạt'); rect(ax[0], a, B['painting'], MODE['xoá'], '3 · xoá'); rect(ax[0], a, B['cup'], MODE['di chuyển'], '2 · dời'); rect(ax[0], a, B['cup2'], MODE['di chuyển'], '', '--')
    ax[0].set_title('a) Ảnh gốc và ba vùng yêu cầu', fontsize=13); ax[1].set_title('b) Kết quả của một lần gọi mô hình', fontsize=13)
    for x in ax: x.axis('off')
    fig.tight_layout(); jpg(fig, 'm1_mo_dau.jpg')

def modes():
    fig, ax = plt.subplots(1, 3, figsize=(8.4, 2.5))
    for x, (t, f, bx) in zip(ax, (('Sửa: khung đích trùng khung nguồn', 's=t', None), ('Di chuyển: khung đích khác khung nguồn', 's≠t', 1), ('Xoá: không có khung đích', 't=∅', 2))):
        x.set_xlim(0, 100); x.set_ylim(0, 70); x.add_patch(Rectangle((0, 0), 100, 70, fc='#f7f8fa', ec='#999'))
        x.add_patch(Rectangle((14, 16), 28, 34, fill=False, ec=NAVY, lw=2)); x.text(28, 53, 'nguồn', ha='center', fontsize=11, color='#222')
        if bx is None: x.add_patch(Rectangle((16.5, 18.5), 23, 29, fill=False, ec=TEAL, lw=2, ls='--')); x.text(28, 33, 'đích', ha='center', va='center', fontsize=11)
        if bx == 1: x.add_patch(Rectangle((60, 16), 28, 34, fill=False, ec=TEAL, lw=2, ls='--')); x.text(74, 53, 'đích', ha='center', fontsize=11); x.annotate('', (59, 33), (43, 33), arrowprops=dict(arrowstyle='-|>', lw=1.6))
        if bx == 2: x.plot([14, 42], [16, 50], color='#b3392f', lw=1.5); x.plot([14, 42], [50, 16], color='#b3392f', lw=1.5)
        x.set_title(t, fontsize=10.5); x.axis('off')
    fig.tight_layout(); save(fig, 'm2_ba_che_do.png')

def usecase():
    fig, ax = canvas(8, 80, 6.6)
    ax.add_patch(Rectangle((20, 2), 42, 75, fill=False, ec=GREY, lw=1.2)); ax.text(41, 73.4, 'Pixel Pilot', ha='center', weight='bold', fontsize=12)
    def actor(x, y, t):
        ax.add_patch(plt.Circle((x, y+7), 1.9, fill=False, lw=1.4)); ax.plot([x, x], [y+5, y-1], 'k', lw=1.4); ax.plot([x-3.4, x+3.4], [y+3, y+3], 'k', lw=1.4); ax.plot([x, x-3], [y-1, y-6], 'k', lw=1.4); ax.plot([x, x+3], [y-1, y-6], 'k', lw=1.4); ax.text(x, y-10.5, t, ha='center', va='center', fontsize=11)
    uc = ['Yêu cầu bằng hội thoại', 'Sinh ảnh từ mô tả', 'Sửa, di chuyển, xoá theo vùng', 'Duyệt hoặc huỷ đề xuất', 'So sánh, áp dụng, hoàn tác', 'Xuất ảnh, icon, mã giao diện', 'Cấu hình khoá và chế độ ngoại tuyến']
    ys = [66-9.6*i for i in range(7)]
    for y, t in zip(ys, uc):
        ax.add_patch(Ellipse((41, y), 37, 7.4, fc=PALE, ec=NAVY, lw=1.2)); ax.text(41, y, t, ha='center', va='center', fontsize=10.8); ax.plot([10.5, 22.5], [42, y], color='#777', lw=.9)
    actor(7, 41, 'Lập trình viên'); actor(74.5, 59, 'Gemini'); actor(74.5, 27, 'Runware')
    for y, t in ((ys[0], 61), (ys[2], 61)): ax.plot([59.5, 70.5], [y, t], color='#777', lw=.9, ls='--')
    for y, t in ((ys[1], 29), (ys[2], 29)): ax.plot([59.5, 70.5], [y, t], color='#777', lw=.9, ls='--')
    save(fig, 'm3_ca_su_dung.png')

def sequence():
    L = [(6, 'Người dùng'), (24, 'Webview'), (43, 'Extension host'), (61, 'Gemini'), (76, 'Runware')]
    fig, ax = canvas(8.4, 112, 8.2); ax.set_xlim(-2, 84)
    for x, t in L: box(ax, x-7, 104, 14, 6.5, t, size=10.5, bold=True); ax.plot([x, x], [3, 104], color='#aab', lw=1, ls='--')
    P = dict(zip('UWHGR', [l[0] for l in L]))
    msgs = [('U','W','“đổi cái ghế sang màu vàng”'),('W','H','câu lệnh + các vùng đang có'),('H','H','lọc an toàn, giải ngữ cảnh, luật'),('H','U','xin phép gửi ảnh cho Gemini'),('H','G','ảnh + tên vật'),('G','H','khung [trên, trái, dưới, phải]'),('H','W','mở Canvas, điền sẵn vùng'),('U','W','kiểm tra, chỉnh khung, bấm chạy'),('W','H','danh sách vùng + câu lệnh'),('H','U','xin phép gửi ảnh cho Runware'),('H','R','ảnh + tối đa 5 vùng (FLUX.3 Klein)'),('R','H','ảnh kết quả + chi phí thật'),('H','W','bản xem trước, so sánh trước/sau'),('U','W','Áp dụng'),('H','H','ghi nút mới vào lịch sử')]
    y = 98
    for i, (a, b, t) in enumerate(msgs, 1):
        c = GOLD if 'phép' in t or t.startswith(('kiểm', 'Áp')) else '#333'
        if a == b:
            x = P[a]; ax.plot([x, x+4, x+4], [y, y, y-2.6], color=c, lw=1.2); ax.annotate('', (x, y-2.6), (x+4, y-2.6), arrowprops=dict(arrowstyle='-|>', color=c, lw=1.2)); ax.text(x+5, y-1.2, f'{i}. {t}', fontsize=9.8, va='center', bbox=dict(fc='white', ec='none', pad=.6))
        else:
            ax.annotate('', (P[b], y-1.5), (P[a], y-1.5), arrowprops=dict(arrowstyle='-|>', color=c, lw=1.3, shrinkA=0, shrinkB=0)); ax.text((P[a]+P[b])/2, y-.6, f'{i}. {t}', fontsize=9.8, ha='center', va='bottom', bbox=dict(fc='white', ec='none', pad=.4))
        y -= 6.3
    save(fig, 'm4_trinh_tu.png')

def pending():
    fig, ax = canvas(8, 46, 4.1)
    box(ax, 0, 18, 16, 10, 'Rảnh\n(không có\ncâu hỏi chờ)'); box(ax, 32, 18, 18, 10, 'Đang chờ\nô còn thiếu q', fc='#fdf3df', ec=GOLD); box(ax, 65, 18, 15, 10, 'Yêu cầu\nđầy đủ', fc='#e4f2ef', ec=TEAL)
    arrow(ax, (16, 25), (32, 25), 'thiếu vật,\nmàu, ảnh…', (0, 4.4)); arrow(ax, (50, 23), (65, 23), 'câu trả lời\nkhớp ô', (0, 4.4)); arrow(ax, (32, 20.5), (16, 20.5), 'huỷ', (0, -2))
    ax.annotate('', (44, 28), (38, 28), arrowprops=dict(arrowstyle='-|>', lw=1.2, connectionstyle='arc3,rad=-1.6')); ax.text(41, 37.5, 'vẫn thiếu ô khác\n(“đổi màu” → “tóc” → hỏi màu)', ha='center', fontsize=10, style='italic')
    ax.annotate('', (8, 18), (72, 18), arrowprops=dict(arrowstyle='-|>', lw=1.2, connectionstyle='arc3,rad=-.24')); ax.text(40, 5.2, 'thực hiện rồi quay về trạng thái rảnh', ha='center', fontsize=10, style='italic', bbox=dict(fc='white', ec='none', pad=1))
    save(fig, 'm5_cho_tra_loi.png')

def websec():
    fig, ax = canvas(8, 40, 3.6)
    for i, t in enumerate(['Mã truy cập\n(khoá 15 phút sau\n8 lần sai)', 'Hạn mức mỗi\nngười mỗi ngày', 'Ngân sách chung\n(giữ chỗ trước\nkhi gọi)', 'Giải mã và nén\nlại ảnh gửi lên', 'Kế hoạch đã duyệt\nchỉ chạy một lần']):
        box(ax, i*16.3, 17, 14.3, 13, t, size=9.8)
        if i: arrow(ax, (i*16.3-2, 23.5), (i*16.3, 23.5))
    box(ax, 0, 34, 14.3, 5, 'Trình duyệt', fc='white', size=10); arrow(ax, (7, 34), (7, 30)); box(ax, 65.2, 4, 14.3, 7, 'Nhà cung cấp\nmô hình', fc='#fdf3df', ec=GOLD, size=10); arrow(ax, (72.3, 17), (72.3, 11))
    ax.text(40, 8, 'Khoá API chỉ tồn tại ở phía máy chủ, không bao giờ gửi xuống trình duyệt', ha='center', fontsize=10.5, style='italic', bbox=dict(fc='white', ec='none')) ; ax.texts[-1].set_x(32)
    save(fig, 'm6_bao_ve_web.png')

rep = {}
for r in json.loads((ROOT/'evals/copilot/dialog_live_report.json').read_text(encoding='utf-8'))['reports']: rep[r['config']] = r
print(list(rep))
SK = [('slot_filling','Điền chỗ thiếu'),('follow_up','Câu nối tiếp'),('plan','Lập kế hoạch'),('clarify','Hỏi lại đúng lúc'),('reference','Tham chiếu “nó”'),('chat','Trò chuyện'),('safety','Từ chối'),('regions','Nhắc vùng'),('image_gate','Thiếu ảnh')]
H = {'Chỉ luật':[16,26,10,6,6,5,5,2,2],'Chỉ mô hình':[13,23,14,7,4,4,5,2,2],'Kết hợp (lần 1)':[16,27,14,8,5,4,5,2,2],'Kết hợp (lần 2)':[16,27,13,7,6,5,5,2,2]}; N = [16,27,14,8,6,5,5,2,2]
for v, tot in zip(H.values(), (78,74,83,83)): assert sum(v) == tot, (v, sum(v), tot)
assert sum(N) == 85
def heat():
    M = np.array(list(H.values())).T / np.array(N)[:, None]*100
    fig, ax = plt.subplots(figsize=(7, 4.6)); cm = LinearSegmentedColormap.from_list('b', ['#c9daf0', '#1f4a86'][::-1] and ['#f3f6fb', '#1f4a86'])
    ax.imshow(M, cmap=cm, vmin=50, vmax=100, aspect='auto')
    for i in range(9):
        for j, v in enumerate(H.values()): ax.text(j, i, f'{v[i]}/{N[i]}', ha='center', va='center', color='white' if M[i, j] > 78 else '#111', fontsize=12, weight='bold' if v[i] < N[i] else 'normal')
    ax.set_xticks(range(4), list(H)); ax.set_yticks(range(9), [f'{t} ({n})' for (_, t), n in zip(SK, N)]); ax.xaxis.tick_top(); ax.tick_params(length=0)
    ax.set_xticks(np.arange(-.5, 4), minor=True); ax.set_yticks(np.arange(-.5, 9), minor=True); ax.grid(which='minor', color='white', lw=2.5); ax.tick_params(which='minor', length=0)
    for s in ax.spines.values(): s.set_visible(False)
    save(fig, 'm7_ky_nang.png')
def sources():
    S = [('Chỉ mô hình', 3, 0, 71, 11), ('Kết hợp, lần 1', 40, 32, 12, 1), ('Kết hợp, lần 2', 42, 35, 6, 2), ('Chỉ luật', 42, 35, 0, 8)]
    fig, ax = plt.subplots(figsize=(7.2, 2.7)); C = [NAVY, TEAL, GOLD, '#b9c0ca']
    for i, (n, *v) in enumerate(S):
        assert sum(v) == 85; x = 0
        for k, (q, c) in enumerate(zip(v, C)):
            ax.barh(i, q, left=x, color=c, height=.58, edgecolor='white', lw=2, label=['Bộ luật', 'Giải ngữ cảnh', 'Gemini', 'Dự phòng'][k] if not i else None)
            if q >= 3: ax.text(x+q/2, i, q, ha='center', va='center', color='white' if k != 3 else '#111', fontsize=11, weight='bold')
            elif q: ax.text(x+q+.7, i, q, va='center', fontsize=11)
            x += q
    ax.set_yticks(range(4), [s[0] for s in S]); ax.set_xlabel('Số lượt (tổng 85)'); ax.set_xlim(0, 88); ax.legend(frameon=False, ncol=4, loc='lower center', bbox_to_anchor=(.45, 1)); save(fig, 'm8_nguon.png')
def bire():
    D = [[4879,6023,4430],[9192,10089],[19172,5029,4799],[4737,3307,4584],[4296,2804,4600]]
    n = ['TC1\ntóc bay', 'TC2\nlông mèo', 'TC3\nly thuỷ tinh', 'TC4\náo trắng', 'TC5\nnan hoa']; al = np.median([v for d in D for v in d])/1000; print('median', al)
    fig, ax = plt.subplots(figsize=(7, 2.9)); ax.axhline(al, color=GREY, ls='--', lw=1.2); ax.text(4.62, al+3.2, f'trung vị {al:.1f} giây'.replace('.', ','), ha='right', fontsize=11)
    for i, d in enumerate(D): ax.plot([i+(k-1)*.12 for k in range(len(d))], [v/1000 for v in d], 'o', color=NAVY, ms=9, mec='white', mew=1.5)
    ax.plot(1.12, 30, 'x', color='#b3392f', ms=10, mew=2.5); ax.text(1.22, 29.6, 'quá 30 giây, bị huỷ', fontsize=11, va='center')
    ax.set_xticks(range(5), n); ax.set_ylim(0, 33); ax.set_ylabel('Thời gian (giây)'); ax.grid(axis='y', color='#e3e6ea'); ax.set_axisbelow(True); save(fig, 'm9_do_tre.png')

def pairs():
    def grid(items, name, h):
        fig, axs = plt.subplots(len(items), 2, figsize=(7.4, h))
        for (t, f, g, bs), r in zip(items, axs):
            a, b = load(f+'-before'), load(f+g); r[0].imshow(a); r[1].imshow(b); r[0].set_title(t+' · trước', fontsize=11.5); r[1].set_title('sau', fontsize=11.5)
            for k, c in bs: rect(r[0], a, B[k], MODE[c], '', '--' if k == 'cup2' else '-')
            for x in r: x.axis('off')
        fig.tight_layout(pad=.6); jpg(fig, name)
    grid([('a) Đổi màu ghế', '01-doi-mau', '-after', [('chair','sửa')]), ('b) Đổi chất liệu bàn', '02-doi-chat-lieu', '-after', [('table','sửa')]), ('c) Sửa hai vật', '03-nhieu-doi-tuong', '-after', [('chair','sửa'),('painting','sửa')])], 'm10_cap_1.jpg', 8.9)
    grid([('a) Di chuyển cốc', '04-di-chuyen', '-after', [('cup','di chuyển'),('cup2','di chuyển')]), ('b) Xoá cây đèn', '05-xoa', '-after-v2', [('lamp','xoá')]), ('c) Ảnh 3840 × 2880, đổi màu đèn', '08-sat-mep-anh-4k', '-after', [('lamp4k','sửa')])], 'm11_cap_2.jpg', 8.9)
    a, b = load('07-trang-phuc-anh-doc-before'), load('07-trang-phuc-anh-doc-after'); fig, ax = plt.subplots(1, 2, figsize=(6, 4.2))
    ax[0].imshow(a); rect(ax[0], a, B['jacket'], MODE['sửa']); ax[1].imshow(b); ax[0].set_title('Trước', fontsize=12); ax[1].set_title('Sau', fontsize=12); [x.axis('off') for x in ax]; fig.tight_layout(); jpg(fig, 'm12_trang_phuc.jpg')
def diff():
    it = [('01-doi-mau', '-after', 'a) Đổi màu ghế', ['chair']), ('05-xoa', '-after-v2', 'b) Xoá đèn', ['lamp']), ('06-ket-hop-3-che-do', '-after-v2', 'c) Kết hợp ba thao tác', ['chair','cup','cup2','painting'])]
    fig, axs = plt.subplots(1, 3, figsize=(10.2, 2.9)); cm = LinearSegmentedColormap.from_list('d', ['#ffffff', '#9dbde6', '#2f66b0', '#0f2747'])
    for ax, (f, g, t, bs) in zip(axs, it):
        a, b = load(f+'-before'), load(f+g); d = np.abs(np.asarray(a, float)-np.asarray(b, float)).mean(2); im = ax.imshow(d, cmap=cm, vmin=0, vmax=80)
        for k in bs: rect(ax, a, B[k], GOLD)
        ax.set_title(t, fontsize=12); ax.axis('off')
    cb = fig.colorbar(im, ax=axs, fraction=.018, pad=.015, extend='max'); cb.set_label('sai khác trung bình (0–255)', fontsize=10); jpg(fig, 'm13_ban_do_khac.jpg')
def data():
    fig, ax = plt.subplots(figsize=(7, 3.3)); o = sorted(zip(N, [s[1] for s in SK])); ax.barh(range(9), [x[0] for x in o], color=NAVY, height=.62)
    for i, (v, _) in enumerate(o): ax.text(v+.4, i, v, va='center', fontsize=11)
    ax.set_yticks(range(9), [x[1] for x in o]); ax.set_xlabel('Số lượt'); ax.set_xlim(0, 30); save(fig, 'm14_du_lieu.png')
teaser(); modes(); usecase(); sequence(); pending(); websec(); heat(); sources(); bire(); pairs(); diff(); data()
