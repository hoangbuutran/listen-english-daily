# Listen English Daily (PWA)

Nghe hội thoại tiếng Anh theo level: chạy nền, nghe offline, không quảng cáo.
Hiện có 300 bài (khoảng 8,3 giờ audio): 160 bài General English (Beginner → Upper-intermediate) và 140 bài IT English (8 chủ đề + 100 bài Java Backend).

- **Triển khai, cập nhật, rollback, cài lên điện thoại:** [DEPLOY.md](DEPLOY.md)
- **Checklist kiểm thử (đã / chưa kiểm):** [TESTING.md](TESTING.md)
- **Hướng dẫn viết bài mới:** [tools/pipeline/WRITING_GUIDE.md](tools/pipeline/WRITING_GUIDE.md), [tools/pipeline/JAVA_GUIDE.md](tools/pipeline/JAVA_GUIDE.md)

## Kiến trúc (v3)

```
content/
  schema/lesson.schema.json        schema của 1 bài (bắt buộc khi build)
  <area>/_area.json                khu vực + nhóm (general: level; it: chủ đề)
  <area>/<group>/<id>.json         MỖI BÀI MỘT FILE: người nói + giọng, câu en/vi, từ vựng, nguồn, giấy phép, rev
tools/
  build.py                         kiểm schema → TTS (chỉ câu mới) → ghép audio (chỉ bài đổi) → xuất public/
  verify_audio.py                  kiểm audio ↔ chữ bằng Whisper
  lint.py                          kiểm biên tập, trùng lặp toàn kho, phát âm Kokoro
  e2e_test.mjs                     108 test trình duyệt
  pipeline/                        hướng dẫn viết bài + lexicon phát âm Kokoro
public/                            app tĩnh — deploy nguyên thư mục này
  index.html, app.css, sw.js
  build-info.js                    (tự sinh) version app + danh sách file cho service worker
  js/main.js                       khởi động, migrate
  js/player.js                     engine phát: 1 <audio>, mốc câu, lặp, tốc độ, hàng đợi, Media Session
  js/offline.js                    bài đã tải: IndexedDB (dữ liệu) + Cache Storage (mp3), cập nhật an toàn
  js/content.js                    catalog + pack, catalog dự phòng
  js/db.js                         IndexedDB + migration
  js/store.js                      cài đặt (localStorage) + migration
  js/log.js, backup.js, ui.js, util.js
  data/catalog.json                (tự sinh) danh mục nhẹ, tải khi mở app
  data/packs/<area>-<group>.<hash>.json   (tự sinh) transcript + từ vựng, tải khi mở bài
  audio/<id>.<sha8>.mp3            (tự sinh) tên file đổi khi audio đổi
```

**Bất biến quan trọng**
- `id` bài không bao giờ đổi hoặc dùng lại. Vị trí nghe, bài đã tải, yêu thích… đều gắn với id.
- Giọng đọc lưu trong file bài (`speakers.X.voice`), nên thêm bài không làm đổi audio bài khác.
- Bài đã tải giữ bản chụp transcript khớp với audio của nó. Bản mới chỉ thay thế khi đã tải xong.
- Cache `audio-v1` (bài đã tải) và `data-v1` không bao giờ bị service worker tự xóa.
- Nội dung tự soạn: giấy phép **CC BY 4.0** (`license.text`). Audio có giấy phép riêng (`license.audio`), `build.py` tự suy ra từ engine TTS. Từ 2026-12-17 toàn bộ 443 bài (và clip phát âm từ vựng) dùng edge-tts, nên audio **không** thuộc CC BY 4.0 và quyền phát hành lại chưa rõ ràng. `sources` (tài liệu tham khảo bên thứ ba) ghi giấy phép riêng của từng nguồn, không gộp vào CC BY 4.0.

## Build
```
python -m venv .venv
.venv\Scripts\python -m pip install edge-tts imageio-ffmpeg faster-whisper jsonschema
.venv\Scripts\python tools\build.py --check   # chỉ kiểm schema
.venv\Scripts\python tools\lint.py --area it  # kiểm biên tập + phát âm Kokoro (lỗi => exit 1)
.venv\Scripts\python tools\build.py           # build (chỉ sinh lại phần thay đổi)
.venv\Scripts\python tools\verify_audio.py --area it   # kiểm audio bằng Whisper
.venv\Scripts\python tools\pilot_report.py --area it   # bảng chất lượng từng bài
node tools\e2e_test.mjs e2e-out               # test trình duyệt (Edge/Chrome)
```

### TTS Kokoro (từ 2026-12-17 không bài nào dùng; mọi bài dùng edge-tts)
Kokoro cần Python 3.12 (gói `kokoro` chưa hỗ trợ 3.13) nên chạy trong venv riêng `.venv-tts`, gọi qua `tools/tts_kokoro_worker.py`:
```
uv venv .venv-tts --python 3.12
uv pip install --python .venv-tts kokoro==0.9.4 soundfile
uv pip install --python .venv-tts https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl
```
- Giọng ghi trong bài dạng `kokoro:af_heart`. Tốc độ 0.95 (`KOKORO_SPEED`), nằm trong khóa audio.
- Fallback espeak-ng (GPL) **tắt**. Từ G2P không biết => lint/build báo lỗi, không im lặng nuốt từ. Thêm phiên âm vào `tools/pipeline/lexicon.json` (cú pháp phoneme misaki). Lexicon chỉ áp dụng cho text gửi TTS; transcript hiển thị không đổi. Sửa lexicon => chỉ các câu chứa từ đó bị sinh lại.
- Từ viết hoa tách rời kiểu `A M`, `A Z` bị đọc thành mạo từ "uh": viết liền `AM`, `AZ` (lint chặn).
- Cache từng câu: `build_cache/tts/kokoro/<hash>.wav`; thời gian sinh từng câu: `build_cache/tts/synth_times.json`; báo cáo build: `build_cache/reports/`.

## Chạy thử trên máy tính
```
cd public
python -m http.server 8765
```
Mở http://localhost:8765
