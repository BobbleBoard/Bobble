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
  - **DiffusionGemma 26B-A4B on MLX (mlx-vlm)** is the diffusion find:
    - 44 / 74 / 101 tok/s on code / prose / math at 4-bit, with 16–32 tokens per denoising step;
    - 22–23/30 correct on the strict tool test (1 malformed), at about 1.3 s per call;
    - peak memory 17.7 GB, so it runs alone but not beside Blender.
  - Its **ORL** version (yifanyu, 15 October) converts and runs on the same runtime.
    - It averaged about 10–20% more tokens per step, with equal tool accuracy.
    - It came out ahead of base in every comparison but one (math in the first base run).
    - See the addendum.
  - On llama.cpp's diffusion runner the same model managed only 5–8 tokens per step. Those first numbers were the runner, not the model.
  - **LLaDA2.2-mini**: the whole 30-call set in 24 s, but 18/30 correct (escaping breaks).
  - **Nemotron-Labs-Diffusion 14B** (autoregressive, diffusion and self-speculation in one model):
    - self-speculation helps only a little on a Mac (39 against 34 tok/s at block 4);
    - tool calls are unstable at temperature 1.0 (12/30), 8/10 greedy.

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
| DiffusionGemma 26B-A4B (diffusion), llama.cpp Q3_K_M | 10 | 8 | 2 | 0 | 0 | 2.1 min* |
| DiffusionGemma, llama.cpp Q4_K_M | 10 | 2 | 0 | 0 | 0 (8 garbage/empty) | Metal out of memory |
| **DiffusionGemma 26B-A4B, MLX 4-bit** (temperature 1.0) | 30 | 23 | 6 | 0 | 1 | 0.8 min |
| **DiffusionGemma-ORL, MLX 4-bit** (temperature 1.0) | 30 | 22 | 6 | 1 | 1 | 0.8 min |
| Nemotron-Labs-Diffusion 14B, MLX 4-bit, self-spec (temperature 1.0) | 30 | 12 | 2 | 8 | 4 (+4 no call) | 2.2 min |
| Nemotron-Labs-Diffusion 14B, greedy | 10 | 8 | 0 | 2 | 0 | 0.3 min |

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


## Addendum: the ORL collection, and diffusion on MLX (later on 16 October)

The user pointed at `yifanyu/QwenDLM-4B-ORL` and its collections.

**What is runnable here:**

| Model | Architecture | Engine the authors use | On this Mac |
|---|---|---|---|
| QwenDLM-4B / -ORL | SDAR block diffusion (Qwen3) | dlmrt: CUDA graphs, Triton, DeepGEMM, FlashInfer; Linux only | **no runtime**: no SDAR in MLX or llama.cpp |
| I-DLM-8B / -32B (April) | SDAR | SGLang (CUDA) | no runtime |
| LLaDA2.1-mini-ORL | LLaDA2 MoE + a new self-conditioning path | dlmrt / SGLang | the MLX LLaDA port would need code for self-conditioning |
| **DiffusionGemma-26B-A4B-it-ORL** | **identical to Google's** (same config, same tensors, plus an explicit lm_head) | dlmrt / patched vLLM | **runs**: converted with `mlx_vlm.convert -q` to the same recipe as mlx-community's base 4-bit (236 layers at 8-bit) |

**dlmrt** is where the authors' headline speeds come from (1,000+ tok/s on an H100). It is CUDA-only. What does carry over is ORL's training, which makes each block finish in fewer denoising steps.

**DiffusionGemma, base against ORL, MLX 4-bit, temperature 0.** Tokens per second, with tokens per denoising step in brackets:

| Prompt | Base (run 1) | Base (run 2) | ORL |
|---|---|---|---|
| Code, 1,024 tokens | 2.3 (23.8)† | 43.7 (20.9) | **46.8 (22.8)** |
| Prose, ~320 tokens | 69.4 (15.6) | 73.8 (16.6) | **79.6 (18.4)** |
| Math (GSM8K-style) | 135.1 (32.4) | 100.9 (23.6) | 121.2 (29.0) |

†Run 1's first prompt paid the one-time load of 15 GB of weights.

- ORL averages about 10–20% more tokens per step, close to the paper's 15–25%. Single prompts are noisy.
- **Tokens per step on MLX (16–32) match the paper's 23–30.** llama.cpp's PR runner reached only 5–8, so its earlier 6 tok/s was the runner.
- Tool calls (strict, 30 each): base 22–23 correct, 6–7 explore, 1 malformed; ORL 22–23 correct, 1 malformed.
  - Both malformed calls were a dropped closing `<|"|>` string delimiter, a diffusion-style error.
  - About 1.3 s per call. Peak 17.7 GB.

**Nemotron-Labs-Diffusion** (NVIDIA, January to May; 3B / 8B / 14B instruct + VL). One model with three modes: autoregressive, diffusion, and **self-speculation** (diffusion drafts, autoregressive verifies; lossless; an optional LoRA drafter). Run through mlx-vlm 0.7.8:

| | Autoregressive | Diffusion | Self-spec | Self-spec + LoRA |
|---|---|---|---|---|
| 3B 4-bit, code / prose tok/s | 85 / 93 | 33 / 23 | 103 / 61 | **109** / 57 |
| 14B 4-bit (7.3 GB), code / prose tok/s | 34 / 34 | 12 / 8 | 29 / 24 | 29 / 24 |

- On a Mac, a speculative pass over a 32-token block costs real compute, unlike on NVIDIA's CUDA kernels.
- At 14B, a 4-token block is the only win: **39 tok/s against 34** (1.66 tokens per pass). Blocks of 8–32 run at ~30 tok/s.
- Tools: 12/30 at temperature 1.0 (format drift, `</think>` loops), the same in autoregressive mode; 8/10 greedy.
- The NVIDIA DGX Spark figure (8B, 112 against 42 tok/s) does not carry over to Metal today.

**Net for Bobble:**
- **DiffusionGemma on MLX is a real speed option**: Gemma-4-class tool use at about 1 s a call and 45–100 tok/s.
- It is held back by memory: 17.7 GB peak, too much beside Blender on 24 GB.
- It would need an MLX engine path in the app (rapid-mlx does not serve diffusion models; mlx-vlm does).

## Addendum 2: DiffusionGemma, how competent, how fast, vision (17 October)

**Google's own benchmarks** (DiffusionGemma 26B-A4B against its autoregressive twin, Gemma 4 26B-A4B) show a real quality cost:

| | DiffusionGemma | Gemma 4 26B-A4B |
|---|---|---|
| MMLU-Pro | 77.6 | 82.6 |
| LiveCodeBench v6 | 69.1 | 77.1 |
| GPQA Diamond | 73.2 | 82.3 |
| τ²-bench | 56.2 | 68.2 |
| MMMU-Pro (vision) | 54.3 | 73.8 |

The model has 25.2B total parameters, 3.8B active, takes text and images (a ~550M vision encoder) and has a 256K context.

**Vision on this Mac** (mlx-vlm, 4-bit): it reads a chalkboard sign exactly ("OPEN LATE") and describes the scene. On a Bobble screenshot it names the selected chat, the composer's placeholder and the picture in the thread, all correct. 15–30 s including the load of 15 GB of weights.

**Multi-turn agent test** (`data/agent_loop.py`):
- Real tools in a throwaway sandbox, bash limited to an allowlist.
- Three tasks: write and run fizz.py; find and fix a bug so the tests pass; count failed rows into result.txt.
- Graded on the final files. 2 runs each.

| Model | Passed | Malformed | Seconds per task | Memory |
|---|---|---|---|---|
| **DiffusionGemma-ORL, MLX 4-bit** | 6/6 | 0 | **5–9** | 17.7 GB peak |
| Ternary Bonsai 2 27B + DFlash2 | 6/6 | 0 | 10–17 | ~9 GB |
| Qwen3.8-27B Q3 (today's default) | 6/6 | 0 | 19–27 | 12.2 GB |

- All three passed everything, so these tasks show speed, not a ceiling.
- When the sandbox refused a `>` redirect, DiffusionGemma wrote a small script, ran it and checked the file. That is good recovery.
- The FLIP Fluids prompt or the corp benchmark would separate the models on skill.

## What was not settled

- **Bonsai in long agent runs.** It needs an in-app run on Prism's llama-server, for example the FLIP Fluids prompt beside Blender, where its 7 GB footprint should also allow a ~32k window instead of Q3's 12k.
- **Dory's speed.** The PR implementation is slow; the architecture is not proven slow.

## Files

- `data/`: every tool-test result (`tools-s-*.json`, with every call), the strict judge (`tasks_common.py`) and the runners.
- `images/`: the renders.
- Builds and weights stayed in the session scratchpad. They can all be re-downloaded from the links in each model's card.
