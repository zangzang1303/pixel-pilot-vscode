# Bàn giao cho agent tiếp theo (06/12/2026)

Tài liệu này giúp agent khác tiếp tục công việc trên Pixel Pilot mà không phải đọc lại lịch sử. Nhánh làm việc hiện tại: `main`. Kế hoạch gốc và bảng trạng thái từng mục: [KE_HOACH_HOAN_THIEN_4_MUC.md](KE_HOACH_HOAN_THIEN_4_MUC.md), mục 8.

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
  - Recolor tóc/áo/nền với màu có trong danh sách vẫn đi tool local; màu khác chuyển thành đề xuất FLUX (`forExtension` trong `dialogHost.ts`).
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
node scripts/run-tests.cjs            # 231/231 tại lần kiểm tra gần nhất
npm run lint                          # lint + type-check Host/webview
node --experimental-websocket scripts/run-ui-e2e.cjs   # UI E2E qua CDP; tự bỏ qua VS Code đang chờ cập nhật
npm run test:e2e:vsix                 # đóng gói, cài profile cô lập và chạy toàn bộ E2E
```

- Sau khi chạy test, `benchmark/benchmark_results.json` và `evals/copilot/eval_report.json` bị ghi lại timestamp. Chạy `git checkout --` hai file này nếu nội dung thật không đổi.
- Muốn chụp ảnh màn hình trong UI E2E: đặt `PIXEL_PILOT_E2E_SHOTS=<thư mục>`.
- Muốn chạy UI E2E trên bản VSIX đã cài: đặt `PIXEL_PILOT_E2E_EXTENSION_ROOT=<thư mục extension>`.
- Benchmark live (tốn tiền): `node scripts/benchmark-flux-klein.cjs --budget 0.10`.

## Việc còn lại (theo thứ tự đề xuất)

1. **E6:** bộ chấm chất lượng. `scripts/quality-eval.cjs` cần dataset có quyền sử dụng rõ ràng và hai người chấm độc lập (tối thiểu 60 cặp ảnh); hiện chưa có. Không tự tạo điểm giả.
2. Tùy chọn: thử Modal ($30 credit/tháng) để tự host model mã nguồn mở. Chưa cần, vì key Runware vẫn đủ dùng.

### Cập nhật sau bàn giao

- Các thay đổi trong lần tiếp tục này nằm trên nhánh `main` (nhánh đang checkout khi nhận việc).
- **E3:** các công cụ tạo ảnh trong tab Chỉnh sửa đã stage kết quả, hiển thị `CompareView` với model, thời gian và chi phí, rồi mới lưu khi bấm Áp dụng. Hủy bỏ không tạo node DAG hay file xuất. SVG giữ bản xuất vector, dùng PNG cho phần so sánh.
- **G5:** lưu 10 prompt gần nhất trong state của webview; chọn lại prompt bằng một cú bấm. Style đã áp dụng nằm trong prompt và được hiển thị ở lịch sử.
- **Copilot:** parser nhận câu `make the armchair yellow` và câu di chuyển Việt/Anh. Sau khi Gemini khoanh đối tượng, Canvas chọn khung đích để người dùng kéo vị trí trước khi gọi FLUX.3 Klein.
- Kiểm tra: `npm run build`, `npm run lint`, `node scripts/run-tests.cjs` (231/231) đều PASS. UI E2E chưa chạy được trong môi trường này vì bản VS Code Electron cài sẵn bị chặn bởi ACL trong sandbox và runner không tải được bản dự phòng (`EACCES`).

### Tiếp tục E6 và kiểm chứng E3

- E3 có thêm `CanvasPreviewStageService` và test cho ảnh PNG/SVG, hủy, áp dụng một lần; luồng stage không ghi file. UI E2E trên VS Code thật vẫn cần môi trường cho phép Electron chạy. Máy hiện có `Code.exe`, nhưng Electron bị chặn bởi ACL của thư mục cài đặt khi chạy trong sandbox; runner sau đó thử tải bản khác và gặp `EACCES`.
- `scripts/quality-review.cjs` tạo hai phiếu chấm độc lập từ manifest và ghép điểm thật sau khi chấm. Hướng dẫn ở `evals/release/README.md`. E6 vẫn chưa thể công bố đạt khi chưa có ảnh có quyền sử dụng rõ ràng, đầu ra thực tế và hai người chấm.
- Bộ chấm E6 hiện yêu cầu khai báo `requiredGroups` cho mọi task/provider/model cần nghiệm thu. Đổi ngưỡng mặc định phải ghi `thresholdDecision`; phiếu chấm cũ mất hiệu lực khi nguồn ảnh hoặc rubric thay đổi. Không xuất phiếu khi manifest thiếu nhóm kết quả dự kiến.
- `npm run package:vsix` đã tạo và kiểm tra cấu trúc bản mới `dist/pixel-pilot-vscode-1.1.0.vsix`, SHA-256 `992C5BD88E60304C4D1E162BEE07D281A2C974CDA10476A7052B4F1CF274F7E3`. Chưa chạy install/UI E2E cho bản này.
- `src/evals/copilot/objectEditDataset.ts` bổ sung 20 câu tiếng Việt cho parser vật thể (sửa, xoá, di chuyển và câu mơ hồ/đối kháng). Test offline giữ mọi câu từ chối ở trạng thái không gửi vùng; Gemini live chưa đánh giá lại.
- G4 bổ sung chọn sinh 1–4 ảnh; các ảnh chạy lần lượt với seed tăng dần, lưu từng session riêng, chọn một ảnh từ gallery để chuyển sang Chỉnh sửa. Cloud vẫn hỏi đồng ý mỗi ảnh theo `PolicyService`; khi lỗi/hủy, ảnh đã sinh trước đó còn trong lịch sử. Chưa có UI E2E thật do VS Code Electron bị chặn như trên.

### Cập nhật 09/12/2026

- Đã pull `main` (gồm E3, G4, G5, parser di chuyển). Build, lint và 231/231 unit test PASS.
- **Môi trường:** webview đã lên Vite 8, cần **Node ≥ 22.12**. Với Node 22.11, `npm ci` lặng lẽ bỏ qua `@rolldown/binding-win32-x64-msvc` và build hỏng. Cách sửa đúng là nâng Node. Cách tạm: `cd webview-ui && npm i --no-save --force @rolldown/binding-win32-x64-msvc@1.3.4` (không đổi lockfile).
- **C5 live xong:** `scripts/eval-object-edit-live.cjs` (chỉ dùng Gemini, lỗi 429 tính là bỏ qua, mặc định nghỉ 4 giây giữa các ca). Prompt tìm vùng đã siết lại sau khi Gemini khoanh cái cốc thay cho "bình hoa". Kết quả ở `evals/copilot/OBJECT_EDIT_LIVE.md`.
- **UI E2E và VSIX E2E: PASS** (cài cấu trúc, smoke Sharp/recolor, Extension Host E2E, UI E2E trên bản đã cài; gồm bước G5 lịch sử prompt). VSIX mới `dist/pixel-pilot-vscode-1.1.0.vsix`, SHA-256 `8BDD0CBA867AAE37B6852D9928E9AD390F5153283F9DAF1B98B111F4D24305D6`.
- **Vì sao trước đó mở nhiều cửa sổ lạ:** VS Code của người dùng đang chờ cập nhật (`new_Code.exe`/`updating_version` cạnh `Code.exe`), nên mọi lần khởi chạy bị chuyển vào phiên đang mở. `run-ui-e2e.cjs` và `run-vscode-e2e.cjs` giờ bỏ qua bản cài có cập nhật đang chờ và dùng `.vscode-test/vscode-win32-x64-archive-1.85.2`; lệnh dò `--version` dùng user-data-dir riêng, có timeout; khi xong thì `taskkill /T` cả cây tiến trình test. Đã kiểm tra: số tiến trình VS Code của người dùng không đổi, không còn tiến trình test sót lại.
- Sửa thêm nhờ ảnh chụp G5: lỗi "ComfyUI chưa sẵn sàng" giờ được nhận là `local_server_offline` (có nút chẩn đoán); bỏ thông báo native trùng với toast; toast tự xuống dòng thay vì tràn.
- Unit test 231/231 PASS trên bản build cuối.
- Còn lại: E6 (cần dataset có quyền dùng và hai người chấm thật), quay video demo.

## Bẫy thường gặp

- Tailwind 3 không có class `w-84`. Sidebar dùng `w-[21rem] shrink-0 overflow-hidden`. Phần tử có `truncate` nằm trong flex phải kèm `min-w-0`.
- Canvas chỉ reset các vùng khi ảnh thật sự đổi (`loadedImageUrlRef`). Không reset ở lần tải đầu, vì sẽ xoá mất đề xuất của Copilot.
- `src/panels/StudioPanel.ts` có danh sách message được chuyển tiếp. Message mới từ webview phải được thêm vào đây, nếu không Studio sẽ không chuyển tới Host.
- Một số file dùng CRLF. Sửa bằng script Python hoặc công cụ Edit; tránh heredoc chứa `$` hay backtick.
- Ngân sách: mỗi lần sửa bằng Klein tốn khoảng $0.004. Không chạy benchmark lặp lại nếu không có lý do.

### Web demo (09/12/2026)

- `web-demo/server.cjs` (Node `http`, không thêm dependency) là router mỏng; logic nằm ở `web-demo/lib/` (`core.cjs`: cấu hình, mã truy cập, ngân sách, giải mã ảnh; `tools.cjs`: các handler; `zip.cjs`). Frontend `web-demo/public/` (HTML/CSS + ES module trong `js/`, không có bước build) có 3 tab công cụ và khung Copilot bên phải. API: `/api/generate`, `/api/tool` (công cụ Runware và Sharp), `/api/detect`, `/api/compress`, `/api/icons`, `/api/ocr`, `/api/code`, `/api/batch`, `/api/copilot`, `/api/copilot/run`, `/api/copilot/reset` (trong `lib/copilot.cjs`), và `/api/edit` (giữ cho tương thích). Tất cả gọi code đã build trong `out/`; prompt OCR và Image→Code dùng chung qua `src/services/ai/visionTasks.ts`.
- Khi làm web demo đã phát hiện và sửa 2 lỗi trong `RunwareAdapter` (lỗi này cũng ảnh hưởng extension): replaceBackground/style/enhance thiếu `width`/`height` (Runware yêu cầu bội số 64), và vectorize thiếu model `recraft:1@1`.
- Key chỉ ở server. Có mã truy cập `DEMO_ACCESS_CODE` (bắt buộc khi công khai, khoá IP sau 8 lần sai), ngân sách/ngày, lượt/người/ngày (`DEMO_RUNS_PER_USER`, mặc định 15), ảnh thu nhỏ về 1024px, ảnh luôn được giải mã lại bằng Sharp (không nhận đường dẫn file). Chi tiết: `web-demo/README.md`.
- Test: `test/webDemo.test.cjs` (key giả, `DEMO_NO_DOTENV=1`, không gọi provider). Đã chạy thật một lượt qua giao diện: FLUX 9.3 s, $0.0036; Copilot "xoá cái đèn" 2.5 s.
- Deploy: `render.yaml` (Render Blueprint, gói free). Chưa deploy: cần tài khoản Render của nhóm và push code.

### Copilot hội thoại nhiều lượt (16/12/2026, xong cả web và extension)

- **Lõi chung:** `src/services/copilot/dialog/`, thuần TypeScript, web và extension cùng dùng. Sửa cách hiểu câu lệnh thì sửa ở đây.
- **Extension:** `handleCopilotChat` gọi `respond` rồi chuyển kết quả sang executor có sẵn qua `src/services/copilot/dialogHost.ts`. Lệnh `/…` và Canny, Lineart, Depth, Mask, Mở rộng khung (`HOST_ONLY_OPERATIONS`) vẫn do `getCopilotIntent` xử lý.
- **Trí nhớ** nằm trong bộ nhớ của host theo phiên (`dialogs`). Sau khi reload, 12 lượt chat được dựng lại từ session; thao tác gần nhất và câu hỏi đang chờ thì mất.
- **Xin phép:** `PolicyService` hỏi lại ở từng lần gọi cloud, và đây là chủ ý. Đừng lưu sự đồng ý để bớt hộp thoại.
- **Vùng trên Canvas** được giữ ở `App.tsx` (`regionDraft`) vì Canvas bị gỡ khi đổi tab; vùng được gửi kèm mỗi câu chat.
- **Test:** `dialogEngine`, `dialogHost`, `copilotHostChat` (chạy host thật với `vscode` giả) và `webDemo`.

Xem thêm `docs/NGHIEN_CUU_COPILOT_VA_UI.md` (tham khảo, kết quả đo), `docs/handoff/HANDOFF_COPILOT_DIALOG.md` (chi tiết lõi, quy tắc) và `docs/handoff/HUONG_DAN_VIET_TIN_NHAN_BAO_CAO_THAY.md` (hướng dẫn soạn tin nhắn báo cáo thầy).
