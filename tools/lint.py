"""Content linter: editorial checks the JSON Schema cannot express.

  .venv\\Scripts\\python tools\\lint.py                 # all lessons
  .venv\\Scripts\\python tools\\lint.py --area it       # one area
  .venv\\Scripts\\python tools\\lint.py --ids it-daily-0001 it-ai-0001
  .venv\\Scripts\\python tools\\lint.py --no-g2p        # skip the Kokoro pronunciation (OOV) check

ERROR = must fix before build (exit code 1). WARN = review by a human.
Writes build_cache/reports/lint-latest.json and lint-latest.md.

The strict editorial rules (12-20 lines, 8-16 vocab with explain/example/collocations, sources)
apply to every lesson except the 60 legacy general lessons (ids "N-NN"), which only get the generic checks.
"""
import argparse
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402

VI_DIACRITICS = re.compile(r"[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]", re.I)
TTS_HOSTILE = re.compile(r"[<>{}\\|~^`*_#@$]|https?://|\.\w{2,4}/|\s-\s|\(|\)")
IPA_OK = re.compile(r"^/[^/\s][^/]*/$")
WORD_POS = {"noun", "verb", "adjective", "adverb", "preposition", "conjunction", "pronoun",
            "determiner", "interjection", "noun (plural)", "verb (past)", "modal verb"}
FEMALE_PREFIX, MALE_PREFIX = ("af_", "bf_"), ("am_", "bm_")
# Kokoro voices the owner listened to and approved (2026-12-17); the others sound raspy.
KOKORO_OK = {"af_heart", "af_sarah", "bf_emma", "bf_isabella", "am_adam", "am_fenrir", "am_liam", "am_puck", "bm_fable"}
EDGE_GENDER = {**dict.fromkeys(["Ava", "Jenny", "Aria", "Emma", "Michelle", "Ana", "Hollie", "Sonia", "Libby"], "female"),
               **dict.fromkeys(["Andrew", "Guy", "Brian", "Christopher", "Eric", "Roger", "Steffan", "Oliver", "Ryan"], "male")}
# Rough upper bound for words per line, by level (learners listen while exercising).
MAX_WORDS = {"beginner": 12, "elementary": 16, "intermediate": 22, "upper-intermediate": 28, "advanced": 34}


def words(text):
    return re.findall(r"[A-Za-z0-9][A-Za-z0-9'.+#-]*", text)


def norm(text):
    return re.sub(r"[^a-z0-9 ]", "", text.lower()).strip()


def shingles(les, n=3):
    w = norm(" ".join(l["en"] for l in les["lines"])).split()
    return {" ".join(w[i:i + n]) for i in range(len(w) - n + 1)}


def lint(lessons, g2p=True, corpus=None, phonemes=False):
    """corpus = every lesson (for cross-lesson duplicate checks); defaults to `lessons`."""
    corpus = corpus or lessons
    issues = defaultdict(list)       # id -> [(level, msg)]

    def err(i, m): issues[i].append(("ERROR", m))
    def warn(i, m): issues[i].append(("WARN", m))

    all_lines = defaultdict(list)    # normalized line -> [(id, n)]
    for les in corpus:               # duplicate lines are checked against the whole library
        for n, l in enumerate(les["lines"], 1):
            k = norm(l["en"])
            if len(k.split()) >= 5:
                all_lines[k].append((les["id"], n))
    for les in lessons:
        # strict editorial rules: every lesson except the 60 original General ones (ids "N-NN")
        lid = les["id"]
        strict = les["area"] == "it" or not re.fullmatch(r"\d-\d{2}", lid)
        lines, spk, vocab = les["lines"], les["speakers"], les.get("vocab", [])
        dialogue = " ".join(l["en"] for l in lines)
        dl = dialogue.lower()

        # lines + translations
        lo, hi = (14, 22) if les.get("group") == "java-backend" else (12, 20)
        if strict and not lo <= len(lines) <= hi:
            err(lid, f"{len(lines)} lines (this group needs {lo}-{hi})")
        seen = set()
        for n, l in enumerate(lines, 1):
            en, vi = l["en"].strip(), l["vi"].strip()
            if not vi:
                err(lid, f"line {n}: empty Vietnamese")
            elif not VI_DIACRITICS.search(vi) and len(vi.split()) > 2:
                err(lid, f"line {n}: Vietnamese has no diacritics: {vi!r}")
            if norm(vi) == norm(en):
                err(lid, f"line {n}: Vietnamese equals English")
            k = norm(en)
            if k in seen:
                warn(lid, f"line {n}: repeated line in the same lesson: {en!r}")
            seen.add(k)
            nw = len(words(en))
            if strict and nw > MAX_WORDS[les["level"]]:
                warn(lid, f"line {n}: {nw} words, long for {les['level']} (max ~{MAX_WORDS[les['level']]})")
            if TTS_HOSTILE.search(build.tts_text(l)):
                warn(lid, f"line {n}: symbols TTS may read badly: {build.tts_text(l)!r} (add 'say')")
            if re.search(r"\bA [A-Z]\b", build.tts_text(l)):
                err(lid, f"line {n}: spaced capital 'A X' is read as the article 'uh' by Kokoro; write the acronym (AM, AZ): {build.tts_text(l)!r}")
            if en[-1:] not in ".?!\"'…" :
                warn(lid, f"line {n}: no final punctuation")

        # speakers
        used = {l["s"] for l in lines}
        for k in spk:
            if k not in used:
                warn(lid, f"speaker {k} defined but never speaks")
        if strict and len(used) < 2:
            err(lid, "dialogue needs at least 2 speakers")
        names = [v.get("name", k) for k, v in spk.items()]
        if len(set(names)) != len(names):
            err(lid, f"duplicate speaker names {names}")
        voices = [v["voice"] for v in spk.values()]
        if len(set(voices)) != len(voices):
            err(lid, f"two speakers share one voice {voices}")
        for k, v in spk.items():
            engine, name = v["voice"].split(":", 1)
            if engine == "kokoro":
                if name not in KOKORO_OK:
                    err(lid, f"speaker {k}: voice {name} is not approved (use one of {sorted(KOKORO_OK)})")
                if v.get("gender") == "female" and not name.startswith(FEMALE_PREFIX):
                    err(lid, f"speaker {k} ({v.get('name')}) is female but voice {name} is not")
                if v.get("gender") == "male" and not name.startswith(MALE_PREFIX):
                    err(lid, f"speaker {k} ({v.get('name')}) is male but voice {name} is not")
            elif engine == "edge" and v.get("gender") in ("female", "male"):
                g = EDGE_GENDER.get(name.split("-")[2].removesuffix("Neural").removesuffix("Multilingual"))
                if g and g != v["gender"]:
                    err(lid, f"speaker {k} ({v.get('name')}) is {v['gender']} but voice {name} is {g}")

        # vocab
        # Vocabulary rules (rebuilt 2026-12): 8-16 items mixing single words and phrases,
        # every example is a sentence quoted from this lesson's own dialogue.
        if not 8 <= len(vocab) <= 16:
            err(lid, f"{len(vocab)} vocab items (need 8-16)")
        n_words = sum(v.get("pos", "").strip().lower() in WORD_POS for v in vocab)
        if vocab and (n_words < 4 or len(vocab) - n_words < 4):
            warn(lid, f"vocab balance: {n_words} single words, {len(vocab) - n_words} phrases (aim 5-8 each)")
        vw = [v["w"].lower() for v in vocab]
        if len(set(vw)) != len(vw):
            err(lid, "duplicate vocab entries")
        for v in vocab:
            w = v["w"]
            stem = re.sub(r"(e|s|es|ed|ing)$", "", w.lower()) if len(w) > 5 else w.lower()
            nd = " " + norm(dialogue) + " "
            if norm(w) not in nd and stem not in nd:
                parts = [re.sub(r"(s|es|ed|ing)$", "", x) for x in norm(w).split()]
                if len(parts) > 1 and all(x in nd for x in parts):
                    warn(lid, f"vocab '{w}': words appear in the dialogue but not as one phrase")
                elif strict:
                    err(lid, f"vocab '{w}' does not appear in the dialogue")
                else:
                    warn(lid, f"vocab '{w}' does not appear in the dialogue (legacy lesson)")
            if "ipa" in v and not IPA_OK.match(v["ipa"]):
                err(lid, f"vocab '{w}': IPA must look like /.../, got {v['ipa']!r}")
            for f in ("pos", "ipa", "explain", "example", "exampleVi", "collocations"):
                if not v.get(f):
                    err(lid, f"vocab '{w}': missing {f}")
            if v.get("example") and w.lower() not in v["example"].lower() and stem not in v["example"].lower():
                warn(lid, f"vocab '{w}': example does not contain the word")
            if v.get("example") and not any(norm(v["example"]) in norm(l["en"]) for l in lines):
                err(lid, f"vocab '{w}': example must be quoted from this lesson's dialogue")
            if v.get("vi") and not VI_DIACRITICS.search(v["vi"]) and len(v["vi"].split()) > 1:
                warn(lid, f"vocab '{w}': Vietnamese has no diacritics")

        # provenance
        if strict:
            if les["area"] == "it" and not les.get("sources"):
                err(lid, "IT lessons must list sources (reference docs used to check facts)")
            for s in les.get("sources", []):
                if not s.get("url", "").startswith("https://"):
                    err(lid, f"source {s.get('title')!r}: url must be https")
            if les["license"].get("text") != "CC BY 4.0":
                warn(lid, f"license.text is {les['license'].get('text')!r}")
            if "audio" in les["license"]:
                err(lid, "license.audio must not be set by hand; build.py derives it from the TTS engine")
            if not les.get("scenario"):
                warn(lid, "no scenario")

    mine = {l["id"] for l in lessons}
    for k, refs in all_lines.items():
        ids = {r[0] for r in refs}
        if len(ids) > 1:
            for lid, n in refs:
                if lid in mine:
                    warn(lid, f"line {n} also appears in {sorted(ids - {lid})}")

    # near-duplicate lessons / titles (whole library)
    sh = {l["id"]: shingles(l) for l in corpus}
    titles = defaultdict(list)
    for l in corpus:
        titles[norm(l["title"])].append(l["id"])
    for les in lessons:
        lid = les["id"]
        if len(titles[norm(les["title"])]) > 1:
            err(lid, f"title {les['title']!r} also used by {sorted(set(titles[norm(les['title'])]) - {lid})}")
        best = max(((len(sh[lid] & sh[o]) / max(1, len(sh[lid] | sh[o])), o) for o in sh if o != lid), default=(0, None))
        if best[0] >= 0.25:
            err(lid, f"dialogue is {best[0]:.0%} identical (word 3-grams) to {best[1]}")
        elif best[0] >= 0.08:
            warn(lid, f"dialogue overlaps {best[0]:.0%} (word 3-grams) with {best[1]}")

    oov = {}
    if g2p:
        jobs, refs = [], []
        for les in lessons:
            for n, l in enumerate(les["lines"], 1):
                voice = les["speakers"][l["s"]]["voice"]
                if voice.startswith("kokoro:"):
                    jobs.append({"voice": voice.split(":", 1)[1], "text": build.synth_text(voice, l)})
                    refs.append((les["id"], n))
        if jobs:
            texts = {ref: j["text"] for ref, j in zip(refs, jobs)}
            for (lid, n), r in zip(refs, build.run_kokoro(jobs, mode="g2p")):
                if phonemes and re.search(r"[A-Z]{2,}|\d|\[|[A-Z][a-z]+[A-Z]", texts[(lid, n)]):
                    print(f"[phonemes] {lid} {n}: {texts[(lid, n)]}\n           {r.get('phonemes')}")
                if r.get("error"):
                    err(lid, f"line {n}: g2p failed: {r['error']}")
                for w in r.get("oov", []):
                    err(lid, f"line {n}: Kokoro does not know '{w}' (add it to tools/pipeline/lexicon.json)")
                    oov.setdefault(w, []).append(f"{lid}:{n}")
    return issues, oov


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--area")
    ap.add_argument("--ids", nargs="*")
    ap.add_argument("--no-g2p", action="store_true")
    ap.add_argument("--phonemes", action="store_true", help="print Kokoro phonemes of lines with acronyms, digits, names")
    args = ap.parse_args()

    areas, lessons, errors = build.load_content()
    if errors:
        print("Schema/structure errors:")
        for e in errors:
            print("  -", e)
    corpus = lessons
    if args.area:
        lessons = [l for l in lessons if l["area"] == args.area]
    if args.ids:
        lessons = [l for l in lessons if l["id"] in args.ids]
    issues, oov = lint(lessons, g2p=not args.no_g2p, corpus=corpus, phonemes=args.phonemes)

    n_err = len(errors) + sum(1 for v in issues.values() for lv, _ in v if lv == "ERROR")
    n_warn = sum(1 for v in issues.values() for lv, _ in v if lv == "WARN")
    md = [f"# Lint report\n", f"{len(lessons)} lessons, {n_err} errors, {n_warn} warnings\n"]
    for e in errors:
        md.append(f"- ERROR (schema) {e}")
    for les in lessons:
        items = issues.get(les["id"], [])
        if items:
            md.append(f"\n## {les['id']} — {les['title']}\n")
            md += [f"- {lv} {m}" for lv, m in items]
    if oov:
        md.append("\n## Unknown words (Kokoro)\n")
        md += [f"- `{w}`: {', '.join(r)}" for w, r in sorted(oov.items())]
    build.REPORTS.mkdir(parents=True, exist_ok=True)
    (build.REPORTS / "lint-latest.md").write_text("\n".join(md) + "\n", encoding="utf-8")
    (build.REPORTS / "lint-latest.json").write_text(json.dumps(
        {"errors": n_err, "warnings": n_warn, "schema": errors, "oov": oov,
         "lessons": {k: [{"level": lv, "msg": m} for lv, m in v] for k, v in issues.items()}},
        ensure_ascii=False, indent=1), encoding="utf-8")
    print("\n".join(md))
    sys.exit(1 if n_err else 0)


if __name__ == "__main__":
    main()
