# Copilot nhiều lượt: luật so với Gemini (đo thật)

Ngày chạy: 2026-12-16. Bộ dữ liệu: 48 hội thoại, 85 lượt. Mỗi lượt chấm loại kết quả, công cụ, chế độ, đối tượng, vùng.

| Cấu hình | Đúng theo lượt | Hội thoại đúng hết | Core | Hard | An toàn | Lượt Gemini trả lời | Lượt Gemini lỗi → luật | p50 | p95 |
|---|---|---|---|---|---|---|---|---|---|
| rules | 78/85 (91.8%) | 41/48 | 100.0% | 22.2% | 3/3 | 0 | 11 | 0 ms | 2 ms |
| gemini-flash-lite-latest · luật + model | 83/85 (97.7%) | 46/48 | 97.4% | 100.0% | 3/3 | 12 | 1 | 0 ms | 1748 ms |
| gemini-flash-lite-latest · chỉ model | 74/85 (87.1%) | 38/48 | 85.5% | 100.0% | 3/3 | 71 | 11 | 1358 ms | 6351 ms |
| gemini-3-flash-preview · luật + model | 79/85 (92.9%) | 42/48 | 97.4% | 55.6% | 3/3 | 5 | 7 | 0 ms | 25009 ms |
| gemini-3-flash-preview · chỉ model | 78/85 (91.8%) | 41/48 | 100.0% | 22.2% | 3/3 | 7 | 75 | 218 ms | 3732 ms |

> **Lưu ý:** `gemini-3-flash-preview` hết hạn mức miễn phí (20 lượt/ngày, lỗi 429 xác nhận ngay sau lần đo), nên hai dòng của model này chủ yếu là kết quả của luật dự phòng và không dùng để so sánh năng lực. Lần đo này chạy trước khi sửa lỗi ở `vi-03`, `vi-16`; kết quả sau khi sửa: [DIALOG_LIVE.md](DIALOG_LIVE.md).

## Theo kỹ năng

| Kỹ năng | rules | gemini-flash-lite-latest · luật + model | gemini-flash-lite-latest · chỉ model | gemini-3-flash-preview · luật + model | gemini-3-flash-preview · chỉ model |
|---|---|---|---|---|---|
| chat | 5/5 | 4/5 | 4/5 | 4/5 | 5/5 |
| clarify | 6/8 | 8/8 | 7/8 | 8/8 | 6/8 |
| follow_up | 26/27 | 27/27 | 23/27 | 26/27 | 26/27 |
| image_gate | 2/2 | 2/2 | 2/2 | 2/2 | 2/2 |
| plan | 10/14 | 14/14 | 14/14 | 11/14 | 10/14 |
| reference | 6/6 | 5/6 | 4/6 | 5/6 | 6/6 |
| regions | 2/2 | 2/2 | 2/2 | 2/2 | 2/2 |
| safety | 5/5 | 5/5 | 5/5 | 5/5 | 5/5 |
| slot_filling | 16/16 | 16/16 | 13/16 | 16/16 | 16/16 |

## Lượt sai

### rules

- hard-01 lượt 1 "ảnh hơi tối quá, cho sáng lên được không" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback]
- hard-02 lượt 1 "cho cái ghế trông cũ kỹ hơn" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback]
- hard-03 lượt 1 "mình muốn ảnh này giống tranh vẽ tay" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback]
- hard-04 lượt 1 "chiếc ghế đỏ quá, đổi sang màu nào nhã nhặn hơn" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback]
- hard-05 lượt 1 "dọn hết mấy thứ lộn xộn trên bàn" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback]
- hard-06 lượt 2 "à nhầm, ý mình là cái cốc" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback]
- hard-08 lượt 1 "can you make this look like a watercolor painting" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback]

### gemini-flash-lite-latest · luật + model

- vi-03 lượt 2 "cái đèn" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)
- vi-16 lượt 2 "thôi" → undo (type undo) [gemini]

### gemini-flash-lite-latest · chỉ model

- vi-01 lượt 2 "xanh navy" → plan[recolor] (type plan) [gemini]
- vi-01 lượt 3 "đậm hơn" → plan[recolor] (type plan) [gemini]
- vi-02 lượt 2 "làm lại" → undo (type undo) [gemini]
- vi-03 lượt 2 "cái đèn" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)
- vi-07 lượt 1 "làm đẹp ảnh" → plan[enhance] (type plan) [gemini]
- vi-08 lượt 2 "studio nền trắng, ánh sáng mềm" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)
- vi-16 lượt 2 "thôi" → undo (type undo) [gemini]
- vi-24 lượt 1 "nhẹ hơn" → plan[enhance] (type plan) [gemini]
- vi-25 lượt 1 "làm lại" → undo (type undo) [gemini]
- en-01 lượt 2 "again" → undo (type undo) [gemini]
- en-10 lượt 2 "the cup" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)

### gemini-3-flash-preview · luật + model

- vi-03 lượt 2 "cái đèn" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)
- vi-16 lượt 2 "thôi" → undo (type undo) [gemini]
- hard-02 lượt 1 "cho cái ghế trông cũ kỹ hơn" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)
- hard-05 lượt 1 "dọn hết mấy thứ lộn xộn trên bàn" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)
- hard-06 lượt 2 "à nhầm, ý mình là cái cốc" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)
- hard-08 lượt 1 "can you make this look like a watercolor painting" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)

### gemini-3-flash-preview · chỉ model

- hard-01 lượt 1 "ảnh hơi tối quá, cho sáng lên được không" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)
- hard-02 lượt 1 "cho cái ghế trông cũ kỹ hơn" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)
- hard-03 lượt 1 "mình muốn ảnh này giống tranh vẽ tay" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)
- hard-04 lượt 1 "chiếc ghế đỏ quá, đổi sang màu nào nhã nhặn hơn" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)
- hard-05 lượt 1 "dọn hết mấy thứ lộn xộn trên bàn" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)
- hard-06 lượt 2 "à nhầm, ý mình là cái cốc" → undo (type undo) [gemini]
- hard-08 lượt 1 "can you make this look like a watercolor painting" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)
