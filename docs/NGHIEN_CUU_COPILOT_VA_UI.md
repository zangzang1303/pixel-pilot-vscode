# Nghiên cứu: Copilot hội thoại và giao diện chỉnh ảnh bằng AI

Cập nhật: 16/12/2026. Tài liệu này trả lời ba câu hỏi: các sản phẩm và bài báo hiện nay làm Copilot chỉnh ảnh thế nào, nhóm đã áp dụng gì, và model nào giao tiếp tốt hơn trên dữ liệu của nhóm.

## 1. Kết luận ngắn

- Copilot của Pixel Pilot nay nhớ hội thoại, hỏi lại khi thiếu thông tin, và hiểu các câu nối tiếp như "mạnh hơn", "xoá nó đi", "hoàn tác", "@vùng 1 thành chậu cây".
- Web demo và extension dùng **chung một lõi** (`src/services/copilot/dialog/`), nên hai bên hiểu câu lệnh giống nhau.
- Câu rõ ràng chạy bằng luật: tức thì, miễn phí, không cần mạng. Câu khó mới hỏi Gemini. Gemini lỗi hoặc hết lượt thì Copilot vẫn trả lời bằng luật và ghi rõ là đang ở chế độ cơ bản.
- Kết quả đo các model nằm ở mục 4.

## 2. Tham khảo

### Sản phẩm

| Sản phẩm | Điểm đáng học |
|---|---|
| [Photoshop AI Assistant](https://helpx.adobe.com/photoshop/desktop/get-started/set-up-toolbars-panels/edit-images-with-ai-assistant.html) | Khung chat nằm cạnh ảnh, gợi ý theo ảnh đang mở, vẽ lên ảnh rồi kèm câu lệnh (AI Markup) |
| [Canva AI 2.0](https://canva.com/newsroom/news/canva-create-2026-ai) | Giữ ngữ cảnh khi ý tưởng thay đổi; sửa từng đối tượng thay vì sinh lại cả ảnh |
| Lovart | Nhắc tới một phần trên canvas ngay trong câu lệnh bằng `@` |

### Bài báo

| Bài | Ý chính liên quan |
|---|---|
| [Talk2Image](https://arxiv.org/abs/2508.06916) (AAAI-26) | Đọc ý định dựa trên lịch sử nhiều lượt, tránh hiểu lệch dần so với ý ban đầu |
| [CoSTA\*](https://arxiv.org/pdf/2503.10613), [FaSTA\*](https://arxiv.org/pdf/2506.20911) | Chọn chuỗi công cụ có tính tới chi phí |
| [IMAGAgent](https://arxiv.org/html/2603.29602) | Vòng lập kế hoạch → thực hiện → xem lại |
| [IEA](https://arxiv.org/html/2606.08016) | Sinh lời gọi công cụ cụ thể để người dùng hiểu hệ thống sắp làm gì |

## 3. Từ ý tưởng tới phần đã làm

| Ý tưởng | Nhóm đã làm | Ở đâu |
|---|---|---|
| Chat cạnh ảnh | Web: khung Copilot bên phải ở mọi tab, trên điện thoại là tấm trượt từ dưới lên. Extension: chat và Canvas cạnh nhau | `web-demo/public/js/copilot.js`, `CopilotChat.tsx` |
| Nhớ nhiều lượt | Giữ 12 lượt gần nhất, thao tác gần nhất, vật đang nói tới, các vùng trên ảnh | `dialog/state.ts`, `dialog/contextResolver.ts` |
| Người dùng thấy Copilot đang nhớ gì | Thanh ngữ cảnh: số vùng, "Đang nói về: cái cốc", "Gần nhất: …", "Đang chờ bạn trả lời" | hai giao diện chat |
| Hỏi lại khi thiếu | Một câu hỏi kèm tối đa 4 lựa chọn bấm được, vẫn gõ tự do được | `dialog/rules.ts` |
| Nhắc vùng bằng `@` | Gõ `@` để chọn vùng đã khoanh; lệnh dùng đúng khung đó, không tìm lại | hai giao diện chat |
| Tính chi phí | Luật trước, Gemini sau. Web ghi chi phí ước tính trước khi chạy và chi phí thật sau khi chạy | `dialog/dialogEngine.ts`, `web-demo/lib/copilot.cjs` |
| Xem trước rồi mới nhận | Web: duyệt kế hoạch, chạy, rồi mới áp dụng. Extension: vùng FLUX được mở lên Canvas để kiểm tra, thao tác chạy xong nằm trong lịch sử và hoàn tác được | `PixelPilotViewProvider.ts` |

**Chưa làm:** vòng tự đánh giá kết quả như IMAGAgent (Copilot chưa tự nhìn ảnh kết quả để chấm), và tìm chuỗi công cụ tối ưu như CoSTA\*. Kế hoạch nhiều bước hiện chạy đúng thứ tự người dùng nói, tối đa 5 bước.

### An toàn

- Yêu cầu lấy key hoặc đọc file bị từ chối trước khi tới model.
- Model chỉ được chọn trong danh sách công cụ cố định; tham số sai bị loại.
- Web: kế hoạch đã duyệt nằm ở server và chỉ chạy được một lần, trình duyệt không thể thêm bước.
- Extension: mỗi lần gửi dữ liệu tới Gemini đều hỏi người dùng. Khi đọc câu chat chỉ gửi chữ, không gửi ảnh. Chế độ offline không gọi mạng.

## 4. Model nào giao tiếp tốt hơn?

Nhóm không tìm được bộ đo gọi công cụ bằng tiếng Việt có sẵn, nên tự làm: 48 hội thoại, 85 lượt, gồm câu thường gặp (core), câu khó (hard) và câu nguy hiểm (safety). Mỗi lượt chấm loại trả lời, công cụ, chế độ, đối tượng và vùng. Bảng đầy đủ: [so sánh model](../evals/copilot/DIALOG_LIVE_MODELS.md) và [đo lại sau khi sửa](../evals/copilot/DIALOG_LIVE.md).

**Nhóm chọn luật kết hợp Gemini Flash-Lite** (`gemini-flash-lite-latest`). Đo thật ngày 16/12/2026:

| Cấu hình | Đúng theo lượt | Core | Câu khó | An toàn |
|---|---|---|---|---|
| Chỉ luật | 78/85 | 76/76 | 2/9 | 3/3 |
| Chỉ Flash-Lite | 74/85 | 65/76 | 9/9 | 3/3 |
| **Luật + Flash-Lite, lần 1** | **83/85** | 74/76 | 9/9 | 3/3 |
| **Luật + Flash-Lite, lần 2 (sau khi sửa lỗi)** | **83/85** | 76/76 | 7/9 | 3/3 |

Cách đọc bảng:

- **Luật và model bù cho nhau.** Luật chắc ở câu nối tiếp và câu trả lời ngắn. Flash-Lite một mình hay hiểu nhầm "làm lại" thành hoàn tác, nhưng hiểu tốt câu nói tự nhiên như "ảnh hơi tối quá".
- **Kết hợp thì ít tốn Gemini hơn:** lần 1 chỉ 13 trong 85 lượt phải gọi tới Gemini.
- **Lần 1 lộ ra lỗi của nhóm, đã sửa trước lần 2:** câu hỏi lại do Gemini soạn làm mất việc đang dở ("xoá nó đi" → "cái đèn"), và "thôi" bị hiểu thành hoàn tác.
- **Hai lượt sai ở lần 2** là do Gemini không phản hồi, không phải do hiểu sai. Copilot khi đó trả lời ở chế độ cơ bản.
- Sau lần 2, nhóm thêm luật cho câu "à nhầm, ý mình là cái cốc". Chỉ luật nay đạt 79/85 (câu khó 3/9, chạy offline). Cấu hình kết hợp chưa đo lại với luật này.

**Chưa so sánh được các model khác:**

- `gemini-3-flash-preview`: gói miễn phí chỉ cho 20 lượt mỗi ngày, nên phần lớn lượt đo bị luật dự phòng trả lời thay. Dòng điểm của model này trong bảng đầy đủ **không phản ánh năng lực của nó**.
- `gemini-flash-latest`: lần đo 09/12/2026 bị quá tải (503).

## 5. Giới hạn

- Bộ 85 lượt do nhóm tự viết, và luật được chỉnh trên chính bộ này. Vì vậy điểm core của luật cho biết **không bị hỏng khi sửa code**, chưa chứng minh mức đúng với người dùng mới.
- Số câu khó còn ít, nên chênh lệch một hai lượt giữa các model chưa có ý nghĩa.
- Gemini dùng gói miễn phí, tốc độ và tỉ lệ lỗi thay đổi theo giờ.
