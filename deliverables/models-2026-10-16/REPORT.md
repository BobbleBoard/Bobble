# New models, 13–16 October 2026: what matters for Bobble

Every number here was measured on the 24 GB M5 Pro, headless, with nothing else running, unless the row says "card".

## The short version

- **Ternary Bonsai 2 27B is the find.** It is Prism ML's ternary build of Qwen3.8-27B, our pinned model.
  - Size: 7.2 GB, against 12.2 GB for our Q3.
  - Decode: 25 tok/s plain, against 16 for Q3. Same prefill.
  - With the existing Qwen3.8-27B DFlash2 drafter it reaches **36 tok/s on code**.
  - Tool calls in single-turn tests were as reliable as our Q3 (26/30 correct, 0 malformed).
  - Weights this size fit a 16 GB Mac, which answers last week's "is 16 GB out of reach" for this model.
  - Not yet tested: long multi-turn agent runs, which is where ternary instability would show. It needs Prism's llama.cpp fork (custom PTQ1_0/PQ2_0 kernels).
- **Qwen-Image 2.1 Turbo should replace the image default.**
  - The 4-bit mflux build at 8 steps takes 40 s, against 95 s for today's default.
  - It draws the sign text exactly, where the default garbles it.
  - mflux 0.23.0, released 16 October, runs it.
- **FLUX.3 Image Klein runs** (mflux 0.23.0): 45 s at 4-bit, 16 steps, a 5 GB file, peak 15.9 GB.
  - Rich, exact text; adds native 4K and multi-reference editing.
  - FLUX.2 klein (22 s) stays the speed pick.
- **Diffusion LLMs, tested against your request:**

  | Model | Tool calls | Speed | Fit |
  |---|---|---|---|
  | **LLaDA2.2-mini** | 18/30 correct; misses on escaping-heavy writes | the whole 30-call set in 24 s, sub-second calls | fine |
  | **DiffusionGemma 26B-A4B** (Q3) | 8/10, 0 wrong | 6 tok/s on long answers (every block hit the 47-step maximum on this Metal build) | Q3 fits; Q4 runs out of GPU memory on 24 GB |

- **Nemotron:**
  - **Dory 4B** (looped) calls tools cleanly (7/10, 0 malformed), but decode on NVIDIA's llama.cpp PR is slow: 16.6 / 10.6 / 6.2 tok/s at 1 / 2 / 4 loops.
  - **Bolt 74B-A9B "24GB"** is a 24 GB graphics-card build and cannot run beside macOS on a 24 GB Mac.
- **Muse Spark Open** (Meta, 816B-A42B) is a two-Mac-Studio model, and community reaction matches yours.

## Measured: language models

### Speed (decode tok/s; code answer / prose answer, temperature 0, thinking off)

| Model | File | Plain | + MTP | + DFlash2 | + DSpark | Prefill (pp512) |
|---|---|---|---|---|---|---|
| Qwen3.8-27B UD-Q3_K_XL (today's in-app default) | 12.2 GiB | 16.3 / 16.3 | 16.8 / 13.2 | 11.1 / 8.0 (swaps) | – | 310 |
| **Ternary Bonsai 2 27B PQ2_0** | 6.7 GiB | 25.3 / 25.4 | (no MTP head) | **36.1** / 24.9 | 33.4 / 20.1 | 316 |
| Nemotron-Labs Dory1.0 4B Q5_K_M, 1 / 2 / 4 loops | 3.4 GiB | 16.6 / 10.6 / 6.2 | – | – | – | 515 |

- **DFlash2 on Bonsai** accepted 69% of draft tokens on code (mean 3.07 per step) and 39% on prose.
  - The drafter was trained against the full-precision 27B, not the ternary one, so prose gains nothing.
  - A drafter tuned on Bonsai's own outputs, or a smaller draft block for prose, is the obvious lever.
- **DFlash2 on Q3** accepted 82% and still made it slower. Q3 plus the 2 GB drafter pushed the Mac into swap: 4.2 GB used, rising during the run.
  - Bonsai's 7 GB is what leaves room for speculative decoding on 24 GB.
- **Builds used:**
  - all three 27B rows: PrismML-Eng/llama.cpp `prism` 0082ac2;
  - Dory: brianchmielNV/llama.cpp 98a74c9 (ggml-org PR #30306).

### Tool calls (strict judge, single turn, temperature 1.0, reasoning medium)

Ten tasks across read, bash, edit and write, including escaping-heavy writes (quotes and backslashes in Python, `$(...)` in bash, Windows paths and tabs in JSON).

"Correct" means the right tool with correct arguments:
- the Python compiles and prints the exact string;
- `bash -n` passes;
- the JSON parses to the asked values;
- the command does the asked thing.

"Explore" is a sensible first look (reading config.yaml before editing it), fine in a real multi-turn harness.

| Model | Trials | Correct | Explore | Wrong | Malformed | Time |
|---|---|---|---|---|---|---|
| Qwen3.8-27B Q3 (today) | 30 | 25 | 4 | 1 | 0 | 3.9 min |
| **Ternary Bonsai 2 27B** | 30 | **26** | 4 | 0 | 0 | 3.2 min |
| Dory 4B, 2 loops | 10 | 7 | 2 | 1 | 0 | 8.2 min |
| **LLaDA2.2-mini** (diffusion, 16B-A1.4B, MLX 4-bit) | 30 | 18 | 3 | 8 | 1 | **0.4 min** |
| **DiffusionGemma 26B-A4B** (diffusion), Q3_K_M | 10 | 8 | 2 | 0 | 0 | 2.1 min* |
| DiffusionGemma, Q4_K_M | 10 | 2 | 0 | 0 | 0 (8 garbage/empty) | Metal out of memory |

\*The diffusion runner has no server, so each call reloads the 13 GB model.

**Your instability concern about Bonsai did not show** in 30 single-turn calls. Where it would show is long multi-turn runs at 20k+ tokens of context, which this test does not cover. That is the next measurement before it could ship.

**LLaDA's misses** were all escaping and command choice:
- a hello.py that printed bare text;
- JSON written raw instead of quoted;
- one invalid `\` escape;
- `find *.py` for "find TODOs".

It is the right shape for a fast helper, not the main agent.

## Measured: images (1024², the 13 October prompt and seed, wall time including load)

![Image models](images/image-models-2026-10-16.png)

| Model | Steps | Time | Peak memory | Sign text |
|---|---|---|---|---|
| Qwen-Image 2.1 (today's default) | 24 | 95 s | ~20 GB | garbled |
| **Qwen-Image 2.1 Turbo, 4-bit mflux** (OsaurusAI) | 8 | **40 s** | 20.4 GB | exact |
| Qwen-Image 2.1 + Lightning LoRA (lightx2v, keys renamed for mflux) | 4 | 27 s | 21.5 GB | exact + a garbled extra line |
| **FLUX 3 Image Klein, 4-bit mflux** (saved once) | 16 | 45 s | 15.9 GB | exact |
| FLUX.2 klein 4B (13 October) | 4 | 22 s | – | exact |

![Qwen fast variants](images/qwen-fast-variants.png)

Notes:
- mflux 0.23.0 needs Pillow `>=12.3,<13`. Pillow 13 relies on Python 3.15 lazy imports and fails to import on 3.12–3.14.
- `vanch007/FLUX.3-Image-Klein-mlx-4bit` is the **Base** checkpoint, despite its name. The distilled one came from `unsloth/flux-3-image-klein`, quantized with `mflux-save -q 4`.
- FLUX.3 klein is meant to run behind a prompt upsampler (`flux-3-image-klein-pup`, a 9B Qwen3.5 fine-tune). Our own chat model could do that job with BFL's system prompts.

## Not run here, from the cards

| Model | What it is | For Bobble |
|---|---|---|
| **Amazon LAR-27B / 9B** | Qwen3.8-27B post-trained with agentic RL. Card claims SWE-bench Verified 84.2%, Terminal-Bench 2.1 77.3% | Same architecture as our pinned model, so a drop-in once quantized. Only BF16 is published today |
| **NVIDIA Nemotron 3.5 Bolt 74B-A9B 24GB** | Mamba-2/Transformer LatentMoE. A budget-conditioned router cut top-K from 22 to 9 experts. IQ2_XXS experts with quantization-aware distillation, NVFP4 Mamba, Q8 embeddings. LiLiCorr DFlash drafter. Terminal-Bench 2.1 51.0 vs 44.4 for Qwen3.6-35B-A3B | 24 GB packed: fits a 24 GB GPU, not a 24 GB Mac beside macOS. A 32 GB Mac could run it |
| **NVIDIA Dory1.0 4B** (above) | Looped nGPT: 8 input + 20 recurrent + 8 output layers, loop count chosen at run time, one KV cache across loops. Card: SWE-bench Verified 59.5 at 2 loops vs 54.7 for Qwen3.5-4B | The idea works; the llama.cpp PR's decode is 3–4× slower per layer than it should be. Revisit when merged |
| **Tencent DSpine** | A parallel drafter. Mean acceptance length 7.83 vs 7.55 for DFlash2 (Qwen3-8B, T=0) | "DSpine for Qwen3.8-27B" is on their roadmap; SGLang only today. Watch |
| **Uno** (Qwen3-8B) | A diffusion LoRA that drafts for its own frozen base: lossless, up to 3×, no separate draft model | The cleanest diffusion-for-speed idea. Custom Transformers/CUDA code today |
| **IBM Granite Switch 4.1** (3B/8B/30B) | One endpoint for chat, a decision aLoRA (option probabilities in one pass), a Guardian aLoRA (jailbreak and harm detection) and 470M speech-to-text | Guardian is a ready-made prompt-injection detector (the d1 idea). Transformers/vLLM only |
| **vllm-sr d3 family** (0.6B edge … 27B) and **pplx-decider v1.2 / flash (4B)** | Decision models: choice, yes/no and score with probabilities, multimodal, many questions per pass. d3-edge 0.8 GB Q8 GGUF | Candidates for the reviewer, the router and the injection flagger, beside d1-3B |
| **Phonon-2** | parakeet-tdt-0.6b-v3 distilled to a 164 MB, 2.1-bit encoder. 5.21 average WER vs 4.96 for its teacher. 174× realtime on an M5 Air, MLX | A 15× smaller drop-in for the dictation module's parakeet |
| **Voxtral Mini 4B Realtime** | Streaming speech-to-text, now in llama.cpp (PR #30629) | Streaming dictation through the engine we already ship |
| **Fish Audio Drama 3** | TTS, 35B-A3B, multi-speaker, voice cloning; MLX 3-bit and 8-bit ports | Too heavy beside a chat model on 24 GB |
| **MiniCPM-V 4.7 35B-A3B / 1B** + DSpark GGUF drafters | VLM | 35B-A3B at Q4 is ~20 GB, too big beside Blender |
| **Tencent Hy-Memory-30B-A3B** | A memory-writer model for Mem0/MemOS | If Bobble grows long-term memory |
| **Ling-3.1-flash** (560B-A25B) | Too large. Their "LingCode" harness is built on **pi** | Worth reading when they open it |
| **Meta Muse Spark Open** (816B-A42B) | Two M5 Ultra Mac Studios | Not local for us |
| Also new | RedHat Gemma-4-31B DFlash2 speculator; NVIDIA ARDY-SOMA (Kimodo-compatible root); MOSS-Image (CUDA quickstart); Mistral Timestral (time series); unsloth LTX-2.5 GGUF | – |

## What was not settled

- **Bonsai in long agent runs.** It needs an in-app run on Prism's llama-server, for example the FLIP Fluids prompt beside Blender, where its 7 GB footprint should also allow a ~32k window instead of Q3's 12k.
- **Dory's speed.** The PR implementation is slow; the architecture is not proven slow.
- **DiffusionGemma on MLX** (mlx-community 4-bit) may decode faster than llama.cpp's Metal diffusion runner. Not tried.

## Files

- `data/`: every tool-test result (`tools-s-*.json`, with every call), the strict judge (`tasks_common.py`) and the runners.
- `images/`: the renders.
- Builds and weights stayed in the session scratchpad. They can all be re-downloaded from the links in each model's card.
