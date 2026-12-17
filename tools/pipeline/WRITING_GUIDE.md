# Writing guide for new lessons (batch 2: 100 general + 30 IT)

Audience: Vietnamese learners who **listen while walking or exercising**. The dialogue must be easy to follow by ear, natural, and useful.

## Files and format
- One JSON file per lesson. Schema: `content/schema/lesson.schema.json`. Model to copy: `content/it/ai-technology/it-ai-0001.json`.
- General lessons: `content/general/<level>/<id>.json`, with `"area": "general"`, and `"group"` set to the level id (`beginner`, `elementary`, `intermediate` or `upper-intermediate`). IT lessons: `content/it/<group>/<id>.json`, with `"area": "it"`.
- Use the `id`, `group`, `level` and `order` given in the batch plan you are assigned (batch 2 is done; its plan is in git history). The file name must be `<id>.json`.
- Required fields:
  - `id`, `area`, `group`, `order`, `level`, `topic`, `title` (English), `titleVi`, `scenario` (one English sentence), `tags`;
  - `speakers`, `lines`, `vocab`;
  - `"license": {"text": "CC BY 4.0"}` (never add `license.audio`);
  - `"author": "Claude (AI) — batch 2"`, `"createdAt": "2026-12-14"`, `"rev": 1`.
- IT lessons also need `sources`. Use only pages you actually fetched, with an https URL and the license the site states, or "All rights reserved — reference only". Never copy sentences from sources. General lessons use `"sources": []`.
- Write files as UTF-8 with 1-space indent (`json.dumps(..., ensure_ascii=False, indent=1)`).

## Dialogue
- **12–20 lines**, at least 2 speakers. A line is one speaker's turn.
- Natural spoken English: contractions, short reactions ("Oh no.", "Sure thing.", "Wait, really?"), follow-up questions, a small story or problem that gets resolved. Avoid textbook stiffness and announcing grammar.
- Words per line (hard cap): beginner ≤12, elementary ≤16, intermediate ≤22, upper-intermediate ≤28, advanced ≤34. Beginner/elementary should mostly be well under the cap.
- No lists of facts, no narration lines, no stage directions in `en`.
- **No duplicates:** every lesson must have its own situation. For topics close to existing lessons or to other topics in your set (noted in the plan), pick a clearly different scenario, people and phrases. Do not reuse lines from existing lessons.

## Vietnamese
- Every line: a natural spoken Vietnamese translation that conveys the meaning, not a word-by-word rendering. Correct diacritics.
- Pronouns follow the relationship between the characters, and stay the same within a lesson:
  - **peers / friends:** mình – bạn (or first names);
  - **formal / strangers / customer service:** tôi – anh/chị;
  - **clear age/seniority gap** (family, boss–junior): anh/chị – em, con – bố/mẹ, etc.
- IT terms that Vietnamese developers say in English (deploy, bug, PR, API, merge, commit…) may stay in English.

## Vocabulary (10–16 items; rules since 2026-12)
- Balance: **5–8 single words** (`pos`: noun, verb, adjective, adverb, preposition, conjunction, pronoun, determiner, interjection, modal verb) and **5–8 common phrases** (`pos`: phrase, phrasal verb, collocation, idiom, expression, sentence pattern, response). Lint requires 8–16 items and warns if either group has fewer than 4.
- Each item: `w` (appears **verbatim** in the dialogue), `pos`, `ipa`, `vi` (meaning in this context), `explain` (Vietnamese, one sentence on usage/nuance), `example` (**a sentence quoted from this lesson's own dialogue** containing `w`, never an invented one), `exampleVi` (translation of that sentence), `collocations` (2–3).
- IPA: General American, between slashes, Cambridge style **with** length marks, e.g. `/ˈriːfæktər/`, `/ˈɑːrɡjuːmənt/`, `/ɡoʊ/`, `/ɜːr/` (not ɝ). Rhotic, no /əʊ/ or /ɒ/. Primary stress `ˈ`, secondary `ˌ`.
- Choose what learners will meet and reuse: useful everyday/work words and natural spoken phrases, collocations, phrasal verbs; for IT keep technical terms exact and add the workplace phrases used in reviews, debugging and meetings.

## Speakers and voices (Edge TTS)
- `speakers`: `{"A": {"name", "gender", "role", "voice"}, ...}`.
- Voices:
  - female: `edge:en-US-AvaNeural`, `edge:en-US-JennyNeural`, `edge:en-GB-HollieNeural` (British);
  - male: `edge:en-US-AndrewNeural`, `edge:en-US-GuyNeural`, `edge:en-US-BrianNeural`, `edge:en-GB-OliverNeural` (British).
  - Since 2026-12-17 every lesson uses Edge TTS (the owner found Kokoro hard to hear clearly). Kokoro voices still pass lint but are not used.
- Rules:
  - The voice must match the gender.
  - Two speakers in one lesson never share a voice.
  - Vary the voices across your lessons.
- Names: common English names, or the Vietnamese names Minh, Trang, Khoa, Linh, Phuong, Tuan. Write these without diacritics in `en`, the speaker `name` field may have diacritics. Do not invent other names that the TTS does not know; the linter reports unknown words.

## TTS pitfalls (the English is read by a TTS engine)
- Write numbers, times and prices as words when they could be misread ("six thirty", "twenty dollars"). Or keep digits in `en` and add a `say` field with the spoken form.
- Acronyms: write them joined (AM, PM, ID, AZ), never spaced letters like "A M": the engine reads a lone "A" as "uh".
- Homographs: "read" (past) or "live" (adjective) may be misread. Add a `say` with a hyphenated or rephrased form if the meaning is ambiguous.
- Avoid symbols (`/ & # @ ( ) _ * ~`), URLs, emoji and code identifiers in `en` (or give a `say`).

## Checks you must run (from `d:\buuth\app_learn_en`)
```
set PYTHONIOENCODING=utf-8
.venv\Scripts\python tools\lint.py --ids <id> [<id> ...]                 # 0 errors required; also runs Kokoro G2P
.venv\Scripts\python tools\lint.py --ids <id> --phonemes | findstr phonemes   # look at acronyms/numbers/names
.venv\Scripts\python tools\build.py --check                               # schema of the whole library
```
- Fix every ERROR.
- Fix every overlap warning ("overlaps … with …", "also appears in …") unless the shared phrase is a tiny formula.
- Do not leave length warnings for beginner/elementary.
- If Kokoro does not know a technical word, do **not** edit `tools/pipeline/lexicon.json` (shared file). Put your proposal in `build_cache/lexicon_proposals/<your-first-lesson-id>.json` as `{"word": "misaki phonemes"}`. Until it is merged, the lint G2P error for that word is expected; mention it in your report.
- Do not touch any other existing file.
