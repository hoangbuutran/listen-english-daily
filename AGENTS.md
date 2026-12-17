# AGENTS.md: ghi chú bàn giao cho AI/agent làm tiếp dự án

Cập nhật: 2026-12-16 · commit trước đợt 4: `f82392d` · nhánh `main`.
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
- Phát: tô sáng câu đang đọc, chạm để nhảy câu. Nút Lặp bài, Lặp câu và ô Tốc độ (0.5x–1.5x).
- Offline: tải theo level hoặc tải tất cả, cập nhật bài an toàn.
- Nhớ vị trí nghe (bài + câu + giây) và mở lại đúng tab/nhóm của bài đó.
- Sao lưu và khôi phục, dark mode, cỡ chữ, Media Session cho màn hình khóa.

## 2. Có gì (số liệu thật, 2026-12-16)

Có **443 bài, khoảng 11,8 giờ audio, 8.112 câu, audio tổng 255 MB**.

| Khu vực / nhóm | Số bài | Số câu mỗi bài | Giọng |
|---|---|---|---|
| General: Beginner | 68 (15 bài cũ `1-01…1-15` + 53 `gen-*`) | 14–19 | bài cũ: Edge; bài mới: Kokoro |
| General: Elementary | 80 (15 cũ `2-xx` + 65) | 14–20 | như trên |
| General: Intermediate | 62 (15 cũ `3-xx` + 47) | 15–20 | như trên |
| General: Upper-intermediate | 40 (15 cũ `4-xx` + 25) | 16–20 | như trên |
| IT: 8 chủ đề (software-development, daily-communication, devops-cloud, job-interview, database-backend, cybersecurity, product-business, ai-technology) | 63 | 13–20 | Kokoro |
| IT: java-backend (`it-java-001…130`) | 130 | 16–22 | Kokoro |

- **Từ vựng (làm lại toàn bộ 443 bài, 2026-12-16/17):** mỗi bài 13–16 mục, gồm 5–8 từ đơn và 6–10 cụm từ. Đủ trường w, pos, ipa, vi, explain, example, exampleVi, collocations. `example` trích nguyên văn từ hội thoại của chính bài. Quy tắc nằm trong `tools/pipeline/WRITING_GUIDE.md` và được `tools/lint.py` kiểm.
- **Nút loa phát âm từ vựng (2026-12-17):** mỗi mục từ vựng có nút loa bên phải. Clip Kokoro af_heart, tốc độ 0.9, lưu ở `public/vocab/<sha1("v1|"+w)[:12]>.mp3` (4.837 clip, khoảng 35 MB), do `tools/build.py` tạo (`--no-vocab-audio` để bỏ qua). Service worker lưu vào cache `vocab-v1`; tải bài thì tải luôn clip từ vựng. Từ Kokoro không biết thì thêm cách đọc vào `VOCAB_SAY` trong build.py (không sửa lexicon.json để khỏi đổi audio hội thoại). Sửa cách đọc thì phải xoá mp3 của mục đó, vì tên file chỉ tính từ chữ.
- **Đợt 4 (2026-12-16):** nâng cấp 96 bài cũ (giữ id), thêm 123 bài (gen-101…170, it-java-101…130, 23 bài IT chủ đề).
- **Đợt 5 (2026-12-16):** thêm 20 bài General gen-171…190 (5 bài mỗi level), không sửa bài cũ. Kế hoạch và review ở `build_cache/audit/`, `build_cache/reviews/` (chỉ local).
- **Giọng Edge (`edge:en-US-*`):** chỉ dùng cho 60 bài General cũ, id dạng `N-NN`.
- **Giọng Kokoro:** dùng cho mọi bài còn lại. Nữ: af_heart, af_bella, bf_emma. Nam: am_michael, am_fenrir, am_puck, bm_george.

## 3. Cấu trúc và cách làm việc

- `content/<area>/<group>/<id>.json`: mỗi bài một file. Schema ở `content/schema/lesson.schema.json`; nhóm khai báo trong `content/<area>/_area.json`.
- `tools/build.py`:
  - kiểm schema, chạy TTS (chỉ những câu mới, có cache theo câu), ghép audio (chỉ những bài đổi);
  - xuất `public/data/catalog.json`, `public/data/packs/*.json`, `public/audio/<id>.<sha8>.mp3` và `public/build-info.js`;
  - tùy chọn `--exclude-group`.
- `tools/lint.py`: kiểm biên tập, trùng lặp và độ giống trong toàn kho, phát âm Kokoro (g2p). Lệnh `lint.py --ids … --no-g2p` chạy nhanh hơn.
- `tools/verify_audio.py`: kiểm audio ↔ chữ bằng Whisper. Report ghi vào `build_cache/reports/verify-latest.json`, mỗi lần chạy ghi đè lên bản trước.
- `tools/e2e_test.mjs`: 102 test chạy Edge headless qua CDP. Cách chạy: `node tools/e2e_test.mjs <outdir>`.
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
6. **Không đổi giấy phép hiện có.** Text tự soạn: CC BY 4.0. Audio Edge của 60 bài cũ không thuộc CC BY. Audio Kokoro ghi "synthesized with Kokoro-82M (Apache-2.0 weights)".
7. **Commit:** dùng email noreply của chủ repo, không dùng email cá nhân. Chỉ push hoặc deploy khi chủ dự án yêu cầu.
8. **Định dạng file:** file bài General cũ dùng CRLF, indent 1 space, `ensure_ascii=False`. Ghi lại đúng định dạng đó để diff gọn.
9. **Giao tiếp:** chủ dự án viết tiếng Việt và thích trả lời ngắn gọn.

## 5. Lỗi và hạn chế còn tồn (chưa sửa)

**Nội dung:**
- **Lệch giọng và chính tả:** vài bài Kokoro dùng giọng Anh-Anh (bf_emma, bm_george) nhưng chữ và IPA theo kiểu Mỹ. Một số bài đợt 2 ghi IPA chưa thống nhất giữa /ɔː/ và /ɑː/.
- **Lint còn 8 cảnh báo:** chủ yếu là mục từ vựng ở dạng gốc trong khi bài dùng dạng chia hoặc tách (ví dụ "try on" so với "try it on"). Đây là cố ý, không phải lỗi.

**Audio:**
- **Whisper (ASR):** mọi bài đều đạt, độ khớp trung bình 0,98–0,99. Các câu dưới 0,85 chủ yếu do ASR viết số khác hoặc tách tên lớp Java.
- **Chưa ai nghe bằng tai.** Câu nên nghe trước: gen-127 câu 4 "Sure. It's Khoa." (Whisper nghe "Juridz Kwa"), it-java-107 câu 16 "Fair. You're on call", các câu bắt đầu bằng "Hmm" (gen-126, 133, 163), gen-120 "Oh, tea!". Kokoro đọc "MapStruct" thành "Map Struck".
- **Whisper đợt 2, phần 1 (62 bài):** chỉ còn điểm trung bình từng bài (thấp nhất 0,938), mất chi tiết từng câu.
- **Giấy phép audio Edge:** quyền dùng giọng Microsoft Edge cho 60 bài cũ chưa rõ ràng. Muốn sạch giấy phép thì phải tạo lại 60 bài đó bằng Kokoro; cần chủ dự án duyệt vì sẽ đổi audio cũ.

**App:**
- **Nhớ vị trí chưa đủ:**
  - Mở lại app luôn về màn danh sách bài, không về màn transcript.
  - Tab hay nhóm chỉ xem lướt mà không phát bài thì không được nhớ.
  - Vị trí cuộn không được lưu.
  - 60 bài cũ và 56 bài nâng cấp đợt 4 đổi số câu, nên vị trí "nghe tới câu" đã lưu trước đó có thể lệch vài câu.
- **App không có:** ôn từ vựng ngắt quãng (flashcard), luyện nói, chấm điểm.
- **Chưa thử trên điện thoại thật.** Nút tai nghe và màn hình khóa thật cũng chưa thử, mới chỉ gọi handler trực tiếp.

## 6. Kết quả kiểm thử gần nhất (2026-12-16)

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
