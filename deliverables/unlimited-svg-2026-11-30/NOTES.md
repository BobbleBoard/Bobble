# Unlimited-SVG (baidu/Unlimited-SVG) as an SVG connector — tested 2026-11-30

## Verdict

**Sit beside OmniSVG, as the tracer. It cannot replace it: it has no text input and no editing.**

- **Tracing a picture is far better than anything Bobble ships.**
  - The authors' own run (BF16, their single 2048 view) is near-exact: the apple, the gear, both logos with every letter, and the kinetic-theory figure with all its labels. See `sheet-trace-1.png`.
  - The GGUF build traced all ten pictures to a finished SVG. That includes a photo of a mug, a sneaker, a cat on a moon and a fox, where OmniSVG and the hand-written SVG drew nothing usable. See `sheet-trace-2.png`.
- **It runs well on a 24 GB Mac as a GGUF under the app's own llama-server (b10603, Metal):**
  - Q8_0 at 3.1 GB plus a 0.8 GB F16 projector.
  - 265–285 tok/s on flat pictures and 205–245 on photos and illustrations; 5–38 s a picture.
  - Process footprint 3.5–5.9 GB, plus the ~4 GB of memory-mapped weights.
  - OmniSVG's job on the same pictures: 62–70 tok/s, 18–90 s.
- **Stock llama.cpp prepares the picture differently from the authors, and it costs accuracy on fine detail.**
  - b10603 gives 1,207 prompt tokens for the picture. That matches DeepSeek-OCR's tiled layout (3 × 3 tiles of 640 + a 1024 overview = 930 + 273 + 4 text). Unlimited-SVG was made for one untiled 2048 view (1,060).
  - The tiled build writes "BEAN TIIERE" and "OUTDOOR SUPPIY", breaks the Alpine circle, and draws the chart's bars at the wrong heights.
  - The BF16 GGUF makes the same mistakes and the PyTorch BF16 run makes none, so the cause is the image path, not the Q8_0 quant. See `sheet-quant-1.png`.
- **Patched llama.cpp fixes it (2026-12-01/02).** `scripts/llama-deepseekocr-global-view.patch` lets a DeepSeek-OCR projector name a single global view, and computes global attention in bands of rows. See "The patched 2048 view" below.
  - With the patch, Q8_0 gets the authors' view (1,061 prompt tokens) and traces all 16 pictures right: 14 as written, and 2 after a one-token repair (the opening tag lost its `xmlns`).
  - BEAN THERE is letter-perfect, the Alpine logo is whole (its subtitle gained an S), and the chart's bars sit at their labels.
  - Each picture takes 11–39 s: a 9.6 s read of the 2048 view, then 224–292 tok/s. Footprint 3.6–4.3 GB plus the 3.9 GB mapped files.
  - See `sheet-view2048-1.png`, `sheet-view2048-2.png` and `sheet-view2048-heldout-1.png`.
- **Text → SVG through it (the pipeline the user asked for) works:** Qwen-Image 2.1 Turbo with the tuned style line, then Unlimited-SVG.
  - With the 2048 view, all six held-out subjects trace right; the cell needs the one-token repair. The "&" and the koi's fish come back.
  - On stock llama.cpp's tiles, four came out clean, one logo had a garbled "&", and the koi looped.
  - What ships for a bare text prompt today is much worse: OmniSVG's text mode failed all six; Spark 4B wrote the words but drew crudely. See `sheet-pipeline-1.png`.
- **What it adds:** a tracing path for the `svg` command's `--image`, and a "draw a picture, then trace it" path for prompts that are pictures.
- **What stays as it is:**
  - OmniSVG keeps the bare text prompt, though it failed all six held-out prompts here and lost to Unlimited-SVG on every traced picture except the gear, which both got right.
  - VFIG keeps edits and figure-as-code.
  - The chat model keeps hand-written icon sets and words.
- **No defaults were changed.**

## What it is (model card and the repo's files, revision b75458ab)

| | |
|---|---|
| Base | DeepSeek-OCR (`DeepseekOCRForCausalLM`, `deepseek_vl_v2`): SAM ViT-B + CLIP-L encoder ("DeepEncoder"), linear projector, DeepSeek-V2 MoE decoder |
| Size | 3.34 B parameters, BF16 only, one 6.67 GB safetensors. Decoder: 12 layers, hidden 1280, 64 routed + 2 shared experts, 6 routed per token, ~0.5 B active (card) |
| Licence | MIT |
| Input | **A picture only**, with the fixed prompt `<image> SVG:`. `infer()` with no picture fails (`images[0]`). |
| Text → SVG | **No** |
| Editing an SVG | **No** |
| Picture handling (authors) | Flattened onto white, padded to 2048 × 2048 on grey 127, no tiles → 1,057 image tokens |
| Decoding (authors) | Greedy by default; temperature 0.5–0.8 for photos to avoid loops; `max_new_tokens` 30,000 |
| Runtimes shipped | transformers 4.46.3 + torch 2.6 with `trust_remote_code`, or vLLM 0.33. Both for x86-64 Linux + an NVIDIA GPU: `.cuda()` and `torch.autocast("cuda")` are hard-coded. |
| CUDA-only kernels | None required: flash-attn is optional, the encoder uses `scaled_dot_product_attention`, the decoder runs `eager`. |
| GGUF | None published. llama.cpp's converter already knows DeepSeek-OCR. Two changes were needed (scripts/convert_gguf.sh, convert_wrap.py): the config lists `UnlimitedSVGForCausalLM` first, which the converter doesn't know (put `DeepseekOCRForCausalLM` first); and the tokenizer hash isn't in the converter's table (its pre-tokenizer is DeepSeek-V3's verbatim, so `deepseek-v3`). The app's pinned llama.cpp b10603 runs it (`deepseek2ocr` + mtmd `deepseekocr`). |
| Code to watch | `modeling_unlimitedsvg.py` calls `eval()` on model output, but only in the `save_results` path. The authors' own path returns before it, and nothing here reaches it. |

## Where it ran, and why not the box

The plan was the Linux box (3090 Ti, 89 GB). At 21:00 box time on 2026-11-30:
- Strata (the Swift model, serving the other project's live labeller run) held 23.0 of 24.5 GB of VRAM and 58 GB of RAM.
- 18 GB of RAM was available against the 15 GB floor; `/home` had 3 GB free.
- systemd-oomd had killed the box's desktop session at 12:13 UTC that day.

Stopping Strata would interrupt the other project, so it was not touched. Everything ran on the Mac (M5 Pro, 24 GB), each job under `node scripts/with-lock.mjs heavy -- …` with the freeze guard running. **Box speed numbers wait until Strata frees.**

## Tracing: ten pictures, five kinds (`sheet-trace-1.png`, `sheet-trace-2.png`)

**Pictures** (`inputs/`):
- **Flat icons:** an apple (Qwen-Image 2.1 Turbo) and a gear (the app's Hugeicons `Settings01Icon`, drawn by rsvg).
- **Logos with words:** BEAN THERE (Turbo) and ALPINE CO. / OUTDOOR SUPPLY (an SVG written for this test, rendered).
- **Figures:** the kinetic-theory figure (`fixtures/stem/fig31.png`) and a matplotlib bar chart with labels and values.
- **Photo-like objects:** a mug and a sneaker (Turbo).
- **Organic illustrations:** a cat on a crescent moon and a fox (Turbo).

**Engines, each with its quant:**
- **Unlimited-SVG Q8_0 GGUF + mmproj F16** under the app's llama-server b10603: greedy, photos at 0.6 (scripts/usvg_llama.py).
- **Unlimited-SVG BF16 GGUF**, same server: the quant check, on six pictures.
- **Unlimited-SVG BF16, the authors' transformers path ported to MPS** (scripts/usvg_mps.py): the 2048 reference. It finished six pictures before the memory problems below.
- **OmniSVG 1.1 4B Q8_0 + mmproj F16 through the app's own job.** `apps/desktop/electron/gen/omnisvg.ts` `generateSvg` is bundled as is: the pinned llama-server, request builder, sampler chain, streamed loop cut, 3 candidates and `pickScore`. ImageMagick stands in for Electron's `nativeImage` around the same `omniSvgPicture` (scripts/omni_run.ts).
- **Hand-written:** the chat model looking at the picture and writing SVG.
  - Spark-X2.6 4B (the fast default) has no vision tower and can't see a picture. So this is Qwen3.5 4B, MLX 6-bit, the catalog's vision pick at the 4B size, in the app's own `rapid-mlx-vision` engine.
  - One shot, thinking off, Qwen's non-thinking sampler (0.7 / top-p 0.8 / top-k 20 / presence 1.5), 8,192 tokens.
  - Greedy was tried first and repeated one curve fragment to the cap: `runs/hand-greedy-stopped/`.

**By eye** (the SSIM and colour error under each cell back the eye, nothing more; SSIM flatters a mostly white canvas):

| picture | Unlimited-SVG Q8_0 GGUF | Unlimited-SVG BF16 (2048) | OmniSVG (as shipped) | hand-written 4B |
|---|---|---|---|---|
| apple | exact | exact | black blobs (ran to the limit) | a red oval (unfinished) |
| gear | good | good (inner ring a little egg-shaped) | good | good, heavier |
| BEAN THERE | bean right, "BEAN TIIERE" | letter-perfect, bean nearly | empty canvas | a brown dot (unfinished) |
| ALPINE CO. | circle broken, "SUPPIY" | letter-perfect | shapes right, words garbled ("AℲP NE CO+") | navy instead of green, "©O.", garbled subtitle |
| kinetic figure | all labels, arrows, guides; hidden dashed edges dropped | the same | fragments | a grey box (unfinished) |
| bar chart | title, axes, values right; bars at wrong heights | bars close (230 reads ~218), months inside the bars | near empty | all labels, black bars, scale off |
| mug (photo) | a convincing shaded vector, wood grain and all | not finished (memory) | empty | a grey gradient (unfinished) |
| sneaker (photo) | good, simplified, no laces, one stray mark | not finished | empty | empty (unfinished) |
| cat on moon | near-exact | not finished | empty | circles on navy (unfinished) |
| fox | near-exact | not finished | empty | a green ellipse (unfinished) |

**Numbers** (tokens / seconds a picture / tok/s, or how it stopped):

| picture | U-SVG Q8_0 GGUF | U-SVG BF16 GGUF | U-SVG BF16 PyTorch MPS | OmniSVG kept tok / s / stop | hand-written tok / s / outcome |
|---|---|---|---|---|---|
| apple | 433 / 5.1 / 285 | 421 / 5.2 / 191 | 403 / 40.6 / 11.1 | 1536 / 40.5 / limit | 8192 / 137.6 / cap |
| gear | 1158 / 7.1 / 275 | 1126 / 8.8 / 188 | 1254 / 221 / 7.7 (2 seg) | 612 / 28.6 / eos | 2641 / 43.8 / done |
| BEAN THERE | 721 / 5.7 / 273 | 721 / 6.8 / 183 | 864 / 125 / 8.7 | 488 / 55.7 / loop | 8192 / 137.1 / cap |
| ALPINE CO. | 1759 / 9.5 / 265 | 1714 / 12.1 / 184 | 1612 / 313 / 6.0 (2 seg) | 1070 / 89.3 / eos | 7606 / 127.0 / done |
| figure | 549 / 4.9 / 283 | 592 / 5.9 / 189 | 586 / 75.3 / 10.3 | 1536 / 90 / limit | 8192 / 135.6 / cap |
| chart | 655 / 5.2 / 266 | 655 / 6.3 / 184 | 893 / 140 / 9.2 (2 seg) | 434 / 89.3 / loop | 1532 / 25.2 / done |
| mug (0.6) | 4510 / 22.9 / 226 | — | — | 604 / 53 / loop | 8192 / 137.0 / cap |
| sneaker (0.6) | 7138 / 37.5 / 207 | — | — | 1536 / 74 / limit | 8192 / 136.7 / cap |
| cat on moon | 4283 / 20.5 / 242 | — | — | 47 / 18 / loop | 8192 / 135.6 / cap |
| fox | 4293 / 20.5 / 244 | — | — | 563 / 32.8 / loop | 8192 / 136.2 / cap |

**Peak memory** (process tree's physical footprint, which counts Metal buffers but not memory-mapped files):

| engine | process footprint | plus |
|---|---|---|
| U-SVG Q8_0 GGUF | 3.5–5.9 GB | the 3.1 + 0.8 GB GGUF files, mapped |
| U-SVG BF16 GGUF | 3.8 GB | 5.9 + 0.8 GB, mapped |
| OmniSVG | 1.8 GB | 4.4 + 0.6 GB, mapped |
| hand-written 4B | 7.7 GB | — |
| U-SVG PyTorch MPS | 14.3 GB at the encoder, growing to 23 GB while decoding | — |

Server start: 2–3 s for the GGUF; model load 15–34 s for PyTorch.

### OmniSVG's empty canvases: the near-white ground (`renders/omni-whitened/`, the "ground snapped to white" column)

OmniSVG traced the inputs with a pure-white ground (gear, Alpine). On all six Turbo pictures, whose ground is (252, 254, 255), it drew a full-canvas white rectangle or a `fill="none"` path. With near-white snapped to white (scripts/whiten.py, every channel ≥ 240 → 255):
- the apple came back (with a wrong leaf);
- BEAN THERE came back nearly ("BFAN THERE");
- the mug, sneaker, cat and fox still failed.

The app's `omniSvgPicture` flattens transparency onto white but leaves a near-white ground as it is. **Snapping near-white to white there is a cheap fix for OmniSVG on generated pictures.** That's a follow-up; nothing was changed here.

## The GGUF vs the authors' 2048 view (`sheet-quant-1.png`)

- Q8_0 and BF16 GGUFs make the same mistakes on BEAN THERE, ALPINE CO. and the chart.
- The PyTorch BF16 run, with the authors' untiled 2048 view, makes none.
- So the quant is not the problem: Q8_0 is the floor for a model under 4B, and it holds.
- The gap is llama.cpp's DeepSeek-OCR image path. b10603's 1,207 prompt tokens fit the tiled "Gundam" layout, inferred from the count. The July llama.cpp source shows only 1024 and 1280 single views, with tiling as a TODO, so tiling arrived later.

**To match the authors, mtmd's `deepseekocr` preprocessor needs one more mode:** a single 2048 global view, no tiles. At 2048 the SAM encoder's global layers attend over 16,384 patches, and their relative-position bias, materialised in f32 as b10603 does, is 12 heads × 16,384² ≈ 12.9 GB. That is what the patch below handles.

## The patched 2048 view (`scripts/llama-deepseekocr-global-view.patch`, against b10603)

**The patch**, in three files of `tools/mtmd`:
- **`clip.cpp`:** a DeepSeek-OCR projector may name its global view in `clip.vision.preproc_image_size` (an existing key; until now unused for this projector), and warmup runs at that size. `clip.vision.image_size` couldn't be reused: DeepSeek-OCR GGUFs carry 224 there, the CLIP tower's size.
- **`mtmd-image.cpp`:** `preproc_max_tiles = 0` means the global view alone.
- **`models/deepseekocr.cpp`:** a global layer over a view larger than 64 × 64 patches is computed in bands of query rows, about 512 MiB of mask each (5 rows of 128 at 2048). Attention rows are independent, so each band builds only its own rows of the decomposed relative-position mask; the outputs are joined along the token axis. Views up to 64 × 64, the 1024 overview and the tiles, keep the single pass.

**The model's side** (`scripts/mmproj_global_view.py`): a copy of the mmproj with `preproc_image_size = 2048` and `preproc_min_tiles = preproc_max_tiles = 0`.

**Checked:**
- **No change for existing models:** the old projector through the patched build gives a byte-identical apple SVG (433 tokens, the tiled layout's 1,207 prompt tokens).
- **The authors' layout:** with the new keys, 1,061 prompt tokens (1,057 image tokens + text).
- **By eye, against the tiled build and the BF16 PyTorch reference** (`sheet-view2048-1/2.png`):

| picture | 2048 view (patched) | tiled (stock) |
|---|---|---|
| apple, gear | exact / close | exact / good |
| BEAN THERE | letter-perfect | "BEAN TIIERE" |
| ALPINE CO. | circle and name right; "OUTDOORS SUPPLY" | circle broken, "SUPPIY" |
| kinetic figure | all labels; hidden dashed edges dropped (as BF16) | the same |
| bar chart | bars at their labels, months under them (better than the BF16 run) | bars at the wrong heights |
| mug, sneaker | good; the sneaker's laces are back | good, no laces |
| cat on moon, fox | near-exact (the fox after the xmlns repair) | near-exact |
| held-out: camera, LEAF & CUP, koi, radio, cell, skyline | all right (the cell after the repair) | notch in the camera, "&" garbled, koi looped |

**The one-token glitch:** the fox and the cell came back as `<svg" width=…` with the ` xmlns="http://www.w3.org/2000/svg` token missing. Everything after it is intact, and `<svg xmlns="http://www.w3.org/2000/svg"` restores it (`*.repaired.svg`). A runner should apply that repair. Neither tiled output had it.

**Numbers** (Q8_0 + F16 mmproj, M5 Pro, lid open; `runs/lid-state.txt`):

| | 2048 view (patched) | tiled (stock) |
|---|---|---|
| prompt tokens | 1,061 | 1,207 |
| reading the picture | 9.6 s | 2.8–3.7 s |
| decode | 224–292 tok/s | 205–285 tok/s |
| per picture | 11–15 s flat, 25–39 s photos and illustrations | 5–10 s, 20–38 s |
| footprint | 3.6–4.3 GB + 3.9 GB mapped | 3.5–5.9 GB + 3.9 GB mapped |

**First launch of a self-built server compiles its Metal shaders: 723 s here, once.** After that, the server loads in under a second. A shipped build should carry the precompiled library, as the release binaries do.

**A closed lid voids the timings.** The first full run, started with the lid shut, showed 11–15 minute "reads" and 898 s guard stalls: the Mac was asleep between maintenance wakes. That run was stopped and redone with the lid open; its partial results are not used.

## Running it on the Mac

**The PyTorch port (scripts/usvg_mps.py) is a reference, not a product path.** What it took, and what it showed:
- **An MPS bug.** In torch 2.6, `masked_scatter_` into a view does nothing on MPS (out-of-place `masked_scatter` gives the same wrong answer), so the picture's features never reached the decoder. The first smoke run wrote `</text>`, then `M0 0 0 0` to a loop. Writing the rows by index is exact (max diff 0.0 against CPU).
- **The encoder at 2048** needed the global-attention bias chunked by rows. That is exact against the original: 0.0 on CPU, BF16 rounding on MPS.
- **Memory grew ~4 MB per generated token** whatever the allocator cache did (14 → 19 GB over 1,217 tokens). It wasn't given back between pictures: the next one started at 21 GB. It looks like a compiled graph kept for every new KV length.
  - Each picture then ran in fresh processes, resuming from the saved token ids (scripts/usvg_seg.py).
  - Even so, the Mac swapped at up to 12k pages/s in the second smoke run and 46k pages/s on the cat. The freeze guard paused the photo run many times and **killed the segmented run at 06:54 UTC**.
- **Speed:** 6–11 tok/s, 40–313 s a picture.

**What these runs did to the Mac.** The freeze guard's log (deliverables/session-2026-11-25/freeze-guard.log) shows bursts during these runs at 05:26, 05:54, 06:06 and 06:33Z. In each, free memory fell from about 80% to 34% within seconds while 30–45k pages/s were swapped out.
- Until 06:46Z, a python from a scratchpad venv matched none of the guard's classes. So it either stopped nothing ("KILL nothing of ours") or ended other sessions' work that hadn't caused it: builds and generation worker 61042 at 05:26Z. Fixed in the guard (e85ad1e5, restarted 06:46:09Z). Scratch runs are now paused and ended like any workload; it killed the segmented run at 06:54Z.
- The 06:39Z kill of generation workers 12042/12043 was a guard bug (it ended paused workers on the first calm reading), fixed in the same commit. They were not this test's: the OmniSVG comparison had finished at 06:18Z (10/10) and the white-ground check at 06:32:55Z (6/6). Nothing here needed rerunning.
- **07:56Z, a load I should not have tried.** Loading the weights straight onto MPS (`load_file(device="mps")` with `low_cpu_mem_usage=True`, to avoid the CPU copy) failed in transformers on the file's missing metadata. Before failing, it took the process to 19.5 GB in 11.7 s and the Mac to 0% free (swap 90–131k pages/s, a 111 ms stall). The guard killed it within a second; nothing else was hit, and the Mac was back at 67% free six seconds later. The script is back on the authors' load, refuses to start below 70% free, and says in its header that it is a reference path only.

**The GGUF fits the budget.**
- 3.9 GB of files.
- Footprint up to 5.9 GB plus the mapped weights.
- 5–38 s a picture.
- That sits beside Spark 4B (3.4 GB) easily. Beside the 24 GB tier's 27B Intelligent pick (17 GB) it would need that model parked, as every heavy generation does now.

## The text → image → SVG pipeline (the user's follow-up)

The user asked for text → image → SVG: Qwen-Image 2.1 Turbo draws an "SVG-style" picture from the prompt plus an appended style line (or a LoRA), then the picture is traced. The line is tuned on Turbo first, and every test uses completely new images, so a tuned line is never retried on the picture it was tuned on.

**Method:**
- **Subjects pre-registered** in `pipeline/subjects-preregistered.json`, written before round 1 was seen. Three tuning rounds of four new subjects each, one with words per round, then a held-out set of six new subjects across kinds. Nothing is redrawn after a line changes.
- **Within a round,** every line draws the same subjects at the same seed, so the round compares lines and nothing else.
- **Turbo as the app runs it:** the app's mflux env and command (`mflux-generate-qwen-2.1 --base-model qwen-image-2.1-turbo`, 8 steps, 1024², `--low-ram`), te8 build (DiT 4-bit, text encoder 8-bit). 32–53 s a picture, 5.9 GB peak.
- **LoRA search: none fits.**
  - The Hub has no vector/flat-style LoRA for Qwen-Image 2.1. The 2.1 collections are anime and realism.
  - `furaidosu/flat-cartoon-qwen-image-2512` is for Qwen-Image 2512, another model family.
  - mflux's built-in `--lora-style` set is FLUX in-context LoRAs.
  - So the style comes from the prompt.

**Tuning rounds** (by eye; "colours95" = how many colours, at 32 levels a channel, cover 95% of the pixels — few for vector style, many for shading):

| round (new subjects, seed) | lines | what the pictures showed | sheet |
|---|---|---|---|
| 1: lighthouse, balloon, owl, CRUMB badge (2001) | A "flat vector illustration in SVG style … no outlines"; **B "minimal flat vector icon, like a clean logo mark … four or five solid colours … no gradients, no shadows, no texture, plain white background"**; C "clean vector art … thick uniform dark outlines" | B flattest by far (12–37 colours against 53–166 for A and 34–121 for C). A let in shading and a painterly owl; C's outlines came with texture. All three spelled CRUMB. | `pipeline/round1-sheet.png` |
| 2: teapot, rocket, turtle, SPOKE sign (2002) | B; D = B + "large and centred … one flat colour: no speckles, no fine detail, no hatching … #FFFFFF"; E = a rewrite ("the way an SVG file would draw it … at most six colours") | B best again (3–38). D backfired: naming speckles brought them (turtle 106 colours) and the subject did not grow. E drew a textured turtle. Grain on every dark teapot. | `pipeline/round2-sheet.png` |
| 3: cactus, cabin, helmet, WILD HONEY jar (2003) | B; F = B with the "no …" clauses dropped; G = B + "Smooth uniform fills, as exported from a vector editor." | Close. F let gradients back (helmet 44 against B's 32). G flatter on two of four, worse on one. All spelled WILD HONEY. | `pipeline/round3-sheet.png` |

**Chosen: B** (`pipeline/chosen-suffix.json`):
> Minimal flat vector icon, like a clean logo mark: bold simple geometric shapes, a limited palette of four or five solid colours, crisp edges, no gradients, no shadows, no texture, plain white background.

B led or tied in all three rounds, 12 subjects. Picking G on one round would be tuning to those pictures. What the rounds showed:
- the "no gradients/shadows/texture" clause helps (F, without it, was worse);
- naming more faults hurts (D).

The round pictures are kept as JPEG q90 (`pipeline/round*/`); the sheets were built from the PNGs.

**Held-out run** (`sheet-pipeline-1.png`, seed 2004; six subjects fixed before round 1):

| subject | Turbo with B | → Unlimited-SVG Q8_0 GGUF | → OmniSVG trace | shipped today: OmniSVG text mode | shipped today: Spark 4B Q6_K by hand |
|---|---|---|---|---|---|
| camera icon | flat, clean | good (a notch at one corner) | lens wrong, odd base | a video camera | a camera with a stick through it |
| LEAF & CUP logo | spelled right | cup and words; "&" garbled, leaf half hidden | cup only | a dark disc | words right, crude cup |
| koi among lily pads | clean | looped to 30,000 (greedy); salvaged: pads, no fish | pads, no fish | a coil | not valid SVG |
| vintage radio | clean | good | good shape, grey | a circle and a box | a dark box |
| plant cell with 3 labels | labels right, two point at the wrong parts | faithful, labels and all (one stray line) | empty | hatch marks | a labelled box diagram |
| skyline at sunset | buildings, no sunset (the palette overrode it) | good | simplified | empty | the only sunset |

- **Pipeline:** 4 of 6 clean, 1 with a glyph error, 1 loop, each in 6–25 s of tracing after a 32–35 s draw.
- **The koi** is the one case to treat as the card says: sampled at 0.5–0.8 for organic scenes, not greedy. Not re-run: every test was meant to run once.

## How it would be wired (sketch; nothing built)

The same shape as OmniSVG, behind the `svg` command:

1. **Catalog** (`packages/inference/src/catalog.ts`): an entry like `OMNISVG_1_1_4B`:
   - `id: 'unlimited-svg'`, `purpose: 'svg'`, `baseRepo: 'baidu/Unlimited-SVG'`, licence MIT;
   - files `Unlimited-SVG-Q8_0.gguf` (3.13 GB) + `mmproj-Unlimited-SVG-F16.gguf` (0.83 GB);
   - a repo of ours to host them, as with OmniSVG; the conversion is `scripts/convert_gguf.sh` + `convert_wrap.py`.
2. **Connector** (`packages/mcp-lite/src/builtin-connectors.ts`): `kind: 'model'`, `modelId: 'unlimited-svg'`, "Trace any picture into a clean, editable SVG", ~4 GB.
3. **Runner:** `apps/desktop/electron/gen/unlimited-svg.ts`, modelled on `omnisvg.ts`:
   - one llama-server per job on the pinned build, `--mmproj`, `-c 32768`, `LLAMA_MEDIA_MARKER` pinned;
   - the picture prepared as the authors do (onto white, padded to a grey 2048 square);
   - `/completion` with the prompt object `{prompt_string: "<marker> SVG:", multimodal_data}`;
   - greedy for flat pictures, 0.6 for photos and organic scenes;
   - the output is SVG text, so no decoder: take the first `<svg>…</svg>` and check it parses;
   - `loopStart`-style cut, streamed partials for the card, as OmniSVG has.
4. **Routing** (`packages/gen-tools/src/tools.ts` `svgEngineFor`; `SvgEngines` gains `unlimited`):
   - `--image` without `--edit` or `--figure` → Unlimited-SVG when installed;
   - a figure picture → Unlimited-SVG too (it kept every label of the figure and the chart), with VFIG still answering edits and figure-as-code;
   - a prompt alone → keep OmniSVG / the chat model, or, opt-in, the pipeline: `generate_image` with line B, then trace (a ~40 s draw + 5–25 s).
5. **Engine:** a llama.cpp build with `scripts/llama-deepseekocr-global-view.patch`, shipped with its precompiled Metal library. The app already keeps more than one llama.cpp build beside the pinned one. The hosted mmproj carries the three keys (`scripts/mmproj_global_view.py`). The patch is small enough to offer upstream.

## Follow-ups (not done here)

- **OmniSVG:** snap near-white to white in `omniSvgPicture`. It fixed the apple and BEAN THERE here.
- **mtmd's DeepSeek-OCR:** done here as a patch (above). Still to do: offer it upstream, and build it with the Metal library embedded precompiled.
- **The box:** speed numbers on the 3090 Ti, when Strata frees, with the authors' vLLM path. This also gives the CUDA BF16 reference for the photos and organic pictures that the MPS port couldn't finish.
- **A low-memory MPS load,** if the 2048 reference is ever needed on the Mac again: build the model on meta and copy the safetensors in one tensor at a time. Test it on a quiet Mac with the guard running. The two-copy load and the direct-to-MPS `load_file` are both measured bad above. The box (CUDA, vLLM) is the better place for that reference.

## Pictures behind each claim

| claim | pictures |
|---|---|
| near-exact traces, words included (BF16) | `sheet-trace-1.png`, BF16 column |
| photos and organic pictures traced (GGUF); OmniSVG and hand-written fail there | `sheet-trace-2.png` |
| OmniSVG's empty canvases are the near-white ground | `sheet-trace-1/2.png`, "ground snapped to white" column; `renders/omni-whitened/` |
| the GGUF slips are the image path, not the quant | `sheet-quant-1.png` |
| the patched 2048 view fixes them | `sheet-view2048-1.png`, `sheet-view2048-2.png`, `sheet-view2048-heldout-1.png` |
| style line B, round by round | `pipeline/round1-sheet.png`, `round2-sheet.png`, `round3-sheet.png` |
| the held-out pipeline against what ships for text prompts | `sheet-pipeline-1.png` |

## Files

- `inputs/` — the ten traced pictures (PNG) and the SVGs behind the gear, Alpine and figure.
- `runs/<engine>/` — every SVG, raw output and results row:
  - `usvg` and `usvg-seg`: PyTorch BF16;
  - `usvg-gguf`, `usvg-gguf-bf16`;
  - `usvg-gguf-view2048`: the patched 2048 view (plus `pipeline/heldout/usvg-view2048/`; `*.repaired.svg` are the two one-token xmlns repairs);
  - `omni`, `omni-whitened`;
  - `hand` (plus `hand-salvaged`: unfinished SVGs closed for the eye, never counted);
  - `hand-greedy-stopped`.
- `renders/<engine>/` — each SVG as Chrome draws it (scripts/render.mjs, system Chrome, headless).
- `pipeline/` — the rounds, the pre-registered subjects, the chosen line, and `heldout/`: Turbo pictures, traces, OmniSVG text, Spark text, renders.
- `scripts/`:
  - `usvg_mps.py` + `usvg_seg.py` — the MPS port;
  - `usvg_llama.py` — the GGUF path;
  - `convert_gguf.sh` + `convert_wrap.py`;
  - `llama-deepseekocr-global-view.patch` + `mmproj_global_view.py` — the 2048 view;
  - `omni_run.ts` — the app's OmniSVG job;
  - `handwritten.py`, `spark_text.py`;
  - `draw_pictures.py` — Turbo;
  - `round_sheet.py`, `sheet.py` (+ `sheet-*.json`, run from this folder), `render.mjs`, `measure.py`, `whiten.py`, `salvage.py`, `chart_input.py`, `hugeicon_svg.mjs`;
  - `run_compare.sh`, `run_pipeline.sh`, `run_gguf.sh`.
- Not kept: the model weights and venvs (work folder); the runs' logs, which carried machine paths.
