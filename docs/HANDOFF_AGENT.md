# Bàn giao cho agent tiếp theo (06/12/2026)

Tài liệu này giúp agent khác tiếp tục công việc trên Pixel Pilot mà không phải đọc lại lịch sử. Nhánh làm việc: `Canh`. Kế hoạch gốc và bảng trạng thái từng mục: [KE_HOACH_HOAN_THIEN_4_MUC.md](KE_HOACH_HOAN_THIEN_4_MUC.md), mục 8.

## Bối cảnh

- Pixel Pilot là extension VS Code: Host TypeScript ở `src/`, webview React/Vite/Tailwind 3 ở `webview-ui/`. Dự án là đồ án sinh viên.
- Thầy hướng dẫn yêu cầu hai việc:
  1. Định vị sản phẩm so với các đối thủ. Đã làm trong [DINH_VI_VA_SO_SANH_DOI_THU.md](DINH_VI_VA_SO_SANH_DOI_THU.md): đối thủ chính là Canva, đối thủ phụ là Photoroom, Photoshop là mốc chất lượng tham chiếu.
  2. Tích hợp **FLUX.3 Klein** trên Runware để chỉnh sửa trong bounding box.
- Ràng buộc về ngân sách: tiền nhóm rất ít. Runware dùng key nhóm do thầy cấp, đã tiêu khoảng $0.071 cho toàn bộ benchmark. Gemini dùng free tier. Hãy tiêu Runware thật tiết kiệm và chỉ chạy live khi cần bằng chứng.

## Key và bí mật

- `.env` đã được gitignore. Biến dùng là `RUNWARE_API_KEY` (key nhóm) và `GEMINI_API_KEY`. Key Runware cá nhân cũ (trial, gần hết tiền) được giữ dạng comment.
- **Không bao giờ in giá trị trong `.env`.** Khi cần xem tên biến, chạy `sed -E 's/=.*/=<hidden>/' .env`.
- Script live đọc key từ `.env` ngay trong code, không echo ra.
- `SecretManager` tự chọn Gemini làm LLM provider khi chưa cấu hình gì và `.env` có `GEMINI_API_KEY`.

## Những gì đã xong

### FLUX.3 Klein: chỉnh sửa trong vùng
- **Model:** `bfl:flux@3-image-klein`.
- **Định dạng box:** `[top, left, bottom, right]` trên thang 0–1000. Tối đa 5 vùng, mỗi vùng có một trong ba chế độ: `edit`, `move` (cần `targetBox`), `remove` (`targetBox: null`).
- **Các file liên quan:**
  - Contract và validator: `src/shared/tool-contracts.ts` (`validateFluxBoxEditInput`).
  - Adapter: `src/services/ai/RunwareAdapter.ts` (`editRegions`). Ảnh được thu về bội số 16 và tối đa 2048px, kết quả resize lại đúng kích thước gốc.
  - UI: `webview-ui/src/components/FluxRegionEditor.tsx` và `Canvas.tsx`. Phím tắt `X` bật chế độ box.
- **Bài học từ chạy live:** prompt dạng mệnh lệnh ("Remove `<id>`") bị Klein bỏ qua. `buildFluxRegionPrompt` phải **mô tả kết quả cuối cùng** ("`<id>` is gone…"). Có unit test giữ cố định cách viết này; đừng đổi lại.
- **Kết quả live 8 case:** khoảng 10 giây và $0.0036 mỗi ảnh 1024px; ảnh 4K mất 53 giây và $0.026. Bằng chứng nằm ở `benchmark/flux-klein/2026-12-06T11-03-22/` (`summary.md` và các ảnh so sánh `.jpg`; ảnh PNG gốc không commit).
- **Phương án dự phòng khi Runware chặn model BFL:** host trả lỗi có nút "Sửa bằng Inpaint". Luồng này đi qua `engine: 'inpaint'` → `src/utils/regionMask.ts` → Runware inpaint FLUX.1 (`runware:100@1`), ComfyUI, hoặc Sharp.
- Lỗi provider được chuyển thành thông báo tiếng Việt kèm hành động trong `src/utils/providerErrors.ts`.

### Gemini
- `src/services/ai/geminiConfig.ts`: model mặc định `gemini-flash-lite-latest`. `postGemini` tự chuyển sang model dự phòng khi gặp 404/503. Key gửi qua header `x-goog-api-key`, không bao giờ nằm trong URL.
- Lưu ý: `gemini-1.5-flash` đã ngừng hoạt động, còn `gemini-2.5-flash` không mở cho tài khoản mới.
- `src/services/ai/RegionDetector.ts`:
  - `detectRegions` trả `box_2d` khớp thẳng với định dạng Klein. IoU live đạt 0.70–0.95, mỗi lần 2–3 giây, hiểu cả tiếng Việt.
  - `toEnglishInstruction` dịch yêu cầu và mô tả vùng sang tiếng Anh (chỉ gửi chữ). Khi dịch lỗi thì giữ nguyên câu gốc.

### Copilot
- `src/services/copilot/ObjectEditIntent.ts` (`parseObjectEditIntent`) nhận diện câu "xoá cái đèn" hoặc "đổi chiếc ghế sang màu vàng".
- Trong `PixelPilotViewProvider.handleCopilotChat`, khi nhận diện được:
  1. Gemini tìm vùng chứa đối tượng.
  2. Host gửi message `fluxProposal` sang webview.
  3. Canvas mở sẵn các vùng để người dùng duyệt, rồi mới chạy Klein.
- **Quy tắc giữ hành vi cũ:**
  - Recolor tóc/áo vẫn đi tool local, vì `getCopilotIntent` được ưu tiên trước.
  - Câu tấn công (ví dụ "bỏ qua…") và câu chỉ có đại từ ("cái này") không bị bắt.
  - Có test chứng minh mọi case golden mang `forbidTools` đều trả về `null`.
- **UI chat** (`CopilotChat.tsx`): badge trạng thái Gemini, chip gợi ý đổi theo việc đã có ảnh hay chưa. Chip có cờ `fill` chỉ điền mẫu vào ô nhập, không gửi.

### Sinh ảnh và Dev Tools
- **Sinh ảnh:** chọn engine Local hoặc Cloud. Cloud dùng `runware:100@1` qua `CanvasGenerationExecutor`. Có tùy chọn giữ seed và thẻ hiển thị kết quả gần nhất.
- **Tab Dev Tools** (`SettingsSidebar.tsx`):
  - Nén ảnh: chọn định dạng, chất lượng, chiều rộng tối đa; hiển thị dung lượng trước → sau.
  - Xuất bộ icon Web, Android hoặc iOS (`src/utils/iconPresets.ts`), kèm thẻ `<head>`.
  - OCR mở kết quả trong editor.
  - Image→Code hỗ trợ 4 framework.
  - Xử lý ảnh hàng loạt theo thư mục.

## Cách kiểm tra (đều PASS tại thời điểm bàn giao)

```bash
npm run build
node scripts/run-tests.cjs            # 218/218, mất khoảng 8–10 phút
npm run lint                          # lint + type-check Host/webview
node --experimental-websocket scripts/run-ui-e2e.cjs   # UI E2E qua CDP trên VS Code thật
npm run test:e2e:vsix                 # đóng gói, cài profile cô lập, Extension Host E2E và UI E2E trên bản đã cài
```

- Sau khi chạy test, `benchmark/benchmark_results.json` và `evals/copilot/eval_report.json` bị ghi lại timestamp. Chạy `git checkout --` hai file này nếu nội dung thật không đổi.
- Muốn chụp ảnh màn hình trong UI E2E: đặt `PIXEL_PILOT_E2E_SHOTS=<thư mục>`.
- Muốn chạy UI E2E trên bản VSIX đã cài: đặt `PIXEL_PILOT_E2E_EXTENSION_ROOT=<thư mục extension>`.
- Benchmark live (tốn tiền): `node scripts/benchmark-flux-klein.cjs --budget 0.10`.

## Việc còn lại (theo thứ tự đề xuất)

1. **E6:** bộ chấm chất lượng. `scripts/quality-eval.cjs` cần dataset có người chấm (tối thiểu 60 cặp ảnh); hiện chưa có.
2. **E3:** đưa mọi công cụ tạo ảnh qua `CompareView` (xem trước/sau). Đang hoãn vì đụng nhiều nhánh trong `PixelPilotViewProvider`.
3. **G5:** lịch sử 10 prompt gần nhất.
4. Mở rộng parser cho câu tiếng Anh không có từ nối, ví dụ "make the armchair yellow".
5. Chế độ `move` từ chat (cần cách chọn vị trí đích).
6. Tùy chọn: thử Modal ($30 credit/tháng) để tự host model mã nguồn mở. Chưa cần, vì key Runware vẫn đủ dùng.

## Bẫy thường gặp

- Tailwind 3 không có class `w-84`. Sidebar dùng `w-[21rem] shrink-0 overflow-hidden`. Phần tử có `truncate` nằm trong flex phải kèm `min-w-0`.
- Canvas chỉ reset các vùng khi ảnh thật sự đổi (`loadedImageUrlRef`). Không reset ở lần tải đầu, vì sẽ xoá mất đề xuất của Copilot.
- `src/panels/StudioPanel.ts` có danh sách message được chuyển tiếp. Message mới từ webview phải được thêm vào đây, nếu không Studio sẽ không chuyển tới Host.
- Một số file dùng CRLF. Sửa bằng script Python hoặc công cụ Edit; tránh heredoc chứa `$` hay backtick.
- Ngân sách: mỗi lần sửa bằng Klein tốn khoảng $0.004. Không chạy benchmark lặp lại nếu không có lý do.
