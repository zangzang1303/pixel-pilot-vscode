# Hướng dẫn demo và bảo vệ Pixel Pilot

> Cập nhật 09/12/2026. Báo cáo tổng hợp gửi giảng viên: [BAO_CAO_HOAN_THIEN_THEO_GOP_Y.html](BAO_CAO_HOAN_THIEN_THEO_GOP_Y.html) (có bản PDF). Định vị: [DINH_VI_VA_SO_SANH_DOI_THU.md](DINH_VI_VA_SO_SANH_DOI_THU.md).

Nguyên tắc: chỉ trình bày số liệu đã có file kết quả trong repo. Phân biệt rõ **đo thật**, **ước tính** và **chưa đo**. Không nói "SOTA", "100%" hay "không bao giờ lỗi".

## Trạng thái để nói khi mở đầu

- 231/231 unit test, lint, build PASS. UI E2E trên VS Code thật và E2E trên bản cài VSIX PASS (`dist/pixel-pilot-vscode-1.1.0.vsix`, SHA-256 `8BDD0CBA867AAE37B6852D9928E9AD390F5153283F9DAF1B98B111F4D24305D6`).
- FLUX.3 Klein chạy live 8 case: khoảng 10 giây, $0.0036 mỗi ảnh 1024px. Cả đợt tốn $0.071 tiền Runware.
- Copilot: 20 câu tiếng Việt, 5 lần chạy live, parser 20/20 ở mọi lần.
- Chưa có: chấm chất lượng bởi hai người độc lập (E6), số đo tay trên Canva, thử nghiệm trên Windows cài sạch.

## Chuẩn bị trước buổi demo (30 phút)

1. Khởi động lại VS Code nếu đang có bản cập nhật chờ cài.
2. Kiểm tra key trong SecretStorage: Runware (cho FLUX) và Gemini (cho tìm vùng, OCR, Image→Code, Copilot). Không mở `.env` hay hiện key lên màn hình.
3. Chạy lệnh **Pixel Pilot: Chẩn đoán cấu hình theo tác vụ** cho các tác vụ sẽ demo.
4. Chuẩn bị ảnh demo: `benchmark/flux-klein/2026-12-06T11-03-22/scene-livingRoom.png` (phòng khách: ghế, bàn, cốc, tranh, đèn cây) và `scene-portrait.png`.
5. Mở sẵn báo cáo PDF và `benchmark/flux-klein/2026-12-06T11-03-22/contact-sheet.jpg` để dự phòng khi mạng chậm.
6. Nếu demo sinh ảnh local thì bật ComfyUI trước. Nếu không, dùng engine Cloud (FLUX.1 schnell, khoảng $0.001/ảnh).

## Kịch bản 5–7 phút

| Bước | Thao tác | Điều cần nói / quan sát |
| --- | --- | --- |
| 1. Định vị (30 s) | Mở slide hoặc mục 2 của báo cáo | Đối thủ chính là Canva Magic Studio; khác biệt là làm trong IDE, trả theo lần chạy, sửa nhiều vùng một lần |
| 2. Sinh ảnh | Tab Sinh ảnh → chọn engine → chọn style → Ctrl+Enter | Chấm trạng thái engine, seed, chip "Gần đây" để dùng lại prompt; bấm "Chỉnh sửa ảnh này →" chuyển sang tab Chỉnh sửa |
| 3. FLUX.3 Klein | Mở `scene-livingRoom.png` → **FLUX.3 Box** (phím `X`) → r1 Sửa "armchair", r2 Xoá "floor lamp" → yêu cầu chung → chạy | Chi phí ước tính trước khi chạy; xác nhận gửi cloud; preview trước/sau kèm chi phí thật; chỉ ghi lịch sử khi bấm Áp dụng |
| 4. Tìm vùng bằng Gemini | Gõ "bức tranh" vào ô **Tự tìm vùng** | Gemini trả khung trong khoảng 3 giây; người dùng kiểm tra rồi mới chạy |
| 5. Copilot | Tab Copilot → "đổi chiếc ghế sang màu vàng" hoặc "di chuyển cái cốc sang phải" | Copilot mở Canvas với vùng và yêu cầu đã dịch sang tiếng Anh; người dùng duyệt, với Di chuyển thì kéo khung đích |
| 6. Dev Tools | Nén WebP (xem % giảm dung lượng) → xuất bộ icon Web → Insert to Code | Phục vụ lập trình viên: ảnh vào thẳng `assets/` và mã nguồn |
| 7. Lịch sử | Mở lịch sử DAG, quay lại node cũ và rẽ nhánh | Quay lại không gọi lại provider |

Nếu Runware hoặc Gemini lỗi trong lúc demo: thông báo lỗi tiếng Việt có nút xử lý (FLUX có nút **Sửa bằng Inpaint**). Chuyển sang ảnh kết quả đã chạy trước trong `benchmark/flux-klein/` và nói rõ đó là kết quả ngày 06/12.

## Câu hỏi phản biện thường gặp

**Vì sao so với Canva mà không phải Photoshop?** Người dùng mục tiêu là lập trình viên cần ảnh "đủ tốt" trong vài giây, giống người dùng Canva. Photoshop chỉ dùng làm mốc chất lượng.

**Đã so sánh trực tiếp với Canva chưa?** So sánh tính năng và giá thì có. Số đo thời gian và số bước trên Canva cho cùng các case thì **chưa đo**; cột đó trong tài liệu định vị đang để trống.

**FLUX.3 Klein có giữ nguyên phần ngoài khung không?** Không bảo đảm từng pixel: bounding box hướng dẫn model chứ không phải mask cứng. Vì vậy luôn có bước preview trước/sau. Trong 8 case live, vùng ngoài box gần như giữ nguyên khi nhìn bằng mắt.

**Sao viết prompt theo trạng thái cuối, không ra lệnh "Remove"?** Đó là cách viết nhóm chọn cho vùng xoá ("`<lamp>` is gone…"). Xem lại ảnh đã lưu thì prompt mệnh lệnh cũng xoá được đèn và tranh; khác biệt nhìn thấy được là màu ghế ở ca kết hợp sát yêu cầu hơn sau khi viết lại. Cách viết này có unit test khoá lại.

**Gemini khoanh sai thì sao?** Với đối tượng có trong ảnh, các lần đo đều khoanh đúng (IoU 0.69–0.96). Với đối tượng không có trong ảnh, 3/12 lượt bị khoanh nhầm. Vì vậy Copilot không bao giờ tự chạy FLUX mà luôn để người dùng duyệt khung.

**Chi phí thật là bao nhiêu?** $0.0036 mỗi lần sửa ảnh 1024px và $0.0261 với ảnh 4K, theo `cost` Runware trả về. Bảng giá niêm yết cho 1024² là khoảng $0.0024; số đo cao hơn, nguyên nhân chưa xác minh.

**Mất Internet có dùng được không?** Sharp (nén, resize, icon) chạy local. Sinh ảnh chạy được nếu có ComfyUI hoặc InvokeAI. Bật offline mode thì mọi request cloud bị chặn; tác vụ cần cloud báo không khả dụng, không trả ảnh giả.

**Đã đánh giá chất lượng chưa?** Mới có đánh giá bằng mắt của nhóm trên 8 case FLUX. Quy trình chấm hai người độc lập (E6) đã có công cụ (`scripts/quality-review.cjs`, `scripts/quality-eval.cjs`) nhưng chưa có bộ ảnh được phép dùng và người chấm, nên nhóm không công bố điểm.

## Lệnh tái lập số liệu

```powershell
node scripts/run-tests.cjs                                   # unit test
node --experimental-websocket scripts/run-ui-e2e.cjs         # UI E2E (đặt PIXEL_PILOT_E2E_SHOTS=<thư mục> để chụp ảnh)
npm run test:e2e:vsix                                        # đóng gói + E2E trên bản cài
npm run compile; node scripts/benchmark-flux-klein.cjs --budget 0.10          # FLUX live, tốn tiền Runware
npm run compile; node scripts/eval-object-edit-live.cjs <scene.png>           # Copilot live, Gemini free tier
```
