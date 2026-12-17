# Thảo Nguyên Inbox

Hộp thư gộp cho bán hàng online: **Facebook Fanpage · Instagram · Zalo OA** trong một màn hình.
Chạy trên **Supabase** (cơ sở dữ liệu, đăng nhập, máy chủ Edge Function, cập nhật tức thì) và **GitHub Pages** (giao diện web).
App riêng, tách biệt hoàn toàn với CRM.

## Tính năng
- **Hội thoại**: tin nhắn và bình luận của mọi kênh, hiện ngay khi khách gửi. Lọc: Chưa đọc, Chưa trả lời, Tin nhắn, Bình luận, Có SĐT, Của tôi, theo kênh, theo thẻ. Tìm theo tên, SĐT, nội dung.
- **Tự nhận số điện thoại** khách gửi trong tin nhắn/bình luận (0912.345.678, +84…).
- **Thẻ** và **mẫu trả lời nhanh**: gõ `/chao` trong ô chat; `{ten}` tự điền tên khách.
- **Bình luận**: trả lời công khai, nhắn riêng sang Messenger, ẩn/hiện, thích, xóa (quản lý).
- **Tự động từng kênh**: ẩn bình luận có SĐT (hoặc ẩn tất cả), tự trả lời bình luận đầu tiên, tự nhắn riêng người bình luận, tự chào khách nhắn lần đầu. Nhiều mẫu cách nhau bằng dòng `---` để chọn ngẫu nhiên.
- **Lên đơn trong chat**: sản phẩm, phí giao, giảm giá, COD; một bấm gửi tin xác nhận đơn. Trang Đơn hàng theo trạng thái.
- **Tự chia hội thoại mới** lần lượt cho nhân viên. Phân quyền Chủ / Quản lý / Nhân viên.
- **Báo cáo** theo kênh và nhân viên.

## Cấu trúc
- `docs/` – giao diện web (JavaScript thuần, không cần build), GitHub Pages chạy thẳng thư mục này. Sửa `docs/config.js` cho đúng dự án.
- `supabase/migrations/001_init.sql` – bảng, phân quyền (RLS), hàm `ingest` ghi tin nhắn, realtime.
- `supabase/functions/inbox/` – máy chủ (Edge Function `inbox`):
  - `POST /functions/v1/inbox` – app web gọi (gửi tin, trả lời/ẩn bình luận, kết nối kênh, nhân viên)
  - `/functions/v1/inbox/webhook/facebook` – Facebook + Instagram gửi tin về
  - `/functions/v1/inbox/webhook/zalo` – Zalo OA gửi tin về
  - `/functions/v1/inbox/zalo/callback` – Zalo chuyển về sau khi chủ OA cấp quyền
  - `/functions/v1/inbox/cron` – pg_cron gọi 6 giờ/lần để làm mới mã Zalo

Bảo mật: mã truy cập Fanpage/Zalo nằm ở bảng `secrets`, trình duyệt không đọc được. Tin nhắn chỉ máy chủ được ghi. Đăng ký tự do bị tắt: chỉ chủ/quản lý tạo tài khoản nhân viên.

## Cài đặt

### 1. Supabase
1. supabase.com → New project (vùng Singapore). Ghi lại **Project ref** (phần đầu của `https://<ref>.supabase.co`).
2. Chạy `supabase/migrations/001_init.sql` (SQL Editor, hoặc `supabase db push`).
3. Authentication → Sign In / Providers → tắt **Allow new users to sign up**.
4. Triển khai máy chủ: `supabase functions deploy inbox --no-verify-jwt --project-ref <ref>`
5. Đặt biến bí mật cho máy chủ (Edge Functions → Secrets, hoặc `supabase secrets set`):
   | Tên | Giá trị |
   |---|---|
   | `APP_URL` | địa chỉ web, vd `https://<tai-khoan>.github.io/thaonguyen-inbox` |
   | `FB_APP_ID`, `FB_APP_SECRET` | từ ứng dụng Facebook |
   | `FB_VERIFY_TOKEN` | chuỗi tự đặt, điền giống ở Webhook Facebook |
   | `ZALO_APP_ID`, `ZALO_APP_SECRET`, `ZALO_OA_SECRET` | từ ứng dụng Zalo |
   | `CRON_SECRET` | chuỗi ngẫu nhiên, giống trong lệnh cron dưới |
6. Lịch làm mới mã Zalo (SQL Editor):
   ```sql
   select cron.schedule('zalo-refresh', '17 */6 * * *', $$
     select net.http_post(url := 'https://<ref>.supabase.co/functions/v1/inbox/cron',
                          headers := '{"x-cron-secret": "<CRON_SECRET>"}'::jsonb) $$);
   ```
7. Điền `SUPABASE_URL` vào `docs/config.js` (khóa công khai và FB App ID app tự lấy từ máy chủ).

### 2. GitHub Pages
Settings → Pages → Source: **Deploy from a branch**, Branch: `main`, thư mục `/docs` → Save. Mỗi lần thay đổi trong `docs/`, trang web tự cập nhật.

### 3. Ứng dụng Facebook (dùng chung cho Instagram)
1. developers.facebook.com → Tạo ứng dụng loại **Business**; thêm **Messenger**, **Instagram**, **Facebook Login for Business**.
2. Điền **App ID** vào biến bí mật `FB_APP_ID` của máy chủ.
3. Facebook Login → Miền được phép: `https://<tai-khoan>.github.io`.
4. Webhooks (đối tượng **Page** và **Instagram**): URL `https://<ref>.supabase.co/functions/v1/inbox/webhook/facebook`, mã xác minh = `FB_VERIFY_TOKEN`.
   Trường Page: `messages`, `message_echoes`, `messaging_postbacks`, `feed`. Trường Instagram: `messages`, `comments`.
5. Quyền cần xin (App Review): `pages_show_list, pages_messaging, pages_manage_metadata, pages_read_engagement, pages_manage_engagement, pages_read_user_content, instagram_basic, instagram_manage_messages, instagram_manage_comments, business_management`.

### 4. Zalo OA
1. developers.zalo.me → Tạo ứng dụng, liên kết OA.
2. URL gọi lại (Official Account API): `https://<ref>.supabase.co/functions/v1/inbox/zalo/callback`.
3. Webhook: `https://<ref>.supabase.co/functions/v1/inbox/webhook/zalo`; bật `user_send_text`, `user_send_image`, `user_send_file`, `user_send_sticker`, `follow`, `oa_send_text`. Xác thực tên miền theo hướng dẫn Zalo (đặt file xác thực vào `docs/`).

### 5. Dùng
1. Mở trang web → **Cài đặt lần đầu** → tạo tài khoản chủ.
2. Cài đặt → **Kết nối Facebook / Instagram**, **Kết nối Zalo OA**.
3. Bấm **⚡ Tự động** ở từng kênh để bật ẩn bình luận có SĐT, tự trả lời…
4. Thêm nhân viên, thẻ, mẫu trả lời nhanh, sản phẩm.

## Giới hạn của nền tảng
- Facebook/Instagram chỉ cho nhắn khách **trong 24 giờ** kể từ tin cuối của khách. Nhắn riêng từ bình luận: **1 lần mỗi bình luận**.
- Zalo OA: chỉ nhắn được khách tương tác với OA trong **7 ngày** gần nhất; một số gói OA giới hạn số tin.
- Bình luận bị ẩn: khách và bạn bè của khách vẫn thấy, người khác không thấy.
- Tin nhắn trước khi kết nối không được tải về.
