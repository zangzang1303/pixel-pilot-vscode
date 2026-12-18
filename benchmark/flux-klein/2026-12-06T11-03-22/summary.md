# FLUX.3 Klein live benchmark — 2026-12-06T11-03-22

Model: `bfl:flux@3-image-klein` · Tổng chi phí thật: **$0.0561** (ngân sách $0.1)

| Case | Chế độ | Kích thước vào | Kết quả | Giữ kích thước | Thời gian (s) | Chi phí (USD) |
|---|---|---|---|---|---|---|
| 01-doi-mau | edit | 1024x768 | OK | Có | 13.8 | 0.0036 |
| 02-doi-chat-lieu | edit | 1024x768 | OK | Có | 10.8 | 0.0036 |
| 03-nhieu-doi-tuong | edit+edit | 1024x768 | OK | Có | 10.5 | 0.0036 |
| 04-di-chuyen | move | 1024x768 | OK | Có | 10.4 | 0.0036 |
| 05-xoa | remove | 1024x768 | OK | Có | 10.1 | 0.0036 |
| 06-ket-hop-3-che-do | edit+move+remove | 1024x768 | OK | Có | 10.2 | 0.0036 |
| 07-trang-phuc-anh-doc | edit | 768x1024 | OK | Có | 11.9 | 0.0036 |
| 08-sat-mep-anh-4k | edit | 3840x2880 | OK | Có | 53.3 | 0.0261 |

Ảnh trước/sau: `<case>-before.png`, `<case>-after.png`. Chấm rubric chất lượng (1–5) thủ công trong BENCHMARK_RESULTS.md.

## Đánh giá bằng mắt (contact-sheet.jpg) và sửa prompt

| Case | Đạt yêu cầu? | Ghi chú |
|---|---|---|
| 01, 02, 03, 07, 08 (sửa) | Đạt | Đổi màu, chất liệu, nhiều đối tượng, trang phục và vật sát mép trên ảnh 4K đều đúng; vùng ngoài box gần như giữ nguyên |
| 04 (di chuyển) | Đạt | Cốc dời từ giữa sang mép phải bàn, đúng box đích |
| 05 (xoá) | **Không đạt (prompt v1)** | Đèn vẫn còn nguyên. Prompt mệnh lệnh "Remove `<lamp>`…" bị Klein bỏ qua |
| 06 (kết hợp) | Một phần (v1) | Ghế đổi màu và cốc dời đúng, tranh không bị xoá |

**Sửa:** `buildFluxRegionPrompt` chuyển sang câu mô tả kết quả cuối cùng, theo hướng dẫn trong docs Runware. Ví dụ: "`<lamp>` (…) is gone: where it was there is only the surrounding background". Chạy lại qua `RunwareAdapter.editRegions`:

| Case | Prompt v2 | Thời gian (s) | Chi phí (USD) | Ảnh |
|---|---|---|---|---|
| 05-xoa | Đạt: đèn bị xoá, tường/sàn liền mạch | 9.9 | 0.0036 | `05-xoa-after-v2.png` |
| 06-ket-hop-3-che-do | Đạt: ghế vàng + cốc dời + tranh bị xoá | 9.6 | 0.0036 | `06-ket-hop-3-che-do-after-v2.png` |

Thử nghiệm prompt thủ công (`removeA.png`): $0.0036. **Tổng chi phí phiên này: $0.0669** (key Runware nhóm).
> **Đính chính (17/12/2026):** xem lại ảnh đã lưu thì ở prompt v1 đèn (ca 05) và tranh (ca 06) **đều đã bị xoá**; lỗi nhìn thấy được của v1 chỉ là ghế ca 06 ngả xanh ô-liu thay vì vàng mù tạt. Nhận xét "không đạt (v1)" ở bảng trên không khớp với ảnh, báo cáo cuối kỳ không dùng nhận xét đó.

So sánh nhanh: `contact-sheet.jpg` (v1), `remove-v2-compare.jpg` (v2).

## Chọn vùng thông minh bằng Gemini (Copilot C2)

Luồng: gõ tên đối tượng → Gemini (`gemini-flash-lite-latest`, free tier) trả `box_2d` theo thang 0–1000, đúng định dạng `[top,left,bottom,right]` của Klein → vùng hiện trên Canvas để người dùng kiểm tra → FLUX.3 Klein.

| Truy vấn | Box Gemini | IoU với box thật | Thời gian |
|---|---|---|---|
| "the floor lamp" | [155,788,897,950] | 0.89 | 3.3 s |
| "the armchair" | [384,38,912,353] | 0.92 | 2.1 s |
| "the coffee cup" (vật nhỏ) | [560,474,638,567] | 0.70 | 2.6 s |
| "cái đèn cây" (tiếng Việt) | [155,788,897,949] → nhãn "brass floor lamp with white shade" | 0.89 | 2.7 s |
| "bức tranh" (tiếng Việt) | [79,389,332,682] → nhãn "framed landscape painting" | 0.95 | 2.2 s |

Chạy trọn luồng: "bức tranh" + chế độ Xoá → Gemini 2.8 s + Klein 9.2 s, **$0.0036**, tranh bị xoá sạch (`c2-compare.jpg`).
**Tổng chi phí Runware cả phiên: $0.0705.**
