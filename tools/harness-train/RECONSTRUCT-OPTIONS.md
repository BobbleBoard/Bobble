# Reconstruction: how a run should start (brainstorm, 2026-11-25)

Status: options only. Nothing here is built; the runtime paste guard is gone (66ad4608).

## The constraint (the user)

We have only the finished motion graphic and its source, never the trace that made it.
We construct a plausible trace: greybox, then improve. A trace that greyboxes from
pictures alone will almost never meet the finished source cleanly: somewhere in the
middle it has to rewrite everything to fit the real structure. A staged reveal of the
source must stay inside that constraint (only the finished source is used).

What run 7 showed: with the whole source in front of it, the teacher wrote 449 of 451
lines as its "first version", and its last edits came from reading the reference folder
(cut from the dataset), so they appear from nowhere. Converged byte-exact, but not the
trace we want.

## What the source looks like (measured on HyperFrames' NYT Graph)

- One composition, 452 lines: 119 of CSS, 269 of script.
- CSS declarations: 30 layout (position, size, flex, margin), 23 core visual (colour,
  font, fill, stroke), 10 polish (letter-spacing, line-height, opacity, transform,
  dasharray), 5 other.
- Script, in the author's own commented sections: data, chart dimensions, scales, element
  setup, gridlines, axis/bars/labels, line, then a timeline of 11 tweens (11 durations,
  eases power2.out ×7, power1.inOut ×2, none ×2).

So a project already separates, deterministically, along two axes: **pieces** (header,
key, gridlines, bars, line, labels, source) and **layers** (structure, layout and timing,
core visual, polish). HyperFrames: HTML + CSS + GSAP, parsed with parse5/postcss/acorn.
Remotion: TSX, the same split through babel (style objects; `Sequence` from/duration,
`interpolate`, `spring` are the timing layer).

## Options

1. **A skeleton that is the finished architecture (recommended direction).** The greybox
   is not invented from pictures; its *structure* is a projection of the finished source:
   the same files, element tree, class names, code sections and timeline beats, with
   values left to the teacher (it sizes and places boxes from the pictures, plain grey,
   round timings). Later reveals only change values or add lines inside an architecture
   that already matches, so nothing needs rewriting midway. The reveal order is the
   user's: skeleton → refine the greybox and tune timings; core elements → refine
   visuals; everything → missing polish.
   - The skeleton is given as an **outline**, not code: "one template; a .chart-container
     with a header (headline, subtitle, key) and an SVG with groups gridlines, x-axis,
     bars, bar labels, line, line labels; a script with data, dimensions, scales, setup,
     then a timeline: header in over 0–1 s, gridlines 1–2 s, bars grow 2–5 s …". The
     teacher writes its own code from it, so the first write is not a paste, and its
     names match the source.
   - Per piece, then per layer: a piece's layout and timing values, then its visuals,
     then its polish. Each reveal is a span of the source (values and lines), so each
     step is an edit, never a rewrite.
   - Risk: a model trained on this learns a greybox that already has the final
     architecture (it never makes a structural mistake and fixes it). Corrections live at
     the value level. Acceptable, and arguably what we want to teach: plan the structure,
     then tune.
2. **Pieces only, in the file's own order.** Reveal whole sections one at a time (data,
   dimensions, scales, gridlines, bars …). Simpler, but each reveal is a finished piece:
   a paste of that piece, with no tuning inside it.
3. **Perturbed finished values.** Give the finished structure with plausible wrong
   values and let the teacher correct them from renders. Close to the reverse-built
   traces ruled out before (trajectory data care); listed to rule it out.
4. **Pictures only, with a planned restructure.** Accept the midway rewrite and make it
   a deliberate refactor step. A large, implausible step; ruled out.

## A corpus that takes apart (checked 2026-11-25)

- **HyperFrames registry** (Apache-2.0, on disk with the motion module): 456 compositions
  in one format. 339 are plain GSAP (no canvas, three.js or shaders); 97% of their
  selector-targeted tweens name an element in the markup, the rest target
  `querySelector` variables (resolvable statically). About half the registry's recent
  commits are co-authored by Claude; per item, **258 have no Claude-co-authored commit and
  are plain GSAP** (`docs/targets/hyperframes-reconstructable.json`). All 8 examples,
  NYT Graph included, were created in a Claude commit. A missing trailer does not prove
  no AI was used. Families of near-identical variants need de-duplicating.
- **animation2code** (CC-BY-4.0, human CodePen): 1,069 pens, almost all pure HTML + CSS
  keyframes, so trivial to take apart; mostly loaders. The richer CSS art is an estimated
  120–180 pieces (the files over 10–20 KB).
- Not usable here: Remotion's templates (about 20, mostly unlicensed scaffolds), the Lottie
  sets (non-commercial), Figma2Code (static designs, no human code).

The datasets file (`~/Desktop/datasets.md`) has both rows.

## The end condition

Byte-for-byte identity costs formatting churn (indentation, quote style, attribute
order) that teaches nothing. The finished *video* is the target. Proposal: converged =
the same render (frames match) and the same program (AST-equal modulo formatting);
byte-identical is a bonus, not the gate. Under option 1 the teacher writes its own code,
so this matters.

## What would prove option 1 before committing

1. A projector for HyperFrames: from a composition, produce (a) the outline, (b) per piece
   × layer, the source spans that layer adds. Check on NYT Graph and two more registry
   compositions that the layers partition the source exactly (every span in one layer)
   and that the final layer is the original bytes.
2. Render each cumulative state (skeleton + layout, + visuals, + polish) to confirm each
   is a valid composition, not a broken intermediate.
3. One headed teacher run on NYT Graph; read the trace for: no write over ~15% at once, no
   rewrite midway, final render equal.
