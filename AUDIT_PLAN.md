# Báo cáo audit & kế hoạch nâng cấp — IT English

> **Trạng thái (2026-12-14):** Giai đoạn 0 xong (62/62). Giai đoạn 1 xong: đã đánh giá Kokoro, pipeline chạy thật, có 10 bài pilot IT, e2e 69/69 (chạy 2 lần). Báo cáo trong **PILOT_REPORT.md**. Đang **chờ duyệt** để sang Giai đoạn 2.
> Các lỗi audit đã sửa ở Giai đoạn 0: 3 (vị trí màn khóa sau tua), 5b (thử phát lại), 6b (ngưỡng lặp câu), 8a–8c (giữ audio khi build mới, kiểm bộ nhớ, hủy tải), 9a, 9c (service worker tự version, tách cache data), 10 (IndexedDB), 11 (resume theo id), 14a–14e (schema, mỗi bài một file, catalog + pack, giọng cố định theo bài, audio đặt tên theo hash).
> Chưa làm (đúng theo kế hoạch): 1b (Shadowing, Giai đoạn 5), 5a (hàng đợi theo yêu thích hay tìm kiếm, Giai đoạn 3), 6a (lặp câu N lần, Giai đoạn 5), 12 (tra từ, Giai đoạn 4), 16 (pipeline, Giai đoạn 1). Mục 9b (đọc cả file mỗi Range request) giữ nguyên, vì file chỉ ~300 KB.

Ngày: 2026-12-14 · Phiên bản app hiện tại: 2.0.0 (`public/app.js`) · Service worker `shell-v2`

Báo cáo dựa trên việc đọc lại toàn bộ source (`public/*`, `tools/*`, `content/*`), README.md, TESTING.md và dữ liệu `public/data/content.json`.

Ba mức trạng thái được tách riêng:

- **Code**: chức năng đã có trong source hay chưa.
- **Test tự động**: đã chạy test trên trình duyệt headless (Edge/Chromium, màn hình giả lập 390×844). Script: `tools/e2e_test.mjs`, 31/31 đạt ở lần chạy cuối.
- **Thiết bị thật**: đã test trên điện thoại hay chưa. **Hiện chưa có mục nào được test trên thiết bị thật**, vì máy phát triển không kết nối điện thoại hay emulator.

---

## PHẦN 1. Audit chức năng hiện tại

### 1.1 Tổng quan source

| File | Dòng | Vai trò |
|---|---|---|
| `public/index.html` | 124 | Khung giao diện: home, player, sheet cài đặt, thanh điều khiển |
| `public/app.js` | 498 | Toàn bộ logic trong **một file, một script thường**, không chia module |
| `public/app.css` | 136 | Giao diện, theme sáng/tối |
| `public/sw.js` | 94 | Service worker: cache shell + audio, tự cắt Range |
| `tools/build.py` | 136 | Sinh TTS (edge-tts), ghép mp3 mỗi bài, xuất `content.json` |
| `tools/verify_audio.py` | 116 | Kiểm audio ↔ chữ bằng Whisper |
| `tools/e2e_test.mjs` | 201 | Test trình duyệt qua DevTools Protocol |
| `content/level1..4.json` | — | 60 bài General English, 686 câu |

Dữ liệu: một file `content.json` 153 KB cho 60 bài, được tải toàn bộ khi mở app. Mỗi bài trung bình 54 giây, audio trung bình 319 KB. Tổng audio 18.7 MB.

### 1.2 Bảng audit

| # | Chức năng | File / hàm | Cách hoạt động | Code | Test tự động | Thiết bị thật | Lỗi / hạn chế phát hiện | Đề xuất |
|---|---|---|---|---|---|---|---|---|
| 1 | **Audio playback engine** | `app.js`: `audio` (1 `HTMLAudioElement`), `loadLesson`, `playLine`, `lineIndexAt`, listener `timeupdate` | Mỗi bài là 1 file mp3, kèm mốc `t0/t1` từng câu. Câu hiện tại tính từ `currentTime` trong `timeupdate` | Có | Đạt (phát, tô sáng câu, nhảy câu) | Chưa | (a) `timeupdate` chỉ bắn khoảng 4 lần/giây, nên tô sáng và lặp câu trễ tới 250 ms. (b) Toàn bộ logic nằm chung một file với UI, khó thêm Shadowing hay Practice mà không đụng vào nhau | Tách `player.js` thành module có event API. Khi màn hình bật, dùng `requestAnimationFrame` để bắt ranh giới câu chính xác hơn; khi chạy nền vẫn dùng `timeupdate` |
| 2 | **Background audio** | `app.js` (dùng HTML audio, không dùng Web Audio API) | Dựa vào trình duyệt cho phép `<audio>` phát khi ẩn trang | Có | **Không test được**: headless không mô phỏng được khóa màn hình hay Doze của Android | **Chưa** | Chưa có bằng chứng chạy được 30–60 phút. Pin tối ưu của Xiaomi/Oppo/Samsung có thể dừng Chrome | Giữ kiến trúc hiện tại. Cần người dùng test theo TESTING.md mục B1–B4 với Nhật ký phát |
| 3 | **Media Session API** | `app.js`: `setMediaSession`, `updatePosition` | Gắn metadata và handler cho play, pause, stop, previoustrack, nexttrack, seekbackward, seekforward, seekto | Có | **Chưa test**: e2e không gọi tới các handler | Chưa | `setPositionState` chỉ gọi khi đổi tốc độ hoặc tải metadata, không gọi sau khi seek, nên thanh tiến trình trên màn khóa có thể lệch | Thêm e2e gọi handler trực tiếp qua JS. Gọi `updatePosition` sau mỗi lần seek hoặc nhảy câu |
| 4 | **Bluetooth headset** | Qua Media Session (mục 3) | Nút tai nghe → trình duyệt → handler | Có (gián tiếp) | Không thể test tự động | **Chưa** | Mỗi tai nghe ánh xạ nút khác nhau; có loại gửi `seekforward` thay vì `nexttrack` | Test trên máy thật (B5–B7) |
| 5 | **Queue / tự chuyển bài** | `app.js`: listener `ended` → `stepLesson(1)` | Hết bài thì nạp `src` mới rồi `play()`. Hết level thì sang level kế, hết level cuối thì quay về đầu | Có | Đạt (chuyển bài, chuyển level) | **Chưa** (khi khóa màn hình) | (a) Hàng đợi = **thứ tự mảng level**. Chưa có playlist theo chủ đề, yêu thích hay kết quả tìm kiếm. (b) Khi chạy nền, `play()` có thể bị chặn (đã ghi `LỖI phát` vào nhật ký nhưng chưa thử lại) | Tạo đối tượng `Queue` (danh sách id bài, nguồn: level, chủ đề, yêu thích, tìm kiếm). Nếu `play()` lỗi khi chạy nền thì thử lại một lần |
| 6 | **Repeat modes** | `app.js`: `REPEAT_MODES`, `timeupdate`, `ended` | all / one / line / off | Có | Đạt cả 4 chế độ | Chưa | (a) Lặp câu là **lặp vô hạn**, chưa có "lặp N lần rồi đi tiếp". (b) Ở tốc độ 1.5x, nghỉ giữa câu chỉ còn ~0.37 s thực; `timeupdate` 250 ms cộng ngưỡng `t1+0.4` có thể để lọt nửa âm tiết của câu sau | Thêm số lần lặp câu (×2, ×3, ×5, ∞). Giảm ngưỡng còn `t1+0.15` và bắt chính xác hơn khi màn hình bật |
| 7 | **Tốc độ + giữ cao độ** | `app.js`: `SPEEDS`, `syncSpeed`; `audio.preservesPitch = true` | Dùng `playbackRate` của trình duyệt | Có | Đạt (thuộc tính bật, 0.5–1.5x) | **Chưa nghe bằng tai** | Chất lượng ở 0.5x tùy thuật toán time-stretch của từng trình duyệt; Safari iOS cũ dùng `webkitPreservesPitch` (đã gán) | Giữ nguyên. Kiểm tra bằng tai trên máy thật |
| 8 | **Offline caching** | `app.js`: `download`, `removeAudio`, `refreshCached`; Cache Storage `audio-v1` | Tải mp3 vào Cache Storage; bài đã nghe được service worker tự lưu | Có | Đạt (tắt hẳn server vẫn phát bài đã tải) | Chưa | (a) **Khi build lại**, URL `?v=hash` đổi nên `refreshCached` **xóa ngay** file cũ, người dùng mất offline bài đó mà không được báo. (b) Chưa kiểm dung lượng trống trước khi tải. (c) Chưa có hủy tải. (d) Tải "tất cả" với 300+ bài (~150 MB) là quá lớn để làm một lần | Giữ file cũ tới khi tải xong bản mới, báo "N bài có cập nhật". Kiểm `storage.estimate()` trước khi tải. Tải theo chủ đề, level hoặc từng bài. Thêm nút hủy |
| 9 | **Service worker** | `sw.js` | Shell: network-first, timeout 3.5 s. Audio: cache-first, tự cắt Range (206) | Có | Đạt (điều khiển trang, offline) | Chưa | (a) `SHELL_VERSION` **phải tăng bằng tay**, quên là người dùng giữ bản cũ. (b) Mỗi Range request đọc `arrayBuffer` cả file (ổn với 300 KB, tốn với file lớn). (c) `content.json` nằm trong shell cache, nên nội dung và code chung một vòng đời | Build tự sinh version từ hash các file shell. Tách cache `data-vN` cho catalog/pack. Giữ cơ chế Range (Safari cần) |
| 10 | **Lưu trữ local** | `app.js`: `store` (localStorage, khóa `led.*`) | Lưu cài đặt, vị trí nghe, nhật ký (400 dòng) | Có (**không có IndexedDB**) | Gián tiếp (resume) | Chưa | (a) localStorage đồng bộ, giới hạn ~5 MB, không hợp cho lịch sử, thống kê, từ vựng đã lưu khi lên 3.000 bài. (b) Nhật ký ghi localStorage mỗi sự kiện | Thêm IndexedDB (wrapper nhỏ, không thư viện) cho yêu thích, lịch sử, thống kê, từ vựng. localStorage chỉ giữ cài đặt |
| 11 | **Resume** | `app.js`: `savePos`, `boot`, cờ `state.restoring` | Lưu khi đổi câu, pause, ẩn trang, `pagehide`; mở lại thì tua tới `t0` của câu | Có | Đạt (reload, đúng bài và câu) | Chưa (trường hợp Android kill tab nền) | **Vị trí lưu theo chỉ số mảng `{lv, ls}`**: thêm, xóa hay sắp xếp lại bài thì resume trỏ sai bài | Lưu theo **id bài** (`lessonId` + `line`). Migrate dữ liệu cũ |
| 12 | **Hiển thị bản dịch** | `app.js`: `renderTranscript`; CSS `.vi`, `.open`, `body.show-vi`, `body.hide-en` | Chạm câu để xổ nghĩa; công tắc hiện tất cả; ẩn chữ bằng blur | Có | Đạt | Chưa | **Chưa tra được từng từ**: chỉ có nghĩa cả câu và danh sách từ vựng cuối bài | Phần 4: chạm từ → popup từ điển |
| 13 | **Responsive UI** | `app.css` | Mobile-first, thanh điều khiển cố định dưới, safe-area | Có | Đạt ở 390×844 (không tràn, nút ≥ 56 px, Play 80 px) | Chưa | Chưa test 320 px (máy nhỏ), máy tính bảng, xoay ngang, iOS notch | Thêm e2e ở 320, 768 và ngang. Trên màn rộng: 2 cột (danh sách + transcript) |
| 14 | **Cấu trúc dữ liệu / mở rộng** | `content/level*.json`, `tools/build.py`, `public/data/content.json` | 4 file level, id dạng `1-01`, speaker chỉ có `A`/`B` | Có | — | — | (a) **Giọng đọc gán theo vị trí** (`voices_for(i + lv.id)`): chèn 1 bài vào giữa là đổi giọng mọi bài sau, phải sinh lại toàn bộ audio. (b) Một file `content.json` tải hết khi mở: 300 bài ≈ 0.8 MB, 3.000 bài ≈ 8 MB, không chấp nhận được. (c) Thiếu: tên người nói, level/chủ đề theo bài, loại từ, ví dụ, nguồn, giấy phép, version. (d) Không có JSON Schema hay lint. (e) Audio cùng tên file, version bằng query string | Mục 9.x bên dưới: catalog + pack, schema, voice ổn định theo id, audio đặt tên theo hash |
| 15 | Nhật ký phát | `app.js`: `log`, `renderLog` | Ghi sự kiện để test trên máy thật | Có | Đạt | Chưa dùng | Ghi localStorage mỗi sự kiện (ổn ở quy mô hiện tại) | Chuyển sang IndexedDB, giới hạn theo ngày |
| 16 | Pipeline nội dung | `build.py`, `verify_audio.py` | TTS có cache theo câu, ghép bài, kiểm Whisper | Có | Đã chạy: 686/686 câu khớp | — | (a) Chưa có lint (thiếu câu, trùng câu, từ vựng không có trong bài). (b) `verify_audio` chạy cả bài một lượt nên Whisper đôi khi bỏ sót câu cuối (1 trường hợp phải kiểm tay). (c) Chưa có bước sinh nội dung hay thu thập nguồn | Phần 3 |

### 1.3 Rủi ro pháp lý cần quyết định (ảnh hưởng 60 bài hiện có)

- **edge-tts** gọi dịch vụ Read Aloud của trình duyệt Edge, **không phải API chính thức có giấy phép** của Microsoft. Việc phân phối lại audio sinh ra từ đó **không rõ ràng về pháp lý**. Dùng cá nhân thì rủi ro thấp; nếu chia sẻ app công khai thì nên đổi.
- Lựa chọn thay thế (chi phí cần kiểm lại theo bảng giá hiện hành khi đăng ký):
  - **Kokoro-82M**: model TTS mở, giấy phép **Apache-2.0**. Chạy local trên CPU, miễn phí, có nhiều giọng Mỹ/Anh nam nữ, chất lượng gần TTS neural thương mại. Cần thử chất lượng và tốc độ trên máy này trước.
  - **Azure AI Speech** (API chính thức): có gói miễn phí hàng tháng cho giọng neural, vượt mức thì trả theo số ký tự. 300 bài ≈ 300–400 nghìn ký tự.
  - **Google Cloud TTS**: tương tự, có hạn mức miễn phí hàng tháng.
- Nội dung hội thoại: tự soạn, không sao chép. Đề xuất gắn giấy phép **CC BY 4.0** (hoặc "All rights reserved" nếu bạn muốn giữ quyền) và ghi nguồn kiến thức tham khảo cho từng bài.

---

## PHẦN 2–9. Kế hoạch triển khai

Nguyên tắc: **không viết lại app**. Chuyển code hiện có sang module ES theo từng bước. Bộ e2e hiện tại (31 test) là **bộ test hồi quy**: sau mỗi giai đoạn phải giữ đạt, test mới được thêm vào chứ không thay thế.

### Giai đoạn 0 — Nền móng (sửa lỗi audit + kiến trúc mở rộng)

1. **Schema dữ liệu** `content/schema/lesson.schema.json` (JSON Schema):

```jsonc
{
  "id": "it-swdev-0007",              // duy nhất, ổn định, không phụ thuộc vị trí
  "area": "it",                        // "general" | "it"
  "topic": "software-development",     // 1 trong 8 chủ đề IT
  "level": "intermediate",             // beginner | elementary | intermediate | upper-intermediate | advanced
  "title": "Explaining a pull request", "titleVi": "Giải thích một pull request",
  "tags": ["git", "code review"],
  "speakers": { "A": { "name": "Linh", "gender": "female", "role": "Senior developer", "voice": "..." },
                "B": { "name": "Tom",  "gender": "male",   "role": "Junior developer", "voice": "..." } },
  "lines": [ { "s": "A", "en": "...", "vi": "..." } ],
  "vocab": [ { "w": "merge conflict", "pos": "noun phrase", "ipa": "/ˈmɝːdʒ ˌkɑːnflɪkt/",
               "vi": "xung đột khi gộp code", "explain": "...", "example": "...", "exampleVi": "...",
               "collocations": ["resolve a merge conflict"] } ],
  "sources": [ { "title": "...", "url": "...", "license": "CC BY 4.0", "usage": "reference" } ],
  "license": "CC BY 4.0", "author": "...", "createdAt": "2026-12-..", "rev": 1
}
```

2. **Tách nội dung**: `content/general/*.json` (chuyển 60 bài cũ, **giữ nguyên id `1-01…`**) và `content/it/<topic>/<id>.json` (**mỗi bài một file**, dễ thêm theo batch, dễ review trên git).
3. **Xuất dữ liệu cho app**:
   - `public/data/catalog.json`: chỉ metadata (id, tiêu đề, level, chủ đề, tags, thời lượng, dung lượng, hash). Khoảng 250 byte/bài, nên 3.000 bài ≈ 750 KB (gzip ~150 KB).
   - `public/data/packs/<area>-<topic>-<level>.json`: transcript, từ vựng, mốc thời gian, tải khi mở bài.
   - `public/audio/<id>.<hash8>.mp3`: tên file đổi khi nội dung đổi, cache vĩnh viễn.
4. **Version nội dung**: `catalog.version` (ngày build) và `rev`/`hash` theo từng bài. App so sánh rồi báo "N bài có cập nhật". **Audio cũ giữ tới khi tải xong bản mới** (sửa lỗi 8a).
5. **Giọng đọc ổn định**: lưu `voice` trong dữ liệu bài, mặc định chọn theo hash của id (sửa lỗi 14a). Thêm bài không làm sinh lại audio bài khác.
6. **Resume theo id bài** + migrate `led.pos` cũ (sửa lỗi 11).
7. **IndexedDB** (`db.js`, không thư viện): các store `favorites`, `history`, `stats_daily`, `vocab_saved`, `log`.
8. **Service worker**: version tự sinh khi build (sửa 9a). Thêm cache `data` riêng cho catalog/pack (network-first, dùng bản cache khi offline).
9. **Chia `app.js` thành module ES** (giữ nguyên logic): `player.js`, `queue.js`, `offline.js`, `db.js`, `library.js`, `ui/*.js`. Không bundler, chạy trực tiếp.
10. Sửa nhỏ từ audit: `updatePosition` sau seek (3), ngưỡng lặp câu chặt hơn (6b), thử lại `play()` khi chạy nền (5b), kiểm dung lượng và cho hủy tải (8b, 8c).

**Điều kiện xong:** 31 test cũ đạt, có thêm test cho migrate và resume theo id, 60 bài cũ phát đúng như trước.

### Giai đoạn 1 — Pipeline nội dung (`tools/pipeline/`) + **bài thử nghiệm**

CLI `python tools/content.py <lệnh>`:

| Lệnh | Việc làm | Ghi chú |
|---|---|---|
| `collect` | Tải tài liệu tham khảo **chỉ từ danh sách nguồn cho phép** (`tools/pipeline/sources.yaml`, mỗi nguồn ghi giấy phép), ví dụ MDN (CC BY-SA 2.5), Kubernetes docs (CC BY 4.0), Python docs (PSF), OWASP (CC BY-SA 4.0), Wikipedia (CC BY-SA 4.0) | Lưu text vào `build_cache/refs/`, chỉ để tham khảo kiến thức; không chép câu chữ vào hội thoại |
| `plan` | Sinh danh sách bài cho mỗi chủ đề: id, level, tình huống, vai, thuật ngữ chính | File `content/it/<topic>/_plan.yaml`. **Bạn duyệt được trước khi viết** |
| `generate --topic X --batch N` | Viết hội thoại theo schema | 2 cách: (a) Claude Code agent trong phiên này (không phát sinh phí API riêng); (b) Claude API qua `ANTHROPIC_API_KEY` để tự chạy về sau. Chi phí theo token, sẽ ghi bảng giá cụ thể và ước tính/bài trong tài liệu tool |
| `review` | Lượt soát thứ hai, **độc lập** với lượt viết: chính tả, tự nhiên, xưng hô, độ chính xác kỹ thuật | Ghi lại thay đổi |
| `lint` | Kiểm theo schema; **câu trùng** (trùng hệt và gần trùng trong toàn kho); thiếu dịch; từ vựng không xuất hiện trong bài; ký tự TTS đọc sai; độ dài câu theo level; tên và giới tính người nói khớp giọng; dấu tiếng Việt | Chạy được trong CI |
| `tts` | Sinh giọng theo câu, **có cache theo (giọng, chữ)**, chỉ sinh câu mới hoặc đã sửa | Backend cắm thay được: Kokoro, Azure hoặc edge-tts |
| `verify` | Whisper: chạy cả bài; câu nào dưới ngưỡng thì **tự cắt riêng câu đó chạy lại** (loại báo động giả như 4-09) | Xuất báo cáo |
| `export` | Sinh catalog, pack, audio có hash | Chỉ build lại pack có thay đổi |

**Bài thử nghiệm (quan trọng):** viết **10 bài** của chủ đề *Software Development* trải đủ 5 level, chạy hết pipeline, rồi **gửi bạn duyệt chất lượng** (đọc và nghe) trước khi sản xuất 290 bài còn lại.

### Giai đoạn 2 — Sản xuất 300 hội thoại IT

Phân bổ mỗi chủ đề (8 chủ đề × ~37–38 bài):

| Level | Beginner | Elementary | Intermediate | Upper-Int. | Advanced | Tổng |
|---|---|---|---|---|---|---|
| Số bài / chủ đề | 6 | 8 | 10 | 8 | 6 | 38 |
| Số câu / bài | 8–10 | 10–12 | 12–16 | 14–18 | 16–20 | |

Ba chủ đề Software Development, DevOps & Cloud, Database & Backend có thể lên 40–45 bài; IT Job Interview 30–35 bài. Tổng giữ ở 300.

Quy trình mỗi chủ đề: plan (tình huống thực tế: bug, code review, PR, incident, deployment failure, requirements với khách, kiến trúc, phỏng vấn…) → generate → review độc lập → lint → TTS → verify → **xuất báo cáo QA** từng chủ đề.

Ước lượng: 300 bài × ~85 s ≈ 7 giờ audio ≈ **150–170 MB** (48 kbps mono). Tải theo chủ đề ≈ 20 MB/chủ đề.

### Giai đoạn 3 — Thư viện: khu vực IT English, tìm kiếm, lọc, quản lý (Phần 5)

- Trang chủ có 2 khu vực: **General English** (60 bài cũ) và **IT English** (8 chủ đề).
- Tìm kiếm theo tên bài (en/vi) và từ khóa (tags, thuật ngữ trong từ vựng), chạy trên `catalog.json`, offline, không cần server. Tìm trong toàn bộ transcript dùng index tải theo pack khi cần.
- Lọc theo level và chủ đề.
- Các tab: Yêu thích ★, Gần đây, Lịch sử, Đã tải. Dữ liệu ở IndexedDB.
- Hàng đợi phát theo ngữ cảnh: nghe từ kết quả lọc hay yêu thích thì tự chuyển bài trong danh sách đó.

### Giai đoạn 4 — Từ điển & từ vựng (Phần 4)

- **Chạm một từ** trong câu → popup: nghĩa tiếng Việt, IPA, loại từ, giải thích ngắn, ví dụ, cụm từ hay đi kèm, nút 🔊, nút ☆ lưu.
- Nguồn dữ liệu, chia 2 tầng:
  1. **Từ/cụm khóa của bài** (8–10 mỗi bài, ước tính ~1.500 mục duy nhất): nội dung đầy đủ, nghĩa **theo ngữ cảnh IT** (ví dụ "branch" = nhánh code, không phải cành cây). Audio phát âm sinh sẵn, nghe offline được.
  2. **Mọi từ khác** trong kho (ước tính 4–6 nghìn lemma): nghĩa, IPA, loại từ dạng ngắn. Ghi rõ nguồn và giấy phép từ điển nếu dùng dữ liệu mở (ví dụ Wiktionary/kaikki, CC BY-SA; CMUdict cho phát âm). Phát âm dùng `speechSynthesis` của máy, offline nếu máy có giọng tiếng Anh.
- Ghép cụm từ: trong câu, các cụm có trong từ vựng ("pull request", "roll back") được nhận diện cả cụm.
- Khu vực **Từ vựng**: các từ đã lưu, lọc theo chủ đề, mở lại bài chứa từ.

### Giai đoạn 5 — Chế độ luyện tập (Phần 6)

| Chế độ | Cách làm | Ảnh hưởng chạy nền / offline |
|---|---|---|
| Listening | Như hiện tại | Không đổi |
| Listening Only | Ẩn hẳn transcript (không blur) | Không đổi |
| Translation | Chạm câu xem nghĩa, có thể ẩn chữ tiếng Anh | Không đổi |
| Shadowing | Hết mỗi câu thì dừng một khoảng = độ dài câu × 1.2 + 0.5 s (chỉnh được), rồi tự phát câu kế | ⚠️ **Thiết kế cho lúc màn hình bật.** Khi trang chạy nền, Chrome bóp timer và tự dừng/phát lại có thể làm mất quyền phát. Phương án dự phòng: dùng một file im lặng để giữ phiên phát, cần test thiết bị thật |
| Vocabulary | Flashcard từ vựng trong bài: EN → lật xem VI, 🔊, đánh dấu Đã nhớ / Ôn lại (lặp ngắt quãng đơn giản) | Offline |
| Repeat Sentence | Lặp câu N lần (2/3/5/∞) rồi đi tiếp | Dùng cơ chế lặp hiện có |

### Giai đoạn 6 — Thống kê (Phần 7)

IndexedDB `stats_daily` theo ngày: số giây nghe thực (cộng dồn từ `timeupdate` khi đang phát, kể cả lúc chạy nền), số câu đã nghe, bài hoàn thành (≥ 90% hoặc nghe tới hết). Thêm số từ đã lưu, chuỗi ngày liên tục và biểu đồ 30 ngày. Không cần đăng nhập. Có xuất/nhập file JSON để sao lưu khi đổi máy.

### Giai đoạn 7 — Kiểm thử & bàn giao (Phần 8)

- Chạy lại 31 test cũ cộng test mới: migrate, catalog/pack, tìm kiếm/lọc, yêu thích/lịch sử sau reload, popup từ điển, lưu từ, các chế độ luyện, thống kê, offline theo chủ đề, ba kích thước màn hình (320, 390, 768).
- QA nội dung 300 bài: báo cáo lint (0 lỗi) và verify Whisper (mọi câu dưới ngưỡng được kiểm lại từng câu).
- Cập nhật TESTING.md: mục nào chưa test trên thiết bị thật vẫn ghi ⬜. **Không ghi PASS nếu chưa test.**
- Cập nhật README, DEPLOY và tài liệu pipeline (cấu hình, chi phí).

### Thứ tự & mốc duyệt

1. Bạn duyệt báo cáo này và trả lời các câu hỏi bên dưới.
2. Giai đoạn 0 xong → báo cáo kết quả test hồi quy.
3. Giai đoạn 1 xong → **gửi 10 bài thử để bạn duyệt chất lượng nội dung và giọng đọc**.
4. Giai đoạn 2, làm theo từng chủ đề, mỗi chủ đề có báo cáo QA.
5. Giai đoạn 3 → 6 (tính năng), sau đó giai đoạn 7.

## Câu hỏi cần bạn quyết định

1. **Giọng đọc (TTS)**: (a) Kokoro local, Apache-2.0, miễn phí (đề xuất, cần thử chất lượng trước); (b) Azure official API (cần tài khoản Azure, có gói miễn phí); (c) giữ edge-tts (miễn phí, giọng hay, giấy phép không rõ ràng). Nếu đổi giọng, có sinh lại cả 60 bài cũ cho đồng nhất không?
2. **Sinh nội dung**: (a) Claude Code viết trong phiên làm việc (không phí API riêng); (b) xây thêm chế độ gọi Claude API để bạn tự chạy batch sau này (cần API key, có phí theo token). Đề xuất: làm (a) cho 300 bài đầu, tool vẫn hỗ trợ (b).
3. **Giấy phép nội dung tự soạn**: CC BY 4.0 hay giữ bản quyền riêng?
4. **Tên nhân vật**: dùng tên quốc tế, hay trộn thêm tên Việt (ví dụ đồng nghiệp người Việt trong team quốc tế)?
