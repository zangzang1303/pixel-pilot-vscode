# Bàn giao: Copilot hội thoại nhiều lượt (đang làm dở)

Cập nhật: 14/12/2026 · Nhánh: `Canh` · Người đọc: agent tiếp theo.

Plan gốc đã được người dùng duyệt: Copilot "hiểu ngữ cảnh hơn, biết hỏi lại", dùng **Gemini Flash + luật dự phòng**, làm cho **cả web demo lẫn extension** trên một lõi chung, giao diện theo kiểu Photoshop AI Assistant / Canva AI 2.0. Plan nằm ở `C:\Users\letua\.claude\plans\l-n-plan-ho-n-thi-n-quiet-pearl-of-2c3a5cde-674f-4003-b181-98e8195bc198.md`, chỉ có trên máy cũ; tóm tắt các phần A–F ở mục 3 bên dưới.

## 1. Quy tắc bắt buộc (giữ nguyên từ các phiên trước)

- **Không bao giờ in giá trị trong `.env`.** Nếu cần, chỉ liệt kê tên biến: `sed -E 's/=.*/=<hidden>/' .env`. Script đọc key nhưng không được echo. `.env` không bao giờ được commit.
- **Không đóng hay kill VS Code của người dùng.** E2E chỉ chạy trên `.vscode-test/vscode-win32-x64-archive-1.85.2`. Khi kill process, chỉ kill server demo của mình (CommandLine khớp `*web-demo*server.cjs*`) hoặc process trong `.vscode-test`.
- **Runware dùng tiết kiệm** vì là key nhóm do thầy cấp. Gemini đang ở gói miễn phí và hay gặp 429/503: chạy chậm, có `--delay`.
- **Chỉ commit/push khi người dùng yêu cầu.** Mỗi lần push lên `Canh`, Render tự deploy web demo (`render.yaml`), nên không push code làm hỏng web.
- **Không bịa số liệu.** Lỗi mạng hay quota thì ghi đúng là lỗi.
- Node trên máy là 22.11, còn Vite 8 cần ≥22.12. Muốn build webview thì cài rolldown binding bằng `--no-save`.
- Chạy test: `npm run compile`, sau đó `node scripts/run-tests.cjs` (khoảng 1 phút). Sau khi chạy, nếu `benchmark/benchmark_results.json` và `evals/copilot/eval_report.json` chỉ đổi timestamp thì revert bằng `git checkout --`.

## 2. Đã xong trong đợt này

### Lõi hội thoại dùng chung: `src/services/copilot/dialog/`

Thuần TypeScript, không phụ thuộc vscode. Web `require` được từ `out/`.

| File | Vai trò |
|---|---|
| `types.ts` | `DialogState` gồm turns (giữ 12 lượt), image, regions r1..r5, focusObject, lastAction, pending. `DialogResult` có các loại: plan / objectEdit / clarify / chat / refuse / undo. Bộ công cụ trung lập: generate, removeBackground, upscale, enhance, style, replaceBackground, caption, vectorize, recolor |
| `state.ts` | `newDialogState`, `withContext` (lọc lại vùng và ảnh do client gửi), `sanitizeStep`, nhãn tiếng Việt `stepLabel` / `planSummary` |
| `text.ts` | `fold` (bỏ dấu), `isUnsafe` (dùng thêm `isUnsafePrompt` mới export từ `RulePlanner.ts`), các mẫu UNDO / REPEAT / STRONGER / WEAKER / CANCEL / CONTINUE / PRONOUN / REGION_REF, `findColor`, `findStyle` |
| `rules.ts` | `ruleReply`: luật đọc lệnh và trả clarify có lựa chọn (màu, phong cách, nền, prompt, việc cần làm). Đổi màu tóc / áo / nền thì dùng tool `recolor`; vật khác thì dùng FLUX `objectEdit` |
| `contextResolver.ts` | Ghép câu trả lời vào câu hỏi đang chờ; xử lý "làm lại", "đậm hơn / nhẹ hơn", "hoàn tác", "tương tự với X", "nó / cái đó" (→ focusObject), "@vùng N" (→ regionIds, câu lệnh được viết lại bằng nhãn vùng) |
| `geminiPlanner.ts` | Gọi hàm (function calling) với chế độ `ANY` qua 6 hàm: plan_steps, edit_object, ask_clarification, reply, refuse, undo. System prompt tiếng Việt; gửi 8 lượt gần nhất và một bản tóm tắt state dạng JSON. Kết quả được kiểm tra chặt, lỗi thì thử sửa 1 lần |
| `dialogEngine.ts` | `respond(state, text, {hasImage, gemini?, beforeGemini?, mode?})`. Thứ tự xử lý: chặn yêu cầu nguy hiểm, xử lý ngữ cảnh, luật nếu chắc chắn, Gemini, rồi luật dự phòng hoặc thẻ trợ giúp. Lệnh cần ảnh mà chưa có ảnh thì chờ "tiếp tục". `mode:'model'` cho Gemini trả lời mọi lượt (chỉ dùng trong eval) |
| `index.ts` | Export công khai |

### Eval và test

- **`src/evals/copilot/dialogDataset.ts`:** 48 hội thoại, 85 lượt; tier `core` (40 hội thoại) và tier `hard` (8, dành cho model). Runner nằm ở `dialogEvalRunner.ts`.
- **`test/dialogEngine.test.cjs`:** 12 test, pass. Gồm slot filling, follow-up, đại từ, vùng, chờ ảnh, an toàn, Gemini giả, lỗi quota, giới hạn state, và eval core phải đạt 100%.
- **Chế độ luật (offline):** core 76/76 lượt, an toàn 3/3; hard 2/9 (đúng như dự kiến).
- **`scripts/eval-copilot-dialog-live.cjs`** (`--models`, `--modes hybrid,model`, `--tier`, `--delay`): chạy thật trên tier hard ngày 09/12/2026, ghi ra `evals/copilot/DIALOG_LIVE.md` và `dialog_live_report.json`.
  - Kết quả: luật 2/9; **gemini-flash-lite-latest 8/9** (p50 khoảng 6,2 s); gemini-flash-latest 2/9, **do model bị quá tải (503 / hết 60 s), không phải do trả lời sai**.
  - Lượt chạy đầy đủ (4 cấu hình × 85 lượt) bị dừng giữa chừng vì phiên kết thúc, **chưa có kết quả**.
- **Đã chạy lúc bàn giao:** `npm run lint` pass; bộ test đầy đủ `node scripts/run-tests.cjs` pass **253/253** (14/12/2026).

### Web demo và extension: chưa dùng lõi mới

Web và extension vẫn chạy Copilot cũ, nên bản đã deploy không bị hỏng. Bản nháp server web đang dở được lưu ở `docs/handoff/web-copilot-tools-wip.patch`. Patch này làm 2 việc: bỏ code Copilot cũ khỏi `web-demo/lib/tools.cjs`, export `runTool`, `generateImages`, `english`, `ESTIMATE`, `MB`, và thêm `enhance` có `strength` light / normal / strong (bản light = phủ 50% lên ảnh gốc). **Chỉ áp patch này khi đã có `web-demo/lib/copilot.cjs`.**

## 3. Việc còn lại (theo thứ tự)

### B. Web demo

1. Tạo `web-demo/lib/copilot.cjs`, rồi áp patch WIP.
2. Đăng ký routes trong `web-demo/server.cjs`; hiện chỉ có `routes` từ `tools.cjs`, cần gộp thêm.
3. Lưu phiên ở server: `Map` với key `${userId}:${sessionId}`, giữ state 30 phút, tối đa 500 phiên.
4. `POST /api/copilot {sessionId, text, image?, regions?}`:
   - Ghép ngữ cảnh: `withContext(state, {image: {width,height}, regions: [{label, mode}]})`.
   - Gọi `respond` với `gemini: config.geminiKey ? {apiKey} : undefined` và `beforeGemini: () => spendGemini(id)`.
   - Trả `{result, source, note, context}` cho client:
     - `plan`: lưu theo `planId`, TTL 10 phút, chỉ chạy được 1 lần. Trả steps kèm label và ước tính `ESTIMATE`. Một bước recolor duy nhất thì chuyển thành objectEdit; recolor trong chuỗi nhiều bước thì báo là web chưa hỗ trợ.
     - `objectEdit` có `object`: tìm vùng bằng `detectRegions` (gọi `spendGemini`) rồi trả dạng `regions` mà client cũ đã hiểu: `{intent:{mode,object}, regions:[{box,label}], instruction (dịch qua english())}`.
     - `objectEdit` có `regionIds`: client dùng luôn các vùng đang có trên stage.
     - `clarify`, `chat`, `refuse` và `undo` trả nguyên như engine trả về.
5. `POST /api/copilot/run {sessionId, planId, image?}`: chạy đúng kế hoạch đã lưu, không plan lại từ text. Thêm `POST /api/copilot/reset {sessionId}`.
6. Tăng mặc định `DEMO_DETECTS_PER_USER` lên 60, ở cả `core.cjs` và README.
7. Sửa test trong `test/webDemo.test.cjs`:
   - Hiện test đang gửi `{text,image}` và đòi `type:'chat'` cho câu từ chối; đổi thành `refuse`.
   - Thêm test: clarify, trả lời rồi ra plan; `run` với planId hợp lệ, hết hạn, và của user khác; state giả mạo hoặc quá lớn bị trả 400.
8. UI (`web-demo/public`):
   - Bỏ tab Copilot. Copilot thành dock bên phải ở mọi tab: grid 3 cột khi màn hình ≥1360px; nhỏ hơn thì là drawer mở bằng nút ở header; mobile là bottom sheet.
   - Thanh ngữ cảnh: ảnh W×H, số vùng, thao tác trước, vật đang nói tới, và nút "Quên ngữ cảnh".
   - Thẻ clarify có chip lựa chọn (bấm là gửi). Thẻ kế hoạch hiện trạng thái từng bước và có nút Chạy / Huỷ.
   - Gõ `@` thì gợi ý các vùng. Ghi nguồn trả lời (Gemini / Luật / Ngữ cảnh).
   - Lưu `sessionId` và nội dung chat vào `sessionStorage`.
   - `undo` quay về `state.history[1]`; nếu đang xem trước thì chỉ cần huỷ xem trước. Hàm `undoImage()` viết trong `core.js`.
   - Cập nhật `js/copilot.js`, `index.html`, `style.css` và `main.js`. CSP không cho style inline, nên đặt style bằng `element.style`.
9. Chạy server trên máy: `DEMO_ACCESS_CODE=pixelpilot-local node web-demo/server.cjs`, mở http://127.0.0.1:8787.
   - Lái thử bằng Edge headless qua CDP. Script mẫu `drive-v2.cjs` nằm ở scratchpad máy cũ; viết lại nếu không còn. Edge ở `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`, dùng `--remote-debugging-port` và một `--user-data-dir` riêng.
   - Kịch bản: "đổi màu ghế" → chip "Xanh navy" → "đậm hơn" → "hoàn tác"; "xoá nó đi"; "@vùng 1 thành chậu cây". Mỗi kịch bản chạy FLUX thật tối đa 1 lần.

### C. Extension

1. `src/shared/protocol.ts`: `copilotRequest` thêm `context?: {regionIds?, maskId?, selectedNodeId?}`.
2. `PixelPilotViewProvider.handleCopilotChat` (khoảng dòng 1720–1928): giữ `/resume` và `/apply N`, thay các bước 3–8 bằng `respond`.
   - State giữ theo session trong bộ nhớ.
   - Map kết quả:
     - `objectEdit` → `fluxProposal` (đã có Gemini `detectRegions`);
     - `plan` → `runPlannedPrioritySequence` hoặc `runSequentialCopilotPlan`, hoặc `runCopilotOperation` nếu chỉ 1 bước;
     - `undo` → node cha trong DAG;
     - `clarify` → `replyType:'clarify'` kèm options.
   - Chỉ dùng Gemini khi `geminiKeyForCloud` có key và không ở chế độ offline.
3. Xoá `handleCodexPrompt`. Đây là code chết: không UI nào gửi `submitPrompt`, và nó còn nạp câu 2 lần.
4. Webview: sửa `CopilotChat.tsx` và `App.tsx`.
   - Hiện chip clarify và thẻ kế hoạch; gửi vùng hoặc mask đang chọn.
   - Badge hiện đúng nguồn trả lời. Hiện badge ghi "Gemini đang hiểu yêu cầu" dù thực tế là regex.
   - Sửa chip mẫu "Làm ảnh sắc nét…" để luật khớp được.
5. Chạy `node scripts/run-ui-e2e.cjs` trên `.vscode-test`.

### E. Eval thật và chọn model

- Chạy `node scripts/eval-copilot-dialog-live.cjs --models gemini-flash-lite-latest,gemini-flash-latest --modes hybrid,model --delay 4500` ở chế độ background (khoảng 25 phút).
- Nếu flash vẫn trả 503, chạy lại vào giờ khác. Có thể thử thêm `gemini-3-flash-preview` hoặc `thinkingConfig`.
- Chọn model mặc định theo bảng kết quả. Hiện mặc định là flash-lite (`GEMINI_DEFAULT_MODEL`).

### F. Tài liệu

- Viết `docs/NGHIEN_CUU_COPILOT_VA_UI.md`: các tham khảo ở mục 4 và kết quả eval.
- Cập nhật `docs/COPILOT_RELEASE_EVIDENCE.md`, `docs/BETA_CAPABILITY_MATRIX.md`, mục C1 trong `docs/KE_HOACH_HOAN_THIEN_4_MUC.md`, `web-demo/README.md` và `docs/HANDOFF_AGENT.md`.

## 4. Tài liệu tham khảo đã tìm (dùng cho báo cáo)

- Photoshop AI Assistant (Adobe Help): https://helpx.adobe.com/photoshop/desktop/get-started/set-up-toolbars-panels/edit-images-with-ai-assistant.html. Có panel chat cạnh canvas, gợi ý theo ảnh, AI Markup.
- Canva AI 2.0 (04/2026): https://canva.com/newsroom/news/canva-create-2026-ai. Giữ ngữ cảnh, sửa từng đối tượng.
- Talk2Image (AAAI-26): https://arxiv.org/abs/2508.06916. Parser ý định nhiều lượt dựa trên lịch sử hội thoại, chống "intention drift".
- CoSTA\*: https://arxiv.org/pdf/2503.10613 · FaSTA\* (ICLR 2026): https://arxiv.org/pdf/2506.20911 · IMAGAgent: https://arxiv.org/html/2603.29602 · IEA: https://arxiv.org/html/2606.08016
- Không tìm được benchmark gọi tool bằng tiếng Việt; BFCL chỉ có tiếng Anh. Vì vậy nhóm dùng eval riêng (mục E).

## 5. Trạng thái web demo đã deploy

- Commit `813c15b` đã có web demo đủ 4 tab, chạy trên máy bằng mã truy cập `pixelpilot-local`.
- Hướng dẫn deploy Render ở `web-demo/README.md`. Người dùng tự tạo Blueprint và tự nhập key.
