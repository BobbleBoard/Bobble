# The generation modules' Python environments

One lock per env, one venv per lock (`<support>/gen/envs/<env>`, gen-service
`locked-env.ts`). A lock is every package at one exact version with the sha256 of
each artifact; the app installs it with
`uv pip install --require-hashes --no-deps --no-build`, so nothing resolves at
launch, nothing unexpected is installed, and nothing is compiled on the Mac.
`lock.sh` regenerates them reproducibly (resolution frozen at `LOCKED_BEFORE`).

| env | runs | lean what |
| --- | --- | --- |
| `image` | FLUX.2 klein, Z-Image Turbo, FLUX.1 schnell, Qwen-Image 2512 | mflux 0.18.0 rebuilt by `../mflux-lean/` |
| `image-qwen21` | Qwen-Image 2.1 (draws and edits), and `qwen21_export.py` converting it | mflux 0.24.0, same lean step; Pillow 13 (0.24 requires it) |
| `image-qwen21-turbo` | Qwen-Image 2.1 Turbo | mflux 0.23.0, same lean step |
| `audio` | Qwen3-TTS, Voxtral, MOSS, Dia (mlx-audio 0.4.5) | no `sounddevice` |
| `audio-kokoro` | Kokoro | no `sounddevice`, no `spacy-curated-transformers` / torch; spaCy's `en_core_web_sm` locked in |
| `design` | the Ming design models (mlx-vlm wheel) | locked as measured (resolution of 2026-09-24) |

`../../../gen3d-engine/prebuilt/darwin-arm64/mflux.lock.txt` is the same thing for
the 3D engine's Mage-Flow venv (image hop and `edit_image`), installed by its
`engine/envs.py`.

## What was taken out, and why it is safe

MEASURED 2026-11-27, each env resolved the old way (`uv pip install` of the old
requirements) and from its lock:

| env | before | after |
| --- | --- | --- |
| image | 72 packages, 1129 MB | 43, 330 MB |
| image-qwen21 (mflux 0.24.0) | 60, 1144 MB | 43, 407 MB |
| image-qwen21-turbo (mflux 0.23.0) | 60, 1199 MB | 43, 407 MB |
| Mage-Flow (3D engine) | 72, 1130 MB | 43, 331 MB |
| audio | 44, 448 MB | 43, 446 MB |
| audio-kokoro | 97, 1192 MB | 89, 584 MB |
| design | 54, 577 MB | 54, 577 MB |
| 3D sidecar (`uv run`) | 13, 16 MB, only huggingface_hub pinned | 13, 16 MB, every package pinned |

- **torch** (573 MB), **opencv** (120 MB), **matplotlib**, **twine** (a PyPI upload
  tool, with keyring, readme-renderer, docutils, rich…): mflux declares them, but
  the commands Bobble runs never import them. mflux's weight loader imported torch
  at the top for loading modes only fibo, fibo_vlm and depth-pro use; opencv only
  the controlnet / openpose variants; matplotlib only concept attention; twine
  only mflux's own `release/` folder. `lean.py` moves those imports into the
  functions that use them, deletes `release/`, and drops the requirements. Every
  command (`mflux-generate`, `-flux2`, `-flux2-edit`, `-z-image-turbo`, `-qwen`,
  `-qwen-2.1`, `-mage-flow`, `-mage-flow-edit`, `mflux-save`) imports with none
  of them present.
  One torch use stays out of reach of any import check: Qwen-Image **Edit**'s
  tokenizer (`models/qwen/tokenizer/qwen_vision_language_tokenizer.py`, built
  only by `QwenImageInitializer.init_edit`) asks transformers for
  `return_tensors="pt"`, which needs torch at run time. Bobble ships no
  Qwen-Image Edit model (Qwen-Image 2.1's drawing and editing are the separate
  `qwen21` family, whose code imports no torch and loads its weights without
  it); adding one means patching that call to `"np"` in `lean.py`, not adding
  torch back.
- **jinja2 stays, named on its own.** torch brought it; transformers renders the
  text encoder's chat template with it (an optional extra of transformers, so no
  import check sees it). The first lean klein job failed with "apply_chat_template
  requires jinja2"; the three mflux inputs now list it (+ MarkupSafe, 2 packages).
  Proved by generating, 2026-11-27, each lean env from its lock: FLUX.2 klein
  generate and edit, Qwen3-TTS 1.7B preset and voice clone, Kokoro, Mage-Flow
  generate and edit — and klein + Kokoro through the app's studios, headed.
- **Mage-Flow's watermark noise** drew from torch's CPU generator.
  `torch_free_noise.py` reproduces torch's mt19937 → float64 stream and its
  `ndtri` in numpy: 108 of 108 latents (6 seeds × 3 sizes × 3 keys, float32 and
  bfloat16) came out bit-identical to the torch build's.
- **Pillow** is capped below 13 in the lean wheels of releases that import
  Pillow's private `PIL._typing` (0.18.0, 0.23.0), which 13.0.0 broke (every
  model exited 1). 0.24.0 stopped importing it and requires Pillow 13; `lean.py`
  checks the imports, not the version.
- **sounddevice** (PortAudio) is only for `--play`; worker.py's
  `_without_playback` satisfies mlx-audio's import with a stand-in.
- **spacy-curated-transformers** serves spaCy's transformer pipelines and pulls
  torch; Kokoro's G2P loads `en_core_web_sm` (tok2vec + tagger).
