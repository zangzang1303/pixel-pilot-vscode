# Kịch bản quay video demo Pixel Pilot

Video khoảng 5 phút, quay bản web https://pixel-pilot-demo.onrender.com. Mục tiêu là cho thầy thấy 6 tính năng chính chạy thật. Mỗi phần ghi: bấm gì, nói gì, và trên màn hình phải thấy gì. Lời thoại chỉ là gợi ý, cứ nói tự nhiên.

| # | Tính năng | Thời lượng |
|---|---|---|
| 0 | Mở đầu: giới thiệu giao diện | 15 giây |
| 1 | Sinh ảnh từ mô tả tiếng Việt | 35 giây |
| 2 | Sửa nhiều vùng trong một lần chạy (tính năng chính) | 90 giây |
| 3 | Copilot: sửa ảnh bằng trò chuyện | 70 giây |
| 4 | Vẽ tiếp khung ảnh | 30 giây |
| 5 | Tách nền và đổi phong cách | 30 giây |
| 6 | Dev Tools cho lập trình viên | 30 giây |

## Trước khi quay

- Mở link trước 2 phút để máy chủ thức dậy. Nhập mã truy cập **trước khi bấm quay**, không để mã lọt vào video.
- Quay buổi sáng, vì Gemini bản miễn phí hay quá tải vào buổi tối.
- Cả kịch bản tốn khoảng 8 trong 15 lượt mỗi ngày. Bộ đếm sang ngày mới lúc 7 giờ sáng. Hỏng cảnh nào thì chỉ quay lại cảnh đó.
- Chrome hoặc Edge, cửa sổ 1920×1080, zoom 100%, tắt thông báo, đóng tab khác.

---

## 0. Mở đầu (15 giây)

**Bấm:** không bấm gì. Trang đang ở tab **Chỉnh sửa**, rê chuột qua ba cột.

**Nói:** “Đây là Pixel Pilot bản web. Bên trái là ảnh, ở giữa là công cụ, bên phải là Copilot để trò chuyện. Góc trên hiện ngân sách và số lượt còn lại trong ngày.”

## 1. Sinh ảnh từ mô tả tiếng Việt (35 giây)

**Bấm:**
1. Tab **Sinh ảnh**.
2. Gõ: `ngọn hải đăng trên vách đá lúc hoàng hôn, sóng vỗ, trời nhiều mây`
3. Chọn phong cách **Photorealistic**, số ảnh **2**, bấm **Sinh ảnh**.
4. Bấm vào ảnh đẹp hơn để đưa sang khung chỉnh sửa.

**Nói:** “Em mô tả bằng tiếng Việt. Gemini dịch sang tiếng Anh, rồi mô hình FLUX.1 vẽ. Mỗi ảnh chỉ khoảng một phần mười xu. Bấm vào ảnh là đưa sang khung để sửa tiếp.”

**Phải thấy:** 2 ảnh hải đăng, dưới mỗi ảnh có seed và chi phí.

## 2. Sửa nhiều vùng trong một lần chạy (90 giây) – tính năng chính

**Bấm:**
1. Quay lại tab **Chỉnh sửa**, bấm ảnh mẫu **Phòng khách**.
2. Trong khối **Vùng chọn · FLUX.3 Klein**:
   - Gõ `chiếc ghế bành`, bấm **Tìm**. Chọn chế độ **Sửa**, ô mô tả ghi `ghế màu vàng mù tạt`.
   - Gõ `cái cốc`, bấm **Tìm**. Chọn **Di chuyển**, bấm nút ➜ rồi kéo một khung sang mép phải mặt bàn.
   - Gõ `bức tranh`, bấm **Tìm**. Chọn **Xoá**.
3. Để ô **Gemini tự kiểm tra kết quả** đang bật, bấm **Chạy FLUX.3**. Đợi khoảng 10 giây.
4. Kéo thanh trượt trước/sau qua lại. Chỉ chuột vào phần **Gemini kiểm tra**.
5. Bấm **Áp dụng**.

**Nói:**
- Lúc khoanh vùng: “Em chỉ cần gõ tên vật, Gemini tự khoanh. Mỗi vùng chọn một việc: sửa, di chuyển hoặc xoá.”
- Lúc chạy: “Cả ba việc chạy trong một lần gọi mô hình, khoảng mười giây, chưa tới nửa xu.”
- Lúc xem kết quả: “Ghế đổi màu, cốc dời sang phải, tranh biến mất. Phần ngoài vùng được giữ nguyên ảnh gốc. Gemini kiểm tra từng yêu cầu, báo đạt hay chưa, nếu chưa thì có nút chạy lại.”

**Phải thấy:** ghế vàng, cốc ở chỗ mới, tường trơn chỗ bức tranh. Có dòng “Model đã đổi …% điểm ảnh ngoài vùng” và danh sách ✓ của Gemini.

## 3. Copilot: sửa ảnh bằng trò chuyện (70 giây)

**Bấm:**
1. Ở khung Copilot bên phải, gõ `đổi màu cái ghế`, Enter.
2. Copilot hỏi lại màu, bấm chip **Xanh navy**.
3. Copilot khoanh cái ghế trên ảnh và báo giá. Bấm **Chạy FLUX.3** trong thẻ, đợi khoảng 10 giây, bấm **Áp dụng**.
4. Gõ `hoàn tác`.
5. Gõ `ảnh hơi tối quá, cho sáng lên được không`.

**Nói:**
- “Câu này thiếu màu nên Copilot hỏi lại và đưa sẵn lựa chọn.”
- “Em chọn xanh navy. Copilot tự hiểu là đổi màu cái ghế, tự tìm cái ghế và báo giá. Chưa bấm chạy thì chưa tốn tiền.”
- “Nói hoàn tác là quay về ảnh trước.”
- “Câu nói gián tiếp, không có tên công cụ nào, Copilot vẫn hiểu và đề xuất tăng nét, tương phản, không tốn phí.”

**Phải thấy:** chip chọn màu, khung quanh cái ghế, ghế xanh navy, sau đó ảnh quay về như cũ, cuối cùng là đề xuất “Tăng nét và tương phản”, miễn phí.

## 4. Vẽ tiếp khung ảnh (30 giây)

**Bấm:** mở khối **Vẽ tiếp khung · FLUX.3 Klein**, chọn **Thành 16:9 (ngang)**, bấm **Vẽ tiếp**. Đợi 10–30 giây rồi kéo thanh trượt so sánh.

**Nói:** “Cần ảnh bìa 16:9 mà ảnh gốc là 4:3, AI vẽ thêm phần cảnh hai bên. Ảnh gốc được giữ nguyên ở giữa. Hệ thống tự kiểm tra vết nối và thử lại nếu chưa liền.”

**Phải thấy:** ảnh rộng hơn, phần mới nối liền với phòng.

## 5. Tách nền và đổi phong cách (30 giây)

**Bấm:**
1. Bấm ảnh mẫu **Chân dung**.
2. Khối **Cơ bản**, bấm **Tách nền**, xem kết quả, bấm **Bỏ qua**.
3. Khối **Màu & phong cách**, chọn **Anime**, bấm **Đổi phong cách**.

**Nói:** “Tách nền giữ được cả sợi tóc. Đổi phong cách thì giữ nguyên người và tư thế, chỉ đổi nét vẽ.”

**Phải thấy:** người trên nền trong suốt, sau đó bản anime của cùng người đó.

## 6. Dev Tools cho lập trình viên (30 giây)

**Bấm:**
1. Tab **Dev Tools**.
2. Khối **Tối ưu ảnh cho web**: chọn **WebP**, bấm **Nén ảnh**.
3. Khối **Bộ icon ứng dụng**: bấm **Xuất bộ icon**, chỉ vào đoạn mã HTML.

**Nói:** “Phần này dành cho lập trình viên. Nén ảnh xuống còn vài phần trăm dung lượng. Xuất trọn bộ icon cho web, iOS, Android, kèm sẵn đoạn mã để dán vào trang. Hai việc này miễn phí. Em xin kết thúc phần demo.”

**Phải thấy:** dòng dung lượng trước và sau khi nén, nút tải tệp .zip và đoạn `<link rel="icon" …>`.

---

## Khi gặp sự cố

| Hiện tượng | Cách xử lý |
|---|---|
| Trang trắng hoặc rất chậm lúc mới mở | Máy chủ đang thức dậy. Đợi 1 phút rồi tải lại. |
| “Gemini đang bận”, hoặc **Tìm** không ra vùng | Đợi 1 phút rồi thử lại, hoặc kéo chuột khoanh vùng bằng tay. |
| Kết quả xấu | Bấm **Bỏ qua** rồi chạy lại, mỗi lần một khác. |
| “Bạn đã dùng hết 15 lượt” | Đợi sau 7 giờ sáng hôm sau. |
| “Server đang xử lý yêu cầu khác” | Đợi vài giây rồi bấm lại. |

## Sau khi quay

1. Cắt đoạn có mã truy cập (nếu lỡ quay). Xuất MP4 1080p.
2. Tải lên Google Drive → chuột phải → **Chia sẻ** → **Bất kỳ ai có đường liên kết** → **Người xem**. Dán link vào biểu mẫu nộp bài.
