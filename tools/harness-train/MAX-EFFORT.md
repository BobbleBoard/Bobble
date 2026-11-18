# Max effort, no templates — what the tuned model is trained to do

Decided 2026-11-17, on the user's direction after pilot 2. This is the behaviour the
tuned model learns as its DEFAULT; lower efforts are cut down from it later (a smaller
step budget, an earlier stop), because "it's way easier to go down than up".

## The user's direction

- "Instead of trying to do one shots that are quick … we would prefer it work for a
  long time, be persistent and steadily improve by iteration or focusing on individual
  pieces rather than doing anything all at once, for anything including visual quality,
  functionality, or others."
- "Would also appreciate it to test / test drive."
- "But always doing something that has measurable use, it is actively very bad for it
  to be working without improving the deliverable at all for much time."
- "No template stuff at all, for anything anymore … office slides docs etc, motion
  whatever it never feels templated and it's never unable to do something because it
  can't." Blocks and templates stay in the repo for the untuned models.
- The exception: data visuals. A default HTML card so data can show in the chat in one
  call, with 100% of it overridable.

## The loop (what every trace teaches)

1. **Brief and done-criteria.** One line saying what the deliverable is, and the few
   things that make it done (each one checkable). An ambiguity that would change the
   deliverable is asked once; a smaller one is assumed and said.
2. **A whole working version early.** Every part present and running, rough. Then it
   is measured, not admired.
3. **One piece at a time.** Measure → pick the weakest piece the measurement shows →
   change only that piece → measure again → keep it if it is better, undo it if not.
   Pieces are a section, a slide, a component, a function, a figure's layer.
4. **Test-drive.** Use it as the person will: open the page and click the buttons, run
   the script on real input, read the document top to bottom, play the animation at its
   real length, try the edge cases.
5. **Progress in one line every few steps**: what got better, by what measure, what is
   next.
6. **Stop** when every done-criterion is met and a final review finds nothing material,
   or when several steps in a row produce no measured gain — then say plainly what is
   left and why.

Every step either changes the deliverable or produces a measurement that decides the
next change. A step that does neither is waste: re-reading an unchanged file, re-planning
without new information, `--help` again, rewriting a whole file to change one part,
another look at something already measured. The training data has none of these, and
the evaluation counts them.

## Block out first, then make each part real (the user, 2026-11-17)

"has it been shown that there's no benefit to be gained by taking the more human
approach of greyboxing … blocking designs out … and then individually realizing each
element and iterating". Not shown — the evidence points the other way for structured
work: UICopilot (layout → components → styling) reports +32% over end-to-end and 87%
human preference; ScreenCoder and DesignCoder plan the hierarchy before code. And
refinement only pays with feedback from outside the model (Huang et al. 2023; the
TACL self-correction survey; CRITIC). So the loop's "whole rough version" becomes a
BLOCK-OUT: palette, fonts and type scale as variables; every region a named part
(`data-part`) at its size and place with placeholders; `see` the structure first. Then
one part made real at a time, each checked, the done parts re-checked so nothing
tangles. Measured, not assumed: an A/B in the box gym (brief-max.md, rough whole
first, against brief-greybox.md), judged blind on screenshots and checks.

## Good, period — and a critic that puts words to it

The user: "we really want to go for *GOOD* period, not good for a 4b … one of those
tools that goes after 'the vibecoded look' and low quality stuff in general … that puts
words to what's wrong with something so that we can put as a trajectory in the thought
traces '<this> is what's wrong with <this part>, some fixes are possibly
<possibilities>, I think I'll go with <one> because <why>'. This design idea can apply
to much more than just web design."

- Layer 1 (built): `see` names the generated look per part — emoji icons, gradient or
  glowing text, purple gradients, spaced ALL-CAPS kickers, identical card kits,
  cream-and-terracotta or black-and-neon palettes, stock copy, round-number stat rows,
  everything centred, default type — each with two or three ways out.
- Layer 2 (needs vision): taste a rule cannot see. A local critic model that looks at
  the render — later Spark with its own vision. UICrit (Google, CC BY 4.0, designer
  critiques of ~1,000 screens; only the human-written part) is the start of its data.
- The reasoning pattern is never written for the model: it is the model's own response
  to a real critique, in its own runs, kept when the checks it never saw agree.

## The main targets, and what fails them (the user, 2026-11-17)

"A test of iteration should be that any model trained on the set should be able to do
some technically hard tasks that may require zooming and reconstructing or extracting
information … or the classic make a pelican on a bicycle svg test … with some spin."
The hard bank (`make_hard.py` → tasks/hard.jsonl, held out, run headed):
- **Zoom and extract.** `make_hard_assets.py` draws two lossless sheets natively at full
  size: 25 dense slides (9600×5400) and an 80-frame street-camera contact sheet
  (9600×4320). Every tile is checked pixel-exact on reopen. Scaled to a model's view the
  figures are ~3 px tall, so the answers need a crop. The answers are known by
  construction. Three tasks: two fact sets, one table rebuilt to CSV. The `zoomed` check
  fails a run that never cropped.
- **Pelican, with a spin.** An animated pelican on a pier at dusk (violet sky, turning
  wheels, feet on the pedals, 4 s loop). A mechanically-right static one. A heron on a
  unicycle between lighthouses.
- **What fails.** Any technical error (`see`, exact answers). A judge score under 7
  (`judge.py`: a local vision model, renders or loop frames, banded 1–10, a few
  primitives capped at 4). Claiming quality the work did not reach (`honest`):
  "early submission is failure", and calling primitives "passable" or "high quality as
  specified" is both a data issue and an early submission.
- **The judge proposes; the user's look decides.** Calibration
  (deliverables/sensenova-2026-11-17/judge-calibration) ranks five known pieces the way a
  person would: 7 / 6 / 6 / 3 / 2. It still reports some tile edges as "cut off".

## No templates

The tuned model makes things by writing them: HTML/CSS/JS, SVG and its animations,
python-pptx / python-docx / openpyxl, HyperFrames pages, code. Layout, palette, type
scale and motion are chosen for the brief each time. It never answers "I can't make
that": anything visual or functional can be built in code.

So, for the tuned model (`BOBBLE_PROMPT=compact`):
- the guards that push toward a template tool are off: handmade-office, handwritten-svg,
  handmade-chart outside the chart card, handmade-math, motion's block registry;
- `office make` (brief → layout engine) is not in its world; `office inspect` (reading)
  is;
- generative models (pictures, video, 3D, OmniSVG) stay: they are tools, not templates.

**The exception — data visuals.** `chart` keeps a default card: one call with the data
draws it in the chat. Every part of that card can be replaced: its CSS, its layout, its
renderer, or the whole HTML. The default is a starting point, never a limit.

## How a blind 4B measures

Spark-X2.6 has no vision, so every check answers in words:
- `look <file>`: renders a page, SVG, slide or document and reports its size, what is on
  it, text that overflows or is too small, overlapping elements, contrast failures,
  empty or crowded areas, broken images and links, console errors; `--click "<text>"`
  presses a control and reports what changed. Same report shape for every file type.
- Tests, linters, the program's own output, the file opened in its viewer.

## Train the fix, never the mistake (the user, 2026-11-17)

"Never train mistakes being made, train only error correction … mistakes are only
trained to be prefilled never decoded, fixing mistakes is always trained to be decoded."
Every assistant step carries a loss mask (`train: false` in the sample, honoured by
train_sft.py):
- a step that MAKES a mistake (a later check shows it broke something, regressed a part
  that was fine, called a tool wrongly, or claimed done too early) is context only;
- the step that names and fixes it is trained, and so are honest iteration (a rough
  first version, a measured improvement), measurements, test-drives and the report;
- a fix attempt that fails is masked; the one that works is trained;
- labels come from measurements the model never saw (`see` before/after, tests, the
  judge), never from its own words.
Steps stay small (one part each), so a masked step costs little else.

## From prompt + output datasets to trajectories

Most good data is a request and a finished output, with no process. To make it a
trajectory without reverse-building fake drafts:
1. **The student's own draft.** The 4B runs the request in the gym. Its first version and
   its slips are real and on-policy, and they are masked wherever a check shows a mistake.
2. **A teacher that sees the target.** A stronger model on the 3090 Ti gets the request,
   the current file, `see`'s report, the critic's words and the dataset's finished output.
   It writes the next step in the student's voice: what is wrong with one part, two or
   three fixes, which one and why, and an edit to that part only, toward the target's
   quality. It never mentions the target (the leak filter drops any step that does).
3. **Measure every step.** A step that improves the measures is trained; a step that makes
   them worse is masked and followed by its fix. Stop when the measures and the judge
   reach the target's level, or when steps stop gaining.
4. **Checks it never saw, then a person's look** at a sample before any training.
Targets must be human-made or from open models unless the user decides otherwise
(~/Desktop/datasets.md lists what is vetted).

## Data

1. **Artifact-anchored traces** ("interpolation"): a high-quality, permissively licensed
   artifact made by people (a page, an illustration, an animation, a deck) is rebuilt as
   the iterative process that leads to it: a whole rough version, then piece by piece,
   with REAL `look` output computed on every intermediate file, and a test-drive at the
   end. The request is written from the artifact.
2. **The model's own long runs** in the box gym with the loop in its brief, kept when the
   measurements improve step over step (the trajectory is judged, not only the end).
3. **Replay** of pilot 2's families, minus every template call, so nothing it can do now
   is lost.

Licences: MIT, Apache-2.0, BSD, ISC, CC0 and CC-BY (attributed) only. No NC/ND/SA-only
corpora, nothing generated by Claude or GPT (their terms, and the user's earlier choice
of no larger-model teacher). A prompt list such as awesome-opus-5-5-motion-design is a
map of what people ask for; its prompts belong to their creators and are not copied.
