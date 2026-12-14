"""One-off migration of the v2 content layout to v3 (run once; safe to re-run, it refuses if already done).

v2: content/level1..4.json + public/audio/<id>.mp3 + public/data/content.json
v3: content/general/_area.json + content/general/<group>/<id>.json (one file per lesson)
    public/audio/<id>.<sha8>.mp3  (same bytes, same sha8 the v2 app used in '?v=')
    build_cache/audio_manifest.json  (timings + audio key, so build.py does not rebuild audio)

Voices are written into each lesson exactly as v2 assigned them by position, so no audio changes.
"""
import hashlib
import json
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build import audio_key, ROOT  # noqa: E402

CONTENT = ROOT / "content"
PUB = ROOT / "public"
MANIFEST = ROOT / "build_cache" / "audio_manifest.json"

FEMALE = ["en-US-AvaNeural", "en-US-JennyNeural", "en-US-EmmaNeural", "en-US-AriaNeural", "en-US-MichelleNeural"]
MALE = ["en-US-AndrewNeural", "en-US-BrianNeural", "en-US-GuyNeural", "en-US-ChristopherNeural", "en-US-EricNeural"]
LEVEL_SLUG = {1: "beginner", 2: "elementary", 3: "intermediate", 4: "upper-intermediate"}
TEXT_LICENSE = "CC BY 4.0"
EDGE_AUDIO_LICENSE = ("Generated with edge-tts (Microsoft Edge Read Aloud service). "
                      "Not covered by CC BY 4.0; redistribution terms unclear.")


def main():
    if (CONTENT / "general" / "_area.json").exists():
        sys.exit("Already migrated (content/general/_area.json exists).")
    old = json.loads((PUB / "data" / "content.json").read_text(encoding="utf-8"))
    built = {les["id"]: les for lv in old["levels"] for les in lv["lessons"]}
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8")) if MANIFEST.exists() else {}

    area = {"id": "general", "title": "General English", "titleVi": "Tiếng Anh giao tiếp", "order": 1, "groups": []}
    n = 0
    for f in sorted(CONTENT.glob("level*.json")):
        lv = json.loads(f.read_text(encoding="utf-8"))
        slug = LEVEL_SLUG[lv["id"]]
        area["groups"].append({"id": slug, "title": lv["title"], "titleVi": lv["titleVi"], "level": slug, "order": lv["id"]})
        out_dir = CONTENT / "general" / slug
        out_dir.mkdir(parents=True, exist_ok=True)
        for i, les in enumerate(lv["lessons"]):
            idx = i + lv["id"]  # v2 voices_for(i + level id)
            speakers = {
                "A": {"gender": "female", "voice": "edge:" + FEMALE[idx % len(FEMALE)]},
                "B": {"gender": "male", "voice": "edge:" + MALE[(idx * 2) % len(MALE)]},
            }
            lesson = {
                "id": les["id"], "area": "general", "group": slug, "order": i + 1, "level": slug, "topic": None,
                "title": les["title"], "titleVi": les["titleVi"], "tags": [],
                "speakers": speakers, "lines": les["lines"], "vocab": les["vocab"],
                "sources": [],
                "license": {"text": TEXT_LICENSE, "audio": EDGE_AUDIO_LICENSE},
                "author": "Claude (AI) for this project", "createdAt": "2026-12-14", "rev": 1,
            }
            (out_dir / f"{les['id']}.json").write_text(json.dumps(lesson, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

            # audio: rename v2 file to its hashed name (identical bytes)
            b = built[les["id"]]
            src = PUB / "audio" / f"{les['id']}.mp3"
            sha8 = b["audio"].split("?v=")[1]
            assert hashlib.sha1(src.read_bytes()).hexdigest()[:8] == sha8, f"audio changed since v2 build: {src}"
            dst = PUB / "audio" / f"{les['id']}.{sha8}.mp3"
            src.rename(dst)
            assert [(l["en"]) for l in b["lines"]] == [l["en"] for l in les["lines"]], f"content differs from built audio: {les['id']}"
            manifest[les["id"]] = {
                "key": audio_key(lesson), "file": dst.name, "sha8": sha8, "size": dst.stat().st_size,
                "duration": b["duration"], "timings": [[l["t0"], l["t1"]] for l in b["lines"]],
            }
            n += 1
    (CONTENT / "general" / "_area.json").write_text(json.dumps(area, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    # old sources are kept in build_cache/legacy_v2; remove them from content/ so build.py reads only v3
    for f in CONTENT.glob("level*.json"):
        f.unlink()
    (PUB / "data" / "content.json").unlink()
    print(f"Migrated {n} lessons. Audio renamed, manifest seeded.")


if __name__ == "__main__":
    main()
