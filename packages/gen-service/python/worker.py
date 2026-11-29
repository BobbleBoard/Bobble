#!/usr/bin/env python3
"""
Pi Desktop generation worker — the NDJSON-emitting backend behind the Node
GenServiceClient.

Contract (kept dead-simple + language-agnostic so the SAME worker runs locally
in its module's locked env and, later, on a remote GPU host whose stdout is tunnelled back):

  stdin  : one JSON job envelope (see @bobble/gen-service protocol.ts / GenJob)
  stdout : newline-delimited JSON GenEvents:
             {"event":"start","jobId","total","candidates"}
             {"event":"download","jobId","ratio?","detail?"}
             {"event":"progress","jobId","candidate","step","total","previewPath?"}
             {"event":"candidate","jobId","index","output":{...GenOutput}}
             {"event":"done","jobId","outputs":[...]}
             {"event":"error","jobId","message","recoverable?"}
             {"event":"log","jobId","text"}                (advisory)

The worker is modality-pluggable; `main()` dispatches on the envelope's
`modality`:

  image  -> run_image  : mflux (MLX FLUX.2 / Z-Image on Apple Silicon). We DRIVE
                         the mflux console command (the stable public interface),
                         reading per-step progress from `--stepwise-image-output-dir`.
  audio  -> run_audio  : mlx-audio TTS (Qwen3-TTS presets and clone, MOSS-TTSD). We
                         drive `python -m mlx_audio.tts.generate` in THIS env
                         (base pkg injected by worker-command's baseWorkerWith).
  3d     -> run_3d      : TripoSR one-shot (image->geometry). TRELLIS.2 (~15GB) is
                         too heavy to reload per asset, so it runs in a PERSISTENT
                         `--serve` stdin-loop that loads the pipeline ONCE (see
                         serve_loop). run_3d is shared by both paths.
  video  -> (not here)  : LTX routes to the ComfyUI adapter; motion-graphics to the
                         Node/ffmpeg hyperframes path. Neither is uv-worker driven.

Every modality emits the SAME start->progress->candidate->done|error sequence, so
the Node client (protocol.ts / client.ts) is fully modality-agnostic.

Backend-package facts learned by real smoke [measured 2026-07-10, M-series]:
  * mlx-audio 0.4.5 CLI: `python -m mlx_audio.tts.generate --model <repo> --text
    <str> --audio_format <fmt> --file_prefix <p> --output_path <dir>` writes
    `<dir>/<p>_000.<fmt>` (zero-padded 3-digit index suffix).
"""

import contextlib
import glob
import io
import json
import os
import re
import runpy
import signal
import subprocess
import sys
import threading
import time

_STDOUT_LOCK = threading.Lock()

# jobId stamped on serve-loop lifecycle events (readiness / control), distinct
# from any real job id so a persistent-worker adapter can filter them.
SERVE_JOB_ID = "<serve>"


def emit(obj):
    """Write one NDJSON event to stdout atomically."""
    line = json.dumps(obj, separators=(",", ":"))
    with _STDOUT_LOCK:
        sys.stdout.write(line + "\n")
        sys.stdout.flush()


_STEP_RE = re.compile(r"seed_(-?\d+)_step(\d+)of(\d+)\.png$")
_RATIO_RE = re.compile(r"(\d+)\s*/\s*(\d+)")


def latest_step(step_dir, total):
    """Return (preview_path, one_based_step) for the furthest step written, or
    (None, None). Prefers the running composite as the preview image."""
    best = None
    for path in glob.glob(os.path.join(step_dir, "seed_*_step*of*.png")):
        m = _STEP_RE.search(path)
        if m is None:
            continue
        n = int(m.group(2))  # 0-indexed step
        if best is None or n > best:
            best = n
    if best is None:
        return (None, None)
    composite = glob.glob(os.path.join(step_dir, "seed_*_composite.png"))
    preview = composite[0] if composite else None
    return (preview, min(best + 1, total))


def reference_side(image_path, lo=512, hi=1280):
    """The square side with the picture's pixel area, a multiple of 32 in [lo, hi]."""
    try:
        from PIL import Image

        with Image.open(image_path) as im:
            w, h = im.size
    except Exception:
        return None
    side = int(round((w * h) ** 0.5 / 32.0)) * 32
    return max(lo, min(hi, side))


def build_mflux_cmd(spec, seed, out_path, step_dir):
    """Build the mflux console argv for one seed. `mfluxCommand` is the DEDICATED
    console script (z-image / flux2 / qwen each need their own — the unified
    `mflux-generate` only drives FLUX)."""
    cmd = [spec["mfluxCommand"]]
    if spec.get("mfluxModel"):
        cmd += ["--model", str(spec["mfluxModel"])]
    if spec.get("baseModel"):
        cmd += ["--base-model", str(spec["baseModel"])]
    if spec.get("quantize"):
        cmd += ["-q", str(spec["quantize"])]
    cmd += ["--prompt", str(spec["prompt"])]
    if spec.get("negativePrompt"):
        cmd += ["--negative-prompt", str(spec["negativePrompt"])]
    # Qwen-Image 2.1's reference editing (mflux 0.24 `...-edit`): the picture is
    # context for the model, not a starting canvas, and an edit with no size
    # asked for comes out in the picture's own shape (the command derives it).
    reference_edit = str(spec["mfluxCommand"]).endswith("-edit") and bool(spec.get("imagePath"))
    keep_shape = reference_edit and bool(spec.get("sizeFromImage"))
    if spec.get("width") and not keep_shape:
        cmd += ["--width", str(spec["width"])]
    if spec.get("height") and not keep_shape:
        cmd += ["--height", str(spec["height"])]
    if spec.get("steps"):
        cmd += ["--steps", str(spec["steps"])]
    if spec.get("guidance") is not None:
        cmd += ["--guidance", str(spec["guidance"])]
    # An existing picture to work FROM: this is an edit, not a fresh generation.
    # Every mflux console command we spawn accepts these; nothing in the app set
    # them until round 2.
    #
    # AND THE FLAG MEANS THE OPPOSITE OF ITS NAME EVERYWHERE ELSE. Read from
    # mflux 0.18 source, twice over:
    #   config.py     init_time_step = max(1, floor(num_steps * image_strength))
    #   latent_creator.py  sigma = sigmas[init_time_step]; blend(clean, noise, sigma)
    # Flow-matching sigmas fall 1 -> 0, so a BIGGER image_strength starts later,
    # adds less noise and lands CLOSER to the original. In diffusers -- and in
    # what anyone typing a number expects, the agent tool included -- strength is
    # how far to travel FROM the picture. So `imageStrength` on our wire carries
    # the ordinary meaning (1 = redraw it, 0 = leave it alone) and the one
    # inversion in the whole app happens here, against the engine that needs it.
    if reference_edit:
        # The edit command's `--strength` already means how far to travel from
        # the picture (1, its default, starts from noise with the picture as
        # reference), so our wire value passes straight through.
        cmd += ["--image-paths", str(spec["imagePath"])]
        if keep_shape:
            # The picture's OWN pixel area, not the command's 1024² default.
            # MEASURED 2026-11-25 (a 1536x1024 game sheet, 24 steps): at 1024²
            # it came back 1248x832 and every small label re-rendered garbled
            # ("Rifle Cmbat", "Versrtile"); at its own size the labels held
            # (197 s against 109 s). Capped at 1280² so a big photo stays minutes,
            # floored at 512²; the command wants a multiple of 32.
            side = reference_side(str(spec["imagePath"]))
            if side is not None:
                cmd += ["--output-resolution", str(side)]
        change = spec.get("imageStrength")
        if change is not None:
            cmd += ["--strength", str(round(max(0.05, min(1.0, float(change))), 3))]
    elif spec.get("imagePath"):
        cmd += ["--image-path", str(spec["imagePath"])]
        change = spec.get("imageStrength")
        if change is not None:
            keep = max(0.0, min(1.0, 1.0 - float(change)))
            cmd += ["--image-strength", str(round(keep, 3))]
    cmd += ["--seed", str(seed)]
    # Per-step previews cost ~4.5 GB of peak memory at 512² (MEASURED) — the
    # app decides at admission whether the machine can afford them. Absent
    # means yes, as it always did.
    if spec.get("stepPreviews", True):
        cmd += ["--stepwise-image-output-dir", step_dir]
    # mflux's own memory saver: the text encoders are dropped once the prompt
    # is encoded, the VAE decodes in tiles and MLX's buffer cache is capped at
    # 1 GB instead of growing without bound. MEASURED (klein, M5 Pro 24GB, the
    # OS's own free-memory drop): 512² 9.1 → 4.8 GB, 1024² ~19 → 5.8 GB, the
    # same pixels, no slower (11.8 s → 10.4 s). Absent means on: every job we
    # spawn is a fresh process, so nothing the saver frees is wanted again.
    if spec.get("lowRam", True):
        cmd += ["--low-ram"]
    cmd += ["--output", out_path]
    return cmd


def watch_steps(job_id, cand_idx, step_dir, total, stop):
    """Poll the stepwise dir; emit a progress event each time a further step
    lands. Runs in its own thread so it is not throttled by pipe backpressure."""
    seen = -1
    while not stop.is_set():
        preview, step = latest_step(step_dir, total)
        if step is not None and step > seen:
            seen = step
            evt = {
                "event": "progress",
                "jobId": job_id,
                "candidate": cand_idx,
                "step": step,
                "total": total,
            }
            if preview is not None:
                evt["previewPath"] = preview
            emit(evt)
        time.sleep(0.25)


TAIL_LINES = 12


def tail_text(keep):
    """The last lines a child printed, as one clause for an error message — the
    difference between "exited with code 1" and knowing why. tqdm frames and
    blank lines are dropped; a traceback's last line is what usually matters."""
    lines = [l for l in (keep or []) if l and not re.match(r"^\s*\d+%\|", l)]
    if not lines:
        return ""
    return " — last output: " + " | ".join(lines[-4:])


def drain_output(job_id, stream, keep=None):
    """Drain the merged child output so tqdm never blocks on backpressure, and
    surface a coarse `download` event while weights are fetched. tqdm redraws with
    \\r, so we split on both \\r and \\n. Shared by every modality's subprocess.

    It also emits a throttled `log` for OTHER lines. The user reported the image
    studio as "won't work at all"; MEASURED on their Mac with the weights already
    cached, 94 seconds pass between pressing Generate and the first diffusion
    step, and everything the child said in that window was read here and thrown
    away unless it mentioned a download. The UI showed "Starting…" for all of
    it, which is indistinguishable from broken. Throttled because tqdm redraws
    many times a second and the point is a status line, not a terminal."""
    buf = ""
    announced_download = False
    last_log_at = 0.0
    while True:
        chunk = stream.read(256)
        if chunk == "":
            break
        buf += chunk
        parts = re.split(r"[\r\n]", buf)
        buf = parts.pop()
        for line in parts:
            low = line.lower()
            if not ("fetching" in low or "downloading" in low):
                text = line.strip()
                if text and keep is not None:
                    # The tail that explains a non-zero exit (see tail_text).
                    keep.append(text[:240])
                    del keep[:-TAIL_LINES]
                now = time.time()
                if text and now - last_log_at >= 0.75:
                    last_log_at = now
                    emit({"event": "log", "jobId": job_id, "text": text[:160]})
            if "fetching" in low or "downloading" in low:
                announced_download = True
                m = _RATIO_RE.search(line)
                ratio = None
                if m is not None:
                    done, tot = int(m.group(1)), int(m.group(2))
                    ratio = (done / tot) if tot else None
                emit(
                    {
                        "event": "download",
                        "jobId": job_id,
                        **({"ratio": ratio} if ratio is not None else {}),
                        "detail": line.strip()[:120],
                    }
                )
    if announced_download:
        emit({"event": "download", "jobId": job_id, "ratio": 1.0, "detail": "weights ready"})


class Pacer:
    """Rest a child process for `pace` of every second — SIGSTOP, then SIGCONT.

    The user: "low can't stop image generation requests, it just has to lessen
    compute intensivity in some way sacrificing speed to keep headroom." The
    generators are subprocesses (mflux, ComfyUI, TRELLIS) whose inner loops we
    cannot slow from outside, but a stopped process submits no GPU work and
    holds no core, so a duty cycle IS the lever: at 0.35 the machine gets a
    third of every second back and the picture takes ~50% longer.

    A 1 s period is long enough that a Metal command buffer in flight finishes
    before the stop lands, and short enough that the UI never waits on the
    GPU for more than the run slice."""

    PERIOD = 1.0

    def __init__(self, proc, pace):
        self.proc = proc
        self.pace = max(0.0, min(0.8, float(pace or 0)))
        self.stop = threading.Event()
        self.thread = None
        if self.pace > 0:
            self.thread = threading.Thread(target=self._run, daemon=True)
            self.thread.start()

    def _run(self):
        run_for = self.PERIOD * (1.0 - self.pace)
        rest_for = self.PERIOD * self.pace
        while not self.stop.wait(run_for):
            if self.proc.poll() is not None:
                return
            try:
                self.proc.send_signal(signal.SIGSTOP)
                if self.stop.wait(rest_for):
                    pass
            finally:
                try:
                    self.proc.send_signal(signal.SIGCONT)
                except OSError:
                    return

    def close(self):
        self.stop.set()
        if self.thread is not None:
            self.thread.join(timeout=2.0)
        # Never leave a child stopped.
        try:
            if self.proc.poll() is None:
                self.proc.send_signal(signal.SIGCONT)
        except OSError:
            pass


def pacing_note(pace):
    return f"Low power: pacing the generation ({int(round(pace * 100))}% rest)"


def drive_subprocess(job_id, cmd, env=None, pace=0):
    """Spawn a child, drain its merged stdout/stderr (emitting `download` events),
    wait, and return its exit code. The generic runner behind run_audio / run_3d;
    run_image has its own variant because it also runs a step-watcher thread."""
    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
        env=env,
    )
    # KEEP THE TAIL. A subprocess that fails reports an exit code and nothing
    # else, which is how "mlx-audio TTS exited with code 1" became a dead end —
    # the traceback that says WHY was drained to the event stream and dropped on
    # the floor. The last lines are what a person needs, so they travel with the
    # failure. Bounded so a chatty run cannot balloon the error.
    global _LAST_OUTPUT
    _LAST_OUTPUT = []
    pacer = Pacer(proc, pace)
    if pacer.pace > 0:
        emit({"event": "log", "jobId": job_id, "text": pacing_note(pacer.pace)})
    try:
        drain_output(job_id, proc.stdout, keep=_LAST_OUTPUT)
    finally:
        pacer.close()
        proc.wait()
    return proc.returncode


# ---------------------------------------------------------------------------
# IMAGE (mflux / MLX) — phase-1, verified end-to-end on M5 Pro.
# ---------------------------------------------------------------------------


def run_one(job_id, spec, seed, cand_idx, out_dir, total_steps):
    step_dir = os.path.join(out_dir, f"steps_c{cand_idx}_s{seed}")
    os.makedirs(step_dir, exist_ok=True)
    out_path = os.path.join(out_dir, f"cand{cand_idx}_seed{seed}.png")
    cmd = build_mflux_cmd(spec, seed, out_path, step_dir)

    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
    )
    stop = threading.Event()
    watcher = threading.Thread(
        target=watch_steps, args=(job_id, cand_idx, step_dir, total_steps, stop), daemon=True
    )
    watcher.start()
    # The power policy's compute lever — see Pacer. `pace` rides in the spec.
    pacer = Pacer(proc, spec.get("pace", 0))
    if pacer.pace > 0:
        # A `log` line is what the card shows as its note (the manager keeps the
        # last one), so the user sees WHY this run is slower than the last.
        emit({"event": "log", "jobId": job_id, "text": pacing_note(pacer.pace)})
    tail = []
    try:
        drain_output(job_id, proc.stdout, keep=tail)
    finally:
        pacer.close()
        proc.wait()
        stop.set()
        watcher.join(timeout=1.0)

    if proc.returncode != 0:
        # SEEN: "mflux-generate exited with code 1" and nothing else, so the
        # model that asked for the picture guessed at a cause and picked another
        # model. The child said why; it goes in the message.
        raise RuntimeError(
            f"{spec['mfluxCommand']} exited with code {proc.returncode}{tail_text(tail)}"
        )
    if not os.path.exists(out_path):
        raise RuntimeError(f"mflux produced no output at {out_path}")
    # Final full-resolution step is done — emit the terminal progress tick.
    emit(
        {
            "event": "progress",
            "jobId": job_id,
            "candidate": cand_idx,
            "step": total_steps,
            "total": total_steps,
            "previewPath": out_path,
        }
    )
    return out_path


def run_image(job):
    job_id = job["id"]
    spec = job.get("image")
    if not spec:
        emit({"event": "error", "jobId": job_id, "message": "image job missing `image` spec"})
        return 1
    seeds = list(spec.get("seeds") or [0])
    total_steps = int(spec.get("steps") or 8)
    out_dir = job["outputDir"]
    os.makedirs(out_dir, exist_ok=True)

    emit({"event": "start", "jobId": job_id, "total": total_steps, "candidates": len(seeds)})

    outputs = []
    for idx, seed in enumerate(seeds):
        out_path = run_one(job_id, spec, seed, idx, out_dir, total_steps)
        output = {
            "outputPath": out_path,
            "modality": "image",
            "model": spec.get("modelId", spec["mfluxCommand"]),
            "seed": seed,
        }
        if spec.get("width"):
            output["width"] = int(spec["width"])
        if spec.get("height"):
            output["height"] = int(spec["height"])
        outputs.append(output)
        emit({"event": "candidate", "jobId": job_id, "index": idx, "output": output})

    emit({"event": "done", "jobId": job_id, "outputs": outputs})
    return 0


# ---------------------------------------------------------------------------
# AUDIO · TTS (mlx-audio) — Qwen3-TTS (presets and clone) / MOSS-TTSD.
# The worker runs in the `audio` env (python/locks/audio.lock.txt); the voice
# isolator in `audio-isolator` (PyTorch).
#
# `job["audio"]` spec (resolved by the app; the worker stays catalog-free):
#   prompt        str    text to synthesize                        (REQUIRED)
#   modelId       str    catalog id — output FOOTNOTE stamp
#   mlxAudioModel str    HF repo id passed to --model              (REQUIRED)
#   voice         str?   --voice (e.g. aiden / serena — CustomVoice speakers)
#   instruct      str?   --instruct (delivery, CustomVoice only)
#   speed         num?   --speed
#   lang          str?   --lang_code (e.g. "a" = American English)
#   steps         int?   --steps (model-specific diffusion steps)
#   audioFormat   str?   --audio_format (default "wav")
#   refAudio      str?   --ref_audio : reference clip for ZERO-SHOT voice clone
#                        (Qwen3-TTS / MOSS / Dia / Voxtral / Chatterbox). Absent
#                        → preset voice only.
#   refText       str?   --ref_text  : transcript of refAudio (only emitted when
#                        refAudio is present, for clone models that want it).
#   seeds         [int]? one per candidate (default [0]); the TTS CLI has no seed
#                        knob, so seeds drive candidate COUNT + the output stamp.
# ---------------------------------------------------------------------------


def build_audio_cmd(spec, prefix, out_dir, fmt):
    """Build the mlx-audio TTS argv. Driven via THIS interpreter's `-m` so it uses
    env worker.py was launched in (the audio module's locked env)."""
    model = spec.get("mlxAudioModel") or spec.get("model")
    if not model:
        raise RuntimeError("audio job missing `mlxAudioModel` (HF repo id)")
    if not spec.get("prompt"):
        raise RuntimeError("audio job missing `prompt` text")
    cmd = [
        sys.executable,
        "-m",
        "mlx_audio.tts.generate",
        "--model",
        str(model),
        "--text",
        str(spec["prompt"]),
        "--audio_format",
        fmt,
        "--file_prefix",
        prefix,
        "--output_path",
        out_dir,
    ]
    if spec.get("voice"):
        cmd += ["--voice", str(spec["voice"])]
    # How the line is delivered ("calm, a little amused") — the CustomVoice
    # checkpoint's style instruction; the Base (clone) checkpoints refuse it.
    if spec.get("instruct"):
        cmd += ["--instruct", str(spec["instruct"])]
    if spec.get("speed") is not None:
        cmd += ["--speed", str(spec["speed"])]
    if spec.get("lang"):
        cmd += ["--lang_code", str(spec["lang"])]
    if spec.get("steps"):
        cmd += ["--steps", str(spec["steps"])]
    # Zero-shot voice clone: pass the reference clip (and its transcript, when the
    # clone model wants it). Without --ref_audio, mlx-audio uses a preset voice, so
    # this is the flag that makes every "3s zero-shot clone" claim real in-product.
    if spec.get("refAudio"):
        cmd += ["--ref_audio", str(spec["refAudio"])]
        if spec.get("refText"):
            cmd += ["--ref_text", str(spec["refText"])]
    return cmd


def find_audio_output(out_dir, prefix, fmt):
    """Locate the file mlx-audio wrote for `prefix`. It appends a zero-padded index
    (`<prefix>_000.<fmt>` [measured]); tolerate a bare `<prefix>.<fmt>` too."""
    matches = sorted(glob.glob(os.path.join(out_dir, f"{glob.escape(prefix)}*.{fmt}")))
    return matches[0] if matches else None


def _without_playback():
    """mlx_audio.tts.generate imports its AudioPlayer at module top, and the
    player imports `sounddevice` (PortAudio, a native audio-device library) —
    for `--play`, which the worker never passes. Bobble's audio envs leave
    sounddevice out (python/locks/README.md), so a stand-in satisfies the
    import; anything that actually tries to play raises."""
    if "sounddevice" in sys.modules:
        return
    try:
        import importlib.util

        if importlib.util.find_spec("sounddevice") is not None:
            return
    except (ImportError, ValueError):
        pass
    import types

    stand_in = types.ModuleType("sounddevice")

    def _no_playback(name):
        if name.startswith("__"):
            raise AttributeError(name)  # hasattr/import probes see a plain module
        raise RuntimeError(f"sounddevice.{name}: audio playback is not part of Bobble's audio env")

    stand_in.__getattr__ = _no_playback
    sys.modules["sounddevice"] = stand_in


def synthesize_audio(job_id, spec, seed, cand_idx, out_dir):
    """Run one TTS render and return the produced audio path. A distinct
    per-candidate file_prefix keeps candidates from colliding on `_000`."""
    fmt = str(spec.get("audioFormat") or "wav")
    prefix = f"cand{cand_idx}_seed{seed}"
    cmd = build_audio_cmd(spec, prefix, out_dir, fmt)

    """
    IN-PROCESS, NOT A CHILD.

    MEASURED: the identical argv succeeds when run by hand and fails with
    "exited with code 1" and NO OUTPUT AT ALL when the worker spawns it. The
    interpreter it spawns is `sys.executable`, which under `uv run --with ...`
    is an EPHEMERAL BUILD ENV — /Users/…/.cache/uv/builds-v0/.tmpkWysrq/bin/python
    — that is not guaranteed to survive, or to carry the installed packages, by
    the time the child starts. Nothing is printed because the child dies before
    it can import anything worth reporting.

    mlx-audio is importable in THIS interpreter by construction (uv installed it
    for this worker), so calling its entry point directly removes the spawn, the
    stale path and the silence in one go. `sys.argv` is swapped for the call
    because the module is a CLI and reads it; SystemExit(0) is its success path.
    """
    argv = cmd[3:]  # drop [python, -m, module]
    _without_playback()
    saved = sys.argv
    sys.argv = ["mlx_audio.tts.generate", *argv]
    # WHAT IT SAID, KEPT. mlx-audio's generate_audio catches every exception,
    # prints "Error loading model: …" and a traceback, and RETURNS — so a
    # failed render reached the person as "produced no wav output" with the
    # cause gone (SEEN 2026-11-29, every speech job with the chat model up).
    # Its stdout is kept off the worker's event pipe; stderr still reaches the
    # room (download progress) and is kept too.
    said = io.StringIO()
    try:
        with contextlib.redirect_stdout(said), contextlib.redirect_stderr(_Tee(said, sys.stderr)):
            runpy.run_module("mlx_audio.tts.generate", run_name="__main__")
    except SystemExit as exc:
        code = exc.code if isinstance(exc.code, int) else 0
        if code != 0:
            raise RuntimeError(f"mlx-audio TTS exited with code {code}") from exc
    except Exception as exc:  # noqa: BLE001 - the message IS the product here
        raise RuntimeError(f"mlx-audio TTS failed: {exc}") from exc
    finally:
        sys.argv = saved
    out_path = find_audio_output(out_dir, prefix, fmt)
    if out_path is None:
        why = mlx_audio_complaint(said.getvalue())
        raise RuntimeError(
            f"mlx-audio produced no {fmt} output for prefix {prefix}" + (f": {why}" if why else "")
        )
    return out_path


class _Tee(io.TextIOBase):
    """Write to every stream given (the kept copy and the real stderr)."""

    def __init__(self, *streams):
        self._streams = streams

    def write(self, text):
        for stream in self._streams:
            stream.write(text)
        return len(text)

    def flush(self):
        for stream in self._streams:
            stream.flush()


def mlx_audio_complaint(text):
    """The line that says why mlx-audio made nothing: its own "Error …" line,
    else the last line of a traceback, else nothing."""
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    for line in reversed(lines):
        if line.startswith(("Error", "Import error")):
            return line[:300]
    for line in reversed(lines):
        if re.match(r"^[A-Za-z_.]*(Error|Exception)\b", line):
            return line[:300]
    return ""



def isolate_voice(spec, out_dir):
    """Keep the voice in `spec["isolateFrom"]`, remove everything else.

    Inworld's voice isolator (Apache-2.0, 64M parameters, the offline two-sided
    model): it works at 48 kHz mono and hands the clean voice back at the
    input's own rate, which is the rate the file is written at. PyTorch on Metal when the installed torch's FFT matches
    the CPU's (the package checks), else the CPU. Its weights come from the hub
    under this worker's HF_HOME, like every other model here.
    """
    from inworld import voice_isolation

    src = str(spec["isolateFrom"])
    isolator = voice_isolation.VoiceIsolator.load(
        str(spec.get("mlxAudioModel") or "inworld/voice-isolator"), mode="offline"
    )
    wav, sr = voice_isolation.load_audio(src)
    # isolate() answers at the INPUT rate unless told otherwise; the model's
    # own 48 kHz is only its working rate. Writing these samples with a 48 kHz
    # header played them twice as fast at half the length (MEASURED 2026-11-28:
    # a 14.16 s clip came back 7.08 s and transcribed at 27-80% word error).
    voice = isolator.isolate(wav, sr)
    stem = os.path.splitext(os.path.basename(src))[0] or "audio"
    out_path = os.path.join(out_dir, f"{stem}-voice.wav")
    voice_isolation.save_audio(out_path, voice, sr, subtype="PCM_16")
    return out_path


def run_isolate(job, spec):
    job_id = job["id"]
    out_dir = job["outputDir"]
    os.makedirs(out_dir, exist_ok=True)
    if not os.path.isfile(str(spec.get("isolateFrom") or "")):
        emit({"event": "error", "jobId": job_id, "message": f"no audio at {spec.get('isolateFrom')}"})
        return 1
    emit({"event": "start", "jobId": job_id, "total": 1, "candidates": 1})
    out_path = isolate_voice(spec, out_dir)
    emit({"event": "progress", "jobId": job_id, "candidate": 0, "step": 1, "total": 1})
    output = {
        "outputPath": out_path,
        "modality": "audio",
        "model": spec.get("modelId") or "voice-isolator",
        "seed": 0,
    }
    emit({"event": "candidate", "jobId": job_id, "index": 0, "output": output})
    emit({"event": "done", "jobId": job_id, "outputs": [output]})
    return 0


def run_audio(job):
    job_id = job["id"]
    spec = job.get("audio")
    if not spec:
        emit({"event": "error", "jobId": job_id, "message": "audio job missing `audio` spec"})
        return 1
    # Cleaning a recording, not reading text: the voice isolator's job.
    if spec.get("isolateFrom"):
        return run_isolate(job, spec)
    if not spec.get("prompt"):
        emit({"event": "error", "jobId": job_id, "message": "audio job missing `prompt` text"})
        return 1
    seeds = list(spec.get("seeds") or [0])
    out_dir = job["outputDir"]
    os.makedirs(out_dir, exist_ok=True)

    # TTS has no denoising steps to preview; one synthesis pass == total 1.
    emit({"event": "start", "jobId": job_id, "total": 1, "candidates": len(seeds)})

    outputs = []
    for idx, seed in enumerate(seeds):
        out_path = synthesize_audio(job_id, spec, seed, idx, out_dir)
        emit(
            {
                "event": "progress",
                "jobId": job_id,
                "candidate": idx,
                "step": 1,
                "total": 1,
            }
        )
        output = {
            "outputPath": out_path,
            "modality": "audio",
            "model": spec.get("modelId") or spec.get("mlxAudioModel") or "mlx-audio",
            "seed": seed,
        }
        outputs.append(output)
        emit({"event": "candidate", "jobId": job_id, "index": idx, "output": output})

    emit({"event": "done", "jobId": job_id, "outputs": outputs})
    return 0


# ---------------------------------------------------------------------------
# 3D — TripoSR one-shot + TRELLIS.2 persistent worker.
#
# `job["threed"]` (a.k.a. `job["3d"]`) spec:
#   modelId       str    catalog id — output FOOTNOTE stamp
#   inputImage    str    path to the source image (image->3d)      (REQUIRED)
#   command       [str]? explicit argv template; tokens {input} {output} {seed}
#                        {resolution} are substituted. Lets the app drive the real
#                        TripoSR repo script without a code change [fwd].
#   resolution    int?   TRELLIS knob (512 / 1024 / 1536)
#   outputFormat  str?   "glb" (default) | "obj"
#   seeds         [int]? one per candidate (default [0])
#
# TripoSR is a one-shot (small weights). TRELLIS.2 loads ~15GB, so it MUST run in
# serve_loop (load once, many assets) — worker.py is otherwise process-per-job and
# would reload weights every call. The real TripoSR/trellis2 invocation + weights
# are a DEFERRED gate (§6 of the plan): build_3d_cmd returns the argv only when the
# app supplies `command`; otherwise synthesize_3d raises a clear "not yet wired".
# ---------------------------------------------------------------------------


def build_3d_cmd(spec, out_path, seed):
    """Resolve the 3D argv from an explicit `command` template, or None when no
    real invocation is wired yet (the deferred TripoSR/trellis2 gate)."""
    template = spec.get("command")
    if not template:
        return None
    tokens = {
        "input": str(spec.get("inputImage", "")),
        "output": out_path,
        "seed": str(seed),
        "resolution": str(spec.get("resolution", "")),
    }

    def sub(arg):
        out = str(arg)
        for k, v in tokens.items():
            out = out.replace("{" + k + "}", v)
        return out

    return [sub(a) for a in template]


def load_trellis_pipeline(spec=None):
    """Load the persistent TRELLIS.2 pipeline ONCE for serve mode. Scaffold: the
    real ~15GB `Trellis2ImageTo3DPipeline` instantiation is a deferred Phase-D gate
    (weights not downloaded in-agent), so this returns a handle the serve loop
    threads through to synthesize_3d. Kept as a seam so wiring the real load is a
    one-function change and the serve framing is testable without weights."""
    return {"loaded": False, "note": "trellis2 weights not downloaded (deferred gate)"}


def synthesize_3d(job_id, spec, seed, cand_idx, out_dir, pipeline=None):
    """Produce one 3D asset and return its path. One-shot (TripoSR) or via the
    persistent `pipeline` handle (TRELLIS.2). The real synthesis is deferred — this
    runs an explicit `command` template if the app supplies one, else raises."""
    fmt = str(spec.get("outputFormat") or "glb")
    out_path = os.path.join(out_dir, f"cand{cand_idx}_seed{seed}.{fmt}")
    cmd = build_3d_cmd(spec, out_path, seed)
    if cmd is None:
        raise RuntimeError(
            "3D synthesis not yet wired: real TripoSR / trellis2-mlx weights are a "
            "deferred gate (supply `command` in the 3d spec to drive a repo script)"
        )
    rc = drive_subprocess(job_id, cmd, pace=spec.get("pace", 0))
    if rc != 0:
        raise RuntimeError(f"3D generation exited with code {rc}{tail_text(_LAST_OUTPUT)}")
    if not os.path.exists(out_path):
        raise RuntimeError(f"3D generation produced no output at {out_path}")
    return out_path


def run_3d(job, pipeline=None):
    job_id = job["id"]
    spec = job.get("threed") or job.get("3d")
    if not spec:
        emit({"event": "error", "jobId": job_id, "message": "3d job missing `threed` spec"})
        return 1
    seeds = list(spec.get("seeds") or [0])
    out_dir = job["outputDir"]
    os.makedirs(out_dir, exist_ok=True)

    emit({"event": "start", "jobId": job_id, "total": 1, "candidates": len(seeds)})

    outputs = []
    for idx, seed in enumerate(seeds):
        out_path = synthesize_3d(job_id, spec, seed, idx, out_dir, pipeline)
        emit(
            {
                "event": "progress",
                "jobId": job_id,
                "candidate": idx,
                "step": 1,
                "total": 1,
            }
        )
        output = {
            "outputPath": out_path,
            "modality": "3d",
            "model": spec.get("modelId") or "triposr",
            "seed": seed,
        }
        outputs.append(output)
        emit({"event": "candidate", "jobId": job_id, "index": idx, "output": output})

    emit({"event": "done", "jobId": job_id, "outputs": outputs})
    return 0


def serve_loop(stdin=None, load_pipeline=load_trellis_pipeline):
    """Persistent 3D worker (TRELLIS.2). Launched as `worker.py --serve`.

    Framing (the contract a Node persistent-worker adapter codes against):
      1. Load the ~15GB pipeline ONCE, then emit a READY `log` on stdout.
      2. Read ONE JSON job envelope per stdin line; run it through run_3d, which
         emits the normal start->progress->candidate->done sequence keyed by that
         envelope's `id`. The terminal `done` (or `error`) marks that job complete
         and the worker ready for the next line.
      3. A per-job failure emits `error` for that jobId but does NOT kill the loop
         — the expensive pipeline stays resident.
      4. A `{"type":"shutdown"}` line (or EOF) stops the loop cleanly.
    """
    stdin = sys.stdin if stdin is None else stdin
    try:
        pipeline = load_pipeline()
    except Exception as e:  # noqa: BLE001
        emit(
            {
                "event": "error",
                "jobId": SERVE_JOB_ID,
                "message": f"trellis pipeline load failed: {e}",
                "recoverable": False,
            }
        )
        return 1

    emit({"event": "log", "jobId": SERVE_JOB_ID, "text": "trellis serve ready"})

    for raw in stdin:
        line = raw.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except Exception as e:  # noqa: BLE001
            emit({"event": "error", "jobId": SERVE_JOB_ID, "message": f"bad job line: {e}"})
            continue
        if not isinstance(msg, dict):
            emit({"event": "error", "jobId": SERVE_JOB_ID, "message": "job line is not an object"})
            continue
        if msg.get("type") == "shutdown" or msg.get("op") == "shutdown":
            break
        job_id = msg.get("id", "?")
        try:
            run_3d(msg, pipeline=pipeline)
        except Exception as e:  # noqa: BLE001
            emit(
                {
                    "event": "error",
                    "jobId": job_id,
                    "message": str(e),
                    "recoverable": False,
                }
            )

    emit({"event": "log", "jobId": SERVE_JOB_ID, "text": "trellis serve stopped"})
    return 0


def dispatch(job):
    """Route one job envelope to its modality handler. Video is intentionally NOT
    here: LTX runs on the ComfyUI adapter and motion-graphics on the Node/ffmpeg
    hyperframes path — neither is uv-worker driven."""
    modality = job.get("modality")
    job_id = job.get("id", "?")
    if modality == "image":
        return run_image(job)
    if modality == "audio":
        return run_audio(job)
    if modality == "3d":
        return run_3d(job)
    if modality == "video":
        emit(
            {
                "event": "error",
                "jobId": job_id,
                "message": (
                    "video is not served by the uv worker — LTX routes to the ComfyUI "
                    "adapter, motion-graphics to the Node/ffmpeg hyperframes path"
                ),
                "recoverable": False,
            }
        )
        return 1
    emit(
        {
            "event": "error",
            "jobId": job_id,
            "message": f"unsupported modality '{modality}'",
            "recoverable": False,
        }
    )
    return 1


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if "--serve" in argv:
        return serve_loop()

    try:
        job = json.loads(sys.stdin.read())
    except Exception as e:  # noqa: BLE001
        emit({"event": "error", "jobId": "?", "message": f"bad job envelope: {e}"})
        return 1

    job_id = job.get("id", "?")
    try:
        return dispatch(job)
    except Exception as e:  # noqa: BLE001
        emit({"event": "error", "jobId": job_id, "message": str(e), "recoverable": False})
        return 1


if __name__ == "__main__":
    sys.exit(main())
