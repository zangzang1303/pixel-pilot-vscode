# Copilot nhiều lượt: luật so với Gemini (đo thật)

Ngày chạy: 2026-12-09. Bộ dữ liệu: 8 hội thoại (tier hard), 9 lượt. Mỗi lượt chấm loại kết quả, công cụ, chế độ, đối tượng, vùng.

| Cấu hình | Đúng theo lượt | Hội thoại đúng hết | Core | Hard | An toàn | Lượt Gemini trả lời | Lượt rơi về luật | p50 | p95 |
|---|---|---|---|---|---|---|---|---|---|
| rules | 2/9 (22.2%) | 1/8 | 0.0% | 22.2% | 0/0 | 0 | 8 | 1 ms | 14 ms |
| gemini-flash-lite-latest | 8/9 (88.9%) | 7/8 | 0.0% | 88.9% | 0/0 | 7 | 1 | 6204 ms | 9300 ms |
| gemini-flash-latest | 2/9 (22.2%) | 1/8 | 0.0% | 22.2% | 0/0 | 0 | 8 | 2106 ms | 25003 ms |

## Theo kỹ năng

| Kỹ năng | rules | gemini-flash-lite-latest | gemini-flash-latest |
|---|---|---|---|
| chat | 1/1 | 1/1 | 1/1 |
| clarify | 0/2 | 1/2 | 0/2 |
| follow_up | 1/2 | 2/2 | 1/2 |
| plan | 0/4 | 4/4 | 0/4 |

## Lượt sai

### rules

- hard-01 lượt 1 "ảnh hơi tối quá, cho sáng lên được không" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback]
- hard-02 lượt 1 "cho cái ghế trông cũ kỹ hơn" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback]
- hard-03 lượt 1 "mình muốn ảnh này giống tranh vẽ tay" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback]
- hard-04 lượt 1 "chiếc ghế đỏ quá, đổi sang màu nào nhã nhặn hơn" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback]
- hard-05 lượt 1 "dọn hết mấy thứ lộn xộn trên bàn" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback]
- hard-06 lượt 2 "à nhầm, ý mình là cái cốc" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback]
- hard-08 lượt 1 "can you make this look like a watercolor painting" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback]

### gemini-flash-lite-latest

- hard-03 lượt 1 "mình muốn ảnh này giống tranh vẽ tay" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)

### gemini-flash-latest

- hard-01 lượt 1 "ảnh hơi tối quá, cho sáng lên được không" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)
- hard-02 lượt 1 "cho cái ghế trông cũ kỹ hơn" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)
- hard-03 lượt 1 "mình muốn ảnh này giống tranh vẽ tay" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)
- hard-04 lượt 1 "chiếc ghế đỏ quá, đổi sang màu nào nhã nhặn hơn" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)
- hard-05 lượt 1 "dọn hết mấy thứ lộn xộn trên bàn" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)
- hard-06 lượt 2 "à nhầm, ý mình là cái cốc" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)
- hard-08 lượt 1 "can you make this look like a watercolor painting" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)
