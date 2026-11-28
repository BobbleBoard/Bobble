"""Audio measurements for the 2026-11-27 queue, one phase per environment.

    python audio_bench.py PHASE OUT_DIR [extra]

PHASES (each runs in the env named, as the app would run it):
  tts       (env audio / audio-kokoro) — speech from each preset model: wall time
            (model load included), audio seconds, real-time factor, process-tree
            peak physical footprint. Writes tts.jsonl + the clips.
  mix       (env audio-isolator) — noisy copies of a clean read: a second voice
            (babble) plus pink noise at 5 dB and 0 dB SNR; then each noisy clip
            through the voice isolator (timed, peak). Writes mix.jsonl.
  asr       (scratch env with parakeet-mlx) — Parakeet TDT 0.6B v3 and
            fluid-speech-pro (MLX, bf16) on every clip; WER against the script.
  clone     (env audio) — Qwen3-TTS 1.7B Base clones a line from a clean, a
            noisy (0 dB) and an isolated reference; speaker similarity to the
            clean reference (Qwen3-TTS's own speaker encoder, cosine) and WER.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path

SCRIPT = (
    "Our meeting moved to Thursday at three thirty. Bring the quarterly report, the budget "
    "spreadsheet and the slides about the Kyoto launch. If you are running late, message Priya "
    "before noon, and she will push the call back by twenty minutes."
)
BABBLE = (
    "I think the bakery on the corner closes early on Sundays, so we should pick up the bread "
    "tonight, and maybe some of those little almond cakes your sister liked so much last time."
)
CLONE_LINE = "Thanks for waiting. The package left the warehouse this morning and should arrive on Friday."

HF_HOME = str(Path.home() / ".cache" / "bobble" / "gen3d" / "hf")
ENVS = Path.home() / ".cache" / "bobble" / "gen" / "envs"


def peak_footprint_run(cmd: list[str], env: dict) -> tuple[int, float, float, str]:
    """Run cmd; wall seconds and the process tree's peak physical footprint (GB)."""
    import ctypes
    import threading

    import psutil

    libc = ctypes.CDLL("/usr/lib/libSystem.B.dylib")

    class R(ctypes.Structure):
        _fields_ = [("u", ctypes.c_uint8 * 16)] + [
            (n, ctypes.c_uint64) for n in "a b c d e f g fp".split()
        ] + [("r", ctypes.c_uint64 * 40)]

    def fp(pid: int) -> int:
        r = R()
        return int(r.fp) if libc.proc_pid_rusage(pid, 4, ctypes.byref(r)) == 0 else 0

    t0 = time.time()
    p = subprocess.Popen(cmd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    peak = [0]
    done = [False]

    def sample() -> None:
        proc = psutil.Process(p.pid)
        while not done[0]:
            try:
                peak[0] = max(peak[0], fp(p.pid) + sum(fp(c.pid) for c in proc.children(recursive=True)))
            except psutil.NoSuchProcess:
                break
            time.sleep(0.1)

    th = threading.Thread(target=sample, daemon=True)
    th.start()
    out, _ = p.communicate()
    done[0] = True
    th.join(1)
    return p.returncode, time.time() - t0, peak[0] / 1024**3, out[-1200:]


def duration(path: str) -> float:
    import soundfile as sf

    info = sf.info(path)
    return info.frames / info.samplerate


def tts_one(out: Path, name: str, env_name: str, model: str, text: str, voice: str | None,
            lang: str | None = None, ref: str | None = None, ref_text: str | None = None) -> dict:
    env = dict(os.environ, HF_HOME=HF_HOME, HF_HUB_DISABLE_PROGRESS_BARS="1")
    py = str(ENVS / env_name / "bin" / "python")
    runner = str(Path(__file__).resolve().parent / "tts_run.py")
    cmd = [py, runner, "--model", model, "--text", text,
           "--audio_format", "wav", "--file_prefix", name, "--output_path", str(out)]
    if voice:
        cmd += ["--voice", voice]
    if lang:
        cmd += ["--lang_code", lang]
    if ref:
        cmd += ["--ref_audio", ref]
    if ref_text:
        # Without it mlx-audio transcribes the reference with Whisper first.
        # MEASURED 2026-11-28: the peak is the same either way (17.1 GB), so
        # this saves the transcription step, not memory.
        cmd += ["--ref_text", ref_text]
    code, secs, peak, tail = peak_footprint_run(cmd, env)
    wav = sorted(out.glob(f"{name}*.wav"))
    row = {"name": name, "model": model, "voice": voice, "exit": code, "seconds": round(secs, 1),
           "peak_gb": round(peak, 2)}
    if code == 0 and wav:
        dur = duration(str(wav[0]))
        row.update(audio_seconds=round(dur, 1), rtf=round(secs / dur, 2), wav=str(wav[0]))
    else:
        row["error"] = tail
    return row


def phase_tts(out: Path) -> None:
    rows = []
    q17 = "mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit"
    q06 = "mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit"
    jobs = [
        ("kokoro-heart", "audio-kokoro", "prince-canuma/Kokoro-82M", SCRIPT, "af_heart", "a"),
        ("cv17-aiden", "audio", q17, SCRIPT, "aiden", None),
        ("cv17-serena", "audio", q17, SCRIPT, "serena", None),
        ("cv17-vivian", "audio", q17, SCRIPT, "vivian", None),
        ("cv06-aiden", "audio", q06, SCRIPT, "aiden", None),
        ("cv06-serena", "audio", q06, SCRIPT, "serena", None),
        ("babble-george", "audio-kokoro", "prince-canuma/Kokoro-82M", BABBLE, "bm_george", "b"),
    ]
    for name, env_name, model, text, voice, lang in jobs:
        row = tts_one(out, name, env_name, model, text, voice, lang)
        rows.append(row)
        print(json.dumps({k: row.get(k) for k in ("name", "seconds", "audio_seconds", "rtf", "peak_gb", "exit")}), flush=True)
    (out / "tts.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows))


def phase_mix(out: Path) -> None:
    import numpy as np
    import soundfile as sf
    from inworld import voice_isolation

    rows = []
    rng = np.random.default_rng(0)

    def load(p: str, sr: int = 24000) -> np.ndarray:
        x, s = sf.read(p, dtype="float32", always_2d=False)
        if x.ndim > 1:
            x = x.mean(axis=1)
        if s != sr:
            import torch
            import torchaudio

            x = torchaudio.functional.resample(torch.from_numpy(x), s, sr).numpy()
        return x

    def pink(n: int) -> np.ndarray:
        white = rng.standard_normal(n)
        spec = np.fft.rfft(white)
        f = np.arange(len(spec))
        f[0] = 1
        return np.fft.irfft(spec / np.sqrt(f), n).astype(np.float32)

    def rms(x: np.ndarray) -> float:
        return float(np.sqrt(np.mean(x**2) + 1e-12))

    babble = load(str(next(out.glob("babble-george*.wav"))))
    sources = {"aiden": next(out.glob("cv17-aiden*.wav")), "serena": next(out.glob("cv17-serena*.wav"))}
    t0 = time.time()
    iso = voice_isolation.VoiceIsolator.load("inworld/voice-isolator", mode="offline")
    load_s = time.time() - t0
    for who, src in sources.items():
        clean = load(str(src))
        bab = np.resize(babble, clean.shape)
        noise = pink(len(clean))
        for snr in (5, 0):
            interf = bab / rms(bab) + 0.5 * noise / rms(noise)
            interf *= rms(clean) / rms(interf) / (10 ** (snr / 20))
            noisy = clean + interf
            noisy /= max(1.0, float(np.abs(noisy).max()) / 0.98)
            npath = out / f"noisy{snr}-{who}.wav"
            sf.write(npath, noisy, 24000)
            t1 = time.time()
            y = iso.isolate(noisy, 24000)
            secs = time.time() - t1
            ipath = out / f"iso{snr}-{who}.wav"
            voice_isolation.save_audio(str(ipath), y, 24000, subtype="PCM_16")
            dur = len(clean) / 24000
            rows.append({"who": who, "snr_db": snr, "noisy": str(npath), "isolated": str(ipath),
                         "isolate_seconds": round(secs, 2), "rtf": round(secs / dur, 3),
                         "device": str(iso.device), "load_seconds": round(load_s, 1)})
            print(json.dumps(rows[-1]), flush=True)
    (out / "mix.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows))


def wer(ref: str, hyp: str) -> float:
    import jiwer

    norm = jiwer.Compose([jiwer.ToLowerCase(), jiwer.RemovePunctuation(), jiwer.RemoveMultipleSpaces(),
                          jiwer.Strip(), jiwer.ReduceToListOfListOfWords()])
    return round(jiwer.wer(ref, hyp, reference_transform=norm, hypothesis_transform=norm), 3)


def phase_asr(out: Path, fluid_dir: str) -> None:
    os.environ["HF_HOME"] = HF_HOME
    sys.path.insert(0, fluid_dir)
    import mlx.core as mx
    import parakeet_mlx

    clips = [("clean", "aiden", next(out.glob("cv17-aiden*.wav"))), ("clean", "serena", next(out.glob("cv17-serena*.wav")))]
    for cond in ("noisy5", "noisy0", "iso5", "iso0"):
        for who in ("aiden", "serena"):
            clips.append((cond, who, out / f"{cond}-{who}.wav"))
    rows = []
    for engine in ("parakeet-tdt-0.6b-v3", "fluid-speech-pro"):
        t0 = time.time()
        if engine == "fluid-speech-pro":
            from fluid_speech_mlx import load

            model = load("FluidVoice-Labs/fluid-speech-pro-mlx")
        else:
            model = parakeet_mlx.from_pretrained("mlx-community/parakeet-tdt-0.6b-v3")
        load_s = time.time() - t0
        for cond, who, path in clips:
            t1 = time.time()
            text = model.transcribe(str(path)).text
            secs = time.time() - t1
            row = {"engine": engine, "condition": cond, "who": who, "wer": wer(SCRIPT, text),
                   "seconds": round(secs, 2), "load_seconds": round(load_s, 1), "text": text,
                   "mlx_peak_gb": round(mx.get_peak_memory() / 1024**3, 2)}
            rows.append(row)
            print(json.dumps({k: row[k] for k in ("engine", "condition", "who", "wer", "seconds")}), flush=True)
        del model
        mx.clear_cache()
        mx.reset_peak_memory()
    (out / "asr.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows))


def phase_clone(out: Path) -> None:
    rows = []
    base = "Qwen/Qwen3-TTS-12Hz-1.7B-Base"
    refs = {"clean": next(out.glob("cv17-serena*.wav")), "noisy0": out / "noisy0-serena.wav", "iso0": out / "iso0-serena.wav"}
    for cond, ref in refs.items():
        # every reference reads SCRIPT (clean, mixed with a second voice, isolated)
        row = tts_one(out, f"clone-{cond}", "audio", base, CLONE_LINE, None, None, str(ref), SCRIPT)
        row["reference"] = cond
        row["ref_text"] = True
        rows.append(row)
        print(json.dumps({k: row.get(k) for k in ("name", "seconds", "rtf", "peak_gb", "exit")}), flush=True)
    (out / "clone.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows))


def phase_clone_asr(out: Path) -> None:
    """Does each clone say the line? Parakeet's transcript against CLONE_LINE."""
    os.environ["HF_HOME"] = HF_HOME
    import parakeet_mlx

    model = parakeet_mlx.from_pretrained("mlx-community/parakeet-tdt-0.6b-v3")
    rows = []
    for cond in ("clean", "noisy0", "iso0"):
        clip = next(out.glob(f"clone-{cond}*.wav"), None)
        if clip is None:
            continue
        text = model.transcribe(str(clip)).text
        rows.append({"reference": cond, "wer": wer(CLONE_LINE, text), "text": text,
                     "seconds_of_audio": round(duration(str(clip)), 1)})
        print(json.dumps(rows[-1]), flush=True)
    (out / "clone_asr.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows))


def phase_similarity(out: Path) -> None:
    """Speaker similarity of each clone to the clean reference, by Qwen3-TTS's own encoder."""
    os.environ["HF_HOME"] = HF_HOME
    import mlx.core as mx
    import numpy as np
    from mlx_audio.tts.utils import load_model
    from mlx_audio.utils import load_audio

    model = load_model("Qwen/Qwen3-TTS-12Hz-1.7B-Base")

    def embed(path: str) -> np.ndarray:
        # The lean audio env has no soundfile: mlx-audio's own reader, at 24 kHz.
        x = load_audio(path, sample_rate=24000)
        e = model.extract_speaker_embedding(mx.array(x))
        v = np.array(e).reshape(-1)
        return v / (np.linalg.norm(v) + 1e-9)

    ref = embed(str(next(out.glob("cv17-serena*.wav"))))
    rows = []
    for cond in ("clean", "noisy0", "iso0"):
        clip = next(out.glob(f"clone-{cond}*.wav"), None)
        if clip is None:
            continue
        rows.append({"reference": cond, "similarity_to_clean_speaker": round(float(ref @ embed(str(clip))), 3)})
        print(json.dumps(rows[-1]), flush=True)
    (out / "similarity.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows))


if __name__ == "__main__":
    phase, out_dir = sys.argv[1], Path(sys.argv[2])
    out_dir.mkdir(parents=True, exist_ok=True)
    {"tts": lambda: phase_tts(out_dir), "mix": lambda: phase_mix(out_dir),
     "asr": lambda: phase_asr(out_dir, sys.argv[3]), "clone": lambda: phase_clone(out_dir),
     "similarity": lambda: phase_similarity(out_dir), "clone_asr": lambda: phase_clone_asr(out_dir)}[phase]()
