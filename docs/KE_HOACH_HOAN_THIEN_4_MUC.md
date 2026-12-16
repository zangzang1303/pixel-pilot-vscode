# Kế hoạch hoàn thiện 4 mục chính: Sinh ảnh · Chỉnh sửa · Dev Tools · Copilot

> Lập ngày 06/12/2026. Hạn: khoảng 6 ngày làm việc. Ngân sách cloud: gần như $0 (Runware còn $0.02, chưa nạp).
> Mục tiêu: mỗi tab chạy được trọn vẹn trên máy của nhóm (laptop RTX 3050 Ti 4GB), có nhãn trung thực về chế độ chạy (model hay xử lý cơ bản), và có bằng chứng demo khi bảo vệ.

## 0. Hiện trạng và nguyên tắc

**Đã có** (theo [BETA_CAPABILITY_MATRIX.md](BETA_CAPABILITY_MATRIX.md)):
- Gần như mọi công cụ đều đã có code, đi qua Host chung, có hủy, preview/apply và lịch sử DAG.
- Bộ test đạt 199/199; UI E2E và VSIX E2E đều chạy.

**Thiếu chính**:
1. Phần lớn tính năng **chưa được nghiệm thu khi chạy thật**.
2. Sinh ảnh phụ thuộc server local, nhưng GPU 4GB chỉ đủ chạy SD 1.5 ở 512px.
3. OCR, Image→Code và Copilot LLM cần key mà nhóm chưa cấu hình. Copilot mặc định `llmProvider = local`, tức chỉ dùng planner theo luật.
4. Giao diện các tab còn dài và chưa nhất quán.

**Nguyên tắc**:
- Không tốn tiền: ưu tiên chạy local và các gói miễn phí (Gemini API free tier, Runware nếu model không bị chặn).
- Mỗi kết quả phải ghi rõ đã chạy bằng gì (provider/mode/model).
- Không có model thì báo "chưa sẵn sàng" kèm cách khắc phục, không trả ảnh gốc rồi báo thành công.

**Hai việc cần làm ngay ngày 1 (quyết định hướng đi cho cả plan)**:
- **K1. Lấy Gemini API key miễn phí** tại Google AI Studio, nhập vào Pixel Pilot, chọn `llmProvider = gemini`. Key này mở khoá OCR, Image→Code, Copilot LLM và phát hiện đối tượng (mục 4.2).
- **K2. Thử 1 request Runware rẻ nhất** dùng model do Runware tự host (FLUX.1 schnell `runware:100@1`, 512px, 4 steps, khoảng $0.0006) để biết credit dùng thử có bị chặn như model BFL không.
  - Không bị chặn: tab Sinh ảnh có thêm lựa chọn cloud giá rẻ.
  - Bị chặn: chỉ chạy local, và nói rõ điều này khi bảo vệ.

---

## 1. Sinh ảnh

| # | Việc | Chi tiết | File chính |
|---|---|---|---|
| G1 | Chọn engine rõ ràng | Thêm ô chọn **Local (ComfyUI/InvokeAI)** / **Cloud (Runware)**, mỗi lựa chọn có chấm trạng thái (sẵn sàng / thiếu model / thiếu key). Nếu K2 bị chặn thì ẩn Cloud và hiện lý do | [SettingsSidebar.tsx](../webview-ui/src/components/SettingsSidebar.tsx), [PixelPilotViewProvider.ts](../src/providers/PixelPilotViewProvider.ts) |
| G2 | Preset theo phần cứng | Phát hiện local chỉ có SD 1.5 thì giới hạn kích thước ≤ 768 và gợi ý 512; nút "Sinh nhanh" (ít steps) và "Chất lượng" | `RESOLUTION_PRESETS` trong SettingsSidebar |
| G3 | Cloud generate (nếu K2 được) | `RunwareAdapter.generateImage` gọi `runware:100@1`; dùng chung `dispatchTasks` và các helper đo chi phí; hiện chi phí ước tính/thật như FLUX box | [RunwareAdapter.ts](../src/services/ai/RunwareAdapter.ts) |
| G4 | Seed, số ảnh, lặp lại | Hiện seed của kết quả, nút "Dùng lại seed", sinh 1–4 ảnh rồi chọn 1 ảnh để đưa vào Canvas | PromptInput, Host generate executor |
| G5 | Lịch sử prompt | 10 prompt gần nhất cùng style đã chọn, bấm để dùng lại (lưu trong session) | PromptInput |
| G6 | Chuyển tiếp sang chỉnh sửa | Sau khi sinh: nút "Chỉnh ảnh này" chuyển sang tab Chỉnh sửa với ảnh đã nạp sẵn | App.tsx |

**Nghiệm thu**: sinh 3 prompt mẫu trên ComfyUI local (và cloud nếu có), mỗi kết quả lưu node DAG kèm model, seed và thời gian. Thiếu server thì hiện hướng dẫn bật ComfyUI.

## 2. Chỉnh sửa

| # | Việc | Chi tiết |
|---|---|---|
| E1 | Gom nhóm công cụ | Sắp lại tab thành 4 nhóm có thể thu gọn: **Cơ bản** (tách nền, phóng to, tăng nét, nén), **Vùng chọn** (Inpaint mask, FLUX Box), **Màu & phong cách** (đổi màu, style, thay nền), **Phân tích** (biên, độ sâu, mask, caption, SVG). Hiện tại tab là một cột dài |
| E2 | Huy hiệu chế độ | Mỗi nút có badge **Model** / **Cơ bản** / **Cloud** theo kết quả kiểm tra năng lực lúc mở tab (Setup Doctor đã có probe), thay cho dòng chữ nhỏ dưới nút |
| E3 | Thống nhất preview | Mọi công cụ tạo ảnh mới đều qua CompareView (trước/sau) rồi mới áp dụng, giống FLUX box. Nhãn ghi provider · thời gian · chi phí |
| E4 | FLUX Box hoàn thiện | **Xong.** UI gọn + 3 chế độ. Đã chạy live 8 case bằng key nhóm ngày 06/12 ($0.067); sửa prompt xoá theo kết quả live |
| E5 | Lỗi thân thiện | Map các lỗi thường gặp (thiếu key, thiếu credit/402/400 "paid invoice", server tắt, timeout) thành thông báo tiếng Việt kèm nút hành động (Nhập key / Mở Setup Doctor) |
| E6 | Kiểm tra chất lượng 10 ảnh | Bộ 10 ảnh cố định (chân dung, sản phẩm, UI screenshot, logo) × 5 công cụ chính (tách nền, phóng to, inpaint, đổi màu, nén). Lưu ảnh trước/sau và chấm rubric vào `benchmark/` |

## 3. Dev Tools

| # | Việc | Chi tiết |
|---|---|---|
| D1 | Nén ảnh có so sánh | Chọn định dạng WebP/AVIF/PNG/JPEG và chất lượng; hiện dung lượng trước → sau và % giảm; preview trước khi lưu; dùng lại `encodeImageExport` ([ImageExportService.ts](../src/utils/ImageExportService.ts)) |
| D2 | Bộ icon theo nền tảng | Chọn **Web** (favicon.ico, 16–512, `site.webmanifest`), **PWA**, **Android** (mipmap), **iOS** (AppIcon set). Xuất xong thì chèn snippet `<link rel="icon">` hoặc manifest vào file đang mở |
| D3 | OCR → editor | Chạy bằng Gemini (K1). Kết quả mở trong một tab editor mới (không chỉ copy vào clipboard), có tuỳ chọn giữ xuống dòng. Không có key thì nút báo cần key |
| D4 | Image → Code có xem trước | Chọn framework (React+Tailwind / HTML+CSS / Vue). Mở code trong editor và một panel xem trước HTML tĩnh để đối chiếu với ảnh |
| D5 | Insert to Code đa ngôn ngữ | Snippet theo loại file đang mở: JSX `<img>`, HTML, CSS `background-image`, Markdown; có `alt` lấy từ caption |
| D6 | Batch thư mục | Đưa lệnh batch có sẵn vào tab: chọn thư mục → tách nền / nén / resize hàng loạt, có thanh tiến độ và manifest JSON (BatchProcessor đã có) |

## 4. Copilot

| # | Việc | Chi tiết |
|---|---|---|
| C1 | Chạy được với Gemini | Hướng dẫn trong tab: chưa có key thì hiện thẻ "Kết nối Gemini (miễn phí)" mở prompt nhập key. Có key thì dùng LLM planner; nếu không thì giữ rule planner và nói rõ đang ở chế độ luật |
| C2 | **Tự khoanh vùng bằng Gemini + sửa bằng FLUX Klein** | **Xong (06/12), làm ở mức Canvas:** ô "Tự tìm vùng" trong thanh FLUX gửi `detectRegions` lên Host. [RegionDetector.ts](../src/services/ai/RegionDetector.ts) gọi Gemini và nhận `box_2d` 0–1000, khớp thẳng với Klein. Vùng hiện trên Canvas để người dùng kiểm tra rồi mới chạy Klein hoặc Inpaint. Gemini tìm vùng đạt IoU 0.70–0.95, mất khoảng 2–3 giây, hiểu cả tiếng Việt. Còn lại: gọi luồng này từ chat Copilot |
| C3 | Gợi ý câu lệnh | 6 chip mẫu theo trạng thái (chưa có ảnh: "Sinh ảnh…"; có ảnh: "Tách nền", "Đổi áo sang xanh", "Xoá logo góc phải", "Xuất icon web") |
| C4 | Thẻ kế hoạch & xác nhận | Trước khi chạy nhiều bước, hiện danh sách bước + công cụ + chế độ (local/cloud) + chi phí ước tính; người dùng xác nhận (ConfirmationDialog đã có) |
| C5 | Bộ đánh giá | Mở rộng `evals/copilot` thêm 20 câu tiếng Việt cho tool mới và các câu mơ hồ; chạy với rule planner (offline) và Gemini (nếu có key) |

---

## 5. Lịch 6 ngày

| Ngày | Việc |
|---|---|
| 1 | K1 + K2. E5 (lỗi thân thiện) + E4 (chặn gửi khi biết thiếu credit). Viết khung bộ 10 ảnh test |
| 2 | Sinh ảnh: G1, G2, G6; G3 nếu K2 được. G4 phần seed |
| 3 | Chỉnh sửa: E1, E2, E3 |
| 4 | Dev Tools: D1, D2, D3, D5 |
| 5 | Copilot: C1, C2 (phát hiện box + xác nhận + chuyển sang inpaint/FLUX), C3 |
| 6 | E6 + C5 chạy đo; cập nhật BETA_CAPABILITY_MATRIX, README, báo cáo; đóng gói VSIX, chạy VSIX E2E, quay video demo |

Nếu thiếu thời gian, cắt theo thứ tự: G5 → D4 preview → D6 → C4 → G4 nhiều ảnh.

## 6. Kiểm chứng

- `npm run check` (lint, build, unit) và `npm run test:e2e:ui` phải đạt sau mỗi ngày. Mỗi mục mới cần ít nhất một test:
  - Map lỗi E5.
  - Tính kích thước và dung lượng D1.
  - Danh sách file icon D2.
  - Chuyển `box_2d` của Gemini sang region C2, kiểm tra cả trường hợp box sai hoặc rỗng.
- UI E2E mở rộng:
  - Chuyển tab Sinh ảnh → Chỉnh sửa (G6).
  - Badge chế độ hiện đúng khi server tắt (E2).
  - Copilot hiện thẻ "Kết nối Gemini" khi chưa có key (C1).
- Chạy tay trong Extension Development Host một kịch bản demo trọn vẹn: sinh ảnh (local) → tách nền → Copilot "đổi áo sang đỏ" (box tự phát hiện) → nén WebP → xuất icon web → Insert to Code.
- `npm run package:vsix` + `npm run test:e2e:vsix` trên bản cuối.

## 7. Rủi ro

| Rủi ro | Ứng phó |
|---|---|
| Runware chặn cả model tự host khi chưa nạp | Sinh ảnh chỉ chạy local; FLUX giữ experimental; C2 dừng ở bước phát hiện box + inpaint local |
| Gemini free tier giới hạn tốc độ / dữ liệu có thể được Google dùng để cải thiện sản phẩm | Chỉ dùng ảnh demo không nhạy cảm; báo lỗi rate limit rõ ràng; có rule planner dự phòng |
| GPU 4GB chạy ComfyUI chậm hoặc thiếu VRAM | Giữ preset 512px, chế độ `--lowvram`; các công cụ Sharp vẫn chạy được |
| Ôm quá nhiều trong 6 ngày | Bám thứ tự cắt giảm ở mục 5; ưu tiên kịch bản demo chạy trơn tru hơn là đủ tính năng |

## 8. Trạng thái thực hiện (cập nhật 06/12/2026)

| Mục | Trạng thái | Bằng chứng |
|---|---|---|
| K1, K2 | Xong | Gemini chuyển sang `gemini-flash-lite-latest`, tự lùi sang model khác khi gặp 404/503. `runware:100@1` chạy được với credit trial |
| G1–G4, G6 | Xong phần mã | Chọn engine Local/Cloud, giữ seed, sinh 1–4 ảnh lần lượt với seed riêng; mỗi ảnh có session/DAG riêng và có thể chọn để chỉnh sửa. UI E2E PASS (09/12), gồm số ảnh 1–4 và lịch sử prompt G5 |
| G5 Lịch sử prompt | Xong sau bàn giao | Webview giữ 10 prompt gần nhất trong state phiên, kèm style; bấm để dùng lại |
| E1, E2, E4, E5 | Xong | Tab Chỉnh sửa gọn theo nhóm; FLUX nhiều vùng 3 chế độ, **live 8 case + prompt xoá đã sửa**; lỗi thân thiện có nút hành động |
| E3 Thống nhất preview | Xong sau bàn giao | Các công cụ tạo ảnh của tab Chỉnh sửa stage kết quả trong `PreviewService`, mở `CompareView`, rồi mới lưu file và node DAG khi bấm Áp dụng; SVG dùng PNG để so sánh |
| E6 Bộ 10 ảnh | **Một phần** | `benchmark/flux-klein/` có 8 case chạy live, chưa phải bộ nghiệm thu. Bộ chấm yêu cầu khai báo đủ nhóm task/provider/model, kiểm tra hash ảnh và hai phiếu chấm độc lập; hiện chưa có bộ 60 ảnh được phép dùng, đầu ra tương ứng và người chấm |
| D1–D6 | Xong | Tab Dev Tools mới: nén có so sánh dung lượng, icon Web/Android/iOS (+ thẻ head), OCR mở editor, Image→Code 4 framework, batch thư mục. Test `test/devTools.test.cjs` |
| C1 | Xong (16/12) | Câu rõ ràng chạy bằng luật; câu khó hỏi Gemini nếu có key và người dùng cho phép, nếu không thì trả lời ở chế độ cơ bản. Mỗi câu trả lời ghi nguồn (Luật / Ngữ cảnh / Gemini / Chế độ cơ bản). Copilot nhớ nhiều lượt và biết hỏi lại; xem [nghiên cứu và kết quả đo](NGHIEN_CUU_COPILOT_VA_UI.md) |
| C2 | Xong | Ô "Tự tìm vùng" trên Canvas, cộng thêm luồng chat: "xoá cái đèn" / "đổi chiếc ghế sang màu vàng" → Gemini khoanh vùng → đề xuất hiện trên Canvas để duyệt rồi mới chạy Klein. Recolor tóc/áo vẫn đi tool local; câu đối kháng và câu chỉ "cái này" không bị bắt |
| C3 | Xong | Chip gợi ý theo trạng thái (có/không có ảnh); chip mẫu chỉ điền vào ô nhập |
| C4 | Giữ như cũ | Đã có ToolRunCard / ConfirmationDialog |
| C5 | Xong (09/12) | 20 câu tiếng Việt: parser 20/20 ở cả 5 lần chạy live. Gemini khoanh đúng mọi đối tượng có trong ảnh (IoU 0.69–0.96); đối tượng vắng mặt thỉnh thoảng bị khoanh nhầm (3/12 lượt sau khi siết prompt), nên Copilot luôn để người dùng duyệt khung. Xem `evals/copilot/OBJECT_EDIT_LIVE.md` và `scripts/eval-object-edit-live.cjs` |
| Parser chat | Xong sau bàn giao | Hiểu `make the armchair yellow` và câu di chuyển Việt/Anh; chế độ di chuyển mở khung đích để người dùng tự kéo trước khi gọi Runware |
| Đóng gói | Xong (09/12) | `npm run test:e2e:vsix` PASS: cài cấu trúc, smoke Sharp/recolor, Extension Host E2E và UI E2E trên bản đã cài. `dist/pixel-pilot-vscode-1.1.0.vsix`, SHA-256 `8BDD0CBA867AAE37B6852D9928E9AD390F5153283F9DAF1B98B111F4D24305D6`. Runner E2E bỏ qua VS Code đang chờ cập nhật và dùng bản test cô lập |

Chi phí Runware cả đợt (key nhóm): **$0.071**. Gemini: free tier.

