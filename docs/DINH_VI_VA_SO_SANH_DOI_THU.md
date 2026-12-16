# Định vị Pixel Pilot và so sánh đối thủ

> Cập nhật: 16/12/2026. Trả lời góp ý của giảng viên hướng dẫn: (1) ứng dụng định vị so với sản phẩm nào trong danh sách; (2) tích hợp FLUX.3 Klein (Runware) với chỉnh sửa theo bounding box.
>
> Mục 1–3 so sánh dựa trên trang công bố của từng hãng, **chưa phải kết quả dùng thử song song**. "Chưa thấy công bố" nghĩa là nhóm không tìm thấy thông tin, không có nghĩa là sản phẩm không có tính năng đó.

## 1. Định vị

**Pixel Pilot là AI image studio nằm trong VS Code, dành cho lập trình viên** cần xử lý nhanh ảnh cho sản phẩm: tách nền, sửa đối tượng, tạo icon, xuất WebP, rồi chèn vào mã nguồn.

Trong danh sách tham khảo, Pixel Pilot thuộc nhóm **"2. Thiết kế nhanh, Marketing & Mạng xã hội"**, không cạnh tranh ở nhóm "Chuyên nghiệp & Nhiếp ảnh".

| Vai trò | Sản phẩm | Lý do chọn |
|---|---|---|
| **Đối thủ chính (trong danh sách)** | **Canva AI** | Gần nhất về chức năng: Magic Edit (sửa vùng), Magic Grab (di chuyển), Magic Eraser (xoá) |
| Đối thủ phụ | **Photoroom** | Trùng mảng tách nền sản phẩm |
| Mốc chất lượng tham chiếu | Photoshop | Dùng để đối chiếu, không cạnh tranh về đối tượng người dùng |
| **Đối thủ trực tiếp trong IDE (ngoài danh sách)** | **ImageGen** (extension VS Code), Cursor | Cùng đối tượng lập trình viên, cùng đưa ảnh vào dự án |
| Giải pháp thay thế | ChatGPT Images, Gemini | Sửa ảnh bằng hội thoại, không cần cài công cụ riêng |
| Không so sánh trực tiếp | Lightroom, Luminar Neo, Picsart | Thiên về ảnh chụp, mobile hoặc mạng xã hội |

## 2. So sánh tính năng

### 2.1 Với các trình sửa ảnh

| Tính năng | Pixel Pilot | Canva | Photoroom | Photoshop | ChatGPT Images |
|---|---|---|---|---|---|
| Sửa một vùng bằng câu lệnh | Có, FLUX.3 Klein | Có, [Magic Edit](https://canva.com/features/ai-photo-editing/) | Sửa bằng câu lệnh ["Describe Any Change"](https://docs.photoroom.com/image-editing-api-plus-plan/pricing); chọn vùng: chưa thấy công bố | Có, Generative Fill | Có, [công cụ Select](https://help.openai.com/en/articles/9055440-editing-your-images-with-dall-e) |
| Di chuyển đối tượng | Có, khung gốc → khung đích | Có, [Magic Grab](https://www.canva.com/help/using-magic-grab/) | Chưa thấy công bố | Có | Chưa thấy công cụ riêng |
| Xoá đối tượng | Có | Có, [Magic Eraser](https://www.canva.com/features/magic-eraser/) | API có xoá chữ; xoá vật thể bất kỳ: chưa thấy công bố | Có, Remove tool | Yêu cầu bằng câu lệnh |
| Sửa + di chuyển + xoá trong một lần gọi model | Có, trộn tối đa 5 vùng | Ba công cụ riêng | Chưa thấy công bố | Chưa thấy công bố | Chưa thấy công bố |
| Tách nền | Có (cloud hoặc local) | Có | Có, thế mạnh chính | Có | Chưa xác minh |
| Trợ lý hội thoại nhiều lượt | Có, tiếng Việt, hỏi lại khi thiếu thông tin | Có, [Canva AI 2.0](https://www.canva.com/newsroom/news/canva-create-2026-ai/) | Dùng được qua [MCP trong Claude](https://www.photoroom.com/api/edit-image) | Có, [AI Assistant](https://helpx.adobe.com/photoshop/desktop/use-ai-assistant/work-with-ai-assistant.html) (beta) | Có |
| Làm việc trong VS Code, chèn ảnh vào code | Có | Chưa thấy công bố | Chưa thấy công bố | Chưa thấy công bố | Chưa thấy công bố |
| Template, làm việc nhóm, bản mobile | **Không** | Có | Có bản mobile | Có bản mobile | Có bản mobile |

### 2.2 Với công cụ dành cho lập trình viên

| Tiêu chí | Pixel Pilot | [ImageGen](https://marketplace.visualstudio.com/items?itemName=marquaye.vscode-imagegen) | [Simple Image Editor](https://marketplace.visualstudio.com/items?itemName=addios4u.simple-image-editor) | [Cursor 2.4](https://cursor.com/changelog/2-4) |
|---|---|---|---|---|
| Sinh ảnh trong IDE | Có | Có, nhiều model cloud | Có | Có, Nano Banana Pro |
| Sửa ảnh có sẵn | Có, theo vùng và theo mask | Có, qua Copilot Chat; theo vùng: chưa thấy công bố | Có layer, filter, sinh ảnh vào vùng chọn | Changelog không mô tả |
| Đưa ảnh vào dự án | Chèn vào code, WebP/PNG, bộ icon | Tự xuất WebP, chèn link Markdown | Chưa xác minh | Lưu vào `assets/` |
| Chạy model local | Có (ComfyUI, ONNX) | Chưa thấy công bố | Chưa thấy công bố | Chưa thấy công bố |
| MCP cho AI agent | **Chưa có** | Có | Chưa thấy công bố | Không áp dụng |
| Đã phát hành trên Marketplace | **Chưa** (cài bằng VSIX) | Có, 1.313 lượt cài | Có, 458 lượt cài | Có sẵn trong Cursor |

### 2.3 Kết luận

**Điểm mạnh:** sửa, di chuyển và xoá nhiều vùng trong một lần chạy; có phương án chạy local; trả tiền theo lượt; luôn xem trước rồi mới áp dụng, lịch sử rẽ nhánh; Copilot tiếng Việt; ảnh đi thẳng vào mã nguồn.

**Điểm yếu:** chưa có người dùng ngoài nhóm; chưa lên Marketplace; chưa có MCP cho AI agent khác gọi; không có template, cộng tác hay bản mobile; người dùng phải tự có API key; chưa đo chất lượng song song với đối thủ.

**Không nên nói khi bảo vệ:** "chỉ Pixel Pilot làm ảnh trong IDE" (ImageGen và Cursor đã có), hoặc "chỉ Pixel Pilot có trợ lý chat" (Canva, Photoshop, ChatGPT đều có). Điểm khác biệt là **tổ hợp**: sửa theo vùng + đầu ra cho lập trình viên + chạy local, trong cùng một extension.

## 3. So sánh chi phí

| Sản phẩm | Hình thức | Giá tham khảo (USD, 16/12/2026) |
|---|---|---|
| **Pixel Pilot + FLUX.3 Klein** | Trả theo lần chạy (Runware) | Đo thật khi benchmark: **$0.0036** mỗi lần sửa ảnh 1024px, $0.0261 với ảnh 4K. Runware niêm yết $0.0024 cho 1024×1024. Tính năng local miễn phí |
| Canva Pro | Thuê bao | [$18/tháng](https://www.canva.com/pricing/); $144/năm theo [felloai](https://felloai.com/canva-pricing/) (bên thứ ba) |
| Photoroom Pro | Thuê bao | $12.99/tháng hoặc $89.99/năm theo [costbench](https://costbench.com/software/ai-design-tools/photoroom/) (bên thứ ba) |
| Photoroom API | Theo ảnh | [$0.02](https://www.photoroom.com/api/remove-background) tách nền, [$0.10](https://docs.photoroom.com/image-editing-api-plus-plan/pricing) mỗi lần sửa ảnh |
| Photoshop | Thuê bao | $22.99/tháng riêng Photoshop, $69.99/tháng Creative Cloud Pro (nguồn bên thứ ba; [trang Adobe](https://www.adobe.com/products/photoshop/plans.html) hiển thị giá theo khu vực) |
| Gemini Nano Banana 2 (API) | Theo ảnh | Khoảng [$0.067](https://aistudio.google.com/docs/pricing) mỗi ảnh 1K |
| ImageGen | Extension miễn phí | Người dùng trả phí API của model |

Sửa 200 ảnh 1024px mỗi tháng bằng FLUX.3 Klein tốn khoảng 200 × $0.0036 ≈ **$0.72**. Con số này chỉ so **riêng việc sửa ảnh**: gói thuê bao của Canva hay Adobe còn gồm template, kho ảnh, lưu trữ và nhiều công cụ khác. Runware yêu cầu tài khoản đã nạp tối thiểu $5 (hoặc đã có hoá đơn) mới cho chạy model bên ngoài như FLUX.

Giá FLUX.3 Klein: [tài liệu Runware](https://runware.ai/docs/models/bfl-flux-3-image-klein). Giới hạn 5 vùng là do Pixel Pilot đặt, không phải giới hạn Runware công bố. Kiểm tra lại giá trên trang chính thức trước khi bảo vệ.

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

**So với giá đối thủ:** một lần sửa ảnh 1024px tốn khoảng $0.0036, tức khoảng 90 đồng. Với $1 nhóm sửa được khoảng 270 ảnh. Giá các đối thủ và lưu ý khi so với gói thuê bao nằm ở mục 3.

Rubric chất lượng: (a) đúng yêu cầu, (b) giữ nguyên vùng ngoài box, (c) đường nối/ánh sáng tự nhiên, (d) tốc độ.

## 6. Bằng chứng bổ sung (09/12/2026)

- Copilot sửa/xoá/di chuyển đối tượng bằng câu lệnh tiếng Việt: parser 20/20 ở cả 5 lần chạy live; Gemini khoanh đúng mọi đối tượng có trong ảnh, đôi khi khoanh nhầm khi đối tượng vắng mặt (3/12 lượt) nên người dùng luôn duyệt khung. Xem `evals/copilot/OBJECT_EDIT_LIVE.md`.
- Báo cáo tổng hợp gửi giảng viên: [BAO_CAO_HOAN_THIEN_THEO_GOP_Y.html](BAO_CAO_HOAN_THIEN_THEO_GOP_Y.html) (bản PDF cùng tên).
