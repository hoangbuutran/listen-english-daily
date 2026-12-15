"""Kokoro TTS worker. Runs in the TTS venv (Python 3.12), called by tools/build.py and tools/lint.py.

  .venv-tts\\Scripts\\python tools\\tts_kokoro_worker.py synth jobs.json results.json
  .venv-tts\\Scripts\\python tools\\tts_kokoro_worker.py g2p   jobs.json results.json

jobs.json: [{"voice": "af_heart", "text": "...", "out": "path.wav", "speed": 0.95}]  (g2p ignores out/speed)
results.json: [{"out", "ok", "error", "seconds", "audio_seconds", "oov": [...], "phonemes"}]

The text may contain misaki pronunciation overrides: [Kubernetes](/kˌubəɹnˈɛtiz/).
espeak-ng (GPL) fallback is disabled on purpose: unknown words are reported in "oov" and
synthesis of a line with unknown words fails, instead of silently dropping the word (Kokoro's default).
"""
import json
import sys
import time
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")
import numpy as np  # noqa: E402
import soundfile as sf  # noqa: E402
from kokoro import KPipeline  # noqa: E402
from misaki import en  # noqa: E402

SR = 24000
UNK = "❓"
_pipes = {}


def pipe_for(voice: str, with_model: bool = True) -> KPipeline:
    lang = voice[0]                       # 'a' = American English, 'b' = British English
    if lang not in _pipes:
        # g2p mode does not need the acoustic model (saves ~1 GB RAM when several linters run at once)
        p = KPipeline(lang_code=lang, repo_id="hexgrad/Kokoro-82M", model=with_model)
        p.g2p = en.G2P(trf=False, british=lang == "b", fallback=None, unk=UNK)
        _pipes[lang] = p
    return _pipes[lang]


def oov_words(pipe, text):
    _, tokens = pipe.g2p(text)
    unknown = {t.text for t in tokens if t.text.strip() and (t.phonemes is None or UNK in t.phonemes)}
    return sorted(unknown), " ".join(t.phonemes or UNK for t in tokens if t.text.strip())


def main():
    mode, jobs_path, out_path = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3])
    jobs = json.loads(jobs_path.read_text(encoding="utf-8"))
    results = []
    for i, job in enumerate(jobs):
        r = {"out": job.get("out"), "ok": False, "error": None, "oov": []}
        try:
            pipe = pipe_for(job["voice"], with_model=mode == "synth")
            r["oov"], r["phonemes"] = oov_words(pipe, job["text"])
            if mode == "g2p":
                r["ok"] = True
            elif r["oov"]:
                r["error"] = "unknown words: " + ", ".join(r["oov"])
            else:
                t = time.time()
                chunks = [res.audio.numpy() for res in pipe(job["text"], voice=job["voice"], speed=job.get("speed", 1.0))]
                wav = np.concatenate(chunks) if chunks else np.zeros(0, dtype=np.float32)
                if len(wav) < SR * 0.2:
                    raise RuntimeError("audio too short")
                Path(job["out"]).parent.mkdir(parents=True, exist_ok=True)
                tmp = job["out"] + ".tmp.wav"
                sf.write(tmp, wav, SR)
                Path(tmp).replace(job["out"])
                r.update(ok=True, seconds=round(time.time() - t, 3), audio_seconds=round(len(wav) / SR, 3))
        except Exception as e:  # report per job, keep going
            r["error"] = f"{type(e).__name__}: {e}"
        results.append(r)
        if mode == "synth":
            print(f"  [{i + 1}/{len(jobs)}] {'ok ' if r['ok'] else 'ERR'} {job['voice']}: {job['text'][:60]}", flush=True)
    out_path.write_text(json.dumps(results, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
