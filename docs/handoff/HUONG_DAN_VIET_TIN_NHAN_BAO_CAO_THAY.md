# Hướng dẫn agent: soạn tin nhắn báo cáo tóm tắt gửi thầy hướng dẫn

Người đọc file này: agent được nhờ viết tin nhắn.
Người đọc tin nhắn: thầy hướng dẫn đồ án Pixel Pilot, nhắn qua Zalo / Messenger / email ngắn.

## 1. Thầy cần gì từ tin nhắn

Thầy góp ý 2 việc:

1. Định vị sản phẩm so với các ứng dụng AI chỉnh ảnh.
2. Tích hợp FLUX.3 Klein (Runware), chỉnh sửa ảnh theo bounding box.

Sau đó nhóm làm thêm: bản web để thầy dùng thử, và nâng cấp Copilot để hiểu ngữ cảnh, biết hỏi lại.

Tin nhắn phải giúp thầy, trong khoảng 1 phút đọc trên điện thoại, nắm được 3 điều:
- đã làm được gì;
- bằng chứng ở đâu;
- việc gì đang làm tiếp.

## 2. Quy tắc viết

- **Tiếng Việt, xưng "em", gọi "thầy".** Mở đầu bằng "Em chào thầy ạ.", kết thúc bằng "Em cảm ơn thầy ạ." Lịch sự nhưng không rườm rà.
- **Ngắn:** tối đa khoảng 200–250 chữ. Mỗi ý một dòng gạch đầu dòng; không bảng, không markdown phức tạp vì app nhắn tin không hiển thị được. Chỉ dùng `-` và xuống dòng.
- **Trả lời thẳng vào góp ý của thầy trước** (định vị, FLUX.3 Klein), sau đó mới đến phần làm thêm.
- **Chỉ dùng số đã đo thật**, lấy ở mục 3. Không làm tròn cho đẹp, không thêm số mới.
- **Nói rõ cái chưa xong**, theo danh sách ở cuối mục 3.
- **Không đưa key, mã truy cập hay nội dung `.env` vào tin nhắn.** Link web demo và mã truy cập do người dùng tự gửi riêng; tin nhắn chỉ để chỗ trống `[link]`.
- **Đính kèm hoặc trỏ tới tài liệu** thay vì giải thích dài. Báo cáo PDF có sẵn tại `docs/BAO_CAO_HOAN_THIEN_THEO_GOP_Y.pdf`.
- **Hỏi thầy tối đa 1 câu**, nếu thật sự cần thầy quyết định. Ví dụ: thầy muốn nhóm ưu tiên cho người ngoài nhóm dùng thử hay đo thêm so sánh với Canva.

## 3. Số liệu được phép dùng (đã kiểm chứng)

Trước khi gửi, đọc lại các file nguồn ghi bên dưới. Nếu file nguồn đã có số mới hơn thì dùng số mới, và ghi đúng ngày đo.

| Nội dung | Giá trị | Nguồn |
|---|---|---|
| Định vị | Pixel Pilot là AI image studio nằm trong IDE cho lập trình viên. Đối thủ chính là Canva Magic Studio, đối thủ phụ là Photoroom; Photoshop Generative Fill là mốc chất lượng | `docs/DINH_VI_VA_SO_SANH_DOI_THU.md` |
| FLUX.3 Klein | Sửa nhiều vùng (tối đa 5) ở 3 chế độ Sửa / Di chuyển / Xoá; khoảng $0.0036 và khoảng 9 giây mỗi lần sửa ảnh 1024px (đo thật) | `docs/BAO_CAO_HOAN_THIEN_THEO_GOP_Y.html`, `benchmark/` |
| Web demo | Sinh ảnh, Chỉnh sửa, Dev Tools và khung chat Copilot ở mọi tab, chạy AI thật bằng key nhóm, có mã truy cập và ngân sách $0.30/ngày | `web-demo/README.md` |
| Chi phí đo trên web | Sinh ảnh $0.001; tách nền $0.0006; FLUX.3 $0.0036; vectorize $0.01 | `web-demo/README.md` |
| Lỗi đã sửa | Thay nền / style / tăng nét thiếu kích thước ảnh; vectorize thiếu model. Hai lỗi này ảnh hưởng cả extension | `docs/HANDOFF_AGENT.md` |
| Copilot mới (web và extension) | Nhớ 12 lượt; hỏi lại khi thiếu thông tin, kèm lựa chọn; hiểu "nó", "làm lại", "đậm hơn", "hoàn tác", "@vùng 2" | `docs/handoff/HANDOFF_COPILOT_DIALOG.md` |
| Eval Copilot nhiều lượt | 48 hội thoại / 85 lượt. Luật offline: 76/76 lượt cơ bản, an toàn 3/3 | `test/dialogEngine.test.cjs`, `src/evals/copilot/dialogDataset.ts` |
| Chọn model (đo 16/12/2026, 85 lượt) | Chỉ luật 78/85; chỉ Gemini Flash-Lite 74/85; kết hợp 83/85. Chưa so được model khác vì hết hạn mức miễn phí | `docs/NGHIEN_CUU_COPILOT_VA_UI.md` mục 4 |
| Test | 267/267 unit test pass (16/12/2026); E2E trên bản cài VSIX pass | `docs/COPILOT_RELEASE_EVIDENCE.md` |
| Tham khảo | Photoshop AI Assistant, Canva AI 2.0, bài báo Talk2Image (AAAI-26), CoSTA\*, IMAGAgent | `docs/handoff/HANDOFF_COPILOT_DIALOG.md` mục 4 |

**Đang làm tiếp (chưa xong):**
- cho người ngoài nhóm dùng thử;
- đo so sánh trực tiếp với Canva;
- chấm chất lượng ảnh bằng hai người độc lập (E6).

Nếu agent khác đã làm xong phần nào thì cập nhật lại theo `git log` và các file nguồn. Đừng chép nguyên danh sách này.

## 4. Mẫu tin nhắn

Chỉnh mẫu theo tình trạng thực tế lúc gửi:

```
Em chào thầy ạ. Em xin báo cáo tiến độ đồ án Pixel Pilot theo góp ý của thầy:

- Định vị: Pixel Pilot là công cụ AI chỉnh ảnh nằm ngay trong VS Code cho lập trình viên. Đối thủ chính là Canva Magic Studio, phụ là Photoroom, lấy Photoshop Generative Fill làm mốc chất lượng.
- FLUX.3 Klein: nhóm đã tích hợp sửa ảnh theo bounding box, tối đa 5 vùng, 3 chế độ sửa / di chuyển / xoá. Đo thật khoảng $0.0036 và 9 giây mỗi lần sửa ảnh 1024px.
- Bản web dùng thử: có sinh ảnh, chỉnh sửa, Dev Tools và Copilot, chạy AI thật. Link: [link], mã truy cập em gửi riêng ạ.
- Copilot: đã nhớ ngữ cảnh và biết hỏi lại khi thiếu thông tin, trên cả web và extension. Trên bộ 85 lượt hội thoại nhóm tự viết, cách kết hợp luật với Gemini Flash-Lite đúng 83/85, còn chỉ dùng luật là 78/85.
- Chưa xong: thử với người ngoài nhóm và so sánh trực tiếp với Canva.

Báo cáo chi tiết em gửi kèm file PDF ạ. Thầy cho em hỏi nhóm nên ưu tiên phần nào trước ạ?
Em cảm ơn thầy ạ.
```

## 5. Kiểm tra trước khi đưa cho người dùng

- [ ] Mọi con số đều có trong file nguồn và đúng ngày đo.
- [ ] Không có key, mã truy cập, email hay đường dẫn máy cá nhân.
- [ ] Phần chưa xong được nói rõ là "đang làm".
- [ ] Khoảng 250 chữ trở xuống, không có bảng.
- [ ] Đưa tin nhắn cho người dùng duyệt, **không tự gửi**. Agent không có quyền nhắn thầy.
