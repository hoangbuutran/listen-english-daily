"""Build content + audio for the PWA (v3 layout).

  content/<area>/_area.json              area + groups metadata
  content/<area>/<group>/<id>.json       one lesson per file (schema: content/schema/lesson.schema.json)

Output (public/):
  data/catalog.json                      light index of all lessons (loaded at start)
  data/packs/<area>-<group>.<hash>.json  transcripts, timings, vocab (loaded when a lesson opens)
  audio/<id>.<sha8>.mp3                  one file per lesson; the name changes only when the audio changes
  build-info.js                          app shell version + precache list for the service worker

Audio is only rebuilt for lessons whose "audio key" (voices + spoken text + timing params) changed;
single sentences are cached in build_cache/ so editing one line re-synthesises only that line.

Usage:
  .venv\\Scripts\\python tools\\build.py           build
  .venv\\Scripts\\python tools\\build.py --check   validate content only
"""
import argparse
import os
import uuid
import re
import time
import asyncio
import datetime as dt
import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
CACHE = ROOT / "build_cache"
MANIFEST = CACHE / "audio_manifest.json"
PUB = ROOT / "public"
OUT_AUDIO = PUB / "audio"
OUT_DATA = PUB / "data"
OUT_PACKS = OUT_DATA / "packs"

SR = 24000            # sample rate of the final file
BITRATE = "48k"
GAP_LINE = 0.55       # pause between lines (s)
LEAD = 0.3            # silence at start
TAIL = 1.2            # silence at end (gap before next lesson)
AUDIO_FORMAT_VERSION = 1
KOKORO_SPEED = 0.95   # slightly slower than default, for learners
TTS_PY = ROOT / ".venv-tts" / "Scripts" / "python.exe"
KOKORO_WORKER = ROOT / "tools" / "tts_kokoro_worker.py"
LEXICON_FILE = ROOT / "tools" / "pipeline" / "lexicon.json"
SYNTH_TIMES = CACHE / "tts" / "synth_times.json"   # cache file name -> seconds it took to synthesize
REPORTS = CACHE / "reports"

# Pronunciation clips for vocabulary items (one short mp3 per distinct word/phrase, shared by all lessons).
# The app finds a clip by hashing the text itself (see vocabKey in public/js/vocab-audio.js), so the
# lesson data and lesson hashes do not change. Changing voice/speed/format => bump VOCAB_FMT.
VOCAB_FMT = "v1"                     # must match FMT in vocab-audio.js (v2 was the Edge experiment)
VOCAB_VOICE = "kokoro:af_heart"
VOCAB_SPEED = 0.9
VOCAB_BITRATE = "48k"
OUT_VOCAB = PUB / "vocab"

# Audio licence is derived from the TTS engine, never copied from the text licence.
AUDIO_LICENSE = {
    "edge": "Generated with edge-tts (Microsoft Edge Read Aloud service). Not covered by CC BY 4.0; redistribution terms unclear.",
    "kokoro": "Speech synthesized by this project with Kokoro-82M (hexgrad, Apache-2.0 weights) via the kokoro and misaki "
              "libraries (Apache-2.0). No third-party recording is used.",
}

SHELL_FILES = ["./", "index.html", "app.css", "manifest.webmanifest",
               "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/apple-touch-icon.png"]


def sha(data, n=None):
    if isinstance(data, str):
        data = data.encode("utf-8")
    h = hashlib.sha1(data).hexdigest()
    return h[:n] if n else h


def canon(obj) -> str:
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def tts_text(line) -> str:
    return line.get("say") or line["en"]


_lexicon = None


def lexicon():
    global _lexicon
    if _lexicon is None:
        data = json.loads(LEXICON_FILE.read_text(encoding="utf-8")) if LEXICON_FILE.exists() else {}
        words = {k: v for k, v in data.items() if not k.startswith("_")}
        rx = re.compile(r"(?<![\w\[/])(" + "|".join(re.escape(w) for w in sorted(words, key=len, reverse=True)) + r")(?![\w\]])") if words else None
        _lexicon = (words, rx)
    return _lexicon


def synth_text(voice: str, line) -> str:
    """Text actually sent to the engine. Kokoro gets misaki pronunciation overrides from the lexicon."""
    text = tts_text(line)
    if voice.startswith("kokoro:"):
        words, rx = lexicon()
        if rx:
            text = rx.sub(lambda m: f"[{m.group(1)}](/{words[m.group(1)]}/)", text)
    return text


def line_spec(voice: str, line) -> list:
    """Per-line audio key part. Edge keeps the v2 form so the 60 old lessons are never rebuilt."""
    if voice.startswith("kokoro:"):
        return [voice, synth_text(voice, line), KOKORO_SPEED]
    return [voice, tts_text(line)]


def audio_key(lesson) -> str:
    """Everything that influences the lesson mp3. Same key => reuse existing audio."""
    spk = lesson["speakers"]
    return sha(canon({
        "fmt": AUDIO_FORMAT_VERSION, "sr": SR, "br": BITRATE, "gap": GAP_LINE, "lead": LEAD, "tail": TAIL,
        "lines": [line_spec(spk[l["s"]]["voice"], l) for l in lesson["lines"]],
    }))


def engines_of(lesson) -> set:
    return {v["voice"].split(":", 1)[0] for v in lesson["speakers"].values()}


def lesson_license(lesson) -> dict:
    lic = dict(lesson["license"])
    if "audio" not in lic:
        lic["audio"] = " ".join(AUDIO_LICENSE[e] for e in sorted(engines_of(lesson)))
    return lic


# ---------------------------------------------------------------- loading + validation

def load_content():
    from jsonschema import Draft202012Validator
    schema = json.loads((CONTENT / "schema" / "lesson.schema.json").read_text(encoding="utf-8"))
    validator = Draft202012Validator(schema)
    areas, lessons, errors = [], [], []
    for area_file in sorted(CONTENT.glob("*/_area.json")):
        area = json.loads(area_file.read_text(encoding="utf-8"))
        areas.append(area)
        group_ids = {g["id"] for g in area["groups"]}
        for f in sorted(area_file.parent.glob("*/*.json")):
            if f.name.startswith("_"):
                continue
            try:
                les = json.loads(f.read_text(encoding="utf-8"))
            except json.JSONDecodeError as e:
                errors.append(f"{f}: invalid JSON: {e}")
                continue
            for err in validator.iter_errors(les):
                errors.append(f"{f.relative_to(ROOT)}: {'/'.join(map(str, err.path))}: {err.message}")
            if les.get("area") != area["id"]:
                errors.append(f"{f.name}: area '{les.get('area')}' != folder area '{area['id']}'")
            if les.get("group") not in group_ids:
                errors.append(f"{f.name}: unknown group '{les.get('group')}'")
            if f.stem != les.get("id"):
                errors.append(f"{f.name}: file name must equal id '{les.get('id')}'")
            for i, l in enumerate(les.get("lines", [])):
                if l.get("s") not in les.get("speakers", {}):
                    errors.append(f"{les.get('id')} line {i + 1}: speaker '{l.get('s')}' not defined")
            les["_file"] = f
            lessons.append(les)
    seen = {}
    for les in lessons:
        if les.get("id") in seen:
            errors.append(f"duplicate id {les['id']}: {les['_file']} and {seen[les['id']]}")
        seen[les.get("id")] = les["_file"]
    areas.sort(key=lambda a: a.get("order", 99))
    return areas, lessons, errors


# ---------------------------------------------------------------- TTS backends

def line_cache_path(voice: str, line) -> Path:
    engine, name = voice.split(":", 1)
    if engine == "edge":  # v2-compatible cache location
        text = tts_text(line)
        return CACHE / f"{sha(f'{name}|{text}', 16)}.mp3"
    _, text, speed = line_spec(voice, line)
    return CACHE / "tts" / engine / f"{sha(f'{name}|{speed}|{text}', 16)}.wav"


async def synth_edge(name, text, out: Path):
    import edge_tts
    tmp = out.with_suffix(".tmp")
    await edge_tts.Communicate(text, name, rate="-5%").save(str(tmp))
    tmp.replace(out)


BACKENDS = {"edge": synth_edge}


async def synth(voice, line, sem, times):
    p = line_cache_path(voice, line)
    if p.exists() and p.stat().st_size > 0:
        return 0
    engine, name = voice.split(":", 1)
    if engine not in BACKENDS:
        raise RuntimeError(f"No TTS backend for '{engine}'")
    text = tts_text(line)
    p.parent.mkdir(parents=True, exist_ok=True)
    async with sem:
        for attempt in range(4):
            try:
                t = time.time()
                await BACKENDS[engine](name, text, p)
                times[p.name] = round(time.time() - t, 3)
                return 1
            except Exception as e:  # network hiccup -> retry
                print(f"  retry {attempt + 1} ({e}) : {text[:40]}", file=sys.stderr)
                await asyncio.sleep(2 + attempt * 2)
    raise RuntimeError(f"TTS failed: {voice} {text}")


def run_kokoro(jobs, mode="synth"):
    """Run the Kokoro worker (separate Python 3.12 venv) on a batch. Returns its result list."""
    if not TTS_PY.exists():
        raise RuntimeError(f"Kokoro venv missing: {TTS_PY} (see README, 'TTS setup')")
    work = CACHE / "tts" / "kokoro"
    work.mkdir(parents=True, exist_ok=True)
    tag = f"{os.getpid()}-{uuid.uuid4().hex[:8]}"   # unique per run: several linters may run at once
    jp, rp = work / f"_{mode}_{tag}_jobs.json", work / f"_{mode}_{tag}_results.json"
    jp.write_text(json.dumps(jobs, ensure_ascii=False), encoding="utf-8")
    rp.unlink(missing_ok=True)
    proc = subprocess.run([str(TTS_PY), str(KOKORO_WORKER), mode, str(jp), str(rp)],
                          env={**os.environ, "PYTHONIOENCODING": "utf-8", "HF_HUB_OFFLINE": "1"})
    if proc.returncode != 0 or not rp.exists():
        raise RuntimeError(f"Kokoro worker failed (exit {proc.returncode})")
    results = json.loads(rp.read_text(encoding="utf-8"))
    jp.unlink(missing_ok=True); rp.unlink(missing_ok=True)
    return results


def synth_kokoro_batch(lessons, times, errors, workers=1):
    jobs, seen = [], set()
    for les in lessons:
        for i, ln in enumerate(les["lines"]):
            voice = les["speakers"][ln["s"]]["voice"]
            if not voice.startswith("kokoro:"):
                continue
            p = line_cache_path(voice, ln)
            if (p.exists() and p.stat().st_size > 0) or str(p) in seen:
                continue
            seen.add(str(p))
            jobs.append({"voice": voice.split(":", 1)[1], "text": synth_text(voice, ln), "out": str(p),
                         "speed": KOKORO_SPEED, "_ref": f"{les['id']} line {i + 1}"})
    if not jobs:
        return 0
    workers = max(1, min(workers, len(jobs)))
    print(f"Kokoro: synthesizing {len(jobs)} sentences with {workers} worker(s) ...")
    chunks = [jobs[i::workers] for i in range(workers)]
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(workers) as ex:
        pairs = [(j, r) for chunk, res in zip(chunks, ex.map(run_kokoro, chunks)) for j, r in zip(chunk, res)]
    done = 0
    for job, r in pairs:
        if r["ok"]:
            times[Path(job["out"]).name] = r["seconds"]
            done += 1
        else:
            errors.append(f"{job['_ref']}: TTS error: {r['error']}")
    return done


# ---------------------------------------------------------------- audio assembly

def ffmpeg():
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def decode_pcm(path: Path) -> bytes:
    """Decode to raw s16le mono PCM, trimming leading/trailing silence."""
    cmd = [ffmpeg(), "-v", "error", "-i", str(path),
           "-af", "silenceremove=start_periods=1:start_threshold=-50dB,"
                  "areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse",
           "-f", "s16le", "-ac", "1", "-ar", str(SR), "-"]
    return subprocess.run(cmd, check=True, capture_output=True).stdout


def silence(sec: float) -> bytes:
    return b"\x00\x00" * int(SR * sec)


def assemble(lesson):
    spk = lesson["speakers"]
    pcm = bytearray(silence(LEAD))
    timings = []
    for j, ln in enumerate(lesson["lines"]):
        start = len(pcm) / 2 / SR
        pcm += decode_pcm(line_cache_path(spk[ln["s"]]["voice"], ln))
        timings.append([round(start, 2), round(len(pcm) / 2 / SR, 2)])
        pcm += silence(GAP_LINE if j < len(lesson["lines"]) - 1 else TAIL)
    mp3 = subprocess.run([ffmpeg(), "-v", "error", "-f", "s16le", "-ac", "1", "-ar", str(SR), "-i", "-",
                          "-codec:a", "libmp3lame", "-b:a", BITRATE, "-f", "mp3", "-"],
                         input=bytes(pcm), check=True, capture_output=True).stdout
    return mp3, timings, round(len(pcm) / 2 / SR, 2)


# ---------------------------------------------------------------- vocabulary pronunciation clips

def vocab_text(w: str) -> str:
    return " ".join(w.split())


def vocab_key(w: str) -> str:
    """Must match vocabKey() in public/js/vocab-audio.js: sha1("v1|" + text), first 12 hex chars."""
    return sha(f"{VOCAB_FMT}|{vocab_text(w)}", 12)


# Vocabulary-only pronunciations (misaki phonemes) for words Kokoro does not know on their own.
# Kept out of lexicon.json on purpose: changing the lexicon would change dialogue audio keys.
VOCAB_SAY = {
    "nullable": "nˈʌləbᵊl", "post-mortem": "pˌOstmˈɔɹtəm", "keyset": "kˈisˌɛt", "overwrote": "ˌOvəɹ ɹˈOt",
    "subquery": "sˈʌbkwˌɪɹi", "savepoint": "sˈAvpˌYnt", "frontend": "fɹˈʌntˌɛnd", "runbook": "ɹˈʌnbˌʊk",
    "deserialize": "dˌisˈɪɹiəlˌIz", "deployable": "dəplˈYəbᵊl", "tuples": "tˈupᵊlz", "upsert": "ˈʌpsˌɜɹt",
}
_vocab_say_rx = re.compile(r"(?<![\w\[/])(" + "|".join(re.escape(w) for w in sorted(VOCAB_SAY, key=len, reverse=True)) + r")(?![\w\]])", re.I)


def vocab_line(text: str) -> dict:
    say = _vocab_say_rx.sub(lambda m: f"[{m.group(1)}](/{VOCAB_SAY[m.group(1).lower()]}/)", text)
    return {"en": text, "say": say} if say != text else {"en": text}


def vocab_wav(text: str) -> Path:
    line = vocab_line(text)
    _, spoken, _ = line_spec(VOCAB_VOICE, line)
    return CACHE / "tts" / "kokoro" / f"{sha(VOCAB_VOICE.split(':', 1)[1] + f'|{VOCAB_SPEED}|{spoken}', 16)}.wav"


def build_vocab_audio(lessons, workers=2, limit=None):
    """Synthesize missing clips (Kokoro, cached per text) and write public/vocab/<key>.mp3.
    Returns (clips, written, synthesized, failures, bytes). TTS failures only skip that clip."""
    texts = {}
    for les in lessons:
        for v in les.get("vocab", []):
            t = vocab_text(v["w"])
            texts.setdefault(vocab_key(t), t)
    items = sorted(texts.items())
    if limit:
        items = items[:limit]
    OUT_VOCAB.mkdir(parents=True, exist_ok=True)
    todo = [(k, t) for k, t in items if not (OUT_VOCAB / f"{k}.mp3").exists()]
    jobs, seen = [], set()
    for k, t in todo:
        p = vocab_wav(t)
        if (p.exists() and p.stat().st_size > 0) or str(p) in seen:
            continue
        seen.add(str(p))
        jobs.append({"voice": VOCAB_VOICE.split(":", 1)[1], "text": synth_text(VOCAB_VOICE, vocab_line(t)), "out": str(p),
                     "speed": VOCAB_SPEED, "_ref": t})
    failures, synthesized = [], 0
    if jobs:
        print(f"Vocab audio: synthesizing {len(jobs)} clips with {workers} worker(s) ...")
        chunks = [jobs[i::workers] for i in range(workers)] if workers > 1 else [jobs]
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(len(chunks)) as ex:
            for chunk, results in zip(chunks, ex.map(run_kokoro, chunks)):
                for job, r in zip(chunk, results):
                    if r["ok"]:
                        synthesized += 1
                    else:
                        failures.append(f"{job['_ref']}: {r['error']}")
    written = 0
    for k, t in todo:
        wav = vocab_wav(t)
        if not wav.exists():
            continue
        pcm = silence(0.12) + decode_pcm(wav) + silence(0.25)
        mp3 = subprocess.run([ffmpeg(), "-v", "error", "-f", "s16le", "-ac", "1", "-ar", str(SR), "-i", "-",
                              "-codec:a", "libmp3lame", "-b:a", VOCAB_BITRATE, "-f", "mp3", "-"],
                             input=pcm, check=True, capture_output=True).stdout
        (OUT_VOCAB / f"{k}.mp3").write_bytes(mp3)
        written += 1
    if not limit:   # drop clips no lesson uses any more
        keep = {f"{k}.mp3" for k, _ in items}
        for f in OUT_VOCAB.glob("*.mp3"):
            if f.name not in keep:
                f.unlink()
    present = [OUT_VOCAB / f"{k}.mp3" for k, _ in items if (OUT_VOCAB / f"{k}.mp3").exists()]
    return len(present), written, synthesized, failures, sum(f.stat().st_size for f in present)


# ---------------------------------------------------------------- export

def write_if_changed(path: Path, data: bytes):
    if path.exists() and path.read_bytes() == data:
        return False
    path.write_bytes(data)
    return True


def export(areas, lessons, manifest):
    OUT_PACKS.mkdir(parents=True, exist_ok=True)
    order = {a["id"]: (a.get("order", 99), {g["id"]: g.get("order", 99) for g in a["groups"]}) for a in areas}
    lessons = sorted(lessons, key=lambda l: (order[l["area"]][0], order[l["area"]][1][l["group"]], l.get("order", 9999), l["id"]))

    packs, catalog_lessons = {}, []
    for les in lessons:
        m = manifest[les["id"]]
        pack_id = f"{les['area']}-{les['group']}"
        entry = {
            "id": les["id"],
            "speakers": {k: {kk: vv for kk, vv in v.items() if kk != "voice"} for k, v in les["speakers"].items()},
            "lines": [{"s": l["s"], "en": l["en"], "vi": l["vi"], "t0": t[0], "t1": t[1]} for l, t in zip(les["lines"], m["timings"])],
            "vocab": les["vocab"], "sources": les.get("sources", []), "license": lesson_license(les),
        }
        lesson_hash = sha(canon(entry) + m["sha8"], 10)
        entry["hash"] = lesson_hash
        packs.setdefault(pack_id, {})[les["id"]] = entry
        catalog_lessons.append({
            "id": les["id"], "area": les["area"], "group": les["group"], "level": les["level"],
            "topic": les.get("topic"), "title": les["title"], "titleVi": les["titleVi"], "tags": les.get("tags", []),
            "kw": [v["w"] for v in les["vocab"]],
            "duration": m["duration"], "size": m["size"], "audio": f"audio/{m['file']}",
            "hash": lesson_hash, "rev": les["rev"], "pack": pack_id, "lines": len(les["lines"]),
        })

    pack_meta, keep_packs = {}, set()
    for pid, content in packs.items():
        data = canon({"id": pid, "lessons": content}).encode("utf-8")
        name = f"{pid}.{sha(data, 8)}.json"
        write_if_changed(OUT_PACKS / name, data)
        keep_packs.add(name)
        pack_meta[pid] = {"url": f"data/packs/{name}", "size": len(data)}

    content_hash = sha("".join(l["hash"] for l in catalog_lessons), 8)
    catalog = {
        "schema": 3,
        "version": f"{dt.date.today().isoformat()}.{content_hash}",
        "contentHash": content_hash,
        "areas": [{k: a[k] for k in ("id", "title", "titleVi", "groups")} for a in areas],
        "packs": pack_meta,
        "lessons": catalog_lessons,
    }
    old = OUT_DATA / "catalog.json"
    if old.exists():
        prev = json.loads(old.read_text(encoding="utf-8"))
        if prev.get("contentHash") == content_hash:
            catalog["version"] = prev["version"]  # unchanged content keeps its version
    write_if_changed(old, json.dumps(catalog, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))

    # remove files no build references any more (clients keep their own cached copies)
    keep_audio = {m["file"] for m in manifest.values() if m["file"]}
    removed = 0
    for f in OUT_PACKS.glob("*.json"):
        if f.name not in keep_packs:
            f.unlink(); removed += 1
    for f in OUT_AUDIO.glob("*.mp3"):
        if f.name not in keep_audio:
            f.unlink(); removed += 1
    return catalog, removed


def write_build_info():
    js_files = sorted("js/" + p.name for p in (PUB / "js").glob("*.js"))
    files = SHELL_FILES + js_files
    h = hashlib.sha1()
    for f in files:
        p = PUB / ("index.html" if f == "./" else f)
        h.update(f.encode()); h.update(p.read_bytes())
    version = h.hexdigest()[:10]
    info = {"version": version, "shell": files}
    write_if_changed(PUB / "build-info.js", ("// generated by tools/build.py — do not edit\nself.BUILD = "
                                              + json.dumps(info, indent=1) + ";\n").encode("utf-8"))
    return version


# ---------------------------------------------------------------- main

async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="validate content only")
    ap.add_argument("--exclude-group", action="append", default=[], metavar="GROUP",
                    help="leave a group out of this build (e.g. lessons still being written)")
    ap.add_argument("--no-vocab-audio", action="store_true", help="skip vocabulary pronunciation clips")
    ap.add_argument("--vocab-limit", type=int, default=None, help="only the first N clips (trial run)")
    ap.add_argument("--tts-workers", type=int, default=2, help="parallel Kokoro workers (dialogue sentences and vocabulary clips)")
    args = ap.parse_args()

    areas, lessons, errors = load_content()
    if args.exclude_group:
        lessons = [l for l in lessons if l.get("group") not in args.exclude_group]
        errors = [e for e in errors if not any(f"{g}" in e for g in args.exclude_group)]
    if errors:
        print("Content errors:")
        for e in errors:
            print("  -", e)
        sys.exit(1)
    print(f"Content OK: {len(areas)} areas, {len(lessons)} lessons")
    if args.check:
        return

    manifest = json.loads(MANIFEST.read_text(encoding="utf-8")) if MANIFEST.exists() else {}
    todo = [l for l in lessons
            if manifest.get(l["id"], {}).get("key") != audio_key(l)
            or not (OUT_AUDIO / manifest[l["id"]]["file"]).exists()]

    started = time.time()
    times = json.loads(SYNTH_TIMES.read_text(encoding="utf-8")) if SYNTH_TIMES.exists() else {}
    tts_errors = []
    synthesized = synth_kokoro_batch(todo, times, tts_errors, workers=max(1, args.tts_workers))
    sem = asyncio.Semaphore(8)
    jobs = [synth(l["speakers"][ln["s"]]["voice"], ln, sem, times) for l in todo for ln in l["lines"]
            if not l["speakers"][ln["s"]]["voice"].startswith("kokoro:")]
    synthesized += sum(await asyncio.gather(*jobs)) if jobs else 0
    SYNTH_TIMES.parent.mkdir(parents=True, exist_ok=True)
    SYNTH_TIMES.write_text(json.dumps(times, indent=0), encoding="utf-8")

    report = {"startedAt": dt.datetime.now().isoformat(timespec="seconds"), "errors": tts_errors, "lessons": []}
    REPORTS.mkdir(parents=True, exist_ok=True)
    report_path = REPORTS / f"build-{dt.datetime.now():%Y%m%d-%H%M%S}.json"
    if tts_errors:
        print("TTS errors (nothing exported; previous build stays live):")
        for e in tts_errors:
            print("  -", e)
        report_path.write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"Report: {report_path.relative_to(ROOT)}")
        sys.exit(1)

    OUT_AUDIO.mkdir(parents=True, exist_ok=True)
    built_ids = set()
    for les in todo:
        mp3, timings, dur = assemble(les)
        sha8 = sha(mp3, 8)
        name = f"{les['id']}.{sha8}.mp3"
        (OUT_AUDIO / name).write_bytes(mp3)
        manifest[les["id"]] = {"key": audio_key(les), "file": name, "sha8": sha8, "size": len(mp3),
                               "duration": dur, "timings": timings}
        built_ids.add(les["id"])
        print(f"  built {les['id']}  {dur:6.1f}s  {les['title']}")
    ids = {l["id"] for l in lessons}
    for k in [k for k in manifest if k not in ids]:
        del manifest[k]
    MANIFEST.parent.mkdir(exist_ok=True)
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")

    vocab_info = None
    if not args.no_vocab_audio:
        vocab_info = build_vocab_audio(lessons, workers=max(1, args.tts_workers), limit=args.vocab_limit)
        report["vocabAudio"] = {"clips": vocab_info[0], "written": vocab_info[1], "synthesized": vocab_info[2],
                                "failures": vocab_info[3], "bytes": vocab_info[4]}
    catalog, removed = export(areas, lessons, manifest)
    app_version = write_build_info()
    total = sum(l["size"] for l in catalog["lessons"])

    for les in lessons:
        m = manifest[les["id"]]
        line_secs = [times.get(line_cache_path(les["speakers"][ln["s"]]["voice"], ln).name) for ln in les["lines"]]
        known = [x for x in line_secs if x is not None]
        report["lessons"].append({
            "id": les["id"], "area": les["area"], "status": "built" if les["id"] in built_ids else "reused",
            "engines": sorted(engines_of(les)), "lines": len(les["lines"]), "duration": m["duration"],
            "size": m["size"], "file": m["file"],
            "synthSeconds": round(sum(known), 2) if len(known) == len(line_secs) else None,
            "lexiconWords": sorted({w for ln in les["lines"] for w in re.findall(r"\[([^\]]+)\]\(/",
                                    synth_text(les["speakers"][ln["s"]]["voice"], ln))}),
        })
    report.update(finishedAt=dt.datetime.now().isoformat(timespec="seconds"), seconds=round(time.time() - started, 1),
                  catalogVersion=catalog["version"], reused=len(lessons) - len(todo), built=len(todo),
                  synthesized=synthesized, totalAudioBytes=total, appVersion=app_version)
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    (REPORTS / "latest.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")

    by_area = {}
    for r in report["lessons"]:
        by_area.setdefault(r["area"], {"built": 0, "reused": 0})[r["status"]] += 1
    print(f"Audio: {len(lessons) - len(todo)} reused, {len(todo)} built, {synthesized} sentences synthesized "
          f"({', '.join(f'{a}: {v}' for a, v in by_area.items())})")
    print(f"Catalog {catalog['version']}: {len(catalog['lessons'])} lessons, {len(catalog['packs'])} packs, "
          f"audio {total / 1e6:.1f} MB; removed {removed} stale files; app shell {app_version}")
    if vocab_info:
        print(f"Vocab audio: {vocab_info[0]} clips ({vocab_info[1]} new, {vocab_info[2]} synthesized), "
              f"{vocab_info[4] / 1e6:.1f} MB; {len(vocab_info[3])} failed")
        for f in vocab_info[3][:20]:
            print("  - vocab TTS:", f)
    print(f"Report: {report_path.relative_to(ROOT)}")


if __name__ == "__main__":
    asyncio.run(main())
