"""Assemble the per-lesson quality report from the pipeline outputs.

Inputs (all produced earlier in the pipeline):
  build_cache/reports/latest.json          build.py      size, duration, synth time, lexicon words
  build_cache/reports/lint-latest.json     lint.py       remaining warnings
  build_cache/reports/verify-latest.json   verify_audio  per-line ASR similarity
  build_cache/reviews/<id>.json            independent reviewer (naturalness / translation / terminology)

  .venv\\Scripts\\python tools\\pilot_report.py --area it > build_cache/reports/pilot.md
"""
import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REP = ROOT / "build_cache" / "reports"
REV = ROOT / "build_cache" / "reviews"


def load(p, default):
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else default


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--area", default="it")
    args = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")

    build = load(REP / "latest.json", {"lessons": []})
    lint = load(REP / "lint-latest.json", {"lessons": {}})
    verify = load(REP / "verify-latest.json", {})
    catalog = load(ROOT / "public" / "data" / "catalog.json", {"lessons": []})
    titles = {l["id"]: l for l in catalog["lessons"]}
    rows = [b for b in build["lessons"] if b["area"] == args.area]

    print("| # | Bài | Level | Câu | Thời lượng | Dung lượng | Thời gian sinh | ASR TB | ASR min | Câu bị cờ |")
    print("|---|---|---|---|---|---|---|---|---|---|")
    tot = {"size": 0, "dur": 0, "synth": 0}
    for n, b in enumerate(rows, 1):
        v = verify.get(b["id"], {})
        c = titles.get(b["id"], {})
        tot["size"] += b["size"]; tot["dur"] += b["duration"]; tot["synth"] += b["synthSeconds"] or 0
        print(f"| {n} | {b['id']} — {c.get('title', '')} | {c.get('level', '')} | {b['lines']} | {b['duration']:.0f} s | "
              f"{b['size'] / 1024:.0f} KB | {b['synthSeconds'] if b['synthSeconds'] is not None else '?'} s | "
              f"{v.get('mean', '—')} | {v.get('min', '—')} | {', '.join(map(str, v.get('flagged', []))) or '—'} |")
    print(f"| | **Tổng** | | | {tot['dur'] / 60:.1f} phút | {tot['size'] / 1e6:.2f} MB | {tot['synth']:.0f} s | | | |")

    for n, b in enumerate(rows, 1):
        c = titles.get(b["id"], {})
        r = load(REV / f"{b['id']}.json", None)
        v = verify.get(b["id"], {})
        print(f"\n### {n}. {c.get('title', b['id'])} (`{b['id']}`, {c.get('level', '')})\n")
        if r:
            for key, label in (("naturalness", "Tự nhiên (EN)"), ("translation", "Bản dịch (VI)"),
                               ("terminology", "Thuật ngữ IT")):
                x = r.get(key, {})
                print(f"- **{label}:** {x.get('score', '?')}/5 — {x.get('notes', '')}")
            if r.get("fixes"):
                print(f"- **Đã sửa theo review ({len(r['fixes'])}):** " + "; ".join(r["fixes"]))
        else:
            print("- Review: CHƯA CÓ")
        print(f"- **Phát âm (ASR Whisper small.en):** TB {v.get('mean', '—')}, thấp nhất {v.get('min', '—')}. "
              f"Từ dùng lexicon: {', '.join(b['lexiconWords']) or 'không'}.")
        for line in v.get("lines", []):
            if line["score"] < 0.95:
                print(f"  - câu {line['n']} ({line['score']}): \"{line['text']}\" → nghe: \"{line.get('heard2', line['heard'])}\"")
        warns = [i["msg"] for i in lint["lessons"].get(b["id"], []) if i["level"] == "WARN"]
        if warns:
            print(f"- **Lint cảnh báo còn lại:** " + "; ".join(warns))


if __name__ == "__main__":
    main()
