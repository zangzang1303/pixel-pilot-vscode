# Pixel Pilot — Ma trận capability cho beta

Trạng thái tại lúc bắt đầu triển khai theo kế hoạch beta. “Có trong code” không đồng nghĩa với nghiệm thu provider hoặc chất lượng. Cập nhật trạng thái và evidence sau mỗi ticket; không ghi PASS nếu chưa có artifact kiểm tra được.

| Task/đường vào | Engine/provider hiện có | Mode/fallback thực tế cần xác nhận | Phụ thuộc | Trạng thái ban đầu | Ticket/evidence |
| --- | --- | --- | --- | --- | --- |
| Mở, preview, zoom, compare, session/DAG | Webview + Host + SessionManager | Local UI và cache; preview/apply từ Copilot cần kiểm tra Host | VS Code workspace | Implemented; workflow chưa đủ E2E | T10–T11, T18, T20 |
| Basic resize/filter/mask/compress | Sharp/ImageProcessor | Pixel processing, không neural model | Sharp native runtime | Implemented; fixture/format acceptance còn lại | T12, T16, T20 |
| Tách nền từ Canvas | ComfyUI; Runware; Sharp fallback ở một số ingress | Kết quả tùy node và adapter; fallback cần báo mode rõ | RMBG node/model hoặc Runware key/consent | Implemented; provider parity và chất lượng chưa nghiệm thu | T09, T12, T14, T19 |
| Upscale | Sharp; ComfyUI/Runware tùy đường gọi | Sharp Lanczos3 + sharpen không phải super-resolution neural; có nhãn cũ cần kiểm tra | Model tùy provider | Implemented; capability/nhãn chưa đồng nhất | T09, T12, T14 |
| Inpaint bằng mask | ComfyUI workflow; Sharp content-aware fallback | Có thể chuyển sang fill cơ bản khi model không khả dụng | Checkpoint/inpaint node tùy adapter | Implemented; fallback/preview/giữ mask chưa đủ | T04, T10, T12, T20 |
| FLUX.3 Klein box edit | Runware `bfl:flux@3-image-klein` | Một ảnh tham chiếu, 1–5 vùng ở chế độ sửa / di chuyển (source→target) / xoá (target null); request giữ tỉ lệ gốc (bội số 16, ≤2048px) và kết quả resize về kích thước gốc; có thể hủy; ảnh cloud | SecretStorage key, consent, tài khoản Runware được phép gọi model BFL (đã nạp tiền) | Host có cancel signal, staging preview, apply/discard ACK, stale revision guard; UI nhiều vùng có UI E2E; unit test map 3 chế độ; **live 8 case đạt ngày 06/12/2026** (khoảng 10 s, $0.0036/ảnh 1024px), prompt xoá đã sửa theo kết quả live; nếu Runware chặn model BFL thì có nút chuyển sang Inpaint theo vùng | T13 + `scripts/benchmark-flux-klein.cjs` live evidence |
| Chọn vùng thông minh (Gemini) | Gemini `gemini-flash-lite-latest` (tự lùi sang model khác khi bị 404/503) | Gõ tên đối tượng (tiếng Việt hoặc tiếng Anh). Gemini trả tối đa 5 `box_2d` 0–1000 kèm nhãn tiếng Anh, được nạp thành vùng FLUX để người dùng kiểm tra; không tự chạy chỉnh sửa | Gemini key (.env `GEMINI_API_KEY` hoặc SecretStorage), consent, không bật offline | Unit test parse, clamp, khử trùng và giới hạn 5 vùng; payload JSON mode; key không nằm trong URL. UI E2E kiểm tra ô tìm vùng. Live ngày 06/12: IoU 0.70–0.95, 2–3 s | `test/regionDetector.test.cjs`, `benchmark/flux-klein/2026-12-06T11-03-22/summary.md` |
| Copilot sửa/xoá đối tượng bằng câu lệnh | Gemini (tìm vùng + dịch sang tiếng Anh) → FLUX.3 Klein | Chat "xoá cái đèn", "đổi chiếc ghế sang màu vàng" → Copilot mở Canvas với vùng và yêu cầu (đã dịch) điền sẵn; người dùng duyệt rồi mới chạy Klein. Yêu cầu tiếng Việt ở Canvas cũng được dịch trước khi gửi Klein | Gemini key, consent Gemini (chỉ gửi ảnh cho bước tìm vùng, chỉ gửi chữ cho bước dịch) | Unit test parser (VN/EN, nền/toàn ảnh, đối kháng, câu chỉ "cái này"), test dịch không bao giờ làm hỏng thao tác chỉnh sửa; UI E2E nạp đề xuất lên Canvas và giữ ổn định sau khi re-render | `test/objectEditIntent.test.cjs`, `scripts/run-ui-e2e.cjs` |
| Sinh ảnh | InvokeAI/ComfyUI qua generation executor | Chọn provider tùy health/model; không có model phải unavailable | Server và checkpoint/model | Implemented; ma trận môi trường chưa đủ | T09, T20, T23 |
| Đổi nền | ComfyUI/Runware và một số đường xử lý basic | Cần tách rõ diffusion thay nền với compositing/fill | Node/model hoặc key/consent | Implemented; output quality chưa có holdout | T09, T12, T19 |
| Recolor chọn lọc | Python ONNX + ComfyUI foreground model trên đường đã cấu hình | Heuristic/basic không được quảng bá semantic recolor | Python, ONNX model, ComfyUI model | Prerequisite-dependent; bảo vệ da chưa kiểm định | T09, T19, T23 |
| Outpaint/style | ComfyUI hoặc xử lý Sharp tùy adapter/tool | Có nhánh fallback basic; phải phân biệt khỏi model result | Checkpoint/model tùy task | Implemented; quality/mode chưa đạt acceptance | T12, T14, T19 |
| Vectorize SVG | Sharp ImageProcessor dựng SVG từ ảnh lượng tử hóa; Runware có adapter riêng | Local SVG hiện tại là biểu diễn ảnh giảm độ phân giải, không coi là tracing chất lượng cao | Provider tùy đường gọi | Available with limitations; beta quality chưa accepted | T14, T19 |
| OCR/caption | OCRService/provider và local metadata caption tùy ingress | Metadata không phải nhận diện ngữ nghĩa | OCR runtime/model tùy cấu hình | Partial; cần capability/evidence riêng | T09, T14, later scope |
| Image-to-code | CodeGenService/LLM tùy cấu hình | Cloud/local model tùy provider | LLM key/model hoặc local runtime | Partial; safety/build-quality chưa accepted | T20, release scope decision |
| Batch | BatchProcessor gọi IAIProvider | Batch hiện chọn ComfyUI hoặc Runware ở extension command; một số action có fallback | Workspace trust; consent/offline nếu Runware; file output | Trust recheck trước provider/write, cloud consent, cancel boundary, collision-safe output, per-run JSON manifest và retry-failed API đã code/test; 10-image/provider UI acceptance chưa chạy | T02/T15 (code slice), T20 |
| Copilot hội thoại nhiều lượt | Lõi `src/services/copilot/dialog/` dùng chung với web demo; luật trước, Gemini cho câu khó | Nhớ 12 lượt, hỏi lại kèm lựa chọn, "mạnh hơn", "làm lại", "hoàn tác", "nó", `@vùng N`; hiện nguồn trả lời | Không bắt buộc key; có Gemini thì hỏi phép từng lần, chỉ gửi chữ | Unit test lõi, test host thật với `vscode` giả, UI E2E phần hỏi lại; chưa thử với người dùng ngoài nhóm | `test/dialogEngine.test.cjs`, `test/copilotHostChat.test.cjs`, `scripts/run-ui-e2e.cjs`, `evals/copilot/DIALOG_LIVE.md` |
| Copilot tools/plans | AgentToolRegistry, CopilotOrchestrator, planners | Core v2 và các ingress legacy chưa hoàn toàn thống nhất | Runtime/provider từng tool | Core code + fixtures; không suy ra UI/provider pass | T06–T12, T20 |
| Setup Doctor | Extension command | Kiểm tra riêng dependencies của Sharp, ComfyUI, recolor, InvokeAI hoặc Runware key; phân biệt node/loader/model ComfyUI và hash ONNX; không gọi cloud | Chỉ dependencies của task được chọn | Implemented; probe fixture 5/5 và lint/type-check pass, Extension Host/runtime acceptance chưa chạy | T22 |

## Quy tắc cập nhật

- `Implemented`: có code, chưa hàm ý kiểm thử end-to-end.
- `Fixture verified`: unit/contract tests pass, chưa hàm ý provider live.
- `Live smoke passed`: ghi ngày, máy, provider/model/version, input ID/hash, output ID/hash và kết quả.
- `Quality accepted`: có rubric, holdout, người chấm và kết quả theo task/model.
- `Unavailable`: ghi điều kiện thiếu và cách khắc phục; không thay bằng ảnh gốc/placeholder mà báo thành công.

## Cập nhật T12/T14 — 07/11/2026

- Canvas tách nền kiểm tra RMBG node/model trước khi chọn ComfyUI; nếu thiếu, có thể chọn Runware theo consent hoặc Sharp/basic. Kết quả color cutout của ComfyUI adapter được ghi là Sharp/basic, cùng tên thuật toán vào DAG. Toast nêu rõ chế độ thực tế. Canvas upscale cũng phân biệt ComfyUI, Runware và Sharp Lanczos3 + sharpen.
- Batch tách nền ưu tiên Runware khi ComfyUI đang chạy nhưng thiếu RMBG node/model và có key hợp lệ; nếu không có model/cloud, manifest ghi từng ảnh là Sharp/basic. Batch upscale ghi riêng trường hợp Sharp/basic. Nhãn Explorer/Batch không còn hứa BiRefNet hoặc neural super-resolution khi fallback có thể xảy ra.
- Đây là fixture/code verification, chưa phải UI/provider live acceptance. Inpaint, mask, depth, outpaint và các ingress legacy còn cần đối chiếu mode/provenance theo T12/T14.

### Tiếp tục T12/T14 — 07/11/2026

- Canvas mask, dò biên, depth, mở rộng khung, style và inpaint nay lưu đúng `provider/mode/model` từ kết quả adapter. Fallback cục bộ hiện rõ trong toast; depth cơ bản được gọi là ước lượng theo độ sáng, dò biên cơ bản là Sobel, mở rộng khung cơ bản là viền màu.
- Caption cục bộ được gọi là mô tả metadata, không phải nhận diện hình ảnh; nguồn và thời gian được lưu trong tin nhắn lịch sử. Canvas recolor ghi pipeline ONNX + ComfyUI + Sharp; SVG ghi rõ cách lượng tử hóa cục bộ.
- Studio `applyAction`, tên lệnh cũ và nút Upscale riêng cùng đi qua host chung. Khối executor ảnh trùng lặp đã bỏ. Các nhánh Canvas/Explorer khác và việc chuyển toàn bộ task sang run service vẫn còn mở; chưa có xác nhận UI/provider live.

### Tiếp tục F04/F06 và T14 — 07/11/2026

- Canvas Enhance và Runware Upscale giờ phân biệt kết quả Runware với fallback Sharp theo model thực tế. Batch manifest giữ `costUsd/costStatus` từng ảnh khi adapter cung cấp; fallback sau một lần gọi cloud thiếu thông tin thanh toán được ghi `unknown`, không suy ra 0 USD.
- ComfyUI remove-background/upscale và fallback Runware upscale/enhance đo thời gian lời gọi thay cho các hằng số cũ. Nhãn fallback Runware style, edge/depth, upscale, enhance phản ánh thuật toán Sharp thực tế.
- Các nút trong Studio/Sidebar đã bỏ lời hứa BiRefNet, super-resolution, depth 3D, caption AI và SVG tracing khi đường fallback cơ bản có thể chạy. Đây là sửa nhãn và contract trong code; provider live, chất lượng ảnh và UI acceptance vẫn chưa có bằng chứng.

### Kiểm tra contract mask/extend — 07/11/2026

- `RunwareAdapter.extractMask` thực hiện tách mask cục bộ; khi lỗi trả failure, không thay bằng ảnh cutout rồi báo thành công. `RunwareAdapter.extendCanvas` chỉ thực hiện mở rộng bằng viền màu cục bộ và trả đúng kích thước mới; chưa có outpaint model trên đường này.
- Runware caption thiếu văn bản không còn dùng placeholder “Graphic asset”; adapter chuyển sang mô tả metadata cục bộ với nhãn và trạng thái chi phí phù hợp.
- Ingress Runware không yêu cầu cloud consent cho hai tác vụ hiện chỉ chạy cục bộ. Kết quả hoàn tất nêu mode thực tế; caption fallback lưu metrics và báo rõ chỉ dùng metadata. Kiểm tra fixture xác nhận không upload, mask đúng kích thước và extension tăng chiều rộng.
- Outpaint bằng model trong phạm vi final S08/F08 vẫn cần provider thật, bộ ảnh chất lượng và nghiệm thu UI. Không coi xử lý viền màu là đạt mục đó.

### Cập nhật kế hoạch 4 mục — 07/12/2026

- Tab Sinh ảnh có luồng 1–4 ảnh tuần tự, seed tăng dần, mỗi ảnh một session/DAG; gallery chọn ảnh để sửa. Đây là kiểm chứng mã và unit test, chưa có UI E2E trên VS Code thật cho bản mới.
- Tab Chỉnh sửa stage kết quả để so sánh trước/sau rồi mới áp dụng; Copilot có 20 câu tiếng Việt offline cho parser sửa/xoá/di chuyển vật thể. Gemini live trên các câu này chưa được đo.
- Bộ chấm chất lượng yêu cầu khai báo đủ nhóm task/provider/model, bảo toàn hash ảnh và hai phiếu chấm độc lập. Chưa có dataset có quyền sử dụng và người chấm nên không có kết quả quality accepted cho E6.

### Cập nhật 09/12/2026

- Copilot sửa/xoá/di chuyển đối tượng: đã đo live bằng `scripts/eval-object-edit-live.cjs` (Gemini free tier), 20 câu × 5 lần. Parser 20/20 mọi lần; đối tượng có trong ảnh luôn được khoanh đúng (IoU 0.69–0.96); đối tượng vắng mặt bị khoanh nhầm 3/12 lượt sau khi siết prompt tìm vùng. Trạng thái: **Live smoke passed**, chưa phải quality accepted. Kết quả: `evals/copilot/OBJECT_EDIT_LIVE.md`.
- Sinh 1–4 ảnh, lịch sử prompt G5 và đề xuất di chuyển của Copilot nay có UI E2E trên VS Code thật. `npm run test:e2e:vsix` PASS với VSIX SHA-256 `8BDD0CBA867AAE37B6852D9928E9AD390F5153283F9DAF1B98B111F4D24305D6`.
- Lỗi "ComfyUI chưa sẵn sàng" được map thành `local_server_offline` kèm nút chẩn đoán; bỏ thông báo native trùng với toast trong webview.
- E6 vẫn chưa có dataset có quyền dùng và người chấm, nên không có mục nào ở trạng thái quality accepted.
