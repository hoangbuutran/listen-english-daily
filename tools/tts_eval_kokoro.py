"""Evaluate Kokoro TTS for IT vocabulary: phonemes, speed, file size, several voices.

Run with the TTS venv (Python 3.12):  .venv-tts\\Scripts\\python tools\\tts_eval_kokoro.py
Writes build_cache/kokoro_eval/<voice>/<n>.wav and build_cache/kokoro_eval/report.json
"""
import json
import time
from pathlib import Path

import numpy as np
import soundfile as sf
from kokoro import KPipeline
from misaki import en

OUT = Path(__file__).resolve().parent.parent / "build_cache" / "kokoro_eval"
TERMS = ["Kubernetes", "PostgreSQL", "asynchronous", "repository", "middleware",
         "scalability", "concurrency", "latency", "deployment", "infrastructure"]
EXTRA = ["API", "SQL", "JSON", "AWS", "CI/CD", "DevOps", "GitHub", "OAuth", "Redis", "nginx", "npm", "UI", "UX",
         "p95", "SQL query", "staging", "rollback", "Terraform", "EC2", "S3", "PR", "LGTM", "Docker", "async/await"]
SENTENCES = [
    "We're deploying the new middleware to Kubernetes this afternoon.",
    "The PostgreSQL query is slow because the table has no index.",
    "Let's make this call asynchronous so it doesn't block the request.",
    "Please clone the repository and run the tests before you push.",
    "Scalability and concurrency are the main concerns for this service.",
    "Our p95 latency went up after the last deployment.",
    "The infrastructure is defined in Terraform and runs on AWS.",
    "Can you review my pull request? The CI pipeline is green.",
]
VOICES = {"a": ["af_heart", "af_bella", "am_michael", "am_fenrir", "am_puck"], "b": ["bf_emma", "bm_george"]}
SR = 24000


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    report = {"phonemes": {}, "voices": {}}
    for lang, voices in VOICES.items():
        t0 = time.time()
        pipe = KPipeline(lang_code=lang, repo_id="hexgrad/Kokoro-82M")
        # no espeak-ng (GPL) fallback; unknown words become '❓' so they can be detected and respelled
        pipe.g2p = en.G2P(trf=False, british=lang == "b", fallback=None, unk="❓")
        load_s = time.time() - t0
        for term in TERMS + EXTRA:
            _, tokens = pipe.g2p(term)
            report["phonemes"].setdefault(term, {})[lang] = " ".join(
                f"{t.text}=/{t.phonemes or '❓'}/" for t in tokens if t.text.strip())
        for v in voices:
            (OUT / v).mkdir(exist_ok=True)
            secs, audio_s = 0.0, 0.0
            for i, s in enumerate(SENTENCES):
                t = time.time()
                chunks = [r.audio.numpy() for r in pipe(s, voice=v, speed=1.0)]
                secs += time.time() - t
                wav = np.concatenate(chunks)
                audio_s += len(wav) / SR
                sf.write(OUT / v / f"{i + 1}.wav", wav, SR)
            report["voices"][v] = {"lang": lang, "synth_seconds": round(secs, 2), "audio_seconds": round(audio_s, 2),
                                   "realtime_factor": round(secs / audio_s, 3), "pipeline_load_s": round(load_s, 1)}
            print(v, report["voices"][v], flush=True)
    (OUT / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    for term, ph in report["phonemes"].items():
        print(f"{term:16} US {ph.get('a')}  |  GB {ph.get('b')}")


if __name__ == "__main__":
    main()
