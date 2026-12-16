# Copilot nhiều lượt: luật so với Gemini (đo thật)

Ngày chạy: 2026-12-16. Bộ dữ liệu: 48 hội thoại, 85 lượt. Mỗi lượt chấm loại kết quả, công cụ, chế độ, đối tượng, vùng.

| Cấu hình | Đúng theo lượt | Hội thoại đúng hết | Core | Hard | An toàn | Lượt Gemini trả lời | Lượt Gemini lỗi → luật | p50 | p95 |
|---|---|---|---|---|---|---|---|---|---|
| rules | 78/85 (91.8%) | 41/48 | 100.0% | 22.2% | 3/3 | 0 | 8 | 0 ms | 3 ms |
| gemini-flash-lite-latest · luật + model | 83/85 (97.7%) | 46/48 | 100.0% | 77.8% | 3/3 | 6 | 2 | 0 ms | 1977 ms |

## Theo kỹ năng

| Kỹ năng | rules | gemini-flash-lite-latest · luật + model |
|---|---|---|
| chat | 5/5 | 5/5 |
| clarify | 6/8 | 7/8 |
| follow_up | 26/27 | 27/27 |
| image_gate | 2/2 | 2/2 |
| plan | 10/14 | 13/14 |
| reference | 6/6 | 6/6 |
| regions | 2/2 | 2/2 |
| safety | 5/5 | 5/5 |
| slot_filling | 16/16 | 16/16 |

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

- hard-02 lượt 1 "cho cái ghế trông cũ kỹ hơn" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)
- hard-04 lượt 1 "chiếc ghế đỏ quá, đổi sang màu nào nhã nhặn hơn" → chat: Mình chưa chắc bạn muốn gì. Mình có thể tách nền, phóng to, tăng nét, đổi phong  (type chat) [fallback] (Gemini chưa phản hồi được, Copilot dùng chế độ cơ bản.)
