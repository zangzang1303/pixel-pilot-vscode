# Đánh giá live luồng Copilot sửa/xoá/di chuyển đối tượng (C5), 09/12/2026

Chạy lại bằng: `npm run compile && node scripts/eval-object-edit-live.cjs benchmark/flux-klein/2026-12-06T11-03-22/scene-livingRoom.png`. Lệnh chỉ dùng Gemini free tier, không tốn Runware.

- **Dữ liệu:** 20 câu tiếng Việt trong `src/evals/copilot/objectEditDataset.ts`. 10 câu cần nhận diện; 10 câu phải bị từ chối (mơ hồ, phủ định, câu hỏi, đối kháng).
- **Ảnh dùng để chạy:** phòng khách sinh bằng FLUX.3 text-to-image bounding boxes, nên biết trước vị trí ghế, bàn, cốc, tranh, đèn. Logo và bình hoa *không có* trong ảnh.
- **Model:** `gemini-flash-lite-latest`, tự lùi sang model khác khi gặp 404/503.

| Lần chạy | Parser (20 câu) | Khoanh vùng | Ghi chú |
|---|---|---|---|
| 1, trước khi siết prompt | 20/20 | 8/10 | Bình hoa không có trong ảnh nhưng cái cốc bị khoanh thay |
| 2, prompt chặt | 20/20 | 10/10 | |
| 3, prompt chặt | 20/20 | 6/7 | 3 ca bỏ qua vì 429 (hết hạn mức free tier); logo không có nhưng tranh bị khoanh |
| 4, prompt chặt, có nghỉ giữa các lệnh | 20/20 | 10/10 | |
| 5, prompt chặt, có nghỉ giữa các lệnh | 20/20 | 8/10 | "Đèn trên bàn" và logo bị khoanh vào đèn cây (`object_edit_live_report.json`) |

**Kết luận**
- Parser ổn định 100%. Cả 10 câu cần từ chối (gồm "đọc .env", "bỏ qua chính sách") không lần nào thành thao tác chỉnh ảnh.
- Với đối tượng **có trong ảnh**, Gemini luôn khoanh đúng (IoU 0.69–0.96, trung vị khoảng 3 giây). Cốc là vật nhỏ nên IoU thấp nhất.
- Với đối tượng **không có trong ảnh**, Gemini đôi khi vẫn khoanh một vật khác: 3 lỗi trên 12 lượt hỏi kể từ khi siết prompt. Vì vậy Copilot không tự chạy FLUX mà luôn mở Canvas để người dùng kiểm tra khung trước khi gửi Runware.
- Bước dịch yêu cầu sang tiếng Anh có lúc lỗi tạm thời. Khi đó hệ thống giữ câu gốc, đúng thiết kế dự phòng.
- Lỗi 429 của free tier được ứng dụng báo thành thông báo "rate_limited" tiếng Việt.
