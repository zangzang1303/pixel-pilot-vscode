# Pixel Pilot for VS Code

Pixel Pilot là extension chỉnh sửa ảnh trong VS Code với Sidebar Assistant và Canvas Studio. Extension kết hợp xử lý ảnh cục bộ bằng Sharp với các provider tùy chọn như ComfyUI, InvokeAI và Runware. Tác vụ dùng model chỉ khả dụng khi provider, model và các quyền cần thiết đã được cấu hình.

**Trạng thái (16/12/2026):** bốn tab Sinh ảnh, Chỉnh sửa, Dev Tools và Copilot đã hoàn thiện theo [kế hoạch](docs/KE_HOACH_HOAN_THIEN_4_MUC.md). 267/267 unit test, UI E2E trên VS Code thật và E2E trên bản cài VSIX đều PASS. FLUX.3 Klein đã chạy live 8 case. Chưa có đánh giá chất lượng bằng hai người chấm độc lập (E6) và chưa xác nhận trên OS cài sạch. Tổng hợp cho giảng viên: [báo cáo hoàn thiện theo góp ý](docs/BAO_CAO_HOAN_THIEN_THEO_GOP_Y.html); định vị sản phẩm: [so sánh đối thủ](docs/DINH_VI_VA_SO_SANH_DOI_THU.md).

## Chức năng

| Nhóm | Khả năng và giới hạn |
| --- | --- |
| Canvas và phiên làm việc | Mở ảnh, xem trước/so sánh, lịch sử DAG, quay lại node và tạo nhánh. Kết quả chỉ được coi là đã áp dụng sau khi lưu vào session thành công. |
| Xử lý ảnh cục bộ | Sharp hỗ trợ các thao tác pixel cơ bản như resize, filter, mask và phân tích metadata. Kết quả này không được gọi là suy luận neural. |
| AI ảnh cục bộ | Generate qua InvokeAI hoặc ComfyUI khi server và model sẵn sàng. Các công cụ khác phụ thuộc capability thực tế của ComfyUI. Không có model thì công cụ báo không khả dụng. |
| Recolor chọn lọc | Cần Python, model ONNX và ComfyUI foreground model. VSIX không chứa model ONNX; xem [hướng dẫn cài đặt](docs/SETUP_GUIDE.md). Chưa có kiểm chứng chất lượng bảo vệ da trên tập ảnh đại diện. |
| Cloud | Runware và LLM cloud cần key trong VS Code SecretStorage, Workspace Trust và xác nhận trước thao tác liên quan. Offline mode chặn request cloud. Chi phí và tốc độ phụ thuộc provider; không có mức cố định được bảo đảm. |
| FLUX.3 Klein Box Edit | Trong Canvas Studio, mở ảnh rồi bấm **FLUX.3 Box** (phím `X`). Thêm tối đa 5 vùng; mỗi vùng chọn chế độ **Sửa** (đổi màu, chất liệu, kiểu dáng tại chỗ), **Di chuyển** (kéo khung gốc rồi khung đích) hoặc **Xoá** (xoá đối tượng, lấp nền). Nhập mô tả từng đối tượng và một yêu cầu chung; thanh công cụ hiện chi phí ước tính. Sau khi xác nhận cloud, extension gửi ảnh cùng các box chuẩn hóa 0–1000 tới Runware, trả preview trước/sau kèm chi phí thật, và chỉ lưu vào lịch sử khi bấm áp dụng. Box hướng dẫn model theo vùng, không bảo đảm giữ nguyên từng pixel ngoài khung. Đã chạy thật 8 case ngày 06/12/2026: khoảng 10 giây và $0.0036 cho mỗi ảnh 1024px (xem `benchmark/flux-klein/`). Cần Runware API key ở tài khoản được phép gọi model BFL. Nếu tài khoản bị chặn, thông báo lỗi có nút **Sửa bằng Inpaint** để chạy lại bằng inpaint theo vùng. |
| Chọn vùng bằng Gemini và Copilot | Gõ tên đối tượng (tiếng Việt hoặc tiếng Anh) để Gemini khoanh vùng cho FLUX; trong chat, câu như "xoá cái đèn" hoặc "di chuyển chiếc ghế sang phải" mở Canvas với vùng và yêu cầu điền sẵn để người dùng duyệt. Đo live: IoU 0.70–0.95, khoảng 3 giây; đối tượng không có trong ảnh đôi khi bị khoanh nhầm nên luôn cần duyệt ([kết quả](evals/copilot/OBJECT_EDIT_LIVE.md)). Cần Gemini key. |
| Copilot hội thoại | Nhớ các lượt trước, hỏi lại kèm lựa chọn khi thiếu thông tin, hiểu "mạnh hơn", "làm lại", "xoá nó đi", "hoàn tác" và `@vùng 1`. Câu rõ ràng chạy bằng luật, không cần key; câu khó dùng Gemini sau khi người dùng cho phép. Xem [nghiên cứu và kết quả đo](docs/NGHIEN_CUU_COPILOT_VA_UI.md). |
| Dev Tools | Nén WebP/AVIF/PNG/JPEG có so sánh dung lượng, bộ icon Web/PWA/Android/iOS, OCR mở trong editor (Gemini), Image→Code (Gemini) và batch thư mục kèm manifest. |

Một số công cụ có thể hiện trong UI nhưng báo *unavailable* theo môi trường. Fixture/mock chỉ dành cho phát triển hoặc kiểm thử và không phải bằng chứng provider thật.

Tab Sinh ảnh có thể tạo 1–4 ảnh lần lượt với seed riêng và chọn một kết quả để chuyển sang Chỉnh sửa. Tab còn lưu 10 prompt gần nhất kèm style. Cả hai luồng đã qua UI E2E. Bộ đánh giá chất lượng ảnh cần ảnh có quyền sử dụng và hai người chấm độc lập; xem [quy trình E6](evals/release/README.md).

## Dùng thử trên web

[web-demo/](web-demo/README.md) là bản dùng thử trên trình duyệt cho giảng viên và nhóm, có Sinh ảnh, Chỉnh sửa (gồm FLUX.3 Klein nhiều vùng), Dev Tools và khung chat Copilot tiếng Việt ở mọi tab, không cần cài VS Code. Key nằm ở server; người dùng nhập mã truy cập; có giới hạn lượt và ngân sách mỗi ngày. Chạy trên máy: `npm run demo:web`. Deploy lên Render theo `render.yaml` và [hướng dẫn](web-demo/README.md).

## Chạy từ mã nguồn

Yêu cầu: Node.js ≥ 22.12 (Vite 8 của webview cần bản này), npm và VS Code tương thích với [manifest](package.json). Ma trận OS/runtime cho bản phát hành còn cần smoke test.

```powershell
npm.cmd ci
npm.cmd --prefix webview-ui ci
npm.cmd run check
```

Mở repo trong VS Code và nhấn **F5** để chạy Extension Development Host. Chọn **Pixel Pilot** ở Activity Bar hoặc chạy lệnh **Pixel Pilot: Open AI Studio (Canvas)**. Có thể chạy `npm.cmd run test:e2e` để kiểm tra activation và command trong Extension Development Host. Kiểm thử này chưa bao phủ toàn bộ luồng UI.

## Provider và bảo mật

- Cấu hình Runware qua lệnh **Pixel Pilot: Configure AI API Key**. Key được lưu trong SecretStorage; file `.env` không được tự quét để nạp credential.
- Bật InvokeAI hoặc ComfyUI cục bộ và cài model/tool tương ứng trước khi chạy tác vụ AI. Khả năng sẵn dùng được kiểm tra theo từng tool.
- Khi cần làm việc hoàn toàn cục bộ, bật `pixelPilot.offlineMode`. Tool không có provider cục bộ sẽ báo không khả dụng.
- Cần tin cậy workspace và chấp thuận rõ ràng trước các tác vụ cloud hoặc ghi file theo chính sách của extension.

Chi tiết cài đặt và khắc phục lỗi: [SETUP_GUIDE.md](docs/SETUP_GUIDE.md).

## Kiểm thử và đóng gói

```powershell
npm.cmd run lint
npm.cmd run check
npm.cmd run package:vsix
npm.cmd run package:vsix:install-smoke
```

VSIX install smoke dùng profile cô lập để kiểm tra extension ID, Sharp và hành vi recolor khi thiếu model. `npm.cmd run test:e2e:vsix` chạy thêm Extension Host E2E và UI E2E trên bản đã cài. Runner E2E bỏ qua bản VS Code đang chờ cập nhật (tránh mở cửa sổ vào phiên đang dùng) và tải bản test riêng vào `.vscode-test/`. Đây chưa phải thử nghiệm trên Windows cài sạch; xem [release checklist](docs/COPILOT_RELEASE_EVIDENCE.md).

## Tài liệu

- [Báo cáo hoàn thiện theo góp ý giảng viên](docs/BAO_CAO_HOAN_THIEN_THEO_GOP_Y.html) (có bản PDF)
- [Định vị và so sánh đối thủ](docs/DINH_VI_VA_SO_SANH_DOI_THU.md)
- [Kế hoạch hoàn thiện 4 mục](docs/KE_HOACH_HOAN_THIEN_4_MUC.md)
- [Hướng dẫn demo và bảo vệ](docs/DEFENSE_GUIDE.md)
- [Kế hoạch tổng thể đến bản final](docs/KE_HOACH_TONG_THE_DEN_FINAL.md)
- [Kế hoạch beta chi tiết — tuần 1–8](docs/KE_HOACH_TRIEN_KHAI_CHI_TIET.md)
- [Kế hoạch phát triển](docs/COPILOT_DEVELOPMENT_PLAN.md)
- [Ma trận capability beta](docs/BETA_CAPABILITY_MATRIX.md)
- [Tiến độ triển khai](docs/COPILOT_IMPLEMENTATION_PROGRESS.md)
- [Bằng chứng release cần thu thập](docs/COPILOT_RELEASE_EVIDENCE.md)
- [Đề cương nghiên cứu](docs/ACADEMIC_RESEARCH_PROPOSAL.md)

Giấy phép: MIT.
