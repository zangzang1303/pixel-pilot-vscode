/** Tạo báo cáo Word theo quy định trình bày đồ án của Trường ĐH Công nghệ, ĐHQGHN.
 *  Chạy: NODE_PATH=<nơi cài docx>/node_modules node docs/bao-cao-cuoi-ky/build.cjs */
const fs = require('fs'), path = require('path');
const D = require('docx');
const { Paragraph: P, TextRun: T, Table, TableRow, TableCell, AlignmentType: A, HeadingLevel: H, WidthType: W, BorderStyle: B, MathRun: M } = D;
const here = __dirname, FONT = 'Times New Roman', CW = 9070; // bề rộng chữ 16 cm
const BAN = process.env.BAN || '';
const info = { ...JSON.parse(fs.readFileSync(path.join(here, 'thong_tin.json'), 'utf8')), ...(BAN ? JSON.parse(fs.readFileSync(path.join(here, `ban_${BAN}.json`), 'utf8')) : {}) };
const TEN = info.tenTep || 'Bao_cao_Pixel_Pilot';
const TODO = v => /\[/.test(v);

// ---------- trích dẫn [@khoá] và tham chiếu {#mã} ----------
const REFS = require('./tai_lieu.cjs');
const cited = new Set(), labels = new Map(), used = new Set(); let order = null, lost = new Set();
const cite = k => { if (!REFS[k]) throw new Error('Thiếu tài liệu: ' + k); cited.add(k); return order ? `[${order.indexOf(k) + 1}]` : '[?]'; };
const resolve = s => s.replace(/\[@([^\]]+)\]/g, (_, ks) => ks.split(';').map(k => cite(k.trim())).sort((a, b) => parseInt(a.slice(1)) - parseInt(b.slice(1))).join(', '))
  .replace(/\{#([\w-]+)\}/g, (_, k) => { used.add(k); if (!labels.has(k)) lost.add(k); return labels.get(k) || '?'; });
const runs = (s, o = {}) => resolve(s).split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/).filter(Boolean).map(x => x.startsWith('**') ? new T({ ...o, text: x.slice(2, -2), bold: true }) : x.startsWith('*') ? new T({ ...o, text: x.slice(1, -1), italics: true })
  : x.startsWith('`') ? new T({ ...o, text: x.slice(1, -1), font: 'Consolas', size: (o.size || 26) - 3 }) : new T({ ...o, text: x }));
let words = 0; const count = s => { words += s.replace(/[*`]/g, '').split(/\s+/).filter(Boolean).length; };
const p = (s, o = {}) => { count(s); return new P({ children: runs(s), style: 'Body', ...o }); };
const li = (s, ref = 'bul', instance = 0) => { count(s); return new P({ children: runs(s), style: 'Item', numbering: { reference: ref, level: 0, instance } }); };

let ch = '', n = {};
const next = (kind, id) => { n[kind] = (n[kind] || 0) + 1; const num = `${ch}.${n[kind]}`; if (id) { const nhan = kind === 'CT' ? `(${num})` : `${kind} ${num}`; if (labels.has(id) && labels.get(id) !== nhan) throw new Error('Trùng mã ' + id); labels.set(id, nhan); } return num; };
const h1 = (s, c = '') => { ch = c || (/^CHƯƠNG (\d+)/.exec(s) || [])[1] || ''; n = {}; return new P({ text: s, heading: H.HEADING_1, pageBreakBefore: true }); };
const h2 = s => new P({ text: s, heading: H.HEADING_2 });
const h3 = s => new P({ text: s, heading: H.HEADING_3 });
const front = (s, brk = true, size = 28) => new P({ children: [new T({ text: s, bold: true, size })], alignment: A.CENTER, pageBreakBefore: brk, spacing: { after: 200 }, keepNext: true });
const dim = file => { const data = fs.readFileSync(path.join(here, 'hinh', file)); let w, h;
  if (file.endsWith('png')) { w = data.readUInt32BE(16); h = data.readUInt32BE(20); }
  else { let i = 2; while (i < data.length) { const m = data[i + 1], l = data.readUInt16BE(i + 2); if (m >= 0xC0 && m <= 0xC3) { h = data.readUInt16BE(i + 5); w = data.readUInt16BE(i + 7); break; } i += 2 + l; } }
  return { data, w, h }; };
const image = (file, cm, alt) => { const { data, w, h } = dim(file), px = cm / 2.54 * 96; return new D.ImageRun({ type: file.endsWith('png') ? 'png' : 'jpg', data, transformation: { width: Math.round(px), height: Math.round(px * h / w) }, altText: { title: alt, description: alt, name: file } }); };
const fig = (file, cm, cap, id) => [new P({ alignment: A.CENTER, keepNext: true, spacing: { before: 160, after: 60 }, children: [image(file, cm, cap)] }),
  new P({ style: 'HinhCap', children: [new T({ text: `Hình ${next('Hình', id)}. `, bold: true }), ...runs(cap, { size: 24 })] })];
const line = { style: B.SINGLE, size: 4, color: '9AA5B4' }, none = { style: B.NONE, size: 0, color: 'FFFFFF' }, dark = { ...line, size: 10, color: '1F3A5F' };
const table = (cap, widths, rows, { align = [], size = 22, note, id, long } = {}) => {
  const total = widths.reduce((a, b) => a + b, 0), ws = widths.map(w => Math.round(w / total * CW)); ws[ws.length - 1] += CW - ws.reduce((a, b) => a + b, 0);
  const cell = (s, i, head, keep) => new TableCell({ width: { size: ws[i], type: W.DXA }, verticalAlign: D.VerticalAlign.CENTER, margins: { top: 50, bottom: 50, left: 90, right: 90 }, shading: head ? { type: D.ShadingType.CLEAR, fill: 'E6ECF4' } : undefined,
    children: [new P({ spacing: { line: 252, before: 0, after: 0 }, alignment: align[i] === 'c' ? A.CENTER : A.LEFT, keepNext: Boolean(keep), children: runs(String(s), { size, ...(head ? { bold: true } : {}) }) })] });
  return [...(cap ? [new P({ style: 'BangCap', children: [new T({ text: `Bảng ${next('Bảng', id)}. `, bold: true }), ...runs(cap, { size: 24 })] })] : []),
    new Table({ width: { size: CW, type: W.DXA }, columnWidths: ws, borders: { top: dark, bottom: dark, left: none, right: none, insideVertical: none, insideHorizontal: line }, rows: rows.map((r, k) => new TableRow({ tableHeader: k === 0, cantSplit: true, children: r.map((s, i) => cell(s, i, k === 0, long ? k < 2 || (note && k > rows.length - 3) : note || k < rows.length - 1)) })) }),
    new P({ style: 'Ghi', ...(note ? {} : { spacing: { before: 0, after: 60, line: 200 } }), children: note ? runs(note, { size: 21, italics: true }) : [] })];
};
/** Khối giả mã hoặc ví dụ, đóng khung, đánh số riêng theo chương. */
const code = (cap, lines, id, loai = 'Thuật toán') => [new P({ style: 'BangCap', children: [new T({ text: `${loai} ${next(loai, id)}. `, bold: true }), ...runs(cap, { size: 24 })] }),
  new Table({ width: { size: CW, type: W.DXA }, columnWidths: [CW], borders: { top: dark, bottom: dark, left: none, right: none, insideVertical: none, insideHorizontal: none }, rows: [new TableRow({ cantSplit: true, children: [new TableCell({ width: { size: CW, type: W.DXA }, margins: { top: 80, bottom: 80, left: 140, right: 100 }, shading: { type: D.ShadingType.CLEAR, fill: 'F7F9FC' },
    children: lines.map(s => new P({ spacing: { line: 250, before: 0, after: 0 }, children: [new T({ text: s.replace(/^ +/, m => ' '.repeat(m.length)), font: 'Consolas', size: 19 })] })) })] })] }),
  new P({ style: 'Ghi', spacing: { before: 0, after: 60, line: 200 }, children: [] })];
const sub = (a, b) => new D.MathSubScript({ children: [new M(a)], subScript: [new M(b)] });
const frac = (a, b) => new D.MathFraction({ numerator: a, denominator: b });
const eq = (id, ...c) => new P({ style: 'Eq', tabStops: [{ type: 'center', position: CW / 2 }, { type: 'right', position: CW }], children: [new T({ children: [new D.Tab()] }), new D.Math({ children: c }), new T({ children: [new D.Tab(), `(${next('CT', id)})`] })] });

const api = { p, li, h1, h2, h3, fig, table, code, eq, M, sub, frac, P, T, runs, info, D, front };
const parts = (info.phan || ['nd_0_mo_dau', 'nd_1_co_so', 'nd_2_thiet_ke', 'nd_3_chuc_nang', 'nd_4_copilot', 'nd_5_cai_dat', 'nd_6_thuc_nghiem', 'nd_7_ket_luan']).map(f => require(`./${f}.cjs`)(api));
const body = () => parts.flatMap(f => (f.than || f)());
body(); // lượt 1: thu thập số hình, bảng và tài liệu được trích
order = [...cited].sort((a, b) => REFS[a].s.localeCompare(REFS[b].s, 'en', { sensitivity: 'base' }));
words = 0; lost = new Set(); const content = body();
if (lost.size) throw new Error('Tham chiếu chưa có đích: ' + [...lost]);
const khongNhac = [...labels].filter(([k, v]) => !used.has(k) && !v.startsWith('(')).map(x => x.join('=')); if (khongNhac.length) console.log('Chưa nhắc trong bài:', khongNhac.join('; '));
const refList = [h1('TÀI LIỆU THAM KHẢO'), new P({ children: [new T({ text: 'Tiếng Anh', bold: true })], spacing: { after: 100 } }),
  ...order.map((k, i) => new P({ style: 'Ref', tabStops: [{ type: 'left', position: 567 }], children: [new T({ children: [`[${i + 1}]`, new D.Tab()] }), ...runs(REFS[k].t, { size: 24 })] }))];

// ---------- bìa (PL01), phụ bìa (PL02) ----------
const hl = s => (TODO(s) ? { highlight: 'yellow' } : {});
const mid = (s, o = {}, sp = {}) => new P({ alignment: A.CENTER, spacing: { before: 0, after: 60, ...sp }, children: [new T({ text: s, bold: true, ...o, ...hl(s) })] });
const left = (l, v, sp = {}) => new P({ spacing: { before: 0, after: 100, ...sp }, children: [new T({ text: l + ' ', bold: true, size: 28 }), new T({ text: v, bold: true, size: 28, ...hl(v) })] });
const bia = phu => [
  mid(info.daiHoc.toUpperCase(), { size: 24 }), mid(info.truong.toUpperCase(), { size: 24 }, { after: phu ? 1300 : 260 }),
  ...(phu ? [] : [new P({ alignment: A.CENTER, spacing: { after: 700 }, children: [image('logo.png', 2.4, 'Logo Trường Đại học Công nghệ')] })]),
  ...info.sinhVien.map(s => mid(s, { size: 28 })), mid('', {}, { after: phu ? 900 : 800 }),
  ...info.tenBia.map((s, i) => mid(s.toUpperCase(), { size: 34 }, { after: i < info.tenBia.length - 1 || info.hauTo ? 0 : phu ? 1100 : 1500, line: 420 })),
  ...(info.hauTo ? [mid(info.hauTo, { size: 30 }, { before: 200, after: phu ? 900 : 1300, line: 360 })] : []),
  mid(info.loai.toUpperCase(), { size: 28 }, { after: 160 }), mid(info.monHoc ? `Môn học: ${info.monHoc}` : `Ngành: ${info.nganh}`, { size: 28 }, { after: phu ? 1500 : 3300 }),
  ...(phu ? [left('Cán bộ hướng dẫn:', info.gvhd, { after: 2660 }), ...(info.dongHuongDan ? [left('Cán bộ đồng hướng dẫn:', info.dongHuongDan, { after: 700 })] : [])] : []),
  mid(`${info.noi} - ${info.nam}`.toUpperCase(), { size: 24 })];
const margin = { top: 1418, bottom: 1701, left: 1701, right: 1134 };
const khung = { margin, borders: { pageBorders: { offsetFrom: 'text' }, ...Object.fromEntries(['Top', 'Bottom', 'Left', 'Right'].map(k => ['pageBorder' + k, { style: B.DOUBLE, size: 6, space: 14, color: '000000' }])) } };
const empty = { default: new D.Footer({ children: [new P({})] }) };
const toc = (title, opt, brk) => [front(title, brk), new D.TableOfContents(title, { hyperlink: true, ...opt })];
const HF = { font: FONT, color: '000000', bold: true };
const doc = new D.Document({
  title: info.tenDeTai, creator: 'Nhóm Pixel Pilot', language: { value: 'vi-VN' }, features: { updateFields: false },
  styles: { default: { document: { run: { font: FONT, size: 26 } },
      heading1: { run: { ...HF, size: 30 }, paragraph: { alignment: A.CENTER, spacing: { before: 0, after: 280 }, keepNext: true } },
      heading2: { run: { ...HF, size: 28 }, paragraph: { spacing: { before: 260, after: 120 }, keepNext: true } },
      heading3: { run: { ...HF, size: 26, italics: true }, paragraph: { spacing: { before: 180, after: 100 }, keepNext: true } } },
    paragraphStyles: [
      ...['TOC1', 'TOC2', 'TOC3'].map((id, i) => ({ id, name: `toc ${i + 1}`, basedOn: 'Normal', next: 'Normal', run: { size: 24, ...(i ? {} : { bold: true }) }, paragraph: { indent: { left: i * 280 }, spacing: { before: i ? 0 : 60, after: 20 } } })),
      { id: 'Body', name: 'Body VN', basedOn: 'Normal', quickFormat: true, paragraph: { alignment: A.JUSTIFIED, indent: { firstLine: 567 }, spacing: { line: 312, after: 120 } } },
      { id: 'Item', name: 'Item VN', basedOn: 'Normal', paragraph: { alignment: A.JUSTIFIED, spacing: { line: 312, after: 120 } } },
      { id: 'TomTat', name: 'TomTat', basedOn: 'Normal', run: { size: 24 }, paragraph: { alignment: A.JUSTIFIED, indent: { firstLine: 567 }, spacing: { line: 312, after: 120 } } },
      { id: 'HinhCap', name: 'HinhCap', basedOn: 'Normal', run: { size: 24 }, paragraph: { alignment: A.CENTER, spacing: { after: 220 } } },
      { id: 'BangCap', name: 'BangCap', basedOn: 'Normal', run: { size: 24 }, paragraph: { alignment: A.CENTER, keepNext: true, spacing: { before: 200, after: 90 } } },
      { id: 'Ghi', name: 'Ghi', basedOn: 'Normal', run: { size: 21, italics: true }, paragraph: { alignment: A.JUSTIFIED, spacing: { before: 60, after: 200 } } },
      { id: 'Eq', name: 'Eq', basedOn: 'Normal', paragraph: { spacing: { before: 100, after: 140 } } },
      { id: 'Ref', name: 'Ref', basedOn: 'Normal', run: { size: 24 }, paragraph: { alignment: A.LEFT, indent: { left: 567, hanging: 567 }, spacing: { line: 276, after: 90 } } }] },
  numbering: { config: [{ reference: 'bul', levels: [{ level: 0, format: D.LevelFormat.BULLET, text: '–', alignment: A.LEFT, style: { paragraph: { indent: { left: 851, hanging: 284 } } } }] },
    { reference: 'num', levels: [{ level: 0, format: D.LevelFormat.DECIMAL, text: '%1.', alignment: A.LEFT, style: { paragraph: { indent: { left: 908, hanging: 341 } } } }] }] },
  sections: [
    { properties: { page: khung }, footers: empty, children: bia(false) },
    { properties: { page: khung }, footers: empty, children: bia(true) },
    { properties: { page: { margin } }, footers: empty, children: [...parts[0].dau(), ...toc('MỤC LỤC', { headingStyleRange: '1-3' }, true), ...parts[0].vietTat()] },
    { properties: { page: { margin, pageNumbers: { start: 1, formatType: D.NumberFormat.DECIMAL } } },
      footers: { default: new D.Footer({ children: [new P({ alignment: A.CENTER, children: [new T({ children: [D.PageNumber.CURRENT] })] })] }) }, children: [...content, ...refList] }]
});
D.Packer.toBuffer(doc).then(b => { fs.writeFileSync(path.join(here, TEN + '.docx'), b); console.log('docx', (b.length / 1e6).toFixed(2), 'MB; chữ trong đoạn văn', words, '; hình', [...labels.values()].filter(v => v.startsWith('Hình')).length, '; tài liệu', order.length); });
