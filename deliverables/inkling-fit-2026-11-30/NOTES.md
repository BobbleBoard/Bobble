# Inkling 2 Mini on a 24 GB Mac: it does not fit (2026-11-30)

The question: can Inkling 2 Mini be the Intelligent default on a 24 GB Mac? The user
asked for it as the Intelligent pick on 2026-11-29. The rule was to use it wherever
it fits and keep the current pick elsewhere.

**Answer: no.** Its smallest listed file (`Inkling-2-Mini-UD-IQ4_XS.gguf`, 15.7 GB) loaded
alone took the Mac from 71% free memory to 6%, swapping 53,000 pages/s. The freeze guard
killed it, as it had killed the first load. The guardian's line is 25% free at the peak.

## How it was run

- **Mac and power:** the 24 GB M5 Pro, on AC, lid open, freeze guard running.
- **App:** headed and unfocused, with the real model library
  (`tests/e2e/inkling-fit-probe.mjs`, under `with-lock heavy`).
- **Start:** `llm:start-server {modelId: 'inkling-2-mini'}`, the way the Intelligent pick
  starts it. The catalog's default quant is the IQ4_XS, on Unsloth's llama.cpp
  (b12827-mix-034de92).
- **App's launch plan:** an 8,192-token window ("16 KiB/token over 4 full layers"), one
  slot, gentle mode ("memory is tight"), and llama.cpp's automatic GPU offload. The
  projector (0.64 GB) was loaded too, since vision is on. The DSpark drafter was not
  loaded, because it is not the default.

## What happened (times UTC, from the freeze guard's and the app's logs)

| time | event | free | swap out |
|---|---|---|---|
| 00:03 | idle, before the run | 64% | 0 |
| 00:06:34 | app up; it also started its own selected model (SenseNova-Loop 9B, MLX) | 55% | 0 |
| ~00:06:45 | Inkling's launch begins (the app saw 9.6 GB free) | | |
| 00:06:59 | the app's guardian: "PARK the chat model … swapping hard (9852 pages/s)" | 16% | 9,852/s |
| 00:07:00–02 | **freeze guard KILL**: the Inkling server, the probe script, a worker | 14% → 9% | 43–68k/s |
| 00:07:03–04 | after the kill, the probe's app (orphaned by it) relaunches Inkling **alone** | 71% | 0 |
| 00:07:06–33 | guard PAUSE ×3 / RESUME ×2 | 14%, 8%, 8% | up to 12k/s |
| 00:07:35 | **freeze guard KILL** | **6%** | 53,143/s |
| 00:07:44 | after | 76% | 0 |

During the second load (Inkling alone), wired memory was about 17.5 GB
(1,149,867 pages of 16 KiB). The server's resident size was still climbing, at 8.6 GB,
27 s in. No turn was sent, so there are no decode or prefill numbers from this Mac.

The first load overlapped the app's own boot load of SenseNova. The second load did not:
nothing else was loaded when it started from 71% free, so it is the clean number.

## Why, in arithmetic

- **24 GB Mac:** the 25% line leaves 18 GB for everything, and macOS plus the open apps
  used 7–9 GB here (64–71% free when idle). That leaves 9–11 GB for a model, and
  Inkling's smallest file plus its projector is 16.4 GB before compute buffers.
- **32 GB Mac:** the same arithmetic leaves about 15 GB. The 32 GB pick, the UD-Q4_K_XL
  (17.6 GB plus 0.64 GB), would sit near 16% free with this Mac's baseline. That is
  under the line, though smaller than the 22.7 GB Qwen3.6-35B-A3B it replaces.
  Not measured: there is no 32 GB Mac here.
- **The 24 GB pick that stays:** Qwen3.6 27B MTP Q4_K_M (17.1 GB) is larger than the
  IQ4_XS and is not measured here either.

## What changed (claude/model-defaults)

- **24 GB Intelligent pick:** back to Qwen3.6 27B MTP Q4_K_M. Inkling stays the pick from
  32 GB (UD-Q4_K_XL) and from 48 GB (UD-Q8_K_XL).
- **Inkling's floor:** `minRamGB` is 32 in the catalog and on the Recommended card, so the
  model manager says "Won't fit" on a 24 GB Mac.

## Not done here

- **Probe never finished on Inkling:** no picture turn and no timings. It now stops the
  app's boot model first and writes its numbers as it goes. Its first run lost them to
  the kill, because a killed script runs no `finally`.
- **Orphaned app restarts the model:** when the freeze guard kills a probe script, the
  Electron app that script launched lives on. Its supervisor then relaunches the crashed
  model, which here was the second near-freeze. The guard (or the harness) should end a
  probe's app along with the probe.
