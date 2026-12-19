/** Tạo Slide_Pixel_Pilot.pptx. Chạy: NODE_PATH=<nơi có pptxgenjs, jszip> APPLY_THEME=<apply_theme.js> node build.cjs */
const path = require('path'), sharp = require('../../node_modules/sharp'), Pptx = require('pptxgenjs');
const R = path.join(__dirname, '../..'), H = path.join(R, 'docs/bao-cao-cuoi-ky/hinh'), K = path.join(R, 'benchmark/flux-klein/2026-12-06T11-03-22'), W = path.join(R, 'benchmark/web-edit-2026-12-17');
const info = require('../bao-cao-cuoi-ky/thong_tin.json');
const THEME = { name: 'Pixel Pilot', headFontFace: 'Calibri', bodyFontFace: 'Calibri', colors: { dk1: '1B1430', lt1: 'FFFFFF', dk2: '625D75', lt2: 'F2F0FA', accent1: '6B46F0', accent2: 'B87A0A', accent3: '1A7F71', accent4: 'C7BEEA', accent5: '3B2F63', accent6: 'C0492F', hlink: '6B46F0', folHlink: '6B46F0' } };
const pres = new Pptx(); pres.layout = 'LAYOUT_WIDE'; pres.theme = { headFontFace: 'Calibri', bodyFontFace: 'Calibri' };
pres.title = 'Pixel Pilot – Báo cáo đồ án'; pres.author = 'Nhóm Pixel Pilot';
const C = pres.SchemeColor, INK = C.text1, MUTE = C.text2, BG = C.background1, TINT = C.background2, PUR = C.accent1, AMB = C.accent2, GRN = C.accent3, LIL = C.accent4, DEEP = C.accent5;
const ph = (name, type, o) => ({ placeholder: { options: { name, type, ...o }, text: '' } });
pres.defineSlideMaster({ title: 'TOI', background: { color: INK }, objects: [
  ph('title', 'title', { x: 0.7, y: 2.0, w: 6.1, h: 2.5, fontSize: 36, bold: true, color: BG, align: 'left', valign: 'top', margin: 0 }),
  ph('body', 'body', { x: 0.7, y: 4.75, w: 6.1, h: 1.9, fontSize: 18, color: LIL, align: 'left', valign: 'top', margin: 0 })] });
pres.defineSlideMaster({ title: 'NOI_DUNG', background: { color: BG }, objects: [
  ph('title', 'title', { x: 0.6, y: 0.5, w: 12.1, h: 0.95, fontSize: 32, bold: true, color: INK, align: 'left', valign: 'top', margin: 0 }),
  { text: { text: 'Pixel Pilot', options: { x: 0.6, y: 6.98, w: 3, h: 0.3, fontSize: 11, color: MUTE, margin: 0 } } }],
  slideNumber: { x: 12.1, y: 6.98, w: 0.65, h: 0.3, fontSize: 11, color: MUTE, align: 'right' } });

const img = async (f, w, o = {}) => { let s = sharp(f); if (o.crop) s = s.extract(o.crop); return 'image/jpeg;base64,' + (await s.resize(w).flatten({ background: o.bg || '#fff' }).jpeg({ quality: 86 }).toBuffer()).toString('base64'); };
let n = 0;
const T = (s, text, x, y, w, h, o = {}) => s.addText(text, { isTextBox: true, x, y, w, h, fontSize: 16, color: INK, margin: 0, valign: 'top', align: 'left', objectName: 'Chữ ' + ++n, ...o });
const box = (s, text, x, y, w, h, o = {}) => s.addText(text, { shape: 'roundRect', rectRadius: 0.08, x, y, w, h, fontSize: 16, color: INK, fill: { color: TINT }, align: 'center', valign: 'middle', margin: 6, objectName: 'Khối ' + ++n, ...o });
const arrow = (s, x, y, w, h, o = {}) => s.addShape('line', { x, y, w, h, line: { color: MUTE, width: 1.75, endArrowType: 'triangle' }, objectName: 'Mũi tên ' + ++n, ...o });
const thick = () => ({ line: { color: PUR, width: 3, endArrowType: 'triangle' } });
const pic = (s, data, x, y, w, h, alt) => s.addImage({ data, x, y, w, h, altText: alt, objectName: 'Ảnh ' + ++n });
const cap = (s, x0, x, y, w, o = {}) => T(s, x0, x, y, w, 0.35, { fontSize: 14, color: MUTE, ...o });
let sec = ''; const section = x => { sec = x; pres.addSection({ title: x }); };
const slide = (title, notes) => { const s = pres.addSlide({ masterName: 'NOI_DUNG', sectionTitle: sec }); s.addText(title, { placeholder: 'title' }); s.addNotes(notes); return s; };
const b = (x, o = {}) => ({ text: x, options: { bold: true, ...o } }), t = (x, o = {}) => ({ text: x, options: o });
const cell = (x, o = {}) => ({ text: x, options: o }), hd = x => cell(x, { bold: true, color: BG, fill: { color: DEEP } });
const big = (s, so, mo, x, y, w, c = PUR) => { T(s, so, x, y, w, 0.85, { fontSize: 44, bold: true, color: c }); T(s, mo, x, y + 0.87, w, 0.8, { fontSize: 18 }); };
const border = () => ({ type: 'solid', pt: 0.75, color: LIL });

(async () => {
  const before = await img(K + '/06-ket-hop-3-che-do-before.png', 1000), after = await img(K + '/06-ket-hop-3-che-do-after-v2.png', 1000), woman = await img(K + '/07-trang-phuc-anh-doc-before.png', 600);

  section('Mở đầu');
  { const s = pres.addSlide({ masterName: 'TOI', sectionTitle: sec });
    pic(s, before, 8.333, 0, 5, 3.75, 'Phòng khách ban đầu'); pic(s, after, 8.333, 3.75, 5, 3.75, 'Phòng khách sau khi sửa');
    T(s, 'PIXEL PILOT', 0.7, 1.25, 6, 0.45, { fontSize: 20, bold: true, color: LIL, charSpacing: 3 });
    s.addText('Trợ lý AI sửa ảnh bằng hội thoại, ngay trong môi trường lập trình', { placeholder: 'title' });
    s.addText([...info.sinhVien.map(x => t(x, { breakLine: true })), t('GVHD: ' + info.gvhd, { breakLine: true }), t('Môn Dự án khoa học', { breakLine: true }), t('Trường Đại học Công nghệ, ĐHQGHN · ' + info.nam)], { placeholder: 'body' });
    s.addNotes('[0:00–0:30]\nEm chào thầy và các bạn. Nhóm em xin trình bày đồ án Pixel Pilot, tên đầy đủ là “' + info.tenDeTai + '”.\nBên phải là một ảnh trước và sau khi sửa. Chỉ một lần chạy, chiếc ghế đổi màu, cái cốc dời chỗ và bức tranh biến mất. Phần trình bày khoảng 13 phút, sau đó là demo.'); }

  { const s = slide('Một chỉnh sửa nhỏ buộc lập trình viên rời trình soạn thảo', '[0:30–1:20]\nKhi làm một trang web, lập trình viên hay cần những chỉnh sửa nhỏ: đổi màu một vật, tách nền, nén ảnh, xuất icon. Mỗi lần như vậy phải mở phần mềm khác, sửa, tải về, đổi tên rồi chép vào dự án.\nTrợ lý AI trong trình soạn thảo chủ yếu phục vụ mã nguồn, còn công cụ sửa ảnh lại là ứng dụng riêng. Pixel Pilot ghép hai thứ đó: nói hoặc khoanh vùng, xem trước, rồi áp dụng.\nNói rõ: đây là quan sát và động cơ của nhóm, nhóm chưa đo tiết kiệm được bao nhiêu thời gian.');
    T(s, 'Cách làm quen thuộc', 0.6, 1.95, 6, 0.4, { fontSize: 20, bold: true, color: MUTE });
    ['Mở phần mềm ảnh', 'Sửa', 'Tải về', 'Đổi tên', 'Chép vào dự án'].forEach((x, i) => { box(s, x, 0.6 + i * 2.51, 2.5, 2.05, 0.95); if (i < 4) arrow(s, 2.72 + i * 2.51, 2.975, 0.32, 0); });
    T(s, 'Với Pixel Pilot', 0.6, 4.25, 6, 0.4, { fontSize: 20, bold: true, color: PUR });
    ['Nói tiếng Việt hoặc khoanh vùng', 'Xem trước thao tác và chi phí', 'Áp dụng vào dự án'].forEach((x, i) => { box(s, x, 0.6 + i * 4.2, 4.8, 3.7, 1.2, { fill: { color: PUR }, color: BG, bold: true, fontSize: 18 }); if (i < 2) arrow(s, 4.38 + i * 4.2, 5.4, 0.35, 0); }); }

  { const s = slide('Đồ án trả lời ba câu hỏi', '[1:20–2:00]\nNhóm không huấn luyện mô hình mới. Phần nghiên cứu nằm ở cách điều phối các mô hình có sẵn, và đo xem cách đó tốt tới đâu.\nCâu một về hiểu câu lệnh nhiều lượt. Câu hai về sửa ảnh theo vùng. Câu ba là chạy thật toàn bộ chức năng để biết cái gì đúng, cái gì chưa. Phần đánh giá ở cuối sẽ trả lời lần lượt ba câu này.');
    [['Hiểu lời', 'Kết hợp luật với mô hình ngôn ngữ có hiểu câu lệnh nhiều lượt tốt hơn dùng riêng từng thành phần không?'], ['Sửa đúng chỗ', 'Sửa nhiều vùng trong một lần gọi đạt tới đâu về mức đáp ứng, thời gian, chi phí và giữ nguyên phần còn lại?'], ['Chạy thật', 'Khi dùng thật toàn bộ chức năng, cái nào đúng, cái nào chưa, và vì sao?']].forEach(([a, c], i) => {
      const x = 0.6 + i * 4.15; box(s, '', x, 2.0, 3.8, 3.9); T(s, 'CH' + (i + 1), x + 0.35, 2.3, 3, 0.75, { fontSize: 40, bold: true, color: PUR });
      T(s, a, x + 0.35, 3.15, 3.1, 0.45, { fontSize: 22, bold: true }); T(s, c, x + 0.35, 3.7, 3.1, 2.0, { fontSize: 17 }); }); }

  section('Sản phẩm');
  { const s = slide('Một lõi dùng chung, hai nơi sử dụng', '[2:00–2:50]\nSản phẩm có hai mặt: tiện ích trong VS Code và bản web để dùng thử không cần cài đặt. Cả hai gọi chung một phần lõi gồm bộ máy hội thoại, phát hiện vùng, bộ điều hợp mô hình và xử lý ảnh.\nNhờ vậy, chương trình đánh giá chạy đúng mã mà người dùng đang dùng.\nViệc nào thuật toán thường làm được thì xử lý tại chỗ và miễn phí. Gemini lo phần hiểu ngôn ngữ và tìm vật. Runware cung cấp mô hình vẽ ảnh.');
    box(s, [b('Tiện ích VS Code', { breakLine: true }), t('React và extension host', { fontSize: 14 })], 1.4, 1.75, 4.6, 1.05); box(s, [b('Bản web dùng thử', { breakLine: true }), t('Máy chủ Node.js', { fontSize: 14 })], 7.3, 1.75, 4.6, 1.05);
    arrow(s, 3.7, 2.87, 0, 0.5); arrow(s, 9.6, 2.87, 0, 0.5);
    box(s, [b('Lõi dùng chung', { fontSize: 20, breakLine: true }), t('Hội thoại · Phát hiện vùng · Bộ điều hợp mô hình · Xử lý ảnh')], 1.4, 3.45, 10.5, 1.15, { fill: { color: PUR }, color: BG });
    [3.05, 6.65, 10.25].forEach(x => arrow(s, x, 4.67, 0, 0.5));
    [['Tại chỗ', 'Sharp, ComfyUI, ONNX', 'Nén, icon, chỉnh nhanh'], ['Google Gemini', 'Flash-Lite', 'Hiểu câu lệnh, tìm vật, OCR'], ['Runware', 'FLUX.3 Klein, FLUX.1, BiRefNet', 'Sinh, sửa, tách nền']].forEach(([a, c, d], i) => box(s, [b(a, { breakLine: true, fontSize: 18 }), t(c, { breakLine: true, fontSize: 14 }), t(d, { fontSize: 14, color: MUTE })], 1.4 + i * 3.6, 5.25, 3.3, 1.35)); }

  { const s = slide('Một lần chạy: đổi màu ghế, dời cốc, xoá tranh', '[2:50–3:50]\nĐây là chức năng trung tâm. Người dùng khoanh tối đa năm vùng, mỗi vùng chọn sửa, di chuyển hoặc xoá, rồi chạy một lần.\nBên trong, ba thao tác dùng chung một cách biểu diễn: một hộp nguồn và một hộp đích. Có nguồn kèm yêu cầu là sửa. Thêm đích là di chuyển. Có nguồn mà không có đích là xoá.\nHai ảnh này lấy từ bộ thử nghiệm, chạy hết 9,6 giây và 0,0036 đô la.');
    pic(s, before, 0.6, 1.55, 5.6, 4.2, 'Trước khi sửa'); pic(s, after, 7.13, 1.55, 5.6, 4.2, 'Sau khi sửa'); arrow(s, 6.33, 3.65, 0.67, 0, thick());
    cap(s, 'Trước', 0.6, 5.85, 3); cap(s, 'Sau: một lần gọi, 9,6 giây, 0,0036 USD', 7.13, 5.85, 5.6);
    T(s, [b('Sửa', { color: PUR }), t(' ghế      '), b('Di chuyển', { color: PUR }), t(' cốc      '), b('Xoá', { color: PUR }), t(' bức tranh')], 0.6, 6.35, 12, 0.4, { fontSize: 20 }); }

  { const ui = await img(H + '/web/n2_ket_qua.jpg', 1000, { crop: { left: 0, top: 170, width: 1281, height: 1520 } });
    const s = slide('Dán lại ảnh gốc ngoài vùng, rồi để Gemini kiểm tra', '[3:50–4:50]\nMô hình luôn vẽ lại cả bức ảnh, nên phần ngoài vùng cũng bị đổi nhẹ. Nhóm thêm hai bước.\nBước một, hệ thống dán lại điểm ảnh gốc ở ngoài vùng. Trong bảy ca thử, phần bị đổi từ 0,2 đến 5,1% về 0%.\nBước hai, Gemini so ảnh trước và sau theo từng yêu cầu. Ảnh bên phải là một lần chạy thật: mô hình vẽ lệch 22,3% điểm ảnh ngoài vùng, góc bàn bị vỡ khi dán lại, và Gemini chỉ ra đúng lỗi đó kèm nút chạy lại.\nBước kiểm tra này khớp với nhóm 28 trên 30 lần. Hai lần sai đều là bỏ qua màu ghế bị lệch, nên chỉ dùng để tham khảo.');
    pic(s, ui, 8.3, 1.6, 4.43, 4.43 * 1520 / 1281, 'Màn hình kết quả có phần Gemini kiểm tra');
    big(s, '0,2–5,1% → 0%', 'điểm ảnh ngoài vùng bị đổi, trước và sau khi dán lại ảnh gốc (7 ca)', 0.6, 1.85, 7);
    big(s, '28/30', 'lần Gemini chấm khớp với nhóm. Hai lần sai đều bỏ qua màu ghế lệch', 0.6, 4.1, 7); }

  { const room = await img(W + '/room-16x9.jpg', 1200), lh = await img(W + '/lighthouse-16x9.jpg', 1200);
    const s = slide('Vẽ tiếp khung: ảnh rộng ra, phần gốc giữ nguyên', '[4:50–5:35]\nCần ảnh bìa 16:9 mà chỉ có ảnh 4:3? Chức năng này vẽ thêm phần cảnh còn thiếu. Khung nét đứt là ảnh gốc, hai bên là phần mới.\nSau khi vẽ, hệ thống đo độ lệch, đo vết nối, và tự thử lại tối đa ba lần mỗi chiều.\nTrong tám ca thử, bảy ca liền mạch, một ca lệch nhẹ ở góc thảm. Thời gian từ 8 đến 33 giây. Chức năng này kém ổn định hơn sửa theo vùng, và khi không chắc, hệ thống báo rõ cho người dùng.');
    [[room, 0.6], [lh, 6.83]].forEach(([d, x], i) => { const w = 5.9, h = w * 768 / 1365; pic(s, d, x, 1.65, w, h, 'Ảnh đã vẽ tiếp sang 16:9'); s.addShape('rect', { x: x + w * 170.5 / 1365, y: 1.68, w: w * 1024 / 1365, h: h - 0.06, fill: { color: BG, transparency: 100 }, line: { color: BG, width: 2.25, dashType: 'dash' }, objectName: 'Khung ảnh gốc ' + i }); });
    cap(s, 'Trong nét đứt: ảnh gốc 4:3. Hai bên: phần mô hình vẽ thêm.', 0.6, 5.1, 10);
    [['7/8', 'ca liền mạch'], ['8–33 giây', 'mỗi ca'], ['0,002–0,011 USD', 'mỗi ca']].forEach(([a, c], i) => T(s, [b(a, { fontSize: 28, color: PUR }), t('  ' + c, { fontSize: 17 })], [0.6, 4.2, 8.3][i], 5.8, 4.4, 0.6)); }

  { const g = ['tach_nen', 'thay_nen', 'style_anime', 'style_oil_painting'], L = ['Tách nền', 'Thay nền', 'Phong cách anime', 'Tranh sơn dầu'];
    const s = slide('Cùng một ảnh, nhiều cách biến đổi', '[5:35–6:10]\nNgoài sửa theo vùng, sản phẩm có tách nền, thay nền, đổi phong cách, phóng to, và chỉnh sáng, chỉnh màu miễn phí ngay trên trình duyệt.\nỞ tab Sinh ảnh, người dùng mô tả bằng tiếng Việt, chọn phong cách và tạo một đến bốn ảnh. Giữ lại seed thì có thể chỉnh câu mô tả mà không phải bắt đầu lại từ một bố cục ngẫu nhiên khác.');
    const w = 2.3, h = w * 4 / 3;
    for (let i = 0; i < 5; i++) { const x = 0.6 + i * 2.45; pic(s, i ? await img(H + '/kq/' + g[i - 1] + '.png', 600, { bg: '#e4dff5' }) : woman, x, 1.7, w, h, i ? L[i - 1] : 'Ảnh gốc'); cap(s, i ? L[i - 1] : 'Ảnh gốc', x, 4.87, w, { fontSize: 16, bold: true, color: i ? INK : MUTE }); }
    T(s, [b('Có thêm: '), t('sinh ảnh từ mô tả, phóng to 2x và 4x, chỉnh nhanh miễn phí, mô tả ảnh, dò biên, bản đồ độ sâu, chuyển SVG')], 0.6, 5.7, 12.1, 0.8, { fontSize: 18 }); }

  { const ui = await img(H + '/kq/the-goi-dich-vu.png', 800), code = await img(H + '/kq/code_render.png', 800);
    const s = slide('Dev Tools đưa ảnh tới dạng dùng được trong dự án', '[6:10–6:50]\nPhần này dành riêng cho lập trình viên.\nNén ảnh: ảnh phòng khách 1,51 MB còn 63,4 KB ở định dạng WebP. Xuất trọn bộ icon kèm đoạn mã dán vào trang. Đọc chữ trong ảnh. Nén hàng loạt tối đa mười ảnh.\nẢnh thành mã: bên trái là ảnh giao diện đưa vào, bên phải là trang HTML dựng từ mã sinh ra. Mã chỉ hiển thị để người dùng đọc và chép, hệ thống không tự chạy.');
    pic(s, ui, 0.6, 1.7, 4.1, 4.1 * .72, 'Ảnh giao diện đưa vào'); pic(s, code, 5.3, 1.7, 4.1, 4.1 * .72, 'Trang dựng từ mã sinh ra'); arrow(s, 4.79, 3.18, 0.42, 0, thick());
    cap(s, 'Ảnh giao diện đưa vào', 0.6, 4.73, 4); cap(s, 'Trang dựng từ mã được sinh', 5.3, 4.73, 4);
    T(s, '−96%', 9.9, 1.65, 2.8, 0.85, { fontSize: 44, bold: true, color: PUR }); T(s, 'dung lượng khi nén một ảnh 1,51 MB sang WebP, còn 63,4 KB', 9.9, 2.52, 2.8, 1.3, { fontSize: 18 });
    ['Bộ icon web, iOS, Android', 'Đọc chữ trong ảnh (OCR)', 'Nén hàng loạt ra tệp .zip', 'Ảnh AI có nhãn nguồn gốc'].forEach((x, i) => box(s, x, 0.6 + i * 3.07, 5.55, 2.9, 0.9)); }

  section('Copilot');
  { const navy = await img(H + '/kq/copilot_ghe.png', 900);
    const s = slide('Copilot hiểu những câu rất ngắn vì nhớ ngữ cảnh', '[6:50–7:50]\nTrong trò chuyện, câu nói càng về sau càng ngắn. “Xanh navy” đứng một mình gần như vô nghĩa.\nỞ đây người dùng viết “đổi màu cái ghế”. Thiếu màu, nên Copilot hỏi lại và đưa lựa chọn. Khi người dùng trả lời “xanh navy”, Copilot ghép vào yêu cầu đang chờ, nhờ Gemini tìm chiếc ghế, khoanh vùng và báo giá. Chỉ khi người dùng bấm chạy mới tốn tiền.\nSau đó có thể nói “đậm hơn”, “à nhầm, ý mình là cái cốc”, hay “hoàn tác”. Gõ không dấu cũng hiểu.');
    const me = (x, y, w) => box(s, x, 7.0 - w, y, w, 0.6, { fill: { color: PUR }, color: BG, fontSize: 18 }), bot = (x, y, h) => box(s, x, 0.6, y, 5.2, h, { align: 'left', fontSize: 18, margin: 10 });
    me('đổi màu cái ghế', 1.6, 2.5); bot('Đổi cái ghế sang màu gì?\nĐỏ · Xanh navy · Đen · Trắng', 2.4, 0.95); me('xanh navy', 3.55, 1.8); bot('Đã khoanh vùng cái ghế. Kiểm tra khung rồi bấm Chạy. Khoảng $0.004.', 4.35, 0.95); me('hoàn tác', 5.5, 1.6); cap(s, 'Lời thoại được rút gọn từ giao diện', 0.6, 6.35, 5);
    pic(s, navy, 7.6, 1.6, 5.13, 3.85, 'Kết quả: ghế màu xanh navy'); cap(s, 'Kết quả thật sau khi bấm Chạy: 8,2 giây, 0,0024 USD', 7.6, 5.55, 5.1); }

  { const s = slide('Luật đi trước, mô hình chỉ xử lý câu khó', '[7:50–8:50]\nĐây là đóng góp chính về thiết kế. Câu rõ ràng hoặc câu nối tiếp do bộ luật xử lý, gần như tức thì và không tốn lượt gọi. Câu nói gián tiếp, ví dụ “ảnh hơi tối quá, cho sáng lên được không”, mới chuyển cho Gemini.\nGemini chỉ được chọn một trong sáu hàm định trước. Không hàm nào đọc tệp, đọc khoá hay chạy lệnh. Vì vậy dù câu lệnh có lừa được mô hình, hệ thống cũng không làm gì ngoài các thao tác sửa ảnh.\nNếu Gemini lỗi hoặc hết lượt, Copilot vẫn chạy ở chế độ cơ bản. Và mọi thao tác tốn phí đều dừng ở bước duyệt.');
    T(s, 'Giảm 84–90% số lượt gọi mô hình so với gửi mọi câu cho Gemini', 0.6, 1.7, 12, 0.5, { fontSize: 22, bold: true, color: PUR });
    box(s, [b('Câu của người dùng', { breakLine: true }), t('kèm trạng thái hội thoại', { fontSize: 14 })], 0.6, 3.0, 2.6, 1.2); arrow(s, 3.28, 3.6, 0.5, 0);
    box(s, [b('Bộ luật', { fontSize: 20, breakLine: true }), t('Chặn câu nguy hiểm', { breakLine: true, fontSize: 14 }), t('Điền chỗ thiếu, câu nối tiếp', { fontSize: 14 })], 3.85, 2.8, 2.9, 1.6, { fill: { color: PUR }, color: BG });
    arrow(s, 6.83, 3.6, 2.85, 0, thick()); T(s, 'Hiểu ngay', 7.2, 3.13, 2, 0.35, { align: 'center', bold: true });
    arrow(s, 5.3, 4.48, 0, 0.65); T(s, 'Câu khó', 5.5, 4.62, 1.3, 0.35, { bold: true });
    box(s, [b('Gemini', { fontSize: 20, breakLine: true }), t('Chỉ chọn 1 trong 6 hàm', { fontSize: 14 })], 3.85, 5.2, 2.9, 1.1, { fill: { color: AMB }, color: BG });
    s.addShape('line', { x: 6.75, y: 5.75, w: 4.475, h: 0, line: { color: MUTE, width: 1.75 }, objectName: 'Nối 1' }); arrow(s, 11.225, 4.48, 0, 1.27, { flipV: true });
    box(s, [b('Người dùng duyệt', { fontSize: 20, breakLine: true }), t('Xem khung, các bước và chi phí', { fontSize: 14 })], 9.75, 2.8, 2.95, 1.6, { fill: { color: GRN }, color: BG }); }

  section('Đánh giá');
  { const s = slide('CH1: kết hợp đúng 83/85 lượt, hơn hẳn chỉ dùng mô hình', '[8:50–9:50]\nNhóm viết bộ dữ liệu 48 hội thoại, 85 lượt, chủ yếu tiếng Việt, rồi chạy cùng dữ liệu qua ba cấu hình.\nKết hợp đúng 83 trên 85 lượt, tức 97,6%, và lặp lại lần hai vẫn 83. Chỉ dùng luật đúng 78, chỉ dùng mô hình đúng 74.\nVới chỉ dùng mô hình, khác biệt có ý nghĩa thống kê, p bằng 0,004. Với chỉ dùng luật thì chưa đủ bằng chứng: p bằng 0,18 và 0,06 ở hai lần đo.\nNói thẳng điểm yếu: bộ luật được hoàn thiện trên chính bộ dữ liệu này, nên kết quả trên câu hoàn toàn mới có thể thấp hơn.');
    s.addChart('bar', [{ name: 'Lượt đúng trên 85', labels: ['Chỉ mô hình', 'Chỉ luật', 'Kết hợp (lần 1)', 'Kết hợp (lần 2)'], values: [74, 78, 83, 83] }], { x: 0.5, y: 1.55, w: 7.5, h: 4.6, barDir: 'bar', catAxisOrientation: 'maxMin', valAxisHidden: true, valAxisMinVal: 0, valAxisMaxVal: 85, valGridLine: { style: 'none' }, catGridLine: { style: 'none' }, chartColors: [THEME.colors.accent1], barGapWidthPct: 55, showValue: true, dataLabelPosition: 'inEnd', dataLabelColor: BG, dataLabelFontSize: 18, dataLabelFontBold: true, dataLabelFontFace: '+mn-lt', catAxisLabelFontFace: '+mn-lt', catAxisLabelFontSize: 16, catAxisLabelColor: INK, showTitle: true, title: 'Số lượt đúng trên tổng 85 lượt', titleFontFace: '+mn-lt', titleFontSize: 16, titleColor: MUTE, showLegend: false, altText: 'Chỉ mô hình 74, chỉ luật 78, kết hợp 83 và 83 trên 85 lượt' });
    T(s, 'p = 0,004', 8.6, 1.7, 4.1, 0.7, { fontSize: 36, bold: true, color: PUR }); T(s, 'so với chỉ mô hình: khác biệt có ý nghĩa thống kê', 8.6, 2.42, 4.1, 0.75, { fontSize: 18 });
    T(s, 'p = 0,18 và 0,06', 8.6, 3.45, 4.1, 0.7, { fontSize: 36, bold: true, color: AMB }); T(s, 'so với chỉ luật, hai lần đo: cao hơn nhưng chưa đủ bằng chứng', 8.6, 4.17, 4.1, 0.75, { fontSize: 18 });
    T(s, 'Lưu ý: bộ luật được hoàn thiện trên chính bộ dữ liệu này.', 8.6, 5.3, 4.1, 0.7, { fontSize: 16, color: MUTE }); cap(s, '48 hội thoại do nhóm viết. Kiểm định McNemar chính xác.', 0.6, 6.3, 8); }

  { const s = slide('CH2: sửa ba vật tốn bằng sửa một vật', '[9:50–10:40]\nTám ca thử gồm đổi màu, đổi chất liệu, sửa hai vật, di chuyển, xoá, kết hợp ba thao tác, đổi trang phục và ảnh 4K. Cả tám đều đáp ứng yêu cầu theo đánh giá bằng mắt của nhóm.\nVới ảnh 1024, thời gian trung vị 10,5 giây và 0,0036 đô la. Ca ba thao tác cũng ở mức đó, nên gộp vùng là có lợi thật.\nẢnh 4K chậm hơn nhiều, 53 giây và 0,026 đô la. Mỗi ca mới chạy một lần, và người chấm là nhóm, nên đây là kết quả thăm dò.');
    s.addTable([['Ca thử', 'Thời gian', 'Chi phí (USD)'].map(hd), ...[['Đổi màu ghế', '13,8 giây', '0,0036'], ['Xoá đèn', '9,9 giây', '0,0036'], ['Sửa, dời và xoá ba vật', '9,6 giây', '0,0036'], ['Ảnh 4K, đổi màu đèn', '53,3 giây', '0,0261']].map((r, i) => r.map(x => cell(x, { bold: i === 2, fill: { color: i === 2 ? TINT : BG } })))], { x: 0.6, y: 1.8, w: 7.3, colW: [3.5, 1.9, 1.9], rowH: 0.65, fontSize: 18, color: INK, valign: 'middle', border: border(), objectName: 'Bảng kết quả sửa vùng' });
    cap(s, 'Bốn trong tám ca. Mỗi ca chạy một lần, ngày 06/12/2026.', 0.6, 5.25, 7.3);
    big(s, '8/8', 'ca đáp ứng yêu cầu, do nhóm tự chấm bằng mắt', 8.6, 1.7, 4.1); big(s, '10,5 giây', 'thời gian trung vị với ảnh cạnh dài 1024', 8.6, 3.75, 4.1); }

  { const s = slide('CH3: chạy thật lộ ra bốn lỗi mà kiểm thử tự động bỏ sót', '[10:40–11:30]\nSản phẩm hiện có 277 kiểm thử tự động, lần chạy gần nhất đều đạt. Nhưng khi chạy thật từng chức năng, nhóm tìm ra bốn lỗi mà bộ kiểm thử lúc đó không thấy.\nVí dụ đổi phong cách: yêu cầu hợp lệ, phản hồi hợp lệ, nhưng ảnh gần như không đổi. Nhóm chuyển sang FLUX.3 Klein thì ra kết quả như hình bên phải.\nBài học: với phần mềm dựa trên mô hình sinh, chạy thật và nhìn vào kết quả phải là bước bắt buộc. Đó cũng là lý do có bước Gemini kiểm tra.');
    const ani = await img(H + '/kq/style_anime.png', 600);
    [['Đổi phong cách gần như không đổi gì', 'Chuyển sang FLUX.3 Klein'], ['Câu tiếng Việt gửi thẳng tới mô hình ảnh', 'Dừng và báo lý do khi không dịch được'], ['Sinh mã sai công nghệ đã chọn', 'Viết lại chỉ dẫn, thêm kiểm thử'], ['Khung xem trước mất định dạng', 'Nguyên nhân: chính sách bảo mật chặn CSS']].forEach(([a, c], i) => { const y = 1.75 + i * 1.12; s.addText(String(i + 1), { shape: 'ellipse', x: 0.6, y, w: 0.55, h: 0.55, fill: { color: PUR }, color: BG, bold: true, fontSize: 16, align: 'center', valign: 'middle', margin: 0, objectName: 'Số ' + i }); T(s, a, 1.4, y - 0.05, 6, 0.4, { fontSize: 20, bold: true }); T(s, c, 1.4, y + 0.36, 6, 0.4, { fontSize: 16, color: MUTE }); });
    pic(s, woman, 7.75, 1.7, 2.4, 3.2, 'Ảnh đưa vào'); pic(s, ani, 10.33, 1.7, 2.4, 3.2, 'Anime sau khi sửa lỗi'); cap(s, 'Ảnh đưa vào', 7.75, 4.97, 2.4); cap(s, 'Anime, sau khi sửa lỗi', 10.33, 4.97, 2.4);
    T(s, '277 kiểm thử tự động đều đạt vẫn chưa nói được ảnh có đúng ý hay không', 7.75, 5.55, 5, 0.75, { fontSize: 18, bold: true }); }

  section('Kết luận');
  { const s = slide('Bản web công khai: khoá ở máy chủ, chi tiêu có giới hạn', '[11:30–12:05]\nBản web dùng khoá API của nhóm nên cần được bảo vệ. Khoá chỉ nằm ở máy chủ. Người dùng phải có mã truy cập, nhập sai tám lần thì bị khoá 15 phút.\nMỗi người 15 lượt chạy mô hình ảnh mỗi ngày, toàn hệ thống 0,30 đô la một ngày. Tiền được giữ chỗ trước khi gọi để nhiều yêu cầu cùng lúc không vượt ngân sách.\nGiới hạn cần nói: bộ đếm nằm trên máy chủ miễn phí, nên có thể mất khi máy chủ khởi động lại.');
    [['Khoá API', 'chỉ nằm ở máy chủ, không gửi xuống trình duyệt'], ['15 lượt', 'chạy mô hình ảnh cho mỗi người mỗi ngày'], ['0,30 USD', 'ngân sách của cả hệ thống mỗi ngày'], ['Chạy một lần', 'với mỗi kế hoạch đã duyệt, hết hạn sau 10 phút']].forEach(([a, c], i) => { const x = 0.6 + (i % 2) * 6.2, y = 1.75 + Math.floor(i / 2) * 2.3; box(s, '', x, y, 5.9, 2.0); T(s, a, x + 0.35, y + 0.35, 5.2, 0.65, { fontSize: 32, bold: true, color: PUR }); T(s, c, x + 0.35, y + 1.1, 5.2, 0.6, { fontSize: 18 }); }); }

  { const s = slide('Làm được gì, còn thiếu gì', '[12:05–13:00]\nNhóm đã làm được một công cụ chạy thật trên hai nền tảng, một kiến trúc hội thoại lai có số liệu so sánh, và một quy trình sửa ảnh nhiều vùng có kiểm soát.\nHạn chế lớn nhất là chưa có người dùng ngoài nhóm thử nghiệm, nên nhóm không khẳng định công cụ tiết kiệm bao nhiêu thời gian. Dữ liệu còn nhỏ và do nhóm tự viết, tự chấm. Sản phẩm phụ thuộc Gemini bản miễn phí, buổi tối hay quá tải.\nVì vậy việc đầu tiên tiếp theo là thử với người dùng thật.');
    const col = (x, h, c, items) => { box(s, '', x, 1.7, 3.85, 4.8); T(s, h, x + 0.3, 1.95, 3.3, 0.45, { fontSize: 22, bold: true, color: c }); T(s, items.map((y, i) => t(y, { bullet: { indent: 14 }, breakLine: i < items.length - 1 })), x + 0.3, 2.6, 3.3, 3.7, { fontSize: 18, paraSpaceAfter: 10 }); };
    col(0.6, 'Đã làm được', PUR, ['Tiện ích VS Code và bản web chạy thật', 'Copilot tiếng Việt nhiều lượt, đúng 83/85', 'Sửa, dời, xoá tới 5 vùng trong một lần', 'Giữ nguyên ngoài vùng và tự kiểm tra']);
    col(4.73, 'Còn thiếu', AMB, ['Chưa thử với người dùng ngoài nhóm', 'Dữ liệu nhỏ, nhóm tự viết và tự chấm', 'Phụ thuộc Gemini miễn phí, có lúc quá tải', 'Vẽ tiếp khung chưa thật ổn định']);
    col(8.86, 'Làm tiếp', GRN, ['Thử nghiệm với lập trình viên ngoài nhóm', 'Thu thập câu lệnh mới, tách riêng tập kiểm tra', 'Nắn lệch khi sửa theo vùng', 'Đưa tính năng mới của web vào VS Code']); }

  { const s = pres.addSlide({ masterName: 'TOI', sectionTitle: sec }); pic(s, await img(W + '/lighthouse-4x5.jpg', 1000), 7.333, 0, 6, 7.5, 'Ngọn hải đăng do Pixel Pilot tạo và vẽ tiếp khung');
    s.addText('Cảm ơn thầy và các bạn đã lắng nghe', { placeholder: 'title' }); s.addText([t('Dùng thử: pixel-pilot-demo.onrender.com', { breakLine: true }), t('Mã truy cập do nhóm cung cấp')], { placeholder: 'body' });
    s.addNotes('[13:00] Cảm ơn và chuyển sang demo hoặc phát video. Ảnh bên phải do chính Pixel Pilot tạo từ câu mô tả rồi vẽ tiếp khung.\nNhớ mở trang trước vài phút để máy chủ thức dậy. Không chiếu mã truy cập lên màn hình.'); }

  section('Dự phòng cho phần hỏi đáp');
  { const s = slide('Dự phòng: kết quả hội thoại chi tiết', 'Dùng khi thầy hỏi sâu về CH1. Luật đúng hết phần thông dụng nhưng chỉ 2/9 câu khó. Mô hình đúng cả 9 câu khó nhưng sai 11 câu thông dụng, trong đó 3 lượt do không phản hồi. Hai thành phần bù cho nhau.');
    s.addTable([['Cấu hình', 'Lượt đúng', 'Khoảng tin cậy 95%', 'Thông dụng', 'Khó', 'Độ trễ p95'].map(hd), ...[['Chỉ luật', '78/85 (91,8%)', '84,0–96,0%', '76/76', '2/9', 'không đáng kể'], ['Chỉ mô hình', '74/85 (87,1%)', '78,3–92,6%', '65/76', '9/9', '6,35 giây'], ['Kết hợp, lần 1', '83/85 (97,6%)', '91,8–99,4%', '74/76', '9/9', '1,75 giây'], ['Kết hợp, lần 2', '83/85 (97,6%)', '91,8–99,4%', '76/76', '7/9', '1,98 giây']].map(r => r.map(x => cell(x)))], { x: 0.6, y: 1.75, w: 12.1, colW: [2.2, 2.3, 2.6, 1.6, 1.2, 2.2], rowH: 0.65, fontSize: 18, color: INK, valign: 'middle', border: border(), objectName: 'Bảng hội thoại' });
    T(s, 'Bốn lượt sai của cấu hình kết hợp: hai do thiếu luật (đã bổ sung), hai do Gemini không phản hồi.', 0.6, 5.4, 12, 0.5, { fontSize: 18 }); }
  { const s = slide('Dự phòng: Pixel Pilot so với sản phẩm gần nhất', 'Dùng khi thầy hỏi khác gì Canva hay ChatGPT. “Chưa thấy” nghĩa là nhóm không tìm thấy thông tin công bố ngày 16/12/2026, không khẳng định sản phẩm đó không có. Nhóm chưa dùng thử song song. Canva mạnh hơn hẳn về mẫu thiết kế và làm việc nhóm.');
    s.addTable([['Tiêu chí', 'Pixel Pilot', 'Canva', 'ChatGPT Images', 'ImageGen'].map(hd), ...[['Sửa một vùng bằng câu lệnh', 'Có', 'Có', 'Có', 'Chưa thấy'], ['Sửa, dời, xoá trong một lần chạy', 'Có, tới 5 vùng', 'Ba công cụ riêng', 'Chưa thấy', 'Chưa thấy'], ['Trợ lý hội thoại', 'Có', 'Có', 'Có', 'Qua Copilot Chat'], ['Làm việc trong VS Code', 'Có', 'Chưa thấy', 'Chưa thấy', 'Có'], ['Mẫu thiết kế, làm việc nhóm', 'Không', 'Có', 'Không phải trọng tâm', 'Không phải trọng tâm']].map(r => r.map(x => cell(x)))], { x: 0.6, y: 1.7, w: 12.1, colW: [3.5, 1.9, 1.9, 2.4, 2.4], rowH: 0.62, fontSize: 17, color: INK, valign: 'middle', border: border(), objectName: 'Bảng so sánh' });
    cap(s, 'Theo thông tin công bố, xem ngày 16/12/2026. “Chưa thấy” không có nghĩa là không có.', 0.6, 5.75, 12); }

  const out = path.join(__dirname, 'Slide_Pixel_Pilot.pptx'); await pres.writeFile({ fileName: out });
  await require(process.env.APPLY_THEME).applyTheme(out, THEME); console.log('ok');
})().catch(e => { console.error(e); process.exit(1); });
