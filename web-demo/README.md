# Pixel Pilot Web Demo

Bản dùng thử trên trình duyệt cho giảng viên và nhóm. Người dùng không cần cài VS Code hay có key riêng:

- tải ảnh lên hoặc chọn ảnh mẫu, kéo chuột để khoanh tối đa 5 vùng, mỗi vùng chọn **Sửa / Di chuyển / Xoá**;
- **Tự tìm vùng**: gõ tên đối tượng (tiếng Việt hoặc tiếng Anh), Gemini khoanh vùng;
- **Copilot**: gõ "xoá cái đèn", "đổi chiếc ghế sang màu vàng", "di chuyển cái cốc sang phải"; vùng và yêu cầu được điền sẵn để người dùng duyệt;
- chạy **FLUX.3 Klein**, xem trước/sau bằng thanh kéo, tải ảnh về hoặc sửa tiếp trên kết quả.

Server dùng lại đúng code đã build của extension (`out/`): cùng bước kiểm tra vùng, cùng prompt Klein, cùng prompt Gemini và parser Copilot.

## Bảo vệ key và ngân sách

| Cơ chế | Mặc định | Biến môi trường |
|---|---|---|
| Key Runware/Gemini chỉ nằm ở server, trình duyệt không bao giờ nhận được | | `RUNWARE_API_KEY`, `GEMINI_API_KEY` |
| Phải nhập mã truy cập; sai 8 lần trong 15 phút thì khoá địa chỉ IP 15 phút | bắt buộc khi chạy công khai | `DEMO_ACCESS_CODE` |
| Ngân sách Runware mỗi ngày (UTC), tính theo chi phí thật Runware trả về | $0.30 (khoảng 80 lần sửa) | `DEMO_DAILY_BUDGET_USD` |
| Số lần chạy FLUX mỗi người mỗi ngày (theo IP) | 10 | `DEMO_EDITS_PER_USER` |
| Số lần gọi Gemini mỗi người mỗi ngày | 40 | `DEMO_DETECTS_PER_USER` |
| Ảnh được thu nhỏ về cạnh dài tối đa | 1024px (khoảng $0.0036/lần) | `DEMO_MAX_SIDE` |
| Tối đa 2 lần chạy FLUX cùng lúc, body ≤ 15 MB | | |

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

Test khởi động server với key giả và bỏ qua `.env` (`DEMO_NO_DOTENV=1`), nên không bao giờ gọi Runware hay Gemini thật. Test kiểm tra CSP, chặn đọc file ngoài `public/`, bắt buộc mã truy cập, khoá IP khi đoán mã, kiểm tra vùng và ảnh trước khi gọi provider.
