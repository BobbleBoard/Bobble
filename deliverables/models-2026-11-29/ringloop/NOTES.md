# WebBrain-RingLoop-16B-A1.4B, 2026-11-29

`webbrain-one/WebBrain-RingLoop-16B-A1.4B` (MIT): inclusionAI's Ring-mini-2.0 (a Bailing-MoE-V2, 16.4B total, 1.4B active, 256 experts, 8 active) with layers 5-14 run twice per token (`LoopedBailingMoeV2`, about 2.1B effective), a 10.5M-parameter loop gate trained over frozen base weights. 32K context, GQA (16 q / 4 kv heads), no vision.

## What runs it
- **Engine:** only the author's llama.cpp fork, `esokullu/llama.cpp` branch `feat/bailingmoe2-loop` (arch `bailingmoe2_loop`). Read before building: one commit on upstream master of 2026-11-29, model code, the converter and a test only, no network or shell calls. Upstream PR ggml-org/llama.cpp#33298 is open. Built here for Metal (this Mac) and CUDA sm86 (the box).
- **Nothing else:** no MLX build of the looped model (mlx-community has only the plain Ring-mini-2.0), vLLM/SGLang need its custom modeling code, no drafter, MTP head or DFlash model for it or its base.
- **Builds:** the author's GGUFs only, Q2_K to Q4_K_M (9.14 GiB, sha256 f1358840…52fd, checked). No Q6/Q8; the BF16 release is 32.6 GB.

## Speed, Q4_K_M, llama-bench (a standalone measurement; flash attention on)

| | prefill 512 | prefill 4K | decode 128 | at 16K depth |
|---|---|---|---|---|
| this Mac (M5 Pro 24 GB, Metal) | 2,716 tok/s | 2,262 | **128 tok/s** | not run |
| the box (RTX 3090 Ti) | 9,563 | 8,789 | **351 tok/s** | prefill 6,047, decode 250 |

For scale on this Mac: Spark-X2.6 4B decodes 53 tok/s at Q8, 79 at Q4_K_M. In the app (run 1) decode measured 43.5 tok/s over a 7,072-token reply while the headed app and other work shared the Mac.

## In the app, headed (remote model on this Mac's llama-server, 32K)
- **The template.** The GGUF, the model repo and Ring-mini-2.0 all ship a 301-character chat template with no tools and no system role, so the app's tools never reach the model. Run 1 with it: the motion task wrote 26,652 characters of thinking as plain text (no `<think>` split) and ended with a ```bash block, 0 tool calls; svg the same.
- **A tool template** (`ring-tools.jinja`): Ling-mini-2.0's template (same family and tokenizer; tools in `<tools>`, calls in `<tool_call>`), "detailed thinking on", and Ring's `<think>` opener, with `--reasoning-format deepseek`. Raw test on the box: `get_weather` called with Paris after 1,196 characters of thinking; "make hello.txt and show it" called `bash` correctly after 20,576 characters of thinking.
- **With it, in the app:** the chart task (run 1, after the template swap) wrote the user's numbers to `sales_data.csv` and called `chart --type bar --file sales_data.csv`; that flag did not exist, and it now does (07719943, 2d9e9a16). The motion task (run 2) made 5 bash calls in 28 s: `media generate video --script …` (no such flag), then echoed "Animation created successfully!" with nothing made, then a call whose command was `<tool_call>` markup.
- Runs 1 and 2 were cut short by memory: the freeze guard paused and resumed the server every 10 s while another model server was loaded beside it (19174, likely the user's own Bobble), then killed everything at 6% free (run 1) or the page closed (run 2). A third run, sessions kept, is queued behind b17-l.

## Verdict so far
Very fast for its size, and a good idea in one place (charting a file). As an agent in this harness it is weak: no tool format of its own, long thinking on trivial steps, and a success claim for work it did not do. Quant: Q4_K_M throughout (no higher build exists).
