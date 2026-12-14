# Triển khai & cài đặt Listen English Daily

App là web tĩnh: chỉ cần đưa **thư mục `public/`** lên một hosting có HTTPS (bắt buộc cho PWA: cài đặt, offline, chạy nền).

---

## Cách 1 — Netlify Drop (nhanh nhất, không cần tài khoản Git)

1. Vào https://app.netlify.com/drop (đăng nhập bằng Google/GitHub/email, miễn phí).
2. Kéo thả **thư mục `public`** vào trang.
3. Đợi upload (~20 MB) → nhận link dạng `https://ten-ngau-nhien.netlify.app`.
4. (Tuỳ chọn) *Site configuration → Change site name* để đổi thành `https://listen-en-cua-ban.netlify.app`.

Cập nhật bản mới: vào site → tab **Deploys** → kéo thả lại thư mục `public`.

## Cách 2 — GitHub Pages

```bash
cd d:\buuth\app_learn_en
git init
git add .
git commit -m "Listen English Daily"
git branch -M main
git remote add origin https://github.com/<user>/listen-english.git
git push -u origin main
```
Trên GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**, rồi tạo file
`.github/workflows/pages.yml`:

```yaml
name: pages
on: { push: { branches: [main] } }
permissions: { contents: read, pages: write, id-token: write }
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment: { name: github-pages }
    steps:
      - uses: actions/checkout@v4
      - uses: actions/upload-pages-artifact@v3
        with: { path: public }
      - uses: actions/deploy-pages@v4
```
Link: `https://<user>.github.io/listen-english/` (app dùng đường dẫn tương đối nên chạy được trong thư mục con).

## Cách 3 — Cloudflare Pages

dash.cloudflare.com → **Workers & Pages → Create → Pages → Upload assets** → đặt tên → kéo thả thư mục `public` → Deploy. Link `https://ten.pages.dev`.

---

## Cập nhật nội dung / code

1. Sửa hoặc thêm bài trong `content/<area>/<group>/<id>.json` (mỗi bài một file), hoặc sửa code trong `public/js/*.js` / `public/app.css`.
2. Chạy `.venv\Scripts\python tools\build.py`. Lệnh này:
   - kiểm tra schema (sai thì dừng, không xuất gì);
   - chỉ sinh audio cho bài có câu/giọng thay đổi (các bài khác giữ nguyên file);
   - tự tạo version mới cho service worker (`public/build-info.js`), **không cần sửa `sw.js` bằng tay**.
3. (Nên làm) `node tools\e2e_test.mjs e2e-out` → phải đạt toàn bộ.
4. Deploy lại thư mục `public`.
5. Điện thoại nhận bản mới ở lần mở app kế tiếp khi có mạng.
   - Bài đã tải **không bị mất**: app vẫn phát bản đã tải (audio + chữ khớp nhau). Có bản mới thì tự tải về khi online, **tải xong mới thay**, rồi xóa file cũ.
   - Không có mạng: dùng bản đã tải như cũ.

## Rollback khi bản mới bị lỗi

- **Trên hosting** (nhanh nhất):
  - Netlify: *Deploys* → chọn bản trước → **Publish deploy**.
  - Cloudflare Pages: *Deployments* → bản trước → **Rollback**.
  - GitHub Pages: `git revert` commit lỗi rồi push.
- **Trong app (tự động)**: nếu `catalog.json` mới hỏng (sai cấu trúc, thiếu trường, trùng id, không tải được), app dùng **catalog tốt gần nhất** đã lưu trên máy và ghi vào Nhật ký phát (`dùng catalog dự phòng`). Bài đã tải vẫn nghe được bình thường.
- **Service worker**: bản mới chỉ thay bản cũ khi đã cài xong toàn bộ file; cài lỗi thì bản cũ tiếp tục chạy.
- Bản sao v2 trước khi nâng cấp được giữ ở `build_cache/legacy_v2/` (dùng cho test migrate, có thể deploy lại nếu cần).

## Sao lưu dữ liệu học tập

⚙ Cài đặt → **Dữ liệu học tập → Sao lưu** tải về file `listen-english-backup-YYYY-MM-DD.json` (cài đặt, vị trí nghe, dữ liệu học, danh sách bài đã tải; không gồm audio).
Khôi phục: **Khôi phục** → chọn file. Cài đặt được thay; dữ liệu học được **gộp**, không xóa gì. Sau đó có nút "Tải lại N bài từ bản sao lưu".

---

## Cài lên điện thoại

### Android (Chrome)
1. Mở link bằng **Chrome**.
2. Menu **⋮ → Thêm vào màn hình chính / Cài đặt ứng dụng** → **Cài đặt**.
3. Mở app từ icon ngoài màn hình chính.
4. Lần đầu: ⚙ **Cài đặt → Tải tất cả** (≈ 20 MB, nên dùng wifi).
5. Khuyến nghị để chạy nền ổn định lâu:
   - *Cài đặt điện thoại → Ứng dụng → Chrome → Pin → Không hạn chế* (tên mục khác nhau theo hãng: Samsung "Không bị hạn chế", Xiaomi "Không giới hạn", Oppo/Realme "Cho phép hoạt động nền").
   - Cho phép **thông báo** của Chrome (điều khiển phát nhạc hiện ở thanh thông báo/màn hình khóa).

### iPhone (Safari, iOS 16.4+)
1. Mở link bằng **Safari** (Chrome trên iPhone cũng cài được từ iOS 16.4, nhưng Safari ổn định hơn).
2. Nút **Chia sẻ (□↑) → Thêm vào MH chính → Thêm**.
3. Mở app từ icon, ⚙ **Cài đặt → Tải tất cả**.
4. Lưu ý iOS: dữ liệu offline có thể bị iOS xoá nếu lâu (vài tuần) không mở app; mở app thường xuyên hoặc tải lại khi thấy mất dấu ✓.
