# The `memory` command: plan

Status: planned (the user's idea, 2026-11-25). Not built. Roadmap entry: ROADMAP-LATEST.md,
"A `memory` command".

## The idea, in the user's words

"simple cli 'memory' to write memory w/ simple name, category (i'm thinking standing
instruction, guideline, lesson, user preference, other) and the content, and then search
memory and read memory, search has a parameter for filters (categories) and then a query,
and read gives it the memory(s) that it names, this could be a simple and powerful system,
i'm unsure at what point it is too bogging down to have things in context by default, the
current set of defaults is likely excessive and this is likely more important than some of
these are."

## The command

One CLI command, like every other ability (tool-bus, `--help` on first use):

```
memory write <name> --category <category> [--content <text> | stdin]
memory search [<query>] [--category <category>[,<category>…]] [--limit N]
memory read <name> [<name> …]
memory forget <name>
```

- **Categories:** `standing-instruction`, `guideline`, `lesson`, `preference`, `other`.
  Nothing else is accepted; a near miss ("preferences", "instruction") is mapped and said so.
- **Name:** short kebab-case, unique. Writing a name that exists replaces it and says
  "replaced <name> (was: <first line>)", so a correction updates instead of piling up.
- **write** answers `saved <name> (<category>)`, one line.
- **search** answers one line per hit: `<name> (<category>): <first line of content>`,
  best first, default limit 8. No query lists the category (or everything), newest first.
- **read** answers each memory whole, under a `## <name> (<category>)` heading. A name that
  does not exist is named with its nearest match.
- **forget** deletes one memory to the app's trash folder (recoverable), never outright.

## Where memories live

`~/Bobble/Memory/<name>.md`, one file per memory, frontmatter `name`, `category`,
`created`, `updated`, then the content. Plain files: the person can open, edit or delete them
in Finder, and the app's Settings can list them later. Local only: a memory never leaves
the Mac (the nothing-sent rule).

Search to start: keyword scoring over name and content (BM25-style, words stemmed lightly),
category filter first. No embeddings until keyword search is measured missing things.

## What is in context by default

The question the user raised: when does a default start to bog things down. The rule:

- **Always in the prompt:** standing instructions and preferences, whole, capped at about
  400 tokens together (newest first past the cap, with "N more: `memory search
  --category preference`"). Then the NAMES of everything else, one line per category
  (`lessons: cd-workspace-rewrite, ffmpeg-absolute-paths, …`), capped at about 200 tokens.
- **Fetched when needed:** guidelines, lessons and other, with `search` and `read`.

Why names in view: a small model fetches at the moment of action, not on a general
instruction (MEASURED, memory "moment of action": a guideline line did not move the 4B).
A name that matches what it is about to do is what makes `read` happen.

Where it goes, for the prompt cache: in the chat's FIRST turn note (the `<harness>` folder
note, before_agent_start), frozen for the chat's life like the system prompt. A memory
written mid-chat is already in that chat's history, so nothing needs re-sending; the next
chat starts with the new index. Changing the index mid-chat would re-read the whole prompt
on a local engine.

What it can replace: today's minimal prompt is about 2.3K characters plus 4 tool
definitions (1.8K), MEASURED in the 2026-11-25 motion runs. The candidates to move out of
it and into guidelines are the per-capability "which command makes what" lines that are
not tool choice (tool choice stays: it is the one block MEASURED to move a 4B). Each move is
measured before it is kept.

## When the model writes one

No nudges (the user, 2026-11-25: cut the micromanaging). The help text carries it:

- the person corrects it, or says "always / never / from now on": write a
  `standing-instruction` or `preference`;
- a fix it found after a failure that will recur (a path rule, a flag): write a `lesson`;
- never: the task's own details, anything the person asked to keep private, secrets.

The app shows a small "Saved to memory: <name>" row in the chat, with Undo, so a wrong
write is one click to remove.

## Build steps

1. `packages/harness/src/memory/`: store (read/write/list, frontmatter), search, the CLI
   verbs, the index builder with its caps. Unit tests for each, and for the category mapping.
2. Register `memory` on the tool-bus like the other commands; the index in the first turn's
   `<harness>` note.
3. The app: the "Saved to memory" row with Undo; Settings → Memory lists and edits them (a
   UI item, queued behind harness work).
4. Measure, headed in the app with vision on:
   - tokens per request and prefill before and after (the request tap,
     `PI_DIAG_PROMPTS_FULL`);
   - a planted preference ("never use emoji in my documents") followed in a fresh chat;
   - a planted lesson fetched when its moment comes (does the model `read` it before the
     step it is about, or not at all);
   - the person correcting it once, then a fresh chat: was it written, and followed.

## Open questions

- Per-project memories (a chat's project) beside the global ones, or one store with a
  `project` field. Start global.
- Whether a lesson the model writes should need the person's OK before it rides in every
  chat (only standing instructions and preferences ride by default, so lessons are safe to
  write freely).
