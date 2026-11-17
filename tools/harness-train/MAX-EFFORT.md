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
