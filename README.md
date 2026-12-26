# FrameFlow Studio — local render, Cloudflare Pages Free

Công cụ cá nhân: tải nhiều ảnh, CSV đọc tối đa 3 cột đầu, xác nhận timeline, preview, chọn Transition/Motion, render video MP4 H.264 không audio để import vào CapCut. Không gửi ảnh gốc lên máy chủ, không cần API key video hay Cloudflare Workers Paid. Trình duyệt tự xử lý bằng WebCodecs, OffscreenCanvas và Web Worker. Kho R2 là tùy chọn và mặc định tắt.

## Chạy thử

`npm test` kiểm tra CSV, timing và hiệu ứng. `npm run dev` rồi mở http://localhost:8787. Khuyến nghị Google Chrome / Microsoft Edge desktop mới, bật tăng tốc phần cứng nếu có. H.264 WebCodecs tùy thuộc hỗ trợ thiết bị; Safari/Firefox và các bản Chromium không có H.264 có thể không render được. Không đóng tab trong khi render. Video tối đa khoảng 71 phút, 3.9 GB; R2 tùy chọn tối đa 1.5 GB/video. File tạm OPFS được dọn khi thay video hoặc khi mở lại editor sau 48h; lưu vào máy trực tiếp nếu dung lượng trình duyệt thấp.

## CSV

```csv
STT,Thời lượng,Timeline
1,4.32s,00:00.00 - 00:04.32
2,5s,00:04.32 - 00:09.32
3,10s,00:09.32 - 00:19.32
```

Bắt buộc ít nhất 2 cột. Đọc cột 1 (STT), cột 2 (Thời lượng), cột 3 (Timeline, nếu có); bỏ qua cột 4 trở đi (ví dụ Prompt). Cột 3 hiển thị riêng trong bảng đối chiếu, để so sánh với timeline render được tính từ thời lượng ở cột 2. Không tự điều chỉnh thời lượng theo cột 3. File phải là CSV văn bản được export thật, không phải file Numbers đổi đuôi. Header dòng đầu, dữ liệu từ dòng 2, STT liên tục 1...N. Time là giây (số thập phân), cũng hỗ trợ `MM:SS.sss` và `HH:MM:SS.sss`. Hỗ trợ dấu phân cách phẩy, chấm phẩy hoặc tab. Ảnh luôn tự sắp xếp A–Z theo số tự nhiên (`001_image`, `002_image`, `010_image`), bất kể thứ tự chọn/kéo thả trong Finder. Bảng đối chiếu hiển thị mọi ảnh ngay khi chọn, kể cả chưa có CSV, rồi ghép cột 1/2 theo thứ tự A–Z. Nếu toàn bộ ảnh có số đầu tên mà số đó không khớp STT CSV, Generate được chặn cho tới khi chỉnh ảnh hoặc xác nhận chủ ý ghép theo A–Z. Ảnh trùng tên, ảnh thiếu/thừa được báo rõ. CSV phải có cùng số dòng dữ liệu với số ảnh. Transition nằm trong timeline, tập trung quanh điểm nối; tự giới hạn theo độ dài ảnh lân cận để tránh chồng lấn. Motion chạy tuyến tính ngay từ khung hình đầu tiên ảnh bắt đầu xuất hiện, bao gồm nửa transition vào và ra (không có khoảng đứng yên do ease-in); timeline CSV và tổng thời lượng video không đổi. Transition vẫn dùng easing riêng để chuyển cảnh mượt. Transition gồm Crossfade, Blur dissolve, Paper tear (xé giấy), Fragment dissolve (vỡ mảnh), Grain dissolve (tan hạt), Ink dissolve (loang mực). Không có slide/wipe. Chọn nhiều hiệu ứng để luân phiên theo thứ tự danh sách; Shuffle xáo mỗi vòng danh sách độc lập và tránh lặp ngay giữa các vòng. Nút reshuffle đổi seed để preview khớp render. Tổng MP4 có timescale microsecond và frame cuối được cắt ngắn nếu cần; mỗi điểm đổi ảnh được hiển thị ở khung gần nhất theo FPS. Không thêm âm thanh hoặc phụ đề.

## Deploy Cloudflare Pages miễn phí

1. Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect Git. Chọn `kevin4relocate/video_editor`, nhánh `main`.
2. Framework preset None, build command để trống, build output directory `public`; root `/`. Deploy. Để Workers ở Free plan. Không cần cài npm packages, container, VPS hoặc server render.
3. Để chỉ bạn sử dụng, bật Cloudflare Access cho hostname production và preview của dự án (policy Allow chỉ email của bạn); không đưa token R2 vào source. Source repo hiện public nhưng không chứa secret, ảnh hoặc video. Lưu ý Access setup cần quyền dashboard riêng.
4. Khi không cần R2, dừng ở đây. Nút tải MP4 vẫn hoạt động; Cloudflare chỉ phục vụ HTML/CSS/JS, không lưu video.

## R2 tùy chọn — không tự động upload

- Cloudflare R2 → Create bucket riêng (Standard, private; **không bật public access**), ví dụ `video-editor-private`. R2 có hạn mức miễn phí theo toàn account, có thể bị tính phí nếu vượt (xem https://developers.cloudflare.com/r2/pricing/). Không bật R2 nếu muốn tuyệt đối không phát sinh phí lưu trữ.
- Vào Pages project → Settings → Bindings: thêm R2 bucket binding `VIDEO_BUCKET` trỏ đến bucket vừa tạo. Thêm encrypted secret `EDITOR_TOKEN` (mật khẩu dài ngẫu nhiên). Redeploy. Không commit khóa vào GitHub.
- R2 bucket → Settings → Object Lifecycle: thêm 2 quy tắc prefix `video-editor/videos/` và `video-editor/uploads/` với expiration 2 ngày, và quy tắc abort incomplete multipart uploads tối đa 1 ngày. Chỉ áp dụng prefix này, không ảnh hưởng dữ liệu khác. Cloudflare dùng lifecycle bất đồng bộ; object có thể được xóa vật lý muộn hơn 48h, website chặn tải khi hết hạn và dọn khi truy cập danh sách. Không thể bảo đảm giờ xóa vật lý đúng từng giây chỉ bằng lifecycle miễn phí.
- Khi render xong, bấm `Lưu R2`, kết nối bằng token và xác nhận upload. File chia phần 8 MiB để không vượt giới hạn body của Workers Free. History có tải/xóa. API kiểm tra token mọi route, không dùng URL public. R2 quota nội bộ 4 GB trên prefix và 1.5 GB/video; một phiên upload thông thường một lúc. Đây **không** phải giới hạn thanh toán toàn account (dùng bucket/prefix khác, request vượt free tier hoặc race đồng thời vẫn có thể phát sinh phí); nếu yêu cầu tuyệt đối $0, giữ binding R2 tắt và chỉ tải MP4 local. Không để token ở máy dùng chung.

## Giới hạn và quyền riêng tư

- Không phụ thuộc CDN bên ngoài; ảnh không upload cho việc render. FPS/độ phân giải/bitrate càng cao càng tốn RAM, CPU/GPU và bộ nhớ máy. OPFS lưu payload encode cục bộ; fallback giới hạn 256 MiB trong RAM để tránh làm treo trình duyệt. Render chỉ giữ tối đa hai bitmap đã resize trong cache, giới hạn frame chờ theo kích thước và không vẽ lại khung ảnh tĩnh không có motion.
- Đây là standalone frontend; privacy của chính hostname cần Cloudflare Access. Không tự xây tính năng xác thực tài khoản hoặc thanh toán. Quota R2 không thay thế giám sát mức sử dụng Cloudflare toàn account.



## Xóa và reset

- **Xóa tất cả ảnh** chỉ bỏ các ảnh; **Xóa CSV** chỉ bỏ CSV; **Xóa tất cả nguồn** bỏ cả hai và video render hiện tại, giữ cài đặt.
- **Reset toàn bộ** ở thanh trên: xác nhận hủy render đang chạy, xóa ảnh/CSV, video chưa tải, cache và file OPFS của phiên hiện tại, đưa tỷ lệ, độ phân giải, FPS, bitrate và hiệu ứng về mặc định; đăng xuất R2 trong phiên. Không xóa video trên R2, file đã tải về, dữ liệu website khác hoặc dự án đang mở trong tab khác. Trong lúc upload R2, đợi upload hoàn tất trước khi reset để tránh bỏ dở multipart upload.
