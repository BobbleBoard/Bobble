# Audio models, measured — 2026-11-28

M5 Pro, 24 GB. Peak = the process tree's physical footprint (Activity Monitor's
figure, MLX buffers included), sampled at 10 Hz. RTF = seconds of work per
second of audio, model load included (first run of a model also includes its
download). Scripts: `scripts/audio_bench.py` (phases tts, mix, asr, clone,
clone_asr, similarity). Listening copies (AAC 64 kbps) in `listen/`.

The test line: a 41-word meeting note (times, a place name, a person's name).
Noise: a second speaker (Kokoro bm_george reading other text) mixed in at
5 dB and 0 dB SNR.

## Speech (TTS)

| model | quant | voice | seconds | audio | RTF | peak |
|---|---|---|---|---|---|---|
| Kokoro-82M | bf16 | af_heart | 3.6 | 14.2 s | 0.26 | 5.09 GB |
| Qwen3-TTS 1.7B CustomVoice | 8-bit | serena | 6.2 | 16.1 s | 0.38 | 12.24 GB |
| Qwen3-TTS 1.7B CustomVoice | 8-bit | vivian | 6.9 | 17.8 s | 0.38 | 12.86 GB |
| Qwen3-TTS 1.7B CustomVoice | 8-bit | aiden | 50.5 | 14.2 s | 3.57* | 11.35 GB |
| Qwen3-TTS 0.6B CustomVoice | 8-bit | serena | 5.4 | 18.0 s | 0.30 | 11.91 GB |
| Qwen3-TTS 0.6B CustomVoice | 8-bit | aiden | 20.7 | 14.9 s | 1.39* | 10.69 GB |

\* first run of that model on this Mac: includes the download.

Parakeet reads the 1.7B serena and aiden takes back at 2.4% and 0% word error
(the ASR table's "clean" column), so the presets say the words. Which size
SOUNDS better is a listening call (`listen/cv17-*.m4a` vs `listen/cv06-*.m4a`);
the 0.6B is ~20% faster with ~0.3–0.7 GB less peak.

## Voice isolator before dictation (inworld/voice-isolator, Apache-2.0, MPS)

Isolation: 4.0–4.3 s per 14–16 s clip (RTF 0.25–0.30), 0.5 s load warm.

Word error rate, mean of two voices:

| engine | clean | noisy 5 dB | isolated 5 dB | noisy 0 dB | isolated 0 dB |
|---|---|---|---|---|---|
| Parakeet TDT 0.6B v3 (current) | 1.2% | 3.7% | 3.6% | 35.4% | 19.5% |
| fluid-speech-pro (Parakeet fine-tune) | 7.3% | 9.8% | 7.3% | 19.5% | 22.0% |

- The isolator pays only in heavy noise: at 0 dB it nearly halves Parakeet's
  errors; at 5 dB it changes nothing and costs ~4 s per 15 s. So: a tool the
  user reaches for on a noisy recording (built: Audio editor → Isolate voice),
  not a step before every dictation.
- fluid-speech-pro is worse on clean speech (7.3% vs 1.2%) — what dictation
  mostly is — and no better once the isolator has run. Not added.
- (The first run of this table was wrong: the isolator's output was written
  with a 48 kHz header on 24 kHz samples and played twice as fast. Fixed in
  the worker, commit 4b342d27.)

## Voice clone reference (Qwen3-TTS 1.7B Base, bf16)

Same clean speaker as the reference; the clone reads a different line.

| reference | speaker similarity to the clean voice | clone says the line (WER) | seconds | peak |
|---|---|---|---|---|
| clean | 0.994 | 0% | 12.1 | 17.08 GB |
| noisy 0 dB | 0.890 | 0% | 10.0 | 17.07 GB |
| isolated 0 dB | 0.963 | 0% | 10.7 | 17.11 GB |

Similarity is cosine between Qwen3-TTS's own speaker embeddings.
Isolating a noisy reference first recovers most of the voice (0.89 → 0.96).
A voice clone peaks at ~17 GB of the machine whether or not the reference
transcript is given (with it, mlx-audio skips its Whisper pass).

## Not added

- Drama 3: smallest MLX build is 19.75 GB of weights — does not fit a 24 GB Mac.
- Higgs Audio 4B: non-commercial licence.
- The Reddit thread could not be read (blocked to automated fetches).

## In the app (headed, 2026-11-28)

The Audio studio's default built-in voice (Qwen3-TTS 1.7B CustomVoice, 8-bit)
read the test line in the app: 4.6 s of audio, transcribed word for word by
Parakeet. Kokoro is removed (commit 66dee27b): catalogue row, locked env,
recommended family.

## Open

- 0.6B vs 1.7B CustomVoice for the presets: a listening call
  (`listen/cv06-*` against `listen/cv17-*`).
