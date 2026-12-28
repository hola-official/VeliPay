"""
Speak a list of lines with Kokoro, the offline neural voice.

Reads a job file on argv[1]: {"voice": "bm_fable", "rate": "+0%",
"say_as": {...}, "jobs": [{"text": "...", "wav": "C:/.../act1.wav"}, ...]} and
writes one wav per job. Prints one JSON line per job so the caller can report progress.

It borrows unveo's voice.py rather than driving kokoro_onnx directly: that
module already handles the parts that are easy to get subtly wrong -- one
espeak process per language, sentences kept under the model's 510-sound
limit, a breath between them, and silence trimmed off both ends. Reusing it
means this file stays a bridge and not a second implementation to maintain.

Every job goes through one process because loading the model is the slow
part; doing it per line would dominate the run.

Needs unveo installed (npx unveo@latest --agent claude) and its venv python,
which is what UNVEO_PY in scripts/voiceover.mjs points at.
"""
import json
import os
import pathlib
import sys

SKILL = pathlib.Path(
    os.environ.get("UNVEO_SKILL", pathlib.Path.home() / ".claude" / "skills" / "unveo")
)
sys.path.insert(0, str(SKILL / "scripts"))

def _use_all_cores() -> None:
    """Let onnxruntime use every core.

    kokoro_onnx builds its session as InferenceSession(model, providers=...)
    with no SessionOptions, so the session takes onnxruntime's default thread
    pool. Measured on a 4-core machine that came to about 1.2 cores' worth of
    work, which made a 13-act narration a ~90-minute job. Wrapping the
    constructor is the only seam available without editing the installed
    package, and it is additive: if a future kokoro_onnx passes its own
    sess_options, that call is left exactly as it is.

    Set UNVEO_THREADS to override, or to 0 to leave onnxruntime alone.
    """
    want = os.environ.get("UNVEO_THREADS")
    if want == "0":
        return
    threads = int(want) if want else (os.cpu_count() or 1)
    import onnxruntime as rt

    original = rt.InferenceSession

    def session(*args, **kw):
        if "sess_options" not in kw:
            o = rt.SessionOptions()
            o.intra_op_num_threads = threads
            o.graph_optimization_level = rt.GraphOptimizationLevel.ORT_ENABLE_ALL
            kw["sess_options"] = o
        return original(*args, **kw)

    rt.InferenceSession = session


try:
    _use_all_cores()
except Exception as e:  # a speed-up only; never a reason to fail the run
    print(json.dumps({"note": f"could not set onnxruntime threads: {e}"}), flush=True)

try:
    import voice  # unveo's own voicing module
except Exception as e:  # pragma: no cover - a setup problem, not a logic one
    print(json.dumps({"error": f"cannot import unveo's voice.py from {SKILL}: {e}"}))
    raise SystemExit(1)


def main() -> int:
    spec = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
    vid = spec.get("voice") or voice.KOKORO_VOICES[0][0]
    rate = spec.get("rate", "+0%")
    as_said = spec.get("say_as") or {}

    try:
        voice.kokoro_engine()
    except Exception as e:
        print(json.dumps({"error": f"Kokoro model not ready: {e}"}))
        return 1

    # Word timings cost one espeak call per word -- over a thousand across a
    # full narration -- and kokoro_clip computes them even when the audio
    # itself came from the cache. Nothing here uses them: the clips are placed
    # by act from timeline.json, not by word. Returning None is the documented
    # "this sentence could not be timed" path, so kokoro_clip already handles
    # it. Set UNVEO_WORD_TIMES=1 to keep them.
    if os.environ.get("UNVEO_WORD_TIMES") != "1":
        voice.sentence_words = lambda *a, **k: None

    for job in spec["jobs"]:
        wav = pathlib.Path(job["wav"])
        wav.parent.mkdir(parents=True, exist_ok=True)
        text = voice.say_as(job["text"], as_said)
        words = voice.kokoro_clip(text, vid, rate, str(wav))
        print(json.dumps({"wav": str(wav), "words": len(words) if words else 0}), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
