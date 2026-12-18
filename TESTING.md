# Checklist kiểm thử

Ký hiệu: ✅ đã kiểm thử tự động, đạt · ⬜ **chưa kiểm thử được**, cần làm trên điện thoại thật · ⚠️ hạn chế đã biết

Lệnh: `node tools/e2e_test.mjs <thư-mục-kết-quả>`. Test tự bật/tắt web server riêng, tự đổi bản build được phục vụ, tự làm chậm hoặc ẩn file.
**Lần chạy gần nhất (2026-12-15, bản 300 bài gồm 100 bài Java Backend): 84/84 đạt.** Môi trường: Edge headless trên Windows, màn hình giả lập 390×844. **Không phải điện thoại thật.**

## Đợt 2 (130 bài) và đợt 3 (100 bài Java Backend)

| Test | Kết quả |
|---|---|
| Lint toàn thư viện 300 bài (trùng lặp/độ giống toàn kho, số câu, từ vựng, IPA, phát âm Kokoro) | ✅ 0 lỗi, 40 cảnh báo (đều thuộc bài cũ) |
| Build: `200 reused, 100 built`; 70 audio gốc và 130 audio đợt 2 không đổi (git không ghi nhận sửa/xóa file mp3 nào) | ✅ (chạy thật) |
| 100 bài Java: 14–22 câu, đủ bản dịch, từ vựng có IPA, file audio tồn tại, mốc t0/t1 tăng dần, thời lượng khớp catalog | ✅ 0 lỗi |
| e2e bản 200 bài (đợt 2) và bản 300 bài (đợt 3), gồm tải offline và tắt server | ✅ 84/84 mỗi bản |
| Whisper đợt 2, phần 2 (68 bài, 1227 câu): TB 0,991, 7 câu < 0,85 | ✅ (ASR, **không phải tai người**) |
| Whisper đợt 2, phần 1 (62 bài): chỉ còn điểm TB từng bài (thấp nhất 0,938), mất chi tiết từng câu do bị ngắt | ⚠️ |
| Whisper 100 bài Java (1985 câu): TB 0,982, 18 câu < 0,85 (phần lớn do ASR tách tên lớp như LongAdder, ConcurrentHashMap) | ✅ (ASR) |
| Nghe bằng tai các câu điểm thấp, ví dụ "Sure, Linh" ở it-daily-0005 | ⬜ chưa |

## Rà soát 60 bài General đời đầu (2026-12-15)

| Test | Kết quả |
|---|---|
| Review nội dung 60 bài (4 reviewer, mỗi người một level; chi tiết trong `build_cache/reviews/legacy-*.json`) | ✅ 31 bài 5/5, 26 bài 4/5, 3 bài 3/5; 5 lỗi thật, 51 lỗi nhỏ |
| Sửa 63 chỗ ở 34 bài (5 lỗi thật + các lỗi logic, diễn đạt, xưng hô, IPA); không sửa mục từ vựng sang dạng chia động từ | ✅ |
| Build: chỉ 23 bài có câu tiếng Anh đổi được sinh lại audio (27 câu Edge TTS); 277 bài còn lại `reused` | ✅ (chạy thật) |
| Whisper 60 bài trước khi sửa (686 câu): TB 0,989, 8 câu < 0,85 (đều do ASR ghi số/viết tắt khác) | ✅ (ASR) |
| Whisper 23 bài sau khi sinh lại (264 câu): TB 0,993, 2 câu < 0,85 (câu không đổi, ASR ghi số) | ✅ (ASR) |
| B1 migrate v2: bài không đổi nội dung được chuyển sang v3; bài đã đổi giữ nguyên audio v2 cũ, không xóa | ✅ (test sửa theo nội dung thật, không còn giả định 15/15) |
| e2e bản sau khi sửa | ✅ 84/84 |
| Kéo dài 60 bài cũ lên chuẩn mới: thêm 254 câu (Beginner 14–16, Elementary 15, Intermediate 16–18, Upper 16–18); kiểm bằng máy: mọi câu cũ còn nguyên và đúng thứ tự, câu mới trong giới hạn số từ, người nói/giọng không đổi | ✅ |
| Review độc lập câu mới (2 reviewer; `build_cache/reviews/legacy-extend-*.json`): 54/60 bài đạt, 6 bài sửa 7 câu mới | ✅ |
| Build: 254 câu Edge TTS mới, 60 bài ghép lại, 240 bài khác `reused`; lint 300 bài 0 lỗi | ✅ (chạy thật) |
| Whisper 60 bài sau khi kéo dài (942 câu): TB 0,992, 10 câu < 0,85 (đều do ASR ghi số/viết tắt khác) | ✅ (ASR) |
| e2e: test migrate v2 không còn giả định bài v2 chưa đổi; phát offline sau nâng cấp dùng bài offline có thật | ✅ 84/84 |
| Vị trí "nghe tới câu" đã lưu của bài bị chèn câu ở giữa có thể lệch vài câu (bài vẫn đúng) | ⚠️ hạn chế đã biết |

## Nút điều khiển: Lặp bài / Lặp câu / Tốc độ (B11)

Hai nút bật/tắt riêng và một ô chọn tốc độ (0.5x đến 1.5x, mỗi mức cách nhau 0.05: 0.9x, 0.95x, 1.0x, 1.05x…). Khi cả hai nút cùng bật, lặp câu được ưu tiên. Cả hai tắt thì app tự chuyển sang bài kế tiếp, như mặc định cũ. Chế độ cũ "dừng khi hết bài" không còn nút; nếu máy đang lưu chế độ đó, app chuyển nó thành phát liên tục.

| Test | Kết quả |
|---|---|
| Ô tốc độ có đúng 6 mức; chọn mức nào cũng áp dụng ngay (`playbackRate`), kể cả khi đang phát | ✅ |
| Bật/tắt Lặp bài độc lập, hiện BẬT/TẮT; hết bài thì phát lại đúng bài đó | ✅ |
| Bật/tắt Lặp câu độc lập, hiện BẬT/TẮT; hết câu thì quay lại đầu câu đó | ✅ |
| Bật cả hai, tắt một, bấm qua lại nhiều lần: trạng thái nút luôn khớp chế độ phát | ✅ |
| Mở lại app: giữ trạng thái lặp và tốc độ | ✅ |
| Màn 320px và 390px: 3 nút không tràn, không chồng nhau, mỗi nút ≥ 80×48px | ✅ (giả lập) |
| Bấm thật bằng ngón tay trên điện thoại | ⬜ chưa |

## Giai đoạn 1: vùng IT + audio Kokoro

| Test | Kết quả |
|---|---|
| B10: có tab General/IT; chỉ hiện nhóm có bài; liệt kê đủ 10 bài IT | ✅ |
| B10: phát audio Kokoro; tên người nói ở mỗi câu; chuyển câu | ✅ |
| B10: giấy phép audio (Kokoro) tách khỏi giấy phép text (CC BY 4.0) | ✅ |
| B3 sửa: bỏ so cứng "60 bài", so với số bài của catalog build | ✅ |
| Build lại không đổi: `70 reused, 0 built, 0 sentences synthesized`; 60 bài cũ luôn `reused` | ✅ (chạy thật) |
| Whisper 165 câu IT: TB 0,992, 0 câu < 0,85 | ✅ (ASR, **không phải tai người**) |
| Nghe thử giọng và phát âm bằng tai | ⬜ chưa: cần người nghe |
| Vùng IT trên điện thoại thật | ⬜ chưa |

## Giai đoạn 0 (v3): test mới

| Nhóm | Test | Kết quả |
|---|---|---|
| B1 Nâng cấp v2 → v3 | Chạy app v2 thật (`build_cache/legacy_v2`): tải level 1, nghe 3-05 tới câu 7. Sau đó deploy v3 và reload | |
| | Vị trí nghe `{lv,ls}` của v2 → id bài `3-05`, đúng câu 7 | ✅ |
| | 15 bài offline của v2 (và 1 bài đã nghe) chuyển thành bản tải v3, **không tải lại** (đổi khóa cache, cùng bytes) | ✅ |
| | Không còn khóa cache kiểu v2 `?v=` | ✅ |
| | Nhật ký v2 (localStorage) chuyển sang IndexedDB | ✅ |
| | Cài đặt đánh dấu schema 3, giữ bản sao vị trí cũ (`migrated.pos.v2`) | ✅ |
| | Cache shell v2 được dọn, cache audio giữ nguyên | ✅ |
| | Tắt server: bài tải từ thời v2 vẫn phát offline | ✅ |
| B2 Cập nhật nội dung | Bản build kế tiếp sửa bài 1-02 (chữ mới, file audio mới): app nhận biết có cập nhật | ✅ |
| | File audio mới chưa tải được (404): **vẫn phát bản đã tải cũ**, audio và chữ khớp nhau | ✅ |
| | Tải được: bản tải được thay bằng bản mới (hash, audio, chữ) | ✅ |
| | File audio cũ được dọn khỏi cache, file mới có trong cache | ✅ |
| | Bài không đổi (1-01) không bị tải lại | ✅ |
| B3 Rollback | `catalog.json` mới bị hỏng: app dùng catalog tốt gần nhất và vẫn chạy | ✅ |
| | Nhật ký ghi "dùng catalog dự phòng" | ✅ |
| | Catalog sửa xong: app quay về catalog từ mạng | ✅ |
| B4 Sao lưu / khôi phục | Dữ liệu IndexedDB còn sau reload | ✅ |
| | File sao lưu có cài đặt, dữ liệu học và danh sách bài đã tải | ✅ |
| | Khôi phục: cài đặt và dữ liệu học trở lại | ✅ |
| | File sai định dạng bị từ chối, dữ liệu không bị đổi | ✅ |
| B5 Bộ nhớ | Không đủ bộ nhớ: từ chối tải, báo dung lượng cần, không ghi gì | ✅ (con số bộ nhớ trống được **giả lập trong trang**, vì DevTools không giả lập được quota trên Edge headless; đã thử và xác nhận) |
| | Hủy tải giữa chừng: dừng lại, giữ các bài đã tải xong (14 bài cần tải, dừng sau 9) | ✅ |
| B6 Media Session | Metadata màn hình khóa đúng tên bài | ✅ |
| | Handler pause/play, next/previous (chuyển bài), tua tới (câu sau) | ✅ (gọi trực tiếp handler; **chưa test nút thật trên tai nghe hay màn khóa**) |
| B7 Lặp câu 1.5x | Không phát lọt sang câu sau (lấy mẫu vị trí phát mỗi 100 ms trong 4 s) | ✅ (khi màn hình bật; chạy nền chỉ dựa vào `timeupdate`, **chưa test trên máy thật**) |
| B8 Bố cục | 320×640 và 768×1024: không tràn ngang, nút Play nằm trong màn hình | ✅ |
| B9 Service worker | Tên cache shell = version build tự sinh | ✅ |
| | Không có lỗi JavaScript trong toàn bộ kịch bản | ✅ |

Audio của 60 bài **không bị sinh lại** khi chuyển sang v3: `build.py` báo `60 reused, 0 built`, và so từng byte với bản v2 thì giống hệt cả 60 file.

## A. Hồi quy: 31 test của v2 (chạy lại trên v3, đều đạt)

| # | Chức năng | Kết quả |
|---|---|---|
| 1 | Trang chủ hiển thị level và bài, không tràn ngang | ✅ |
| 2 | Service worker cài và điều khiển trang | ✅ |
| 3 | Chạm bài → phát, câu đang đọc được tô sáng | ✅ |
| 4 | Câu sau / câu trước (nhảy đúng đầu câu) | ✅ |
| 5 | Chạm câu → xổ nghĩa tiếng Việt | ✅ |
| 6 | Lặp câu (hết câu quay lại đầu câu) | ✅ |
| 7 | Lặp bài (hết bài phát lại từ đầu) | ✅ |
| 8 | Lặp tất cả: tự sang bài kế, hết level sang level kế | ✅ |
| 9 | Không lặp: dừng khi hết bài | ✅ |
| 10 | Tốc độ 0.5x → 1.5x, giữ cao độ (`preservesPitch`) | ✅ (thuộc tính bật; chất lượng giọng ở 0.5x chưa nghe bằng tai trên điện thoại) |
| 11 | Đóng app, mở lại → đúng bài, đúng câu; bấm phát tiếp từ câu đó | ✅ |
| 12 | Tải riêng 1 level, hiển thị số bài + MB đã tải | ✅ |
| 13 | Màn Cài đặt hiển thị tổng dung lượng / từng level | ✅ |
| 14 | **Tắt hẳn web server** → app vẫn mở, bài đã tải phát được, tua tới cuối vẫn phát | ✅ |
| 15 | Offline: bài chưa tải không phát và báo lỗi | ✅ |
| 16 | Xóa audio 1 level (cache thật sự trống) | ✅ |
| 17 | Chế độ sáng / tối / tự động | ✅ |
| 18 | Đổi cỡ chữ | ✅ |
| 19 | Nút điều khiển ≥ 56px, Play 80px, nằm nửa dưới màn hình | ✅ |
| 20 | Không lỗi JavaScript trong toàn bộ kịch bản | ✅ |
| 21 | Nhật ký phát ghi sự kiện | ✅ |
| 22 | Nội dung: rà soát chính tả / bản dịch 60 bài (≈140 chỗ đã sửa) | ✅ (rà bằng AI, chưa có người bản ngữ duyệt) |
| 23 | Audio khớp chữ từng câu: nhận dạng giọng nói (Whisper small.en) trên audio thật, gán từng từ vào câu theo đúng mốc thời gian app dùng để tô sáng / lặp câu | ✅ 686/686 câu, độ khớp trung bình 0.987. 11 câu dưới ngưỡng đã xem từng câu: 10 chỉ khác cách viết (số "555-1234", "Here's"/"Here is", "o'clock"), 1 câu (4-09 câu 13) Whisper bỏ sót ở cuối file, cắt riêng câu đó ra nhận dạng thì khớp 100%. Không câu nào thiếu, mất đoạn hay lệch mốc thời gian. |

## B. CHƯA kiểm thử — cần làm trên điện thoại thật

Không có điện thoại kết nối với máy phát triển, nên các mục dưới đây **chưa được kiểm chứng**. App có **Nhật ký phát** (⚙ Cài đặt → Nhật ký phát) ghi lại giờ, trạng thái `[nền]`/`[mở]`, bài, câu, lệnh tai nghe và lỗi, để bạn tự kiểm tra rồi đọc lại.

Chuẩn bị: cài app lên màn hình chính, ⚙ → Tải tất cả, ⚙ → Xóa nhật ký, chế độ lặp = **Lặp tất cả**.

| # | Kịch bản | Cách kiểm | Đạt khi nhật ký có… | Kết quả |
|---|---|---|---|---|
| B1 | Khóa màn hình khi đang phát | Phát, bấm nút nguồn, nghe 2 phút | `[nền] màn hình tắt` rồi không có `dừng` | ⬜ |
| B2 | Chuyển sang app khác (Zalo, YouTube không phát) | Phát, mở app khác 2 phút | như B1 | ⬜ |
| B3 | Tự sang bài khi đang khóa màn hình | Khóa máy, nghe qua hết 2–3 bài | nhiều dòng `[nền] tự chuyển bài → x-yy` | ⬜ |
| B4 | Tắt màn hình 30–60 phút | Đi bộ/chạy 30–60 phút | `tự chuyển bài` đều đặn suốt thời gian đó, không có `LỖI phát` | ⬜ |
| B5 | Tai nghe Bluetooth Play/Pause | Bấm nút tai nghe | `lệnh ngoài: pause` / `lệnh ngoài: play` | ⬜ |
| B6 | Tai nghe Next / Previous | Bấm đúp / bấm ba (tùy tai nghe) | `lệnh ngoài: next` / `previous` + `→ bài mới` | ⬜ |
| B7 | Điều khiển trên màn hình khóa / thanh thông báo | Dùng nút trên màn khóa | như B5, B6 | ⬜ |
| B8 | Mất Internet thật | Bật chế độ máy bay, mở app, nghe 2–3 bài | không có `LỖI audio` | ⬜ |
| B9 | Tháo tai nghe khi đang phát | Rút/ngắt BT | `dừng` (hành vi mong muốn: tự dừng) | ⬜ |
| B10 | Cuộc gọi đến khi đang nghe | Gọi vào máy | `dừng`, sau cuộc gọi bấm phát tiếp được | ⬜ |
| B11 | iPhone: các mục B1–B8 | như trên | như trên | ⬜ |

Nếu một mục không đạt: ⚙ → Nhật ký phát → **Sao chép** và gửi lại để sửa.

## C. Hạn chế đã biết / rủi ro

- ⚠️ **Android, chế độ tiết kiệm pin** (đặc biệt Xiaomi, Oppo, Realme, Vivo, Samsung "Tối ưu hóa pin"): có thể dừng Chrome chạy nền sau một thời gian. Cách xử lý: đặt Pin của Chrome = *Không hạn chế* (xem DEPLOY.md).
- ⚠️ **iPhone**: Safari đôi khi không cho tự phát bài kế tiếp khi màn hình đang khóa (giới hạn của iOS với web app). Khi đó bật chế độ **Lặp bài** để nghe một bài lặp lại, hoặc mở máy bấm bài tiếp.
- ⚠️ **iPhone**: iOS có thể xóa dữ liệu offline của web app nếu vài tuần không mở.
- ⚠️ Nút Next/Previous của tai nghe = **chuyển bài**; nút tua (nếu tai nghe/màn khóa có) = **câu trước/câu sau**.
- ⚠️ Giọng đọc là AI (Microsoft neural TTS), không phải người thật; ngữ điệu hội thoại đôi chỗ hơi đều.
- ⚠️ Bản dịch được rà bằng AI, chưa có người duyệt.
