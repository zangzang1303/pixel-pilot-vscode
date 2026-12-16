# Bàn giao: Copilot hội thoại nhiều lượt (đã xong web và extension)

Cập nhật: 16/12/2026 · Nhánh: `Canh` · Người đọc: agent tiếp theo.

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

### Web demo và extension (16/12/2026)

- **Web:** `web-demo/lib/copilot.cjs` (phiên, kế hoạch chạy một lần, reset) và khung chat trong `web-demo/public/js/copilot.js`.
- **Extension:** `handleCopilotChat` gọi `respond`; `src/services/copilot/dialogHost.ts` chuyển kết quả sang executor; `CopilotChat.tsx` có chip trả lời, thanh ngữ cảnh và `@vùng`. `handleCodexPrompt` đã xoá.
- **Test:** 267/267 unit test, UI E2E và E2E trên VSIX đã cài đều pass.
- **Eval:** luật + Flash-Lite đúng 83/85 lượt. Phân tích và giới hạn ở `docs/NGHIEN_CUU_COPILOT_VA_UI.md` mục 4–5.

## 3. Việc có thể làm tiếp

1. Đo lại eval sau khi thêm luật "à nhầm, ý mình là …".
2. So sánh `gemini-3-flash-preview` và `gemini-flash-latest` bằng key có trả phí; gói miễn phí không đủ lượt.
3. Cho người ngoài nhóm thử và thêm câu thật của họ vào `dialogDataset.ts`.
4. Copilot tự nhìn ảnh kết quả để kiểm tra (như IMAGAgent).

## 4. Tài liệu tham khảo đã tìm (dùng cho báo cáo)

- Photoshop AI Assistant (Adobe Help): https://helpx.adobe.com/photoshop/desktop/get-started/set-up-toolbars-panels/edit-images-with-ai-assistant.html. Có panel chat cạnh canvas, gợi ý theo ảnh, AI Markup.
- Canva AI 2.0 (04/2026): https://canva.com/newsroom/news/canva-create-2026-ai. Giữ ngữ cảnh, sửa từng đối tượng.
- Talk2Image (AAAI-26): https://arxiv.org/abs/2508.06916. Parser ý định nhiều lượt dựa trên lịch sử hội thoại, chống "intention drift".
- CoSTA\*: https://arxiv.org/pdf/2503.10613 · FaSTA\* (ICLR 2026): https://arxiv.org/pdf/2506.20911 · IMAGAgent: https://arxiv.org/html/2603.29602 · IEA: https://arxiv.org/html/2606.08016
- Không tìm được benchmark gọi tool bằng tiếng Việt; BFCL chỉ có tiếng Anh. Vì vậy nhóm dùng eval riêng (mục E).

## 5. Trạng thái web demo đã deploy

- Web demo có 3 tab công cụ và khung Copilot ở mọi tab, chạy trên máy bằng mã truy cập `pixelpilot-local`.
- Hướng dẫn deploy Render ở `web-demo/README.md`. Người dùng tự tạo Blueprint và tự nhập key.
