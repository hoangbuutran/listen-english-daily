# Báo cáo Giai đoạn 1: Kokoro + pipeline + 10 bài pilot IT

Ngày 2026-12-14. Bảng chất lượng theo từng bài do `tools/pilot_report.py` sinh từ dữ liệu thật của pipeline (build, lint, verify, review). Không có số liệu nào nhập tay.

## 0. Tóm tắt

| Hạng mục | Kết quả | Cách kiểm |
|---|---|---|
| Kokoro: giấy phép | Dùng được để phát hành công khai (mục 1) | Đọc model card, repo và PyPI |
| Kokoro: phát âm 10 thuật ngữ yêu cầu | 8/10 đọc đúng sẵn. **Kubernetes** và **PostgreSQL** bị nuốt hoặc đọc sai nếu không có lexicon; có lexicon thì cả 10 đúng | g2p + Whisper (mục 2) |
| Kokoro: hiệu năng | CPU, tốc độ sinh khoảng 0,5–0,9× thời lượng audio. 160 câu (20 phút audio) sinh trong 689 s | Đo thật |
| Pipeline | schema → lint → lexicon → TTS từng câu có cache → ghép → Whisper verify → báo cáo | Chạy thật trên 70 bài |
| Không sinh lại khi không đổi | Build lần 2: `70 reused, 0 built, 0 sentences synthesized` | Chạy thật |
| 60 bài cũ | Không đổi audio, không đổi nội dung: `general: reused 60` ở mọi lần build | build report |
| 10 bài pilot | 165 câu, 12–20 câu/bài, 7–10 từ vựng/bài, lint 0 lỗi 0 cảnh báo | lint |
| Audio pilot (ASR) | Độ khớp trung bình 0,992; không câu nào dưới 0,85 | Whisper small.en |
| Review độc lập | 10/10 bài đã review và sửa. Điểm 4–5/5 ở cả 3 tiêu chí. Reviewer phát hiện 2 lỗi kỹ thuật thật và 3 lỗi TTS (mục 5) | agent review riêng, không phải agent viết bài |
| Test hồi quy | **69/69 đạt** (62 cũ + 7 test mới cho vùng IT). chạy 2 lần liên tiếp đều đạt | e2e Edge headless |
| **Tôi chưa nghe audio bằng tai** | Tôi không có loa hoặc tai. Mọi đánh giá phát âm đều dựa trên g2p và ASR. **Bạn cần nghe thử** (mục 7) | — |

## 1. Giấy phép từng thành phần

| Thành phần | Giấy phép | Có phát hành kèm app? | Ghi chú |
|---|---|---|---|
| Kokoro-82M (weights, hexgrad) | Apache-2.0 | Không (chỉ dùng lúc build) | Model card không đặt hạn chế nào cho audio sinh ra. Dữ liệu train theo model card: nguồn permissive, public domain, Apache/MIT, CC BY, cùng audio tổng hợp từ TTS đóng |
| Voice packs (af_heart…) | Không có file giấy phép riêng; nằm trong repo Apache-2.0 | Không | VOICES.md không ghi giấy phép riêng |
| `kokoro` 0.9.4 (PyPI) | Apache-2.0 | Không | Cần Python <3.13, nên dùng venv riêng `.venv-tts` (3.12) |
| `misaki` (G2P) | Apache-2.0 | Không | |
| espeak-ng | GPL-3.0+ | Không | Có cài kèm làm dependency nhưng **đã tắt**: `fallback=None`. Không gọi, không phát hành |
| spaCy `en_core_web_sm` 3.8.0 | spaCy là MIT; **chưa xác minh giấy phép của model** | Không | Chỉ dùng lúc build để tách từ |
| Audio sinh ra | Pack ghi: "Speech synthesized by this project with Kokoro-82M (Apache-2.0 weights)… No third-party recording is used." | Có | **Chưa ghi CC BY 4.0 cho audio**: chờ bạn quyết (mục 8) |
| Text bài IT | CC BY 4.0 (`license.text`) | Có | Tự soạn |
| Nguồn tham khảo (`sources`) | Ghi riêng từng nguồn: CC BY 4.0, CC BY-SA, PostgreSQL License, hoặc "All rights reserved — reference only" | Chỉ là link | Chỉ dùng để kiểm tra kiến thức. Không chép câu nào từ nguồn |

`license.audio` không còn ghi tay trong bài mới: `build.py` suy ra từ engine. Lint báo lỗi nếu bài IT tự ghi `license.audio`. 60 bài cũ giữ dòng edge-tts như trước.

## 2. Đánh giá Kokoro

- **Giọng dùng:** nữ af_heart, af_bella, bf_emma (Anh); nam am_michael, am_fenrir, am_puck, bm_george (Anh). VOICES.md tự chấm af_heart A, af_bella A-, bf_emma B-, các giọng am_* C+, bm_george C. **Giọng nam được chấm thấp hơn giọng nữ.** Ba giọng nam Mỹ đều được dùng, nên bạn cần nghe để chọn.
- **10 thuật ngữ yêu cầu (g2p không có lexicon):**
  - Đọc đúng sẵn: asynchronous, repository, middleware, scalability, concurrency, latency, deployment, infrastructure.
  - Kubernetes: G2P không biết từ này. Mặc định Kokoro **nuốt luôn từ**, không báo gì.
  - PostgreSQL: chỉ đọc "…SQL".
  - Cũng sai: JSON (đánh vần J-S-O-N), AWS (đọc "awz"), DevOps, Redis, nginx, npm.
- **Whisper, 10 câu thử × 7 giọng, không lexicon:** trung bình 0,97 (bm_george 0,956). Mọi giọng mất "Kubernetes"; "PostgreSQL" ra "SQL"; "AWS" ra "OZ".
- **Có lexicon** (`tools/pipeline/lexicon.json`, 37 mục): 10/10 câu khớp 1,0 với af_heart và am_michael.
- **Biện pháp bắt buộc trong pipeline:**
  - Tắt fallback và đánh dấu từ lạ bằng `❓`.
  - Lint và build **báo lỗi, dừng** khi gặp từ G2P không biết. Không có chuyện im lặng nuốt từ.
- **Lỗi TTS tìm thấy khi làm pilot** (nay lint đã chặn hoặc lexicon đã xử lý):
  - Chữ cái viết tách "A M" và "A Z" bị đọc thành mạo từ "uh". Viết liền "AM" hoặc "AZ" thì đúng.
  - "NAT" bị đánh vần N-A-T.
  - "read replica" đọc thành "red".
  - "How live does live tracking": chữ "live" thứ hai bị đọc như động từ.
  - "EXPLAIN ANALYZE" viết hoa có nguy cơ bị đánh vần.
- **Tên người Việt:** dùng cách đọc kiểu đồng nghiệp nước ngoài: Minh "min", Trang "chang", Phuong "fung", Khoa "kwa", Linh "ling", Tuan "twan". Đây là lựa chọn của tôi, **bạn duyệt**.

## 3. Pipeline (đã chạy thật)

```
tools/lint.py --area it      schema + biên tập + G2P Kokoro (lỗi → exit 1)
tools/build.py               lexicon → TTS từng câu (cache) → ghép mp3 → pack/catalog → báo cáo
tools/verify_audio.py --area it   Whisper: cả bài, rồi chấm lại riêng từng câu điểm thấp, prompt thuật ngữ
tools/pilot_report.py --area it   bảng dưới đây
```

- **Lint:**
  - Chung: tiếng Việt rỗng, thiếu dấu, hoặc giống tiếng Anh; câu trùng trong bài và giữa các bài; ký hiệu TTS dễ đọc sai; "A X" tách chữ.
  - Người nói và giọng: người nói thừa hoặc thiếu; giọng sai giới tính (af/bf nữ, am/bm nam); hai người dùng chung một giọng.
  - Từ vựng: từ không có trong hội thoại; IPA sai dạng.
  - Riêng bài IT: 12–20 câu; số từ mỗi câu theo level; 7–10 từ vựng, đủ pos/ipa/explain/example/exampleVi/collocations; bắt buộc có `sources` https.
  - 60 bài cũ chỉ được kiểm phần chung: 0 lỗi, 40 cảnh báo (không sửa, theo yêu cầu).
- **Khóa audio:**
  - Kokoro: giọng + text đã áp lexicon + tốc độ 0,95.
  - edge: giữ đúng dạng v2, nên 60 bài cũ không bao giờ bị build lại.
  - Sửa lexicon chỉ làm sinh lại những câu chứa từ đó.
- **Lỗi TTS:** build dừng trước khi export, bản đang chạy giữ nguyên, có ghi `build_cache/reports/build-*.json`.
- **Báo cáo build:** `build_cache/reports/latest.json` ghi theo từng bài: reused/built, engine, thời lượng, dung lượng, thời gian sinh, các từ lexicon đã dùng.

## 4. Kết quả 10 bài pilot

**Cách đọc cột ASR:** độ khớp từ giữa văn bản và lời Whisper nghe được, từ 0 đến 1. Whisper không phải tai người. Điểm thấp đa số do ASR viết khác ("two/too", "plain/plane", "201" so với "two hundred and one"), không phải do đọc sai.

| # | Bài | Level | Câu | Thời lượng | Dung lượng | Thời gian sinh | ASR TB | ASR min | Câu bị cờ |
|---|---|---|---|---|---|---|---|---|---|
| 1 | it-ai-0001 — Using AI coding assistants | elementary | 14 | 60 s | 351 KB | 35.98 s | 1.0 | 1.0 | — |
| 2 | it-daily-0001 — Daily stand-up meeting | beginner | 13 | 48 s | 279 KB | 31.39 s | 0.997 | 0.957 | — |
| 3 | it-backend-0001 — API performance problem | upper-intermediate | 17 | 130 s | 762 KB | 75.68 s | 0.995 | 0.941 | — |
| 4 | it-backend-0002 — Optimizing a slow database query | advanced | 19 | 182 s | 1069 KB | 97.35 s | 0.993 | 0.933 | — |
| 5 | it-devops-0001 — A failed deployment | intermediate | 15 | 100 s | 584 KB | 50.71 s | 0.989 | 0.927 | — |
| 6 | it-devops-0002 — Designing AWS infrastructure | advanced | 20 | 186 s | 1090 KB | 103.05 s | 0.996 | 0.966 | — |
| 7 | it-interview-0001 — Backend developer interview | intermediate | 16 | 113 s | 664 KB | 76.66 s | 0.985 | 0.872 | — |
| 8 | it-product-0001 — Gathering requirements from a client | upper-intermediate | 18 | 147 s | 861 KB | 87.7 s | 0.991 | 0.955 | — |
| 9 | it-swdev-0001 — Discussing a bug | intermediate | 16 | 110 s | 647 KB | 65.54 s | 0.99 | 0.933 | — |
| 10 | it-swdev-0002 — Code review on a pull request | upper-intermediate | 17 | 125 s | 733 KB | 64.56 s | 0.987 | 0.941 | — |
| | **Tổng** | | | 20.0 phút | 7.21 MB | 689 s | | | |

### 1. Using AI coding assistants (`it-ai-0001`, elementary)

- **Tự nhiên (EN):** 4/5 — Câu ngắn, hợp mức elementary (≤16 từ). Đã sửa 'No, not always' (không khớp câu hỏi 'I can just accept... right?') -> 'Not straight away', 'see the guideline page' -> 'check our AI guidelines', 'it suggests code' -> 'it'll suggest code'.
- **Bản dịch (VI):** 5/5 — Xưng chị/em nhất quán, văn nói tự nhiên, giữ accept/review/pull request bằng tiếng Anh đúng thói quen dev.
- **Thuật ngữ IT:** 5/5 — Lời khuyên bảo mật đúng (không dán secret/API key, không dùng dữ liệu khách thật, xóa email thật khỏi file vì Copilot đọc file đang mở làm context), review output AI, ghi chú code do AI sinh trong PR. Tab để accept gợi ý Copilot đúng. Đã sửa collocation sai 'accept a pull request' (PR thì approve/merge).
- **Đã sửa theo review (6):** Dòng 4 en: 'and it suggests code' -> 'and it'll suggest code'; Dòng 6 en/vi: 'No, not always... Sometimes tests pass but don't check anything' -> 'Not straight away... Sometimes the tests pass but don't actually check anything'; vi 'Chưa được đâu...'; Dòng 12 en/vi: 'see the guideline page on the wiki' -> 'check our AI guidelines on the wiki'; Dòng 13 en: 'I'll read it today' -> 'I'll read them today' (khớp guidelines số nhiều); Vocab 'accept': collocation 'accept a pull request' -> 'accept or reject a suggestion'; rev 1 -> 2
- **Phát âm (ASR Whisper small.en):** TB 1.0, thấp nhất 1.0. Từ dùng lexicon: Copilot.

### 2. Daily stand-up meeting (`it-daily-0001`, beginner)

- **Tự nhiên (EN):** 5/5 — Câu ngắn, đúng văn phong stand-up thật, tất cả ≤12 từ. Chỉ sửa 'can you check before lunch' thành 'can you check it before lunch' cho tự nhiên.
- **Bản dịch (VI):** 4/5 — Xưng hô nhất quán (Emma: chị/em; Minh–Trang: mình). Đã bỏ cách dịch sát chữ 'Chào buổi sáng', 'Không vấn đề gì'. Vẫn còn vài chỗ hơi trang trọng như 'Tốt quá', 'Tuyệt' nhưng chấp nhận được.
- **Thuật ngữ IT:** 4/5 — Thuật ngữ Scrum đúng. Đã sửa trọng âm IPA của 'follow up' (cụm động từ) và 'code review' (danh từ ghép). IPA dùng dấu ː, không đúng thuần GA nhưng nhất quán trong cả bộ.
- **Đã sửa theo review (5):** L1 vi: 'Chào mọi người... Minh nói trước nha em?' (bỏ calque, bớt lặp 'nhé'); L10 en: 'can you check it before lunch?'; vi chỉnh nhẹ; L11 vi: 'Ok luôn. Sáng nay mình xem nha.'; vocab follow up ipa /ˌfɑːloʊ ˈʌp/; vocab code review ipa /ˈkoʊd rɪˌvjuː/
- **Phát âm (ASR Whisper small.en):** TB 0.997, thấp nhất 0.957. Từ dùng lexicon: Minh, Trang.

### 3. API performance problem (`it-backend-0001`, upper-intermediate)

- **Tự nhiên (EN):** 5/5 — Hội thoại incident tự nhiên, đúng giọng SRE/tech lead. Chỉ sửa thì 'jumped ... since Tuesday' thành 'has jumped'.
- **Bản dịch (VI):** 4/5 — Xưng hô hợp lý: Khoa dùng 'mình' với Sarah và 'em/anh' với Marco. Bản dịch tự nhiên, giữ thuật ngữ tiếng Anh đúng chỗ. Một số câu ('Đúng nó luôn anh') hơi khẩu ngữ nhưng hợp ngữ cảnh.
- **Thuật ngữ IT:** 4/5 — Giải thích N+1 và eager loading chính xác (201 → 2 query); lập luận chưa cache vì invalidation hợp lý. Chi tiết 'gần 4 MB JSON' cho merchant lớn nhất hơi khó khớp với ví dụ 200 order, nhưng có thể là hai request khác nhau.
- **Đã sửa theo review (2):** L1 en + say: 'P95 latency has jumped ... since Tuesday'; vocab hold off on ipa /ˌhoʊld ˈɔːf ɑːn/
- **Phát âm (ASR Whisper small.en):** TB 0.995, thấp nhất 0.941. Từ dùng lexicon: JSON, Khoa, Redis.
  - câu 7 (0.941): "Exactly. We load the orders, and then the ORM runs a separate query for each order's customer. Two hundred orders means two hundred and one queries." → nghe: "Exactly, we load the orders and then the ORM runs a separate query for each orders customer. 200 orders means 201 queries."

### 4. Optimizing a slow database query (`it-backend-0002`, advanced)

- **Tự nhiên (EN):** 5/5 — Đúng trình độ advanced, giọng DBA thật ('miles apart', 'soften the blow', 'writes keep flowing'), không câu nào vượt 34 từ.
- **Bản dịch (VI):** 4/5 — Chị/em nhất quán. Dịch chính xác và tự nhiên; vài câu dài hơi nặng (L7) nhưng đúng ý.
- **Thuật ngữ IT:** 5/5 — Đúng với tài liệu PostgreSQL: thứ tự cột (equality trước, cột sort sau), CREATE INDEX chặn ghi chứ không chặn đọc, CONCURRENTLY quét bảng hai lần và không chạy được trong transaction block, index invalid vẫn tốn chi phí cập nhật và cần drop rồi tạo lại, index cũ trên merchant_id thành dư thừa.
- **Đã sửa theo review (2):** L3 thêm say 'explain analyze' (viết thường); L19 thêm say 'explain analyze' (viết thường)
- **Phát âm (ASR Whisper small.en):** TB 0.993, thấp nhất 0.933. Từ dùng lexicon: Postgres.
  - câu 19 (0.933): "Right, and an invalid index still slows down writes, so we'd drop it and retry. Once it's live, let's rerun EXPLAIN ANALYZE to confirm the planner picks it." → nghe: "Write and an invalid index still slows down writes, so we drop it and retry. Once it's live, let's rerun Explain Analyze to confirm the planner picks it."

### 5. A failed deployment (`it-devops-0001`, intermediate)

- **Tự nhiên (EN):** 5/5 — Hội thoại sự cố rất tự nhiên (heads-up, roll back first, pair with, write up the post-mortem); độ dài câu hợp mức intermediate (tối đa 22 từ). Không có câu gượng.
- **Bản dịch (VI):** 4/5 — Xưng hô nhất quán (Tuấn/Linh – chị Sarah, Linh – anh Tuấn). Đã sửa vài chỗ dịch cứng ('chưa lần nào ready cả', 'Câu hỏi thật sự là', 'by Wednesday' dịch thành 'Thứ Tư'). Còn lại tự nhiên, giữ thuật ngữ IT bằng tiếng Anh hợp lý.
- **Thuật ngữ IT:** 5/5 — Đúng về Kubernetes: pod không ready thì rollout kẹt, pod cũ vẫn phục vụ traffic; crash lúc startup do thiếu env var; secrets manager; blameless post-mortem. Vocab pos/IPA/collocation chuẩn.
- **Đã sửa theo review (5):** Dòng 1 vi: 'báo chị cái này' -> 'em báo chị một chuyện' (thiếu chủ ngữ, cộc); Dòng 3 vi: 'các pod mới chưa lần nào ready cả' -> 'không lên được trạng thái ready'; Dòng 9 vi: 'Câu hỏi thật sự là' -> 'Vấn đề thật sự là' (dịch word-by-word); Dòng 15 vi: 'by Wednesday' dịch đúng thành 'Chậm nhất thứ Tư'; rev 1 -> 2
- **Phát âm (ASR Whisper small.en):** TB 0.989, thấp nhất 0.927. Từ dùng lexicon: Linh, Tuan, config, configs.
  - câu 1 (0.927): "Sarah, heads-up. The checkout service deploy to production is failing health checks. I've opened incident four eighty-two." → nghe: "Sarah, heads up. The checkout service deployed to production is failing health checks. I've opened Incident 482."
  - câu 13 (0.93): "Sure. I'll put it in the secrets manager, not in the plain config, and we'll watch the rollout together." → nghe: "Sure Or I'll put it in the Secrets Manager, not in the plane config, and we'll watch the rollout together."

### 6. Designing AWS infrastructure (`it-devops-0002`, advanced)

- **Tự nhiên (EN):** 5/5 — Ngôn ngữ architect thật (fair enough, I'm on board, bear in mind, push back, run the numbers). Câu dài nhưng trong giới hạn advanced (≤34 từ).
- **Bản dịch (VI):** 4/5 — Xưng hô chị/em nhất quán (Priya – Khoa). Dịch tự nhiên. Đã bỏ câu dịch thừa 'để chủ động ép failover' ở dòng 16. 'push back' dịch là 'phản biện' hơi trang trọng nhưng chấp nhận được.
- **Thuật ngữ IT:** 4/5 — Phần lớn chính xác: NAT gateway mỗi AZ để tránh SPOF và phí cross-AZ, ASG dùng ELB health check để thay instance, scale theo request count per target, Multi-AZ standby không phục vụ read, Multi-AZ ~gấp đôi chi phí instance, S3 backend có locking. Đã sửa lỗi kỹ thuật dòng 16: reboot RDS thường KHÔNG failover, phải dùng 'reboot with failover'.
- **Đã sửa theo review (7):** Dòng 16 en/vi: 'force a failover by rebooting the production database' -> 'reboot the production database with failover' (reboot thường không failover); rút gọn câu và vi tương ứng; Dòng 10, 12: bỏ say 'multi A Z' (đọc sai thành 'multi uh zee'; en 'Multi-AZ' đọc đúng); Dòng 11: say đổi thành en + 'read-replica' (bỏ 'multi A Z'); Dòng 14: say 'single A Z' -> 'single AZ'; Dòng 19: thêm say với 'read-replica' để không bị đọc 'red'; tools/pipeline/lexicon.json: thêm 'NAT': 'nˈæt' (dòng 2, 3, 5 bị đánh vần N-A-T); rev 1 -> 2
- **Phát âm (ASR Whisper small.en):** TB 0.996, thấp nhất 0.966. Từ dùng lexicon: AWS, Khoa, NAT, PostgreSQL, dev, subnets.

### 7. Backend developer interview (`it-interview-0001`, intermediate)

- **Tự nhiên (EN):** 4/5 — Câu hỏi phỏng vấn chuẩn, câu trả lời ngắn gọn kiểu STAR. Đã sửa 'For three years, I've built' (gượng) -> 'I've spent three years building', 'In last year's big sale' -> 'During'. 'built it concurrently' hơi tắt nhưng dev vẫn nói.
- **Bản dịch (VI):** 4/5 — Xưng anh/em giữa interviewer và ứng viên nhất quán; ứng viên dùng 'dạ/ạ' phù hợp. 'Team mình' để chỉ team của người phỏng vấn là cách nói lịch sự phổ biến. Đã sửa 'Dạ có lo ạ', 'build index theo kiểu concurrently'.
- **Thuật ngữ IT:** 4/5 — REST (danh từ cho resource, POST, 201 Created, 400) đúng; CREATE INDEX CONCURRENTLY không chặn ghi là đúng với PostgreSQL. Đã chỉnh: slow query log chỉ ra query (không trực tiếp 'show' full table scan); lý do chọn Postgres thêm 'joins' vì MongoDB cũng có transaction đa document từ 4.0, chỉ nói 'need transactions' là lập luận yếu.
- **Đã sửa theo review (6):** Dòng 2 en: 'For three years, I've built' -> 'I've spent three years building'; Dòng 8 en/vi: 'and we need transactions' -> 'so we need joins and transactions'; 'half saved' -> 'half-saved'; Dòng 10 en: 'In last year's big sale' -> 'During last year's big sale'; Dòng 12 en/vi: 'The slow query log showed a full table scan' -> 'pointed to a query doing a full table scan'; 'wasn't indexed' -> 'had no index'; Dòng 14 vi: 'Dạ có lo ạ, nên em build index theo kiểu concurrently' -> 'Dạ có ạ, nên em tạo index theo kiểu concurrently (CREATE INDEX CONCURRENTLY)'; rev 1 -> 2
- **Phát âm (ASR Whisper small.en):** TB 0.985, thấp nhất 0.872. Từ dùng lexicon: MongoDB, PostgreSQL.
  - câu 2 (0.933): "Sure. I'm a backend developer at an e-commerce company. I've spent three years building order and payment services with Spring Boot." → nghe: "Sure, I'm a back -end developer at an e -commerce company. I've spent three years building order and payment services with Spring Boot."
  - câu 16 (0.872): "Yes, two. How does on-call work on your team? And what does a new developer's first month look like?" → nghe: "Yes, too. How does on -call work on your team? And what does a new developer's first month look like?"

### 8. Gathering requirements from a client (`it-product-0001`, upper-intermediate)

- **Tự nhiên (EN):** 4/5 — Hội thoại BA-khách hàng rất thực tế (scope creep 'Shouldn't be much work', change request, acceptance criteria). Đã sửa câu dòng 7 'If we only had time for a first release... more nice-to-haves' bị lủng củng.
- **Bản dịch (VI):** 4/5 — Dùng tôi/anh/chị trang trọng phù hợp họp với khách nước ngoài; Phương lẫn 'mình' và 'tôi', Nam dùng 'tôi' kèm 'ạ' – chấp nhận được trong văn công sở. Đã sửa 'by Thursday', 'I'd rather', câu thiếu chủ ngữ.
- **Thuật ngữ IT:** 5/5 — Must-have/nice-to-have (MoSCoW), change request, out of scope, acceptance criteria, user story đều dùng đúng; lập luận chi phí server/pin cho tần suất tracking và chi phí tích hợp SMS + lưu số điện thoại hợp lý. Vocab IPA/pos chuẩn.
- **Đã sửa theo review (6):** Dòng 7 en: viết lại 'If only some of them fit into the first release, which are absolute must-haves, and which are nice-to-haves?'; vi cập nhật, 'Giờ,' -> 'Tiếp theo,'; Dòng 9: thêm say 'live-tracking' để TTS đọc /laɪv/; Dòng 15 vi: 'I'd rather have the core features done properly' -> 'Tôi thà làm chỉn chu các tính năng cốt lõi còn hơn'; Dòng 17 vi: 'và thay đổi hiện trong lịch sử' -> 'và thay đổi đó hiện trong lịch sử'; Dòng 18 vi: 'by Thursday' -> 'chậm nhất là thứ Năm' (trước đây dịch 'trước thứ Năm'); rev 1 -> 2
- **Phát âm (ASR Whisper small.en):** TB 0.991, thấp nhất 0.955. Từ dùng lexicon: không.

### 9. Discussing a bug (`it-swdev-0001`, intermediate)

- **Tự nhiên (EN):** 4/5 — Hội thoại debug hợp lý, đúng độ dài intermediate. Đã sửa 'Same at first', 'Was it always like that?', 'send it again' (mơ hồ), 'screens with dates'.
- **Bản dịch (VI):** 4/5 — Xưng 'mình' giữa hai người ngang hàng, nhất quán. Đã chỉnh L4 ('khoanh vùng được vấn đề rồi' nói quá ý gốc) và L13 cho khớp câu tiếng Anh mới.
- **Thuật ngữ IT:** 4/5 — Toán múi giờ đúng (6 giờ sáng UTC+7 = 23 giờ UTC hôm trước). Đã sửa IPA danh từ 'refactor' thành /ˈriːfæktər/ (trước là trọng âm động từ), bỏ collocation dạng động từ 'refactor the code'; sửa trọng âm 'narrow down', 'root cause'.
- **Đã sửa theo review (12):** L3 en 'Same here at first' + say; L4 vi chỉnh 'Cái này giúp khoanh vùng vấn đề nè'; L5 say + vi 'Cũng bị y chang'; L6, L7, L8 thêm say (U T C, A M, P M); L10 en 'Has it always been like that?' + say; L13 en 'return the full timestamp again' (trước là 'send it again'), vi cập nhật; L14 en 'a test for an order placed at six a.m.' + say; L16 en 'the other screens that show dates'; vocab narrow down ipa /ˌnæroʊ ˈdaʊn/; vocab refactor ipa /ˈriːfæktər/, thay collocation 'refactor the code' bằng 'after the refactor'; vocab root cause ipa /ˈruːt kɔːz/; (coordinator) say: 'A M'/'P M'/'U T C' -> 'AM'/'PM'/'UTC': Kokoro g2p read the spaced 'A' as the article 'uh' on lines 3, 5, 7
- **Phát âm (ASR Whisper small.en):** TB 0.99, thấp nhất 0.933. Từ dùng lexicon: Priya, serializer.
  - câu 12 (0.933): "That explains why the complaints started on Monday. Did it return the full timestamp before?" → nghe: "That explains why the complaint started on Monday. Did it return the full timestamp before?"

### 10. Code review on a pull request (`it-swdev-0002`, upper-intermediate)

- **Tự nhiên (EN):** 4/5 — Văn phong review PR rất thực tế (request changes, nit, happy path, re-request review). Đã sửa 'Is it something big?', 'Which part of the naming?', 'Good point, that's reasonable' (lặp ý).
- **Bản dịch (VI):** 4/5 — Anh/em nhất quán (senior–junior). Đã sửa 'request review lại anh' thành 'nhờ anh review lại'. L11 chỉnh 'sau khi bị timeout' thành 'khi bị timeout'.
- **Thuật ngữ IT:** 4/5 — Kỹ thuật đúng (idempotent, retry khi timeout, hard-code chuyển vào config). Giải pháp 'lưu ngày gửi rồi kiểm tra trước khi gửi' chưa chống được race condition khi hai job chạy cùng lúc, nhưng với junior thì chấp nhận được.
- **Đã sửa theo review (5):** L2 en 'Sure, thanks. Is it anything major?', vi 'Có gì nghiêm trọng không anh?'; L4 en 'What's the issue with the naming?', vi cập nhật; L11 vi 'Queue của mình sẽ tự retry job khi bị timeout'; L15 en 'Yes, that's reasonable.', vi 'Ừ, vậy cũng hợp lý.'; L16 vi 'rồi nhờ anh review lại nhé'
- **Phát âm (ASR Whisper small.en):** TB 0.987, thấp nhất 0.941. Từ dùng lexicon: Phuong, config.
  - câu 4 (0.941): "OK. What's the issue with the naming?" → nghe: "OK, what's the issue with the naming? The"
  - câu 10 (0.941): "Hmm, if it runs twice... I think they'd get two emails. I didn't think about that." → nghe: "Whom if it runs twice? I think they'd get two emails. I didn't think about that."
  - câu 11 (0.949): "Right, and that does happen. Our queue will retry a job after a timeout. So I'd like the job to be idempotent, plus a test that proves it." → nghe: "Right, and that does happen. Our queue will retry a job after a time out, so I'd like the job to be idempotent, plus a test that proves it."

## 5. Review độc lập: phát hiện chính

Hai agent review riêng, không phải agent viết bài, đã đọc từng câu, sửa trực tiếp và ghi `build_cache/reviews/<id>.json`. Những điểm đáng chú ý:

- **Lỗi kỹ thuật đã sửa:**
  - devops-0002: "force a failover by rebooting" là sai. Reboot RDS thường không failover; phải là "reboot with failover".
  - interview-0001: chọn Postgres "vì cần transaction" là lập luận yếu, vì MongoDB cũng có transaction. Đã thêm "joins".
  - swdev-0001: IPA của danh từ "refactor" bị đặt trọng âm của động từ.
- **Lỗi TTS đã sửa:**
  - Các field `say` dạng "multi A Z" và "six A M" làm Kokoro đọc thành "uh". Tôi kiểm lại bằng g2p, sửa 7 câu trong swdev-0001 và thêm luật lint chặn lỗi này.
  - "NAT" bị đánh vần: đã thêm vào lexicon.
  - "read replica" và "live tracking": đã thêm `say`.
- **Tồn đọng (reviewer nêu, chưa sửa, bạn quyết):**
  - IPA trong từ vựng dùng dấu dài `ː` (kiểu Cambridge), không phải GA thuần. Cách ghi này nhất quán trong cả 10 bài.
  - devops-0002: "standby can't serve reads" chỉ đúng với Multi-AZ *instance*, không đúng với Multi-AZ *cluster*.
  - interview-0001: "slow query log" là tên gọi của MySQL; trên Postgres thường nói `log_min_duration_statement`.
  - swdev-0002: giải pháp idempotent của junior chưa chống race condition. Cố ý giữ đơn giản.
  - backend-0001: "4 MB JSON" hơi lớn so với 200 order.
  - product-0001: "bảo mật dữ liệu" nên dịch là "quyền riêng tư dữ liệu".
  - Xưng hô: mỗi bài nhất quán bên trong, nhưng giữa các bài có chỗ dùng "mình", có chỗ dùng anh/chị/em. Cần chốt một quy ước cho 290 bài sau.

## 6. Kiểm thử

| Test | Kết quả |
|---|---|
| e2e lần 1 (`build_cache/e2e_p1.log`) | **69/69 đạt** |
| e2e lần 2 (`build_cache/e2e_p1_run2.log`) | **69/69** đạt |
| Trong đó 62 test hồi quy cũ (A1–A31, B1–B9) | đạt cả 62. Có sửa 1 test: B3 trước so cứng "60 bài", nay so với số bài của catalog |
| B10 mới: tab General/IT; chỉ hiện nhóm có bài; liệt kê đủ 10 bài; phát audio Kokoro; tên người nói; giấy phép audio tách riêng; chuyển câu | 7/7 đạt |
| Build lại không đổi gì | `70 reused, 0 built, 0 sentences synthesized` |
| 60 bài cũ | Mọi lần build: `general: reused 60`. File audio cũ giữ nguyên tên và hash, nên người dùng không phải tải lại |
| Whisper 165 câu IT | TB 0,992; 0 câu < 0,85 |
| Điện thoại thật | ⬜ **Chưa**. Vẫn là headless Edge 390×844 |

Thay đổi app (nhỏ, cần cho vùng IT): ẩn nhóm/vùng chưa có bài; dòng phụ của bài IT hiện cấp độ (Sơ cấp / Trung cấp…), vì nhóm IT là chủ đề chứ không phải level.

## 7. Cần bạn nghe thử (tôi không tự nghe được)

Mở app, vào tab **IT English**. Ưu tiên nghe những chỗ sau:
1. **Giọng nam** am_fenrir (swdev-0001, backend-0001, devops-0002), am_puck (ai-0001, product-0001, backend-0001), bm_george (swdev-0002, product-0001). VOICES.md chấm các giọng này C/C+.
2. **Tên Việt:** Minh, Trang (daily-0001), Phuong (swdev-0002), Khoa (backend-0001, devops-0002), Linh và Tuan (devops-0001).
3. **Câu ASR nghe khác** (danh sách ở mục 4). Đáng ngờ nhất:
   - devops-0001 câu 1: "deploy" bị nghe thành "deployed".
   - swdev-0002 câu 10: "Hmm" bị nghe thành "Whom".
4. **Từ có lexicon:** Kubernetes, PostgreSQL, AWS, JSON, NAT, config, subnets, Multi-AZ.
5. **Tốc độ 0,95** và khoảng nghỉ 0,55 s giữa các câu: có hợp khi vừa tập vừa nghe không?

## 8. Cần bạn quyết trước Giai đoạn 2

1. **Giấy phép audio Kokoro:** hiện ghi "sinh bởi dự án bằng Kokoro-82M (Apache-2.0)", chưa gắn CC BY 4.0. Có muốn phát hành audio do mình sinh theo CC BY 4.0 như phần text không? Model card không cấm, nhưng đây là quyết định của bạn.
2. **Bộ giọng:** giữ cả 7 giọng, hay chỉ dùng các giọng điểm cao (af_heart, af_bella, bf_emma, am_michael) cộng thêm một giọng nam Anh?
3. **Cách đọc tên Việt** (mục 2) và **quy ước xưng hô** tiếng Việt cho các bài sau.
4. **IPA:** giữ kiểu có `ː` hay chuyển sang GA thuần?
5. Nút "⬇ Tải level" trong vùng IT nên đổi thành "Tải chủ đề"? (chưa đổi)
6. Chấp nhận pipeline và chất lượng pilot để làm tiếp **290 bài** theo từng đợt (mỗi đợt có lint, review độc lập, verify, báo cáo)?

## 9. File

- **Bài:** `content/it/<nhóm>/<id>.json` (10 file).
- **Review:** `build_cache/reviews/`.
- **Báo cáo máy:** `build_cache/reports/` gồm `latest.json`, `lint-latest.*`, `verify-latest.json`, `pilot.md`.
- **Code mới hoặc sửa:**
  - Mới: `tools/tts_kokoro_worker.py`, `tools/lint.py`, `tools/pilot_report.py`, `tools/pipeline/lexicon.json`.
  - Sửa: `tools/build.py`, `tools/verify_audio.py`, `public/js/ui.js` (ẩn nhóm rỗng, hiện level), `tools/e2e_test.mjs` (B10), `content/schema/lesson.schema.json` (`license.audio` không còn bắt buộc).
