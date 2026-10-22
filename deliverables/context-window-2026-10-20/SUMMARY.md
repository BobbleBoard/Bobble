# Context window, live (2026-10-21)

Qwen3.5 4B (Q8, llama.cpp), 24 GB Mac. `context-window-probe.mjs`.

| Free at launch (vm_stat, no swap) | Automatic window | Fits up to |
|---|---|---|
| 18.0 GB | 128k | 192k |
| 7.1 GB | 96k | 192k |
| 3.3 GB (an app holding 11 GB) | 32k | 192k |
| swapping at 50,612 pages/s | 32k (counted as 0 GB) | 192k |

The override (48k), the slider (one rung down to 32k) and "Back to automatic"
each relaunched the server with the matching `-c`.

Before the fix the slider could not move: the fit was capped at the catalog's
32k launch window (the model was trained for 262k).

## Spark-X2.6 4B at depth (llama-server b11756, one slot, 204,800 window)

| Step | Read | Write |
|---|---|---|
| Fill to 119,626 tokens from empty | 580 tok/s average, 206 s | 23.0 tok/s |
| Extend by 58,993 to 178,589 (cache reused) | 265 tok/s, 223 s | 5.9 tok/s (machine under memory pressure) |
| Short follow-up at 178,589 (cache hit) | 225 tokens in 1 s | 13.8 tok/s |

Earlier llama-bench (Q8, fa): 0 → 2,065 / 57.4; 32k → 768 / 37.2; 64k → 570 / 28.9.
Server resident: 11.4 GB at a 204,800 window.

## First token in the app (`first-token-probe.mjs`, Qwen3.5 4B, "hi")

| Window | First token | Prompt reused (`f_keep`) |
|---|---|---|
| 128k (automatic, 13.7 GB free) | 231 ms | 0.998 |
| 32k (override) | 232 ms | 0.998 |

The window does not slow the first token; it only decides how long a chat runs
before pi compacts.
