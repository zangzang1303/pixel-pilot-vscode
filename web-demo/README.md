# Pixel Pilot Web Demo

Bản dùng thử trên trình duyệt cho giảng viên và nhóm, có đủ 4 tab như extension. Người dùng không cần cài VS Code hay có key riêng.

| Tab | Chức năng trên web |
|---|---|
| **Sinh ảnh** | Prompt tiếng Việt hoặc tiếng Anh (Gemini dịch), preset phong cách, kích thước, 1–4 ảnh, giữ seed, lịch sử prompt; FLUX.1 schnell trên Runware |
| **Chỉnh sửa** | FLUX.3 Klein nhiều vùng (Sửa / Di chuyển / Xoá) và Inpaint theo vùng; tự tìm vùng bằng Gemini; xoá nền, upscale ×2/×4, thay nền, style, vectorize SVG, edges, depth, caption (Runware); enhance, extend (Sharp, miễn phí); xem trước/sau, lịch sử, tải về |
| **Dev Tools** | Nén WebP/AVIF/PNG/JPEG kèm bảng so sánh; bộ icon (favicon, PWA, iOS, Android) dạng zip kèm thẻ HTML; Image→Code (React/HTML/Vue + Tailwind) có xem trước trong iframe sandbox; OCR; xử lý hàng loạt tối đa 10 ảnh ra zip |
| **Copilot** | Gõ yêu cầu tiếng Việt ("xoá cái đèn", "xoá nền rồi phóng to"); server dùng chính parser và RulePlanner của extension để lập kế hoạch, người dùng duyệt rồi mới chạy |

Server dùng lại đúng code đã build của extension (`out/`): RunwareAdapter, ImageProcessor, RegionDetector, RulePlanner, các prompt Gemini (`visionTasks`), preset icon. Có hai việc chỉ làm được trong extension: chạy model cục bộ (engine Local/ONNX, ví dụ đổi màu recolor) và chèn kết quả vào mã nguồn trong workspace.

Chi phí đo thật trên Runware (ảnh 1024px): sinh ảnh $0.001; xoá nền $0.0006; upscale ×2 $0.0006; FLUX.3 Klein $0.0036; inpaint $0.0015; thay nền / style $0.001; depth $0.0013; caption $0.0074; vectorize $0.01. Gemini đang dùng gói miễn phí.

## Bảo vệ key và ngân sách

| Cơ chế | Mặc định | Biến môi trường |
|---|---|---|
| Key Runware/Gemini chỉ nằm ở server, trình duyệt không bao giờ nhận được | | `RUNWARE_API_KEY`, `GEMINI_API_KEY` |
| Phải nhập mã truy cập; sai 8 lần trong 15 phút thì khoá địa chỉ IP 15 phút | bắt buộc khi chạy công khai | `DEMO_ACCESS_CODE` |
| Ngân sách Runware mỗi ngày (UTC), tính theo chi phí thật Runware trả về; lượt lỗi được hoàn lại, công cụ Sharp không tính tiền | $0.30 | `DEMO_DAILY_BUDGET_USD` |
| Số lần chạy Runware mỗi người mỗi ngày (theo IP) | 15 | `DEMO_RUNS_PER_USER` |
| Số lần gọi Gemini mỗi người mỗi ngày | 40 | `DEMO_DETECTS_PER_USER` |
| Ảnh được thu nhỏ về cạnh dài tối đa | 1024px | `DEMO_MAX_SIDE` |
| Tối đa 2 lần chạy Runware cùng lúc, body ≤ 15 MB | | |

Server chỉ nhận ảnh dạng data URI PNG/JPEG/WebP, giải mã lại bằng Sharp rồi mới gửi đi, nên không thể lừa server đọc file trên máy. Server không lưu ảnh; chỉ lưu bộ đếm lượt dùng trong `web-demo/.data/usage.json`. CSP chỉ cho phép tài nguyên của chính trang và font Google.

Bộ đếm nằm trong bộ nhớ và trong file đó. Trên Render bản miễn phí, file mất khi server khởi động lại, nên nếu server khởi động lại nhiều lần trong ngày thì tổng chi có thể vượt ngân sách. Để chắc chắn, chỉ nạp vào tài khoản Runware số tiền nhóm chấp nhận mất.

## Chạy trên máy

```powershell
npm ci
npm run demo:web          # = npm run compile && node web-demo/server.cjs
```

Mở http://127.0.0.1:8787. Key được đọc từ biến môi trường hoặc file `.env` ở thư mục gốc (không bao giờ in ra). Chưa đặt `DEMO_ACCESS_CODE` thì server tạo mã tạm và in mã đó trong terminal. Khi chạy trên máy, server chỉ nghe ở `127.0.0.1`, máy khác không vào được.

## Deploy lên Render (miễn phí, có link chạy liên tục)

1. Đẩy code lên GitHub (repo `pixel-pilot-vscode`, nhánh có thư mục `web-demo/` và file `render.yaml`).
2. Đăng nhập https://render.com bằng GitHub, chọn **New → Blueprint**, chọn repo và nhánh. Render đọc `render.yaml` để tạo service `pixel-pilot-demo`.
3. Ở bước nhập biến môi trường, điền:
   - `RUNWARE_API_KEY`: key Runware của nhóm;
   - `GEMINI_API_KEY`: key Gemini;
   - `DEMO_ACCESS_CODE`: mã truy cập để gửi cho thầy và nhóm (đặt khó đoán, ví dụ 3 từ ngẫu nhiên).
4. Bấm **Apply**. Lần build đầu mất vài phút (`npm ci` + `npm run compile`). Xong sẽ có link dạng `https://pixel-pilot-demo.onrender.com`.
5. Gửi link kèm mã truy cập cho thầy và nhóm. Đổi mã: sửa `DEMO_ACCESS_CODE` trong Render rồi deploy lại.

Lưu ý bản miễn phí của Render: server ngủ sau khoảng 15 phút không ai dùng, lần mở đầu tiên sau đó mất khoảng 1 phút để khởi động. Muốn luôn sẵn sàng thì nâng lên gói trả phí, hoặc mở trang trước buổi demo vài phút.

## Kiểm thử

```powershell
npm run compile
node --test test/webDemo.test.cjs
```

Test khởi động server với key giả và bỏ qua `.env` (`DEMO_NO_DOTENV=1`), nên không bao giờ gọi Runware hay Gemini thật. Test kiểm tra CSP, chặn đọc file ngoài `public/`, bắt buộc mã truy cập, khoá IP khi đoán mã, kiểm tra vùng và ảnh trước khi gọi provider, các công cụ Sharp (nén, icon zip, enhance, batch), kế hoạch Copilot và câu từ chối.
