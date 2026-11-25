# Compaction

What happens when a long agent conversation reaches the context window, designed for
this app's setting: local models from 4B to 27B, 32K to 65K windows, engines that keep
a KV cache of the last prompt, and often one slot. A scaffold: pure functions with
tests, not wired into the live path (see "Wiring").

## What it is designed around

- **The prefix cache is everything.** A request that changes the prompt at token
  position p re-reads everything after p. Measured in this project: 548 of a run's
  722 s of prefill were re-reads of content rewritten turn after turn. A sliding window
  (trim a little every turn at the limit) is the worst case. So compaction changes the
  prompt rarely, in one step, and leaves a prompt that is append-only until the next one.
- **One slot.** Any side request with a different prompt evicts the conversation's cache.
  pi's own summariser serialises the history into a fresh message under a different
  system prompt: a full prefill for the summary, then another for the next real turn.
- **Small models summarise badly.** They lose goals, file paths, decisions and the
  user's exact constraints, and re-do work they cannot see. So the cheap, nearly
  lossless step (masking outputs that can be fetched again) comes first, the summary
  is asked only for what is new, and the facts that can be read off the transcript
  are copied by code rather than left to the summary.
- **Pictures and tool outputs are the bulk.** About 1.5K tokens a picture; outputs
  were 84% of a turn's tokens in the SWE-agent study below.
- **Nothing leaves the machine.** The summariser is the chat's own local model.

## Stages

| Stage | What | Loss | Cache cost |
| --- | --- | --- | --- |
| 0 (exists) | Stale screenshots dropped on every request (`dropStaleScreenshots`, provider) | none that is true | small, per look |
| 1 mask | Old tool OUTPUTS become a placeholder; the calls stay (`mask.ts`) | low: files are on disk, commands re-run | one break at the first masked output |
| 2 fold | The steps between the task and the tail become one checkpoint (`summary.ts`, `merge.ts`) | the model's own words | one break after the task; the summary call itself is a cache hit |
| backstop (exists) | The provider's overflow trim (`context-trim.ts`) | high | sticky, but near the start |

The planner (`plan.ts`) tries stage 1 first, oldest output first, until the estimate
reaches the low-water mark. Only if masking cannot get there does it plan a fold. A plan
that frees under `minFreeFraction` of the window (default a tenth) is not run: it would
break the cache for nothing (the same rule as Anthropic's `clear_at_least`).

## Triggers: two water marks

Compaction fires at the **high-water** mark and compacts down to the **low-water** mark;
between them nothing fires, so the prompt is append-only for as many steps as it takes
to grow back across the gap. `policyFor(window, fixedTokens)` derives both:

- high-water = the provider's headroom line (`window - replyReserve`, a quarter of the
  window, 2K to 8K) less one step's growth, so compaction acts before the provider has to
  trim;
- low-water = half way between what nothing can free (system prompt and tools) and the
  trigger, and never closer to the trigger than `minFreeFraction`.

| Window, 6K fixed | Fires at | Compacts to |
| --- | --- | --- |
| 32,768 | 22,528 (0.69) | ~14.3K (0.44) |
| 65,536 | 55,296 (0.84) | ~30.6K (0.47) |

`checkPolicy` names a policy that cannot work (marks too close, a summariser call that
would not fit the window).

## What stays byte-stable

- the system prompt and the tool definitions (not in the message list; carried over by
  reference, tested with `toBe`);
- the pinned head: the leading run of user messages, i.e. the task and the notes the app
  puts beside it;
- every masked output once masked (masks are sticky by tool-call id and deterministic);
- the checkpoint once written (rendered deterministically; it changes only at the next
  fold);
- the tail: as much of the end as fits, word for word (next section).

## The verbatim tail

The user (2026-11-25): "the last <as much as possible up to some reasonable cap, case
dependent, maybe excluding images after some cap and going to the nearest turn end from
somewhere> is kept verbatim, that helps keep things clean a lot." `plan.ts verbatimTail`:

- **How much:** the room a fold would leave under the low-water mark (window × low-water,
  less the fixed prompt, the pinned head and the checkpoint's budget), capped at
  `tailTokens` = 30% of the window, never over 48K. On 32K the room binds (~6K kept); on
  184K the cap does (48K kept). Never less than the last `keepRecentSteps` steps, whatever
  they cost. Nothing in the tail is masked or summarised.
- **Pictures:** only the newest `tailPictures` (4) stay; an older picture in the tail
  becomes one line, "[picture not kept in context; read frames/f3.png again to see it]",
  and its text stays. Sticky by tool-call id, like masks.
- **Where it is cut:** at the furthest-back step boundary that fits, then moved forward
  to the nearest turn end (the start of the person's next message), so the tail is whole
  turns. Not when that would give up more than half of what fits: a long agent turn, one
  message and a hundred steps, has its start far back, and the step cut stands. A
  `<harness>` note or a checkpoint is never taken for the person's message.

Tests: `tail.test.ts`.

After a fold the prompt is `system, tools, task, checkpoint, last steps`, and every
request after it appends.

## The checkpoint

Two halves.

The **model's half**, eight required sections (`sections.ts`): Goal, Constraints, Done,
Decisions, Files, Errors and fixes, Open tasks, Next step. The list is where pi's own
template, Claude Code's nine-part compact prompt (as publicly reconstructed) and Factory's anchored summary agree,
cut to what a small model fills reliably. Every section is required; "(none)" is an
answer. `parseSummary` rejects a summary missing one, strips thinking and preamble, and
reads the headings small models tend to write instead ("Key Decisions", "Pending Tasks",
"**Goal:**").

The **mechanical half**, read off the transcript by code (`facts.ts`): the user's own
messages from the folded steps, verbatim within a budget (Codex keeps user messages
verbatim through compaction; Claude Code asks for "all user messages"), and every file
the tool calls wrote or edited. Factory found the artifact trail the weakest dimension
of every summariser it tested, so a written path the summary does not name is added to
Files from the tool calls.

## The summariser call reuses the cache

`summariserRequest(messages, …)` is the conversation exactly as the engine last saw it,
by reference, plus one appended instruction: the same shape as Codex CLI's local
compaction. The cached prompt is then a prefix of the summary request, so only the
instruction is new prefill, and the slot's cache is not evicted by a foreign prompt.
Rules for the wiring:

- send the same system prompt and the same tool definitions (dropping tools changes the
  template's opening and misses the cache at token zero); refuse a tool call in the reply
  rather than changing `tool_choice`;
- thinking off or capped inside `maxTokens`; decode is the cost now (at 20 to 40 tokens a
  second, a 2,000-token summary is a minute or more);
- a rejected answer gets one retry, which is also a cache hit (the bad answer and the
  complaint are appended);
- if the request would not fit the window, or the model fails or is rejected twice, fall
  back to masking every older output (`maskEverything`): a weaker compaction, never a
  broken one.

## Incremental, anchored

When a checkpoint exists it is already in the prompt, so the instruction asks only for
what is new since it (Factory's anchored iterative summarisation), and `merge.ts` folds
the new lines in by rule: Goal, Constraints, Done, Decisions, Files and Errors only grow
(a union; later summaries cannot delete earlier lines, so ten compactions cannot
paraphrase a constraint away); Open tasks and Next step are current state and the newer
wins; files union by path; the user's words append within a budget, newest kept whole.

## Measuring quality

1. **Retention probes** (`probes.ts`). From the transcript BEFORE compaction, build
   questions whose answers are known: the goal, the latest user instruction, the files
   written, the last error, plus decisions and open tasks written down for a benchmark
   task. Ask each on a FORK of the compacted conversation (append the question to a copy,
   throw the answer away) and score by string checks. A judge model can replace
   `scoreProbe` later without changing the shape.
2. **Paired continuation.** Run the same state forward with and without the compaction
   and compare the outcome over several runs (PAIR and TRACE, 2026: compression hurts
   reliability across runs before it hurts whether a task is solved, and the damage
   concentrates in a few compaction events, so score each event).
3. **Prefill.** Per request: prompt tokens re-read versus cached, and total prefill
   seconds for the run, before and after. The target is one re-read per compaction.
4. **Trajectory length.** Summaries made SWE-agent runs ~15% longer; watch steps-to-done
   and repeated reads of the same file after a fold.

## Failure modes and their guards

| Failure | Guard |
| --- | --- |
| Compaction every turn at the limit (sliding window) | high/low water marks; append-only between them; sticky masks |
| Summariser call evicts the conversation's cache | the request is the cached prompt plus one message |
| Small model drops the goal or a constraint | task message pinned verbatim; Constraints only grows; user words copied by code |
| Summary loses which files were made | Files filled from the tool calls; files-touched probe |
| Model re-does work it cannot see | checkpoint says the files on disk are current and to read them; masked placeholders say how to get the output back |
| Summary hides a failure signal and the run drags on | masking keeps each output's first line (an error's first line); Errors and fixes required |
| Summary missing sections, preamble, thinking, a tool call | `parseSummary` rejects; one cache-hit retry; then masking only |
| Re-summarising the summary loses detail each time | the model writes only what is new; the merge is by rule |
| A compaction that frees almost nothing | `minFreeFraction`; nothing fires below high-water |
| A user's answer or the live plan masked | `pinnedTools` (`ask_user`, `update_plan`) |
| Harness nudges counted as the user's words | `isUserWords` predicate, to be supplied by the wiring |
| A template that refuses two user messages in a row | the head already sends a run of user messages in this app; if an engine refuses, append the checkpoint as a second text part of the last head message (only its closing token moves) |
| Nothing compactable and still too long | the provider's overflow trim stays underneath |

## Wiring (not done)

- **Masks per request:** apply the sticky mask set in pi's `context` event (fires before
  each model call, may replace messages), keyed by tool-call id, so the provider sends
  the masked prompt.
- **The fold:** return our own `CompactionResult` from `session_before_compact` (the hook
  the compaction gate already uses), with the summary made by `summariserRequest` through
  the chat's model and the record in `details`. pi rebuilds the context as `summary,
  kept messages`, which drops the task message, so the `context` hook must re-insert the
  pinned head before the checkpoint.
- **Token counts:** feed the server's prompt count (`measuredTokens`) and the fixed prompt
  size; corp roles already compute `fixedTokens` (`compactionSettingsFor`).
- **Then:** the retention probe set and a prefill comparison, headed in the app on a
  real long task.

## Files

`types.ts` shapes · `policy.ts` water marks · `estimate.ts` token estimates · `plan.ts`
the planner · `mask.ts` stage 1 · `sections.ts` the template · `summary.ts` the
summariser request and parser · `merge.ts` the incremental update · `facts.ts` the
mechanical half · `render.ts` the checkpoint message · `fold.ts` applying a plan ·
`run.ts` one compaction end to end with the model call injected · `probes.ts` retention
probes · `fixtures.ts` test conversations.

## Sources

- Lindenbauer et al., JetBrains Research, "The Complexity Trap: Simple Observation
  Masking Is as Efficient as LLM Summarization for Agent Context Management" (2025):
  https://arxiv.org/abs/2508.21433
- Kang et al., "ACON: Optimizing Context Compression for Long-horizon LLM Agents" (2025):
  https://arxiv.org/abs/2510.00615
- Factory, "Evaluating context compression" (probe-based evaluation; anchored iterative
  summarisation): https://factory.com/news/evaluating-compression
- "Adapting Context Compression for Long-Horizon Agents with Counterfactual
  Continuations" (PAIR, 2026): https://arxiv.org/abs/2609.36526
- "Towards Reliable Context Compression for Long-Horizon Agents: An Empirical Study of
  Execution Instability" (TRACE, 2026): https://arxiv.org/abs/2608.06503
- Anthropic, context editing (`clear_tool_uses`: trigger, keep, `clear_at_least`):
  https://platform.claude.com/docs/en/build-with-claude/context-editing
- Anthropic, "Effective context engineering for AI agents":
  https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
- OpenAI Codex CLI, local compaction (summarise prompt appended to the history; user
  messages kept): https://github.com/openai/codex/blob/main/codex-rs/core/src/compact.rs
- OpenHands condenser (keep the first events, summarise the middle, keep a tail):
  https://docs.openhands.dev/sdk/arch/condenser
- pi's own compaction: `@mariozechner/pi-coding-agent` `dist/core/compaction/compaction.js`
