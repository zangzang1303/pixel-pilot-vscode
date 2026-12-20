/** Tóm tắt, lời cam đoan, bảng viết tắt và MỞ ĐẦU. */
module.exports = ({ p, li, h1, h2, table, P, T, runs, info, front }) => {
const tt = s => new P({ style: 'TomTat', children: runs(s, { size: 24 }) });
const dau = () => [
  front('TÓM TẮT', false, 26),
  tt('Khi xây dựng phần mềm, lập trình viên thường phải rời môi trường viết mã để chuẩn bị hình ảnh. Đồ án xây dựng Pixel Pilot, một công cụ hình ảnh chạy trong Visual Studio Code, kèm bản dùng thử trên trình duyệt, cho phép tạo và sửa ảnh bằng nút bấm, bằng cách khoanh vùng trên ảnh, hoặc bằng câu lệnh tiếng Việt qua nhiều lượt trò chuyện.'),
  tt('Sản phẩm gồm bốn nhóm chức năng. Sinh ảnh tạo ảnh mới từ mô tả. Chỉnh sửa cho phép sửa, di chuyển và xoá tối đa năm vùng trong một lần gọi mô hình, vẽ tiếp khung ảnh sang tỉ lệ khác, tách nền, phóng to, đổi phong cách, thay nền và chỉnh nhanh ngay trên trình duyệt. Dev Tools nén ảnh, xuất bộ biểu tượng, đọc chữ, sinh mã giao diện và xử lý hàng loạt. Copilot điều khiển các chức năng này bằng hội thoại: bộ luật chạy tại chỗ xử lý câu rõ ràng và câu nối tiếp, mô hình ngôn ngữ lớn chỉ nhận câu khó, và mọi thao tác tốn phí đều chờ người dùng duyệt. Sau mỗi lần sửa, hệ thống dán lại ảnh gốc ở ngoài vùng và nhờ mô hình thị giác kiểm tra từng yêu cầu.'),
  tt('Trên bộ 48 hội thoại (85 lượt) do nhóm xây dựng, cấu hình kết hợp xử lý đúng 83/85 lượt (97,6%), so với 78/85 khi chỉ dùng luật và 74/85 khi chỉ dùng mô hình. Khác biệt với cấu hình chỉ dùng mô hình có ý nghĩa thống kê (p = 0,004); với cấu hình chỉ dùng luật thì chưa. Tám ca sửa ảnh theo vùng đều đạt yêu cầu theo đánh giá bằng mắt của nhóm, với thời gian trung vị 10,5 giây và chi phí 0,0036 USD cho ảnh cạnh dài 1024 điểm ảnh. Bước dán lại ảnh gốc đưa phần điểm ảnh bị đổi ngoài vùng từ 0,2–5,1% về 0%; bước tự kiểm tra khớp với nhóm 28/30 lần. Phần mềm có 277 ca kiểm thử tự động, tất cả đều đạt.'),
  tt('Việc chạy thật toàn bộ chức năng đã phát hiện bốn lỗi mà kiểm thử tự động bỏ sót; nhóm đã sửa và mô tả lại trong báo cáo. Giới hạn chính là dữ liệu đánh giá còn nhỏ, do nhóm tự xây dựng, và chưa có thử nghiệm với người dùng độc lập.'),
  new P({ style: 'TomTat', indent: { firstLine: 0 }, children: [new T({ text: 'Từ khóa: ', bold: true, italics: true, size: 24 }), new T({ text: 'tác tử hội thoại, chỉnh sửa ảnh theo vùng, mô hình ngôn ngữ lớn, mô hình khuếch tán, môi trường phát triển tích hợp.', bold: true, italics: true, size: 24 })] }),
  front('LỜI CAM ĐOAN'),
  p('Nhóm thực hiện xin cam đoan đồ án “' + info.tenDeTai + '” là kết quả làm việc của nhóm dưới sự hướng dẫn của giảng viên. Các số liệu thực nghiệm trong báo cáo được đo trên sản phẩm của nhóm; tệp kết quả gốc và lệnh chạy lại được lưu trong kho mã của dự án.'),
  p('Các công trình, sản phẩm và tài liệu của tác giả khác được sử dụng trong báo cáo đều được trích dẫn và liệt kê trong phần Tài liệu tham khảo. Những mô hình học máy dùng trong sản phẩm do bên thứ ba phát triển; nhóm không huấn luyện các mô hình này.'),
  p('Trong quá trình thực hiện, nhóm có sử dụng công cụ trí tuệ nhân tạo để hỗ trợ lập trình, chụp màn hình, vẽ biểu đồ và soạn thảo. Nhóm đã kiểm tra lại nội dung và chịu trách nhiệm về toàn bộ báo cáo.'),
  new P({ alignment: 'right', spacing: { before: 300, after: 60 }, children: [new T({ text: 'Hà Nội, ngày 17 tháng 12 năm 2026', italics: true })] }),
  new P({ alignment: 'right', spacing: { after: 1100 }, children: [new T({ text: 'Nhóm sinh viên thực hiện', bold: true })] }),
  ...info.sinhVien.map(s => new P({ alignment: 'right', spacing: { after: 60 }, children: [new T({ text: s, ...(/\[/.test(s) ? { highlight: 'yellow' } : {}) })] }))];

const vietTat = () => [front('BẢNG KÝ HIỆU VÀ CHỮ VIẾT TẮT'), ...table(null, [1.8, 5.2, 6], [['Viết tắt', 'Tên đầy đủ', 'Giải thích'],
  ['AI', 'Artificial Intelligence', 'Trí tuệ nhân tạo'], ['API', 'Application Programming Interface', 'Giao diện lập trình ứng dụng'],
  ['CSP', 'Content Security Policy', 'Chính sách giới hạn tài nguyên một trang web được tải'], ['CSS', 'Cascading Style Sheets', 'Ngôn ngữ định kiểu trang web'],
  ['DAG', 'Directed Acyclic Graph', 'Đồ thị có hướng không chu trình'], ['HTML', 'HyperText Markup Language', 'Ngôn ngữ đánh dấu trang web'],
  ['HTTP', 'HyperText Transfer Protocol', 'Giao thức truyền siêu văn bản'], ['IDE', 'Integrated Development Environment', 'Môi trường phát triển tích hợp'],
  ['IoU', 'Intersection over Union', 'Tỉ lệ phần giao trên phần hợp của hai vùng'], ['IPTC', 'International Press Telecommunications Council', 'Hội đồng tiêu chuẩn dữ liệu của ngành báo chí'],
  ['JSON', 'JavaScript Object Notation', 'Định dạng trao đổi dữ liệu dạng văn bản'], ['OCR', 'Optical Character Recognition', 'Nhận dạng chữ trong ảnh'],
  ['ONNX', 'Open Neural Network Exchange', 'Định dạng trao đổi mô hình học máy'], ['PSNR', 'Peak Signal-to-Noise Ratio', 'Tỉ số tín hiệu cực đại trên nhiễu'],
  ['SSIM', 'Structural Similarity Index', 'Chỉ số tương đồng cấu trúc'], ['SVG', 'Scalable Vector Graphics', 'Định dạng ảnh véc tơ'],
  ['VSIX', 'Visual Studio Extension package', 'Gói cài đặt tiện ích của VS Code'], ['XMP', 'Extensible Metadata Platform', 'Chuẩn ghi thông tin kèm theo tệp ảnh']])];

const than = () => [h1('MỞ ĐẦU', '0'),
  h2('Tính cần thiết của đề tài'),
  p('Một trang web hay ứng dụng di động cần nhiều hình ảnh hơn người ta thường nghĩ: ảnh minh hoạ ở trang đầu, ảnh sản phẩm đã tách nền, biểu tượng ở hàng chục kích thước, ảnh bìa đúng tỉ lệ cho từng mạng xã hội, ảnh nén để trang tải nhanh. Phần lớn công việc này không phải là thiết kế, mà là những chỉnh sửa nhỏ như đổi màu một vật, xoá một chi tiết thừa, nới rộng khung hay đổi định dạng. Dù vậy, lập trình viên vẫn phải mở một phần mềm khác, tải ảnh lên, sửa, tải về, đổi tên rồi chép lại vào thư mục dự án.'),
  p('Mỗi lần như vậy là một lần ngắt mạch công việc. Nghiên cứu của Mark và cộng sự cho thấy người bị gián đoạn có thể làm nhanh hơn để bù lại thời gian, nhưng phải chịu mức căng thẳng, bực bội và áp lực thời gian cao hơn [@mark]. Với việc lập trình, nơi người làm phải giữ nhiều chi tiết trong đầu cùng lúc, cái giá của việc chuyển qua chuyển lại giữa các cửa sổ là điều đáng cân nhắc.'),
  p('Trong khi đó, hai tiến bộ gần đây đã mở ra một cách làm khác. Mô hình ngôn ngữ lớn có thể chọn và gọi công cụ theo yêu cầu bằng ngôn ngữ tự nhiên [@react; toolformer]. Mô hình khuếch tán có thể sửa ảnh theo chỉ dẫn bằng câu chữ [@ip2p]. Ghép hai khả năng này lại, việc chỉnh sửa ảnh có thể diễn ra ngay trong IDE dưới dạng một cuộc trò chuyện: người dùng nói điều mình muốn, hệ thống đề xuất, người dùng duyệt, và ảnh kết quả nằm sẵn trong dự án.'),
  p('Tuy nhiên, theo khảo sát của nhóm, các trợ lý AI trong trình soạn thảo chủ yếu phục vụ mã nguồn, còn các công cụ sửa ảnh bằng AI phổ biến lại là ứng dụng riêng. Hỗ trợ tiếng Việt cho kiểu tương tác này, đặc biệt với các câu ngắn nối tiếp nhau như “đậm hơn”, “xoá nó đi”, cũng chưa được nghiên cứu nhiều. Ngoài ra, các mô hình sửa ảnh hiện nay thường vẽ lại cả bức ảnh, nên người dùng khó biết phần mình không yêu cầu có bị đổi hay không. Đây là những lý do nhóm chọn đề tài này.'),
  h2('Ý nghĩa khoa học và thực tiễn'),
  p('**Về mặt khoa học**, đồ án khảo sát một câu hỏi thiết kế còn bỏ ngỏ: trong một tác tử hội thoại chuyên biệt, phần nào nên giao cho luật tường minh và phần nào nên giao cho mô hình ngôn ngữ lớn. Đồ án đưa ra một kiến trúc lai cụ thể, một bộ dữ liệu đánh giá nhiều lượt chủ yếu bằng tiếng Việt và số liệu so sánh ba cấu hình trên cùng dữ liệu. Đồ án cũng đo mức thay đổi ngoài ý muốn của phép sửa ảnh theo vùng, đề xuất cách khắc phục và đo độ tin cậy của việc dùng mô hình thị giác để tự kiểm tra kết quả, hai khía cạnh mà người dùng quan tâm nhưng các trang giới thiệu sản phẩm ít nói tới.'),
  p('**Về mặt thực tiễn**, kết quả là một sản phẩm chạy được, gồm tiện ích mở rộng cho VS Code và bản dùng thử công khai trên trình duyệt. Người dùng có thể tạo ảnh, sửa ảnh và chuẩn bị tài nguyên cho dự án mà không cần rời trình soạn thảo. Hệ thống cho biết khi nào dữ liệu rời khỏi máy, mỗi thao tác tốn bao nhiêu tiền và kết quả có đạt yêu cầu hay không.'),
  h2('Mục tiêu và câu hỏi nghiên cứu'),
  p('Mục tiêu của đồ án là thiết kế, xây dựng và đánh giá một công cụ hình ảnh có tác tử hội thoại nhiều lượt trong IDE. Phần đánh giá trả lời bốn câu hỏi:'),
  li('**CH1.** Kết hợp bộ luật với mô hình ngôn ngữ lớn có giúp hiểu câu lệnh nhiều lượt tốt hơn so với dùng riêng từng thành phần không?'),
  li('**CH2.** Chỉnh sửa bằng nhiều hộp giới hạn trong một lần gọi mô hình đạt kết quả ra sao về mức đáp ứng yêu cầu, thời gian, chi phí và mức giữ nguyên phần ảnh ngoài vùng? Các bước kiểm soát sau khi sửa có hiệu quả tới đâu?'),
  li('**CH3.** Với tác vụ tách nền, kênh trong suốt do BiRefNet tạo ra khác gì so với một công cụ thương mại, và độ trễ thực tế khi gọi qua mạng là bao nhiêu?'),
  li('**CH4.** Khi chạy thật toàn bộ chức năng, chức năng nào hoạt động đúng như mô tả, chức năng nào chưa, và nguyên nhân là gì?'),
  h2('Đối tượng, phạm vi và phương pháp nghiên cứu'),
  p('**Đối tượng nghiên cứu** là quá trình con người ra lệnh chỉnh sửa ảnh bằng hội thoại, cùng các kỹ thuật cần có để thực hiện lệnh đó: hiểu câu lệnh theo ngữ cảnh, định vị vật trong ảnh, sinh và sửa ảnh theo vùng, kiểm soát kết quả và quản lý lịch sử. **Người dùng hướng tới** là lập trình viên cần ảnh đạt mức dùng được trong thời gian ngắn, không phải nhà thiết kế cần chỉnh tới từng điểm ảnh.'),
  p('**Phạm vi.** Đồ án không huấn luyện mô hình mới mà nghiên cứu cách điều phối các mô hình có sẵn. Đánh giá định lượng tập trung vào hội thoại, chỉnh sửa theo vùng, vẽ tiếp khung ảnh và tách nền. Các chức năng còn lại được chạy thử với mô hình thật và ghi nhận kết quả, nhưng không có bộ dữ liệu chấm điểm riêng.'),
  p('**Phương pháp** gồm bốn bước nối tiếp. Nhóm khảo sát tài liệu và các sản phẩm liên quan để xác định khoảng trống; phân tích yêu cầu và thiết kế theo hướng tách lõi xử lý khỏi giao diện; xây dựng sản phẩm theo từng vòng ngắn, mỗi vòng kèm kiểm thử tự động; cuối cùng thực nghiệm trên dịch vụ thật, dùng kiểm định thống kê khi so sánh và công bố cả những kết quả không thuận lợi.'),
  h2('Đóng góp của đồ án'),
  li('Một sản phẩm hoàn chỉnh với bốn nhóm chức năng, trong đó tiện ích VS Code và bản web dùng chung một lõi xử lý.'),
  li('Một kiến trúc hội thoại lai: bộ giải ngữ cảnh và bộ luật chạy trước, mô hình ngôn ngữ lớn xử lý phần còn lại, luôn có phương án dự phòng khi mô hình không trả lời.'),
  li('Một quy trình chỉnh sửa theo vùng có kiểm soát: trộn được ba thao tác sửa, di chuyển, xoá trong một lần gọi, duyệt vùng trước khi chạy, dán lại ảnh gốc ngoài vùng và tự kiểm tra từng yêu cầu sau khi chạy.'),
  li('Một quy trình vẽ tiếp khung ảnh xây dựng trên mô hình không có sẵn chế độ này, với bước nắn ảnh, đo vết nối và tự chạy lại.'),
  li('Một bộ dữ liệu hội thoại chỉnh sửa ảnh gồm 48 hội thoại, 85 lượt, chủ yếu bằng tiếng Việt, cùng công cụ chấm tự động.'),
  h2('Nội dung và bố cục báo cáo'),
  p('Ngoài phần Mở đầu và Kết luận, báo cáo gồm sáu chương. **Chương 1** trình bày cơ sở lý thuyết, các nghiên cứu và sản phẩm liên quan. **Chương 2** phân tích yêu cầu và thiết kế tổng thể. **Chương 3** mô tả các chức năng Sinh ảnh, Chỉnh sửa, Dev Tools và lịch sử, minh hoạ bằng ảnh chụp từ bản web. **Chương 4** đi sâu vào Copilot, phần có nhiều đóng góp nghiên cứu nhất. **Chương 5** trình bày việc cài đặt, bảo mật và kiểm thử. **Chương 6** là phương pháp thực nghiệm, kết quả và thảo luận.')];
return Object.assign(than, { dau, vietTat, than });
};
