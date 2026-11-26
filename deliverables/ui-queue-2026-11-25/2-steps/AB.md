# Named steps: cost, measured headed (2026-11-25)

Spark-X2.6 4B Q8 on llama.cpp, local, headed in the app, full power, reviewer gate off;
deep-tasks `chart`, `code`, `office-edit`; naming on (`BOBBLE_STEP_NAMES=1`), then off.

| | naming on | naming off |
|---|---|---|
| chart | 19 s, 3 calls | 19 s, 3 calls |
| code | 24 s, 3 calls | 20 s, 3 calls |
| office-edit | 277 s (capped), 10 calls: the model went round in circles | 57 s, 7 calls |
| uncached prompt tokens per agent request | median 154, mean 268 (n 18) | median 103, mean 258 (n 16) |
| forced full re-reads (server log) | 0 | 0 |

- Asks happen only at a step's likely edge: the turn's first calls, calls the model wrote
  words beside, and every seventh quiet call. Every other call joins the current step at
  once (same timestamp in the session).
- When a tool answers instantly and an ask is out, the agent's next request waits for it:
  about 1.5 s on the 4B (chart: tool result to next call 2.1 s with naming, 0.5 s without).
  Slow steps do not wait at all.
- The 4B often hands the same words back for both tenses and tends to answer "same";
  the past tense is now derived from the verb, and the ask says what counts as a new step.
- An earlier design cancelled the ask whenever the agent wanted the slot: with instant
  tools every ask was cancelled and a whole run became one step named at the end. Dropped.
