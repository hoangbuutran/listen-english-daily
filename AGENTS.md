# AGENTS.md: ghi chú bàn giao cho AI/agent làm tiếp dự án

Cập nhật: 2026-12-18 · commit trước đợt 4: `f82392d` · nhánh `main`.
Đọc file này trước, rồi tới [README.md](README.md) (kiến trúc, lệnh build), [DEPLOY.md](DEPLOY.md) và [TESTING.md](TESTING.md) (đã kiểm gì, chưa kiểm gì).

## 1. App là gì

**Listen English Daily**: PWA luyện nghe tiếng Anh qua hội thoại ngắn, dành cho người Việt.
- Nghe chạy nền, nghe offline, không quảng cáo.
- Không có backend: app tĩnh với service worker, dữ liệu học lưu trong localStorage và IndexedDB của máy.
- Web: https://hoangbuutran.github.io/listen-english-daily/ (repo `hoangbuutran/listen-english-daily`).
- Mỗi lần push lên `main`, workflow `.github/workflows/pages.yml` deploy thư mục `public/`.

**Chức năng:**
- Có 2 khu vực: General English và IT English. Mỗi khu vực chia theo level hoặc chủ đề.
- Transcript tiếng Anh, bản dịch tiếng Việt và từ vựng có IPA.
- Phát: tô sáng câu đang đọc, chạm để nhảy câu. Nút Lặp bài, Lặp câu và ô Tốc độ (0.5x–1.5x, bước 0.05).
- Offline: tải theo level hoặc tải tất cả, cập nhật bài an toàn.
- Nhớ vị trí nghe (bài + câu + giây) và mở lại đúng tab/nhóm của bài đó.
- Sao lưu và khôi phục, dark mode, cỡ chữ, Media Session cho màn hình khóa.

## 2. Có gì (số liệu thật, 2026-12-16)

Có **443 bài, khoảng 11,8 giờ audio, 8.112 câu, audio tổng 255 MB**.

| Khu vực / nhóm | Số bài | Số câu mỗi bài | Giọng |
|---|---|---|---|
| General: Beginner | 68 (15 bài cũ `1-01…1-15` + 53 `gen-*`) | 14–19 | Kokoro |
| General: Elementary | 80 (15 cũ `2-xx` + 65) | 14–20 | như trên |
| General: Intermediate | 62 (15 cũ `3-xx` + 47) | 15–20 | như trên |
| General: Upper-intermediate | 40 (15 cũ `4-xx` + 25) | 16–20 | như trên |
| IT: 8 chủ đề (software-development, daily-communication, devops-cloud, job-interview, database-backend, cybersecurity, product-business, ai-technology) | 63 | 13–20 | Kokoro |
| IT: java-backend (`it-java-001…130`) | 130 | 16–22 | Kokoro |

- **Từ vựng (làm lại toàn bộ 443 bài, 2026-12-16/17):** mỗi bài 13–16 mục, gồm 5–8 từ đơn và 6–10 cụm từ. Đủ trường w, pos, ipa, vi, explain, example, exampleVi, collocations. `example` trích nguyên văn từ hội thoại của chính bài. Quy tắc nằm trong `tools/pipeline/WRITING_GUIDE.md` và được `tools/lint.py` kiểm.
- **Nút loa phát âm từ vựng (2026-12-17):** mỗi mục từ vựng có nút loa bên phải. Clip Kokoro af_heart, tốc độ 0.9, lưu ở `public/vocab/<sha1("v1|"+w)[:12]>.mp3` (4.837 clip, khoảng 35 MB), do `tools/build.py` tạo (`--no-vocab-audio` để bỏ qua). Service worker lưu vào cache `vocab-v1`; tải bài thì tải luôn clip từ vựng. Từ Kokoro không biết thì thêm cách đọc vào `VOCAB_SAY` trong build.py. Sửa cách đọc thì phải xoá mp3 của mục đó, vì tên file chỉ tính từ chữ. Đổi giọng thì tăng `VOCAB_FMT` (build.py) cùng `FMT` (vocab-audio.js); không dùng lại `v2` (đã dùng cho thử nghiệm Edge).
- **Đợt 4 (2026-12-16):** nâng cấp 96 bài cũ (giữ id), thêm 123 bài (gen-101…170, it-java-101…130, 23 bài IT chủ đề).
- **Đợt 5 (2026-12-16):** thêm 20 bài General gen-171…190 (5 bài mỗi level), không sửa bài cũ. Kế hoạch và review ở `build_cache/audit/`, `build_cache/reviews/` (chỉ local).
- **Giọng (từ 2026-12-17): toàn bộ 443 bài dùng Kokoro, chỉ các giọng chủ dự án đã nghe và duyệt.** Nữ: af_heart, af_sarah, bf_emma, bf_isabella. Nam: am_adam, am_fenrir, am_liam, am_puck, bm_fable. Không dùng giọng khác, vì chủ dự án thấy chúng rè, khó nghe (af_bella, am_michael, bm_george trước đây; Edge đã thử ở commit `48b87fc` rồi bỏ). 60 bài cũ (chữ kiểu Mỹ) dùng giọng Mỹ; bài giọng Anh giữ giọng Anh. 60 bài cũ đã bỏ `license.audio` ghi tay; lexicon có thêm 17 tên riêng; 3-05 có `say` đọc giờ thành chữ.
- **Edge TTS:** không còn bài nào dùng; code vẫn giữ trong build.py.

## 3. Cấu trúc và cách làm việc

- `content/<area>/<group>/<id>.json`: mỗi bài một file. Schema ở `content/schema/lesson.schema.json`; nhóm khai báo trong `content/<area>/_area.json`.
- `tools/build.py`:
  - kiểm schema, chạy TTS (chỉ những câu mới, có cache theo câu), ghép audio (chỉ những bài đổi);
  - xuất `public/data/catalog.json`, `public/data/packs/*.json`, `public/audio/<id>.<sha8>.mp3` và `public/build-info.js`;
  - tùy chọn `--exclude-group`.
- `tools/lint.py`: kiểm biên tập, trùng lặp và độ giống trong toàn kho, phát âm Kokoro (g2p). Lệnh `lint.py --ids … --no-g2p` chạy nhanh hơn.
- `tools/verify_audio.py`: kiểm audio ↔ chữ bằng Whisper. Report ghi vào `build_cache/reports/verify-latest.json`, mỗi lần chạy ghi đè lên bản trước.
- `tools/e2e_test.mjs`: 109 test chạy Edge headless qua CDP. Cách chạy: `node tools/e2e_test.mjs <outdir>`.
- **Viết bài mới:** theo `tools/pipeline/WRITING_GUIDE.md` (General và IT) và `tools/pipeline/JAVA_GUIDE.md`.
- **Phát âm Kokoro:** sửa trong `tools/pipeline/lexicon.json` (phonemes misaki). Khi chỉ một câu cần đọc khác, thêm trường `say` cho câu đó.
- **Môi trường:**
  - `.venv`: Python 3.13, cho edge-tts, faster-whisper, build.
  - `.venv-tts`: Python 3.12, cho Kokoro, gọi qua `tools/tts_kokoro_worker.py`.
  - Cả hai đều bị gitignore.
- **Cache:** `build_cache/` bị gitignore, trừ `audio_manifest.json`.
  - `build_cache/tts/kokoro/*.wav` và `build_cache/*.mp3` (cache câu Edge): xoá thì phải tạo lại audio, mất nhiều giờ.
  - `build_cache/legacy_v2/`: bản v2 dùng cho test B1. Không có trong git, nên clone mới thì B1 sẽ lỗi.
- **Edge TTS cần mạng; Kokoro chạy local trên CPU, rất chậm:** khoảng 2–3 câu mỗi phút khi chạy song song với việc khác.

## 4. Quy tắc bắt buộc (do chủ dự án đặt)

1. **Không đổi id bài**, không dùng lại id. Vị trí nghe, bài đã tải và sao lưu đều gắn với id.
2. **Không tạo lại audio cũ** ngoài phạm vi được chủ dự án duyệt. Build tự dùng lại audio khi chữ không đổi; báo cáo phải ghi số `reused` và `built`.
3. **Không thêm backend, API hay server.** Không đổi UI hoặc logic nếu task không yêu cầu.
4. **Không ghi PASS cho kiểm thử chưa thực hiện.** Ghi đúng mức: "ASR, không phải tai người", "giả lập, không phải điện thoại thật".
5. **Không làm mất dữ liệu học và không phá offline.** Cache `audio-v1` và `data-v1` không bao giờ bị service worker tự xóa.
6. **Không đổi giấy phép hiện có.** Text tự soạn: CC BY 4.0. Toàn bộ audio là Kokoro, `license.audio` do build.py suy ra: "synthesized with Kokoro-82M (Apache-2.0 weights)".
7. **Commit:** dùng email noreply của chủ repo, không dùng email cá nhân. Chỉ push hoặc deploy khi chủ dự án yêu cầu.
8. **Định dạng file:** file bài General cũ dùng CRLF, indent 1 space, `ensure_ascii=False`. Ghi lại đúng định dạng đó để diff gọn.
9. **Giao tiếp:** chủ dự án viết tiếng Việt và thích trả lời ngắn gọn.

## 5. Lỗi và hạn chế còn tồn (chưa sửa)

**Đã sửa ngày 2026-12-17:**
- it-daily-0009: câu 13 và 15 chuyển về Tuấn, người đang chia sẻ màn hình. gen-118 câu 3 đổi thành "I'm moving house".
- gen-127 câu 4 thêm `say`, Whisper nghe đúng. it-java-117 bỏ `say` "Map Struck"; "MapStruct" đọc theo lexicon.
- IPA "really" đổi /ˈrɪəli/ thành /ˈrɪli/ ở 6 bài. IPA từ vựng giờ thống nhất kiểu Mỹ.
- Lint còn 0 cảnh báo.
- Nhớ vị trí:
  - mở lại app về đúng màn đang xem (danh sách hoặc transcript);
  - nhớ tab và nhóm đã xem dù không phát bài;
  - nhớ vị trí cuộn danh sách, kể cả khi mở bài rồi quay lại;
  - câu đang nghe lưu kèm nội dung câu (`pos.en`), nên khi bài đổi số câu, app vẫn mở lại đúng câu.

**Còn tồn:**
- **Lệch giọng và chính tả:** vài câu do giọng Anh-Anh (bf_emma, bm_george) đọc nhưng viết kiểu Mỹ (neighbor, color, favor, behavior). Không sửa vì đổi chữ sẽ phải tạo lại audio. App thống nhất dùng IPA kiểu Mỹ.
- **Chưa ai nghe bằng tai.** Nên nghe trước:
  - it-java-107 câu 16 "Fair. You're on call";
  - các câu bắt đầu bằng "Hmm" (78 câu; Whisper hay nghe thành "And"/"Um");
  - gen-120 "Oh, tea!";
  - clip từ vựng nullable, upsert, itinerary.
- **Whisper đợt 2, phần 1 (62 bài):** chỉ còn điểm trung bình từng bài (thấp nhất 0,938), mất chi tiết từng câu.
- **Đổi giọng 2026-12-17:** 60 bài cũ sang Kokoro; af_bella→af_sarah, am_michael→am_adam, bm_george→bm_fable. Chưa nghe từng câu bằng tai, mới kiểm bằng Whisper.
- **Vị trí đã lưu trước 2026-12-17:** chưa có `pos.en`, nên 60 bài cũ và 56 bài nâng cấp đợt 4 (đã đổi số câu) vẫn có thể lệch vài câu một lần.
- **App không có:** ôn từ vựng ngắt quãng (flashcard), luyện nói, chấm điểm.
- **Chưa thử trên điện thoại thật.** Nút tai nghe và màn hình khóa thật cũng chưa thử, mới chỉ gọi handler trực tiếp.

## 6. Kết quả kiểm thử gần nhất (2026-12-18)

- **Chuyển toàn bộ sang Kokoro giọng đã duyệt (2026-12-18):**
  - build `0 reused, 443 built` (toàn bộ ghép lại; 3.786 câu Kokoro mới, phần còn lại dùng cache câu), catalog `2026-12-18.221fe03e`, app shell `b191021d1f`, audio 242,1 MB; clip từ vựng 4.837 (v1, lấy từ cache), 0 lỗi;
  - lint 443 bài, 0 lỗi, 0 cảnh báo;
  - e2e 109/109 (giả lập);
  - Whisper đủ 443 bài (ASR, không phải tai người): 12 bài mẫu 211 câu, trung bình 0,990 (`verify-kokoro-sample.json`); 431 bài còn lại 7.901 câu, trung bình 0,989, thấp nhất it-java-007 0,933 (`verify-kokoro-all.json`). 78 câu dưới 0,85, gần hết do Whisper viết số/chữ khác (555-1234, 12th, LongAdder), tên riêng (Khoa, Trang, Linh) và tiếng đệm ("Hmm" nghe thành Who/Whom, "Ha" thành How). Nên nghe bằng tai: gen-064 câu 11 và 16, gen-120 câu 12, it-java-107 câu 16, 2-06 câu 8 (leave/live), gen-130 câu 12, gen-181 câu 9.
- **Sửa tồn đọng (2026-12-17):**
  - lint 443 bài, 0 lỗi, 0 cảnh báo;
  - build: 4 bài tạo lại audio (gen-118, gen-127, it-daily-0009, it-java-117; 6 câu), còn lại reused;
  - Whisper 4 bài đó, trung bình 0,988 (ASR, không phải tai người);
  - e2e 108/108 (giả lập).
- **Đợt 5:** lint 443 bài, 0 lỗi, 8 cảnh báo cũ; build `423 reused, 20 built`, 383 câu Kokoro mới, catalog `2026-12-16.c261d42b`; Whisper 20 bài, 383 câu, trung bình 0,995 (`build_cache/reports/verify-batch5.json`); e2e 84/84.
- **Lint:** 423 bài, 0 lỗi, 8 cảnh báo.
- **Build:** `244 reused, 179 built` (khoảng 2.700 câu tạo mới, 5.030 câu dùng lại). Catalog `2026-12-16.d5edf2b2`, 13 pack, app shell `0a2499ba07`.
- **Whisper (ASR, không phải tai người):** 179 bài mới hoặc đổi audio, 3.345 câu, trung bình 0,989, thấp nhất gen-127 0,93; 34 câu dưới 0,85, chủ yếu do cách viết số. Report: `build_cache/reports/verify-batch4-A.json`, `verify-batch4-B.json`.
- **e2e:** 84/84 (Edge headless, giả lập).
- **Hồ sơ review nội dung:** `build_cache/reviews/` (chỉ có ở máy local).

## 7. Lịch sử ngắn

| Commit | Nội dung |
|---|---|
| `f418d66` | Bản đầu: 60 bài General (Edge) và pilot IT 10 bài (Kokoro) |
| `1c0a610` | Thêm 130 bài (100 General, 30 IT), nút lặp và tốc độ, giao diện responsive |
| `e9be621` | Thêm 100 bài Java Backend |
| `d286a54` | Tab nhóm xuống dòng trên màn từ 600px |
| `cee0cf6` | Sửa 63 lỗi nội dung ở 60 bài cũ |
| `b160f40` | Kéo dài 60 bài cũ lên chuẩn mới (thêm 254 câu) |
| `f82392d` | Dọn file thừa, cập nhật README |
| `eb85c28` | Nâng cấp 96 bài, thêm 123 bài (tổng 423) |
| (đợt 5) | Thêm 20 bài General (tổng 443) |
