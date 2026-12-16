"""Offline measurements for the final report, recomputed from images kept in the repo.
1) FLUX.3 Klein: how much the picture changes inside and outside the requested boxes.
2) Alpha mattes of Adobe Firefly and BiRefNet: share of soft pixels and mutual agreement (no ground truth).
Usage: python -X utf8 scripts/report-experiments.py"""
import json, math
from pathlib import Path
import numpy as np
from PIL import Image
from skimage.metrics import structural_similarity
ROOT = Path(__file__).resolve().parent.parent
FLUX = ROOT / 'benchmark/flux-klein/2026-12-06T11-03-22'
OUT = ROOT / 'benchmark/report-2026-12-16'
B = dict(chair=[380,40,900,340], table=[620,360,880,700], cup=[540,470,640,560], cup2=[560,600,660,690],
         painting=[80,380,330,680], lamp=[150,780,900,940], lamp4k=[150,780,1000,1000], jacket=[280,230,640,770])
CASES = [('01-doi-mau','after',['chair']),('02-doi-chat-lieu','after',['table']),('03-nhieu-doi-tuong','after',['chair','painting']),
         ('04-di-chuyen','after',['cup','cup2']),('05-xoa','after-v2',['lamp']),('06-ket-hop-3-che-do','after-v2',['chair','cup','cup2','painting']),
         ('07-trang-phuc-anh-doc','after',['jacket']),('08-sat-mep-anh-4k','after',['lamp4k'])]
MARGIN = 20  # grid units (2% of the side) around each box: contact shadows legitimately change
def flux():
    rows = []
    for name, suffix, boxes in CASES:
        a = Image.open(FLUX / f'{name}-before.png').convert('RGB'); b = Image.open(FLUX / f'{name}-{suffix}.png').convert('RGB')
        assert a.size == b.size, name
        if max(a.size) > 1024:
            s = 1024 / max(a.size); size = (round(a.width*s), round(a.height*s)); a = a.resize(size, Image.LANCZOS); b = b.resize(size, Image.LANCZOS)
        w, h = a.size; inside = np.zeros((h, w), bool)
        for k in boxes:
            t, l, bo, r = B[k]
            inside[max(0,int((t-MARGIN)*h/1000)):int((bo+MARGIN)*h/1000), max(0,int((l-MARGIN)*w/1000)):int((r+MARGIN)*w/1000)] = True
        x, y = np.asarray(a, float), np.asarray(b, float); d = np.abs(x-y).mean(2); out = ~inside
        mse = ((x-y)**2).mean(2)[out].mean()
        _, smap = structural_similarity(np.asarray(a.convert('L')), np.asarray(b.convert('L')), full=True, data_range=255)
        rows.append(dict(case=name, outside_area_pct=round(100*out.mean(),1), mae_inside=round(d[inside].mean(),2), mae_outside=round(d[out].mean(),2),
            psnr_outside_db=round(10*math.log10(255**2/mse),2), ssim_outside=round(float(smap[out].mean()),4), ssim_inside=round(float(smap[inside].mean()),4),
            changed_outside_pct=round(100*(d[out]>25).mean(),2)))
    return rows
def alpha():
    rows = []
    for i in range(1, 6):
        f = Image.open(ROOT/f'test_images/02_adobe_firefly/TC{i}.png'); r = Image.open(ROOT/f'test_images/03_runware_birefnet/TC{i}.png')
        resized = f.size != r.size
        A = [np.asarray(im.convert('RGBA').getchannel('A').resize(r.size, Image.BILINEAR) if im.size != r.size else im.convert('RGBA').getchannel('A')) for im in (f, r)]
        fb, rb = A[0] > 127, A[1] > 127
        rows.append(dict(id=f'TC{i}', size=r.size, firefly_size=f.size, firefly_resized=resized,
            soft_firefly=round(100*((A[0]>0)&(A[0]<255)).mean(),2), soft_birefnet=round(100*((A[1]>0)&(A[1]<255)).mean(),2),
            mid_firefly=round(100*((A[0]>=26)&(A[0]<=229)).mean(),2), mid_birefnet=round(100*((A[1]>=26)&(A[1]<=229)).mean(),2),
            near_opaque_birefnet=round(100*((A[1]>229)&(A[1]<255)).mean(),2), iou=round(float((fb&rb).sum()/(fb|rb).sum()),4)))
    return rows
res = dict(margin_grid=MARGIN, flux=flux(), alpha=alpha())
(OUT/'offline_metrics.json').write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding='utf-8')
for k in ('flux','alpha'):
    for r in res[k]: print(r)
