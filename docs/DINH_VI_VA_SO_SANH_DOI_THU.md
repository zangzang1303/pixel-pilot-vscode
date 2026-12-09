# Định vị Pixel Pilot và so sánh đối thủ

> Cập nhật: 09/12/2026. Trả lời góp ý của giảng viên hướng dẫn: (1) ứng dụng định vị so với sản phẩm nào trong danh sách; (2) tích hợp FLUX.3 Klein (Runware) với chỉnh sửa theo bounding box.

## 1. Định vị

**Pixel Pilot là AI image studio nằm ngay trong VS Code, dành cho lập trình viên** cần xử lý nhanh ảnh cho sản phẩm: tách nền, sửa đối tượng, tạo icon, xuất WebP, rồi chèn thẳng vào mã nguồn.

Trong danh sách tham khảo, Pixel Pilot thuộc nhóm **"2. Thiết kế nhanh, Marketing & Mạng xã hội"**. Pixel Pilot không cạnh tranh ở nhóm "Chuyên nghiệp & Nhiếp ảnh" (Photoshop, Lightroom, Luminar Neo): các sản phẩm đó phục vụ designer/nhiếp ảnh gia chỉnh từng pixel, còn người dùng của Pixel Pilot cần kết quả "đủ tốt" trong vài giây mà không rời IDE.

| Vai trò | Sản phẩm | Lý do chọn |
|---|---|---|
| **Đối thủ chính** | **Canva AI (Magic Studio)** | Gần nhất về chức năng và đối tượng "không chuyên": Magic Edit (sửa vùng bằng câu lệnh), Magic Grab (tách/di chuyển chủ thể), xoá nền |
| Đối thủ phụ | **Photoroom** | Trùng mảng tách nền sản phẩm; nhóm đã có pipeline BiRefNet và benchmark tách nền |
| Mốc chất lượng tham chiếu | Photoshop (Generative Fill) | "Trần" chất lượng của sửa ảnh bằng AI; dùng để đối chiếu, không cạnh tranh về giá/đối tượng |
| Không so sánh trực tiếp | Lightroom, Luminar Neo, Picsart | Lightroom/Luminar thiên về xử lý ảnh chụp hàng loạt; Picsart thiên về mobile/mạng xã hội |

## 2. So sánh tính năng

| Tính năng | Pixel Pilot | Canva Magic Studio | Photoroom | Photoshop |
|---|---|---|---|---|
| Sửa đối tượng trong vùng bằng câu lệnh | Có — FLUX.3 Klein, tối đa 5 vùng/lần | Có (Magic Edit) | Hạn chế | Có (Generative Fill) |
| Di chuyển / đổi kích thước đối tượng | Có — vùng chế độ *Di chuyển* (sourceBox → targetBox) | Có (Magic Grab) | Không | Có (thao tác tay + Generative Fill) |
| Xoá đối tượng, tự lấp nền | Có — vùng chế độ *Xoá* (FLUX) hoặc mask inpaint | Có (Magic Eraser) | Có | Có (Remove tool) |
| Kết hợp sửa + di chuyển + xoá trong **một** lần chạy | Có | Không (từng thao tác riêng) | Không | Không |
| Tách nền | Có (BiRefNet, ComfyUI local, Sharp) | Có | Có — thế mạnh chính | Có |
| Chạy offline / local | Có (ComfyUI, InvokeAI, Sharp) | Không | Không | Một phần |
| Làm việc trong IDE, chèn ảnh vào code | **Có** — Insert to Code, export preset WebP/PNG, icon bundle | Không | Không | Không |
| Lịch sử rẽ nhánh (DAG), xem trước rồi mới áp dụng | Có | Lịch sử tuyến tính | Hạn chế | History tuyến tính |
| Trợ lý AI điều khiển bằng chat | Có (Copilot) | Có | Không | Có (Firefly) |

## 3. So sánh chi phí

| Sản phẩm | Hình thức | Giá tham khảo (USD) |
|---|---|---|
| **Pixel Pilot + FLUX.3 Klein** | Trả theo lần chạy (Runware) | Đo thật: **$0.0036** mỗi lần sửa ảnh 1024px, $0.0261 với ảnh 4K (gửi đi ở 2048px). Bảng giá niêm yết của Runware: ≈ $0.0024 cho 1024²; số đo cao hơn, nguyên nhân chưa xác minh (có thể ảnh tham chiếu đầu vào cũng bị tính phí). Tính năng local miễn phí |
| Canva Pro | Thuê bao | ≈ $15/tháng hoặc $120/năm (thay đổi theo khu vực) |
| Photoroom Pro | Thuê bao | $12.99/tháng hoặc ≈ $89.99/năm |
| Photoshop (Creative Cloud Pro) | Thuê bao | $69.99/tháng (gói năm, trả tháng) |

Với một lập trình viên sửa khoảng 200 ảnh 1024px mỗi tháng, chi phí FLUX.3 Klein ≈ 200 × $0.0036 ≈ **$0.72/tháng** (theo số đo thật), thấp hơn nhiều so với các thuê bao trên. Lưu ý: Runware yêu cầu tài khoản đã nạp tối thiểu $5 (hoặc đã có hoá đơn) mới cho chạy model bên ngoài như FLUX.

Nguồn giá (kiểm tra lại trên trang chính thức trước khi bảo vệ):
[Runware FLUX.3 Klein](https://runware.ai/docs/models/bfl-flux-3-image-klein) ·
[Canva pricing](https://www.canva.com/pricing/) · [Piktochart — Canva pricing 2026](https://piktochart.com/blog/canva-pricing-2026-costs-raised/) ·
[Photoroom pricing](https://www.photoroom.com/en/pricing) · [softwares.com — Photoroom](https://www.softwares.com/software/photoroom/pricing) ·
[Adobe — thay đổi gói Creative Cloud](https://helpx.adobe.com/creative-cloud/policy-pricing/plan-details-worldwide.html)

## 4. Tích hợp FLUX.3 Klein

- Model: `bfl:flux@3-image-klein` qua Runware (`settings.boundingBoxes`, toạ độ `[top, left, bottom, right]` trên lưới 0–1000).
- Trong Canvas Studio: bấm **FLUX.3 Box** (phím `X`), mỗi vùng chọn một chế độ:
  - **Sửa**: `sourceBox = targetBox`, đổi màu/chất liệu/kiểu dáng tại chỗ.
  - **Di chuyển**: kéo khung gốc rồi bấm "Vị trí mới" kéo khung đích (`sourceBox ≠ targetBox`).
  - **Xoá**: `targetBox = null`, model xoá đối tượng và lấp nền.
- Tối đa 5 vùng một lần; hiển thị chi phí ước tính trước khi chạy và chi phí thật (`cost` do Runware trả) sau khi chạy.
- Ảnh gửi đi giữ tỉ lệ gốc (bội số 16, cạnh dài tối đa 2048px), kết quả được resize về đúng kích thước gốc để lịch sử không bị lệch.
- Luồng an toàn giữ nguyên: xác nhận gửi ảnh lên cloud → preview so sánh trước/sau → chỉ ghi vào lịch sử khi người dùng bấm áp dụng.
- Giới hạn cần nói rõ khi bảo vệ: bounding box *hướng dẫn* model chứ không phải mask cứng, nên vùng ngoài box có thể thay đổi nhẹ; người dùng kiểm tra bằng preview trước khi áp dụng.

## 5. Kết quả đo FLUX.3 Klein (chạy thật ngày 06/12/2026)

Chạy: `npm run compile && node scripts/benchmark-flux-klein.cjs --budget 0.10`. Kết quả, ảnh trước/sau và đánh giá nằm ở `benchmark/flux-klein/2026-12-06T11-03-22/` (`summary.md`, `contact-sheet.jpg`, `remove-v2-compare.jpg`). Toàn bộ phiên đo tốn **$0.067**, gồm cả 2 ảnh cảnh được sinh bằng Klein.

Cột Canva để trống vì nhóm **chưa đo tay**; chỉ điền khi có số đo thật (thời gian, số bước). Điểm chất lượng là đánh giá bằng mắt của nhóm, chưa phải chấm độc lập hai người (E6).

| Case | Pixel Pilot (FLUX.3 Klein): thời gian / chi phí | Canva: thời gian / số bước | Chất lượng (1–5) |
|---|---|---|---|
| Đổi màu đồ vật (ghế → xanh navy nhung) | 13.8 s / $0.0036 | *(chưa đo)* | 5: đúng màu, giữ dáng và ánh sáng |
| Đổi chất liệu (bàn gỗ → đá marble) | 10.8 s / $0.0036 | | 5 |
| Sửa 2 đối tượng cùng lúc (ghế + tranh) | 10.5 s / $0.0036 | | 5 |
| Di chuyển đối tượng (cốc) | 10.4 s / $0.0036 | | 4: đúng vị trí đích, dịch chuyển nhỏ |
| Xoá đối tượng (đèn cây) | 9.9 s / $0.0036 | | 5 sau khi sửa prompt (xem dưới) |
| Kết hợp sửa + di chuyển + xoá | 9.6 s / $0.0036 | | 5 sau khi sửa prompt |
| Đổi trang phục (ảnh dọc) | 11.9 s / $0.0036 | | 5: giữ khuôn mặt, tay, túi |
| Ảnh 4K (3840×2880), box sát mép | 53.3 s / $0.0261 | | 5: kết quả resize về đúng 4K |

**Bài học khi tích hợp:** prompt dạng mệnh lệnh ("Remove `<lamp>`") khiến Klein bỏ qua thao tác xoá. Prompt mô tả kết quả cuối cùng ("`<lamp>` is gone: where it was there is only the surrounding background") cho kết quả xoá sạch, nối nền liền mạch. `buildFluxRegionPrompt` đã chuyển sang cách viết này và có unit test khoá lại.

**So với giá đối thủ:** một lần sửa ảnh 1024px tốn khoảng $0.0036, tức khoảng 90 đồng. Canva Pro khoảng $15/tháng, Photoroom Pro $12.99/tháng, Photoshop trong Creative Cloud Pro $69.99/tháng (bảng mục 3). Với $1 nhóm sửa được khoảng 270 ảnh, trả theo lượt dùng, không cần thuê bao.

Rubric chất lượng: (a) đúng yêu cầu, (b) giữ nguyên vùng ngoài box, (c) đường nối/ánh sáng tự nhiên, (d) tốc độ.

## 6. Bằng chứng bổ sung (09/12/2026)

- Copilot sửa/xoá/di chuyển đối tượng bằng câu lệnh tiếng Việt: parser 20/20 ở cả 5 lần chạy live; Gemini khoanh đúng mọi đối tượng có trong ảnh, đôi khi khoanh nhầm khi đối tượng vắng mặt (3/12 lượt) nên người dùng luôn duyệt khung. Xem `evals/copilot/OBJECT_EDIT_LIVE.md`.
- Báo cáo tổng hợp gửi giảng viên: [BAO_CAO_HOAN_THIEN_THEO_GOP_Y.html](BAO_CAO_HOAN_THIEN_THEO_GOP_Y.html) (bản PDF cùng tên).
