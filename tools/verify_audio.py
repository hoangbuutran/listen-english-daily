"""Check every sentence's audio against its text with speech recognition.

For each lesson in public/data/catalog.json (+ packs), cut the audio at the line's t0..t1
(the exact timings the app uses for highlighting / sentence repeat), transcribe it
with Whisper and compare to the English text. Reports lines below the threshold.

Lines below the threshold are re-checked on their own (cut at t0..t1, prompted with the
lesson's technical terms) and the better score is kept, so one ASR slip does not flag a line.
Per-line scores go to build_cache/reports/verify-latest.json.

Usage: .venv\\Scripts\\python tools\\verify_audio.py [lessonId ... | --area it]
"""
import difflib
import json
import re
import subprocess
import sys
from pathlib import Path

import imageio_ffmpeg
import numpy as np
from faster_whisper import WhisperModel

ROOT = Path(__file__).resolve().parent.parent
PUB = ROOT / "public"
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
SR = 16000
THRESHOLD = 0.85

ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()


def num_words(n: int) -> str:
    if n < 20:
        return ONES[n]
    if n < 100:
        return TENS[n // 10] + ("" if n % 10 == 0 else " " + ONES[n % 10])
    if n < 1000:
        return ONES[n // 100] + " hundred" + ("" if n % 100 == 0 else " " + num_words(n % 100))
    if n < 1000000:
        return num_words(n // 1000) + " thousand" + ("" if n % 1000 == 0 else " " + num_words(n % 1000))
    return str(n)


def norm(s: str) -> list:
    s = s.lower().replace("’", "'")
    s = re.sub(r"(\d+):00", lambda m: m.group(1), s)                    # 7:00 -> 7
    s = re.sub(r"(\d+):(\d\d)", lambda m: f"{m.group(1)} {int(m.group(2)) if m.group(2)[0] != '0' else 'oh ' + m.group(2)[1]}", s)
    s = re.sub(r"\b(\d+) ?([ap])\.? ?m\b\.?", r"\1 \2 m", s)               # 6am / 6 a.m. -> 6 a m
    s = re.sub(r"\b([ap])\.m\.", r"\1 m", s)
    s = re.sub(r"\$(\d+)", r"\1 dollars", s)
    s = re.sub(r"(\d+)%", r"\1 percent", s)
    s = re.sub(r"(\d+)\.(\d+)", r"\1 point \2", s)
    s = re.sub(r"\d+", lambda m: num_words(int(m.group())), s)
    s = s.replace("-", " ")
    s = re.sub(r"[^a-z' ]", " ", s)
    s = re.sub(r"\b([a-z]) (?=[a-z]\b)", r"\1", s)            # spelled letters: "a w s" -> "aws"
    for a, b in TERM_EQUIV:
        s = re.sub(a, b, s)
    words = s.split()
    contractions = {"i'm": "i am", "it's": "it is", "that's": "that is", "you're": "you are", "we're": "we are",
                    "they're": "they are", "don't": "do not", "can't": "cannot", "won't": "will not",
                    "i'll": "i will", "i've": "i have", "i'd": "i would", "let's": "let us", "what's": "what is",
                    "there's": "there is", "isn't": "is not", "doesn't": "does not", "didn't": "did not",
                    "you'll": "you will", "we'll": "we will", "he's": "he is", "she's": "she is",
                    "o'clock": "oclock", "okay": "ok", "alright": "all right"}
    out = []
    for w in words:
        out.extend(contractions.get(w, w).split())
    return [w.strip("'") for w in out if w.strip("'")]


TERM_EQUIV = [  # ASR spellings of technical terms -> the written form (applied to both sides)
    (r"\bpostgre ?s?ql\b|\bpostgres (?:q l|ql|sql|sequel)\b", "postgresql"),
    (r"\bmy ?sequel\b|\bmy sql\b", "mysql"),
    (r"\bno ?sequel\b|\bno sql\b", "nosql"),
    (r"\bgraph ?ql\b|\bgraph q l\b", "graphql"),
    (r"\bdev ops\b", "devops"),
    (r"\bjson\b|\bjason\b", "json"),
    (r"\bco ?pilot\b", "copilot"),
    (r"\bmongo db\b", "mongodb"),
    (r"\bengine x\b", "nginx"),
    (r"\bci cd\b", "cicd"),
    (r"\bpull requests?\b", lambda m: m.group().replace(" ", "")),
    (r"\be ?mail\b", "email"),
    (r"\bset ?up\b", "setup"),
    (r"\blog ?in\b", "login"),
    (r"\bon ?call\b", "oncall"),
    (r"\bstand ?up\b", "standup"),
    (r"\bback ?end\b", "backend"),
    (r"\bfront ?end\b", "frontend"),
    (r"\bdata ?base\b", "database"),
    (r"\bwork ?flow\b", "workflow"),
    (r"\broll ?back\b", "rollback"),
]


def strip_accents(t: str) -> str:
    import unicodedata
    t = t.replace("đ", "d").replace("Đ", "D")
    return "".join(c for c in unicodedata.normalize("NFD", t) if unicodedata.category(c) != "Mn")


def terms_prompt(les) -> str:
    """Whisper initial prompt: the lesson's vocabulary and capitalised technical words."""
    caps = {w for ln in les["lines"] for w in re.findall(r"\b[A-Za-z]*[A-Z][A-Za-z0-9]*[A-Z0-9][A-Za-z0-9]*\b", ln["en"])}
    terms = [v["w"] for v in les.get("vocab", [])] + sorted(caps)
    return ", ".join(dict.fromkeys(terms))[:400]


def score(text, heard, names=()) -> float:
    """Word similarity. A word of the text that is a person's name (speakers of the lesson) and was heard as
    one or two other words counts as matched: Whisper cannot spell e.g. Vietnamese names, the audio is fine."""
    a, b = norm(text), norm(heard.replace("[[", "").replace("]]", ""))
    names = {n.lower() for n in names}
    if names:
        sm = difflib.SequenceMatcher(None, a, b)
        b2 = []
        for op, i1, i2, j1, j2 in sm.get_opcodes():
            if op == "replace" and all(w in names for w in a[i1:i2]) and (j2 - j1) <= 2 * (i2 - i1):
                b2 += a[i1:i2]
            else:
                b2 += b[j1:j2]
        b = b2
    return difflib.SequenceMatcher(None, a, b).ratio()


def decode(path: Path) -> np.ndarray:
    raw = subprocess.run([FFMPEG, "-v", "error", "-i", str(path), "-f", "s16le", "-ac", "1", "-ar", str(SR), "-"],
                         check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.int16).astype(np.float32) / 32768


def main():
    args = sys.argv[1:]
    area = args[args.index("--area") + 1] if "--area" in args else None
    only = {a for a in args if not a.startswith("--") and a != area}
    catalog = json.loads((PUB / "data" / "catalog.json").read_text(encoding="utf-8"))
    packs = {pid: json.loads((PUB / m["url"]).read_text(encoding="utf-8")) for pid, m in catalog["packs"].items()}
    model = WhisperModel("small.en", device="cpu", compute_type="int8")
    bad, total, scores, report = [], 0, [], {}
    for meta in catalog["lessons"]:
            les = {**packs[meta["pack"]]["lessons"][meta["id"]], "id": meta["id"], "audio": meta["audio"]}
            if (only and les["id"] not in only) or (area and meta["area"] != area):
                continue
            pcm = decode(PUB / les["audio"].split("?")[0])
            prompt = terms_prompt(les) if meta["area"] != "general" else None
            # one pass over the whole lesson, with per-word timestamps
            segs, _ = model.transcribe(pcm, language="en", beam_size=5, word_timestamps=True,
                                       condition_on_previous_text=False, vad_filter=False, initial_prompt=prompt)
            words = [w for s in segs for w in s.words]
            lines = les["lines"]
            buckets = [[] for _ in lines]
            for w in words:
                mid = (w.start + w.end) / 2
                # the word belongs to the sentence whose [t0, t1] window contains its midpoint
                k = next((i for i, ln in enumerate(lines) if ln["t0"] - 0.15 <= mid <= ln["t1"] + 0.15), None)
                if k is None:
                    dist = lambda i: min(abs(mid - lines[i]["t0"]), abs(mid - lines[i]["t1"]))
                    k = min(range(len(lines)), key=dist)
                    # Whisper word times are only accurate to ~0.3 s; flag words clearly outside any sentence
                    buckets[k].append(("[[" + w.word.strip() + "]]") if dist(k) > 0.35 else w.word.strip())
                else:
                    buckets[k].append(w.word.strip())
            names = [w for sp in les.get("speakers", {}).values() for w in strip_accents(sp.get("name", "")).split()]
            rows = []
            for i, ln in enumerate(lines):
                total += 1
                heard = " ".join(buckets[i])
                ratio = score(ln["en"], heard, names)
                if "[[" in heard:
                    ratio = min(ratio, 0.5)
                row = {"n": i + 1, "text": ln["en"], "heard": heard, "score": round(ratio, 3), "rechecked": False}
                if ratio < THRESHOLD:  # second opinion on the isolated sentence
                    a, b = int(max(0, ln["t0"] - 0.1) * SR), int((ln["t1"] + 0.1) * SR)
                    seg2, _ = model.transcribe(pcm[a:b], language="en", beam_size=5, condition_on_previous_text=False,
                                               vad_filter=False, initial_prompt=prompt)
                    heard2 = " ".join(s.text.strip() for s in seg2)
                    r2 = score(ln["en"], heard2, names)
                    row.update(rechecked=True, heard2=heard2, score2=round(r2, 3))
                    ratio = max(ratio, r2)
                    row["score"] = round(ratio, 3)
                scores.append(ratio)
                rows.append(row)
                if ratio < THRESHOLD:
                    bad.append((les["id"], i + 1, round(ratio, 2), ln["en"], row.get("heard2", heard)))
            report[les["id"]] = {"mean": round(sum(r["score"] for r in rows) / len(rows), 3),
                                 "min": min(r["score"] for r in rows),
                                 "flagged": [r["n"] for r in rows if r["score"] < THRESHOLD], "lines": rows}
            print(f"{les['id']} checked  mean {report[les['id']]['mean']:.3f}", flush=True)
    print(f"\nLines checked: {total}, mean similarity {sum(scores) / max(1, len(scores)):.3f}")
    print(f"Below {THRESHOLD}: {len(bad)}")
    for b in bad:
        print(f"- {b[0]} line {b[1]} ({b[2]})\n    text : {b[3]}\n    heard: {b[4]}")
    (ROOT / "build_cache" / "verify_report.json").write_text(json.dumps(bad, ensure_ascii=False, indent=1), encoding="utf-8")
    rp = ROOT / "build_cache" / "reports"
    rp.mkdir(parents=True, exist_ok=True)
    (rp / "verify-latest.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
