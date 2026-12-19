/** Tóm tắt, lời cam đoan, bảng viết tắt và MỞ ĐẦU. */
module.exports = ({ p, li, h1, h2, table, P, T, runs, info, front }) => {
const tt = s => new P({ style: 'TomTat', children: runs(s, { size: 24 }) });
const dau = () => [
  front('TÓM TẮT', false, 26),
  tt('Lập trình viên thường phải rời môi trường viết mã để chuẩn bị hình ảnh cho sản phẩm. Đồ án xây dựng Pixel Pilot, một công cụ sinh và chỉnh sửa ảnh bằng AI chạy ngay trong Visual Studio Code, kèm bản dùng thử trên trình duyệt. Người dùng có thể bấm công cụ, khoanh vùng trên ảnh, hoặc ra lệnh bằng tiếng Việt qua nhiều lượt trò chuyện với Copilot.'),
  tt('Copilot kết hợp bộ luật chạy tại chỗ với mô hình ngôn ngữ lớn: câu rõ ràng do luật xử lý, câu khó mới gửi tới mô hình, và mọi thao tác tốn phí đều chờ người dùng duyệt. Phần chỉnh sửa cho phép sửa, di chuyển và xoá tối đa năm vùng trong một lần gọi mô hình, sau đó dán lại điểm ảnh gốc ở ngoài vùng và nhờ mô hình thị giác kiểm tra kết quả.'),
  tt('Trên bộ 48 hội thoại (85 lượt) do nhóm xây dựng, cấu hình kết hợp xử lý đúng 83/85 lượt (97,6%), so với 78/85 khi chỉ dùng luật và 74/85 khi chỉ dùng mô hình. Khác biệt với cấu hình chỉ dùng mô hình có ý nghĩa thống kê (p = 0,004); với cấu hình chỉ dùng luật thì chưa. Tám ca sửa ảnh theo vùng đều đạt yêu cầu theo đánh giá bằng mắt của nhóm; ảnh 1024 điểm ảnh mất khoảng 10 giây và dưới 0,004 USD mỗi lần. Sản phẩm có 277 ca kiểm thử tự động, tất cả đều đạt. Hạn chế chính là dữ liệu đánh giá còn nhỏ, do nhóm tự xây dựng, và chưa có thử nghiệm với người dùng độc lập.'),
  new P({ style: 'TomTat', indent: { firstLine: 0 }, children: [new T({ text: 'Từ khóa: ', bold: true, italics: true, size: 24 }), new T({ text: 'tác tử hội thoại, chỉnh sửa ảnh theo vùng, mô hình ngôn ngữ lớn, môi trường phát triển tích hợp.', bold: true, italics: true, size: 24 })] }),
  front('LỜI CAM ĐOAN'),
  p('Nhóm thực hiện xin cam đoan đồ án “' + info.tenDeTai + '” là kết quả làm việc của nhóm dưới sự hướng dẫn của giảng viên. Các số liệu thực nghiệm được đo trên sản phẩm của nhóm; tệp kết quả gốc và lệnh chạy lại được lưu trong kho mã của dự án.'),
  p('Tài liệu và sản phẩm của tác giả khác đều được trích dẫn. Các mô hình học máy dùng trong sản phẩm do bên thứ ba phát triển; nhóm không huấn luyện các mô hình này.'),
  p('Nhóm có sử dụng công cụ trí tuệ nhân tạo để hỗ trợ lập trình, chụp màn hình, vẽ biểu đồ và soạn thảo. Nhóm đã kiểm tra lại nội dung và chịu trách nhiệm về toàn bộ báo cáo.'),
  new P({ alignment: 'right', spacing: { before: 300, after: 60 }, children: [new T({ text: 'Hà Nội, ngày 10 tháng 12 năm 2026', italics: true })] }),
  new P({ alignment: 'right', spacing: { after: 1100 }, children: [new T({ text: 'Nhóm sinh viên thực hiện', bold: true })] }),
  ...info.sinhVien.map(s => new P({ alignment: 'right', spacing: { after: 60 }, children: [new T({ text: s, ...(/\[/.test(s) ? { highlight: 'yellow' } : {}) })] }))];

const vietTat = () => [front('BẢNG CHỮ VIẾT TẮT'), ...table(null, [1.8, 5.2, 6], [['Viết tắt', 'Tên đầy đủ', 'Giải thích'],
  ['AI', 'Artificial Intelligence', 'Trí tuệ nhân tạo'], ['API', 'Application Programming Interface', 'Giao diện lập trình ứng dụng'],
  ['DAG', 'Directed Acyclic Graph', 'Đồ thị có hướng không chu trình'], ['IDE', 'Integrated Development Environment', 'Môi trường phát triển tích hợp'],
  ['IoU', 'Intersection over Union', 'Tỉ lệ phần giao trên phần hợp của hai vùng'], ['OCR', 'Optical Character Recognition', 'Nhận dạng chữ trong ảnh'],
  ['ONNX', 'Open Neural Network Exchange', 'Định dạng trao đổi mô hình học máy'], ['SSIM', 'Structural Similarity Index', 'Chỉ số tương đồng cấu trúc'],
  ['SVG', 'Scalable Vector Graphics', 'Định dạng ảnh véc tơ'], ['XMP', 'Extensible Metadata Platform', 'Chuẩn ghi thông tin kèm theo tệp ảnh']])];

const than = () => [h1('MỞ ĐẦU', '0'),
  h2('Lý do chọn đề tài'),
  p('Một trang web hay ứng dụng cần nhiều hình ảnh hơn người ta thường nghĩ: ảnh minh hoạ, ảnh sản phẩm đã tách nền, biểu tượng ở hàng chục kích thước, ảnh nén để trang tải nhanh. Phần lớn công việc này là những chỉnh sửa nhỏ như đổi màu một vật hay xoá một chi tiết thừa. Dù vậy, lập trình viên vẫn phải mở phần mềm khác, sửa, tải về, đổi tên rồi chép lại vào dự án. Nghiên cứu của Mark và cộng sự cho thấy người bị gián đoạn có thể làm nhanh hơn để bù thời gian, nhưng phải chịu căng thẳng và áp lực cao hơn [@mark].'),
  p('Hai tiến bộ gần đây mở ra cách làm khác. Mô hình ngôn ngữ lớn có thể chọn và gọi công cụ theo yêu cầu bằng lời [@react; toolformer], còn mô hình khuếch tán có thể sửa ảnh theo chỉ dẫn [@ip2p]. Ghép hai khả năng này lại, việc sửa ảnh trở thành một cuộc trò chuyện ngay trong trình soạn thảo. Theo khảo sát của nhóm, các trợ lý AI trong trình soạn thảo hiện chủ yếu phục vụ mã nguồn, các công cụ sửa ảnh bằng AI lại là ứng dụng riêng, và những câu tiếng Việt ngắn nối tiếp nhau như “đậm hơn” hay “xoá nó đi” chưa được quan tâm nhiều. Đó là lý do nhóm chọn đề tài này.'),
  h2('Mục tiêu và câu hỏi nghiên cứu'),
  p('Đồ án thiết kế, xây dựng và đánh giá một công cụ hình ảnh có trợ lý hội thoại nhiều lượt trong IDE. Nhóm không huấn luyện mô hình mới mà nghiên cứu cách điều phối các mô hình có sẵn. Phần đánh giá trả lời ba câu hỏi:'),
  li('**CH1.** Kết hợp luật với mô hình ngôn ngữ lớn có hiểu câu lệnh nhiều lượt tốt hơn dùng riêng từng thành phần không?'),
  li('**CH2.** Sửa ảnh bằng nhiều vùng trong một lần gọi đạt kết quả ra sao về mức đáp ứng, thời gian, chi phí và mức giữ nguyên phần còn lại của ảnh?'),
  li('**CH3.** Khi chạy thật toàn bộ chức năng, chức năng nào hoạt động đúng, chức năng nào chưa, và vì sao?'),
  h2('Những gì nhóm đã làm'),
  p('{#b-da-lam} tóm tắt toàn bộ công việc và nơi trình bày trong báo cáo.'),
  ...table('Tổng hợp công việc đã thực hiện', [2.7, 8.3, 2], [['Hạng mục', 'Nội dung', 'Vị trí'],
    ['Sinh ảnh', 'Tạo 1–4 ảnh từ mô tả tiếng Việt hoặc tiếng Anh, chọn phong cách, kích thước, giữ seed', 'Mục 3.1'],
    ['Chỉnh sửa theo vùng', 'Sửa, di chuyển, xoá tối đa 5 vùng mỗi lần; tự tìm vật bằng tên; giữ nguyên phần ngoài vùng; tự kiểm tra kết quả', 'Mục 3.2'],
    ['Chỉnh sửa toàn ảnh', 'Vẽ tiếp khung ảnh, tách nền, phóng to, thay nền, đổi phong cách, chỉnh nhanh miễn phí', 'Mục 3.3–3.5'],
    ['Phân tích ảnh', 'Mô tả ảnh, dò biên, bản đồ độ sâu, chuyển SVG', 'Mục 3.6'],
    ['Dev Tools', 'Nén ảnh, bộ icon, đọc chữ, sinh mã từ ảnh, xử lý hàng loạt', 'Mục 3.7'],
    ['Copilot', 'Trò chuyện nhiều lượt bằng tiếng Việt, hỏi lại khi thiếu thông tin, lập kế hoạch nhiều bước', 'Chương 4'],
    ['Nền tảng', 'Lõi dùng chung cho VS Code và web, lịch sử rẽ nhánh, bảo mật, triển khai công khai', 'Chương 2'],
    ['Đánh giá', '277 kiểm thử tự động; đo hội thoại, sửa ảnh, tìm vật, tách nền với mô hình thật', 'Chương 5']], { id: 'b-da-lam' }),
  p('Đóng góp chính về mặt học thuật gồm một kiến trúc hội thoại lai giữa luật và mô hình, một quy trình sửa ảnh nhiều vùng có kiểm soát, và bộ dữ liệu 48 hội thoại sửa ảnh chủ yếu bằng tiếng Việt kèm công cụ chấm tự động.')];
return Object.assign(than, { dau, vietTat, than });
};
