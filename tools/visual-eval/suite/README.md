# The visual suite — benchmarking models on visual work

Eight categories, three levels each (easy / medium / hard), 24 requests in
`visual-suite.json`. The user (2026-11-07): "put together a much more impressive test
suite … to make real really high quality, visually impressive stuff … they can't all be
simple, you can't have in mind that you don't have confidence in these smaller models,
they CAN be capable of so much more". The hard levels are at the bar of SenseNova
Code2Video's showcase (split-flap board, Fourier light painting, a landslide explainer,
Paper Sea, the robot and the night lamp).

| Category | Easy | Medium | Hard |
|---|---|---|---|
| Kinetic type and titles | Tidewell title card (benchmark prompt) | Quill launch film, three beats | Split-flap departures board |
| Explainers | Moon phases | How a rainbow forms (Code2Video's own example) | Fourier light painting |
| Generative and simulation | Sunflower phyllotaxis | Starling murmuration and a hawk | Can a forest hide a landslide? |
| 3D scenes and camera | Low-poly planet and moon | Earbuds product film | Paper Sea |
| Character and creature motion | Bouncing ball | The waking cat | The robot and the night lamp |
| Data visualisation | Two charts (benchmark prompt) | Language bar-chart race | Linked-chart energy analysis page |
| Illustration | Coffee cup SVG | Lighthouse at dusk, five depth planes | Isometric rainy city block |
| Pages and decks | Kiln landing page (benchmark prompt) | Tidewell pitch deck (benchmark prompt) | "How a City Wakes Up" scrollytelling |

The prompts are what a person would ask: no tool names, no test plan. Where a request
was already a benchmark prompt (`tools/visual-eval/prompts`), it is used verbatim. Each
task carries `look`, the checklist a judge holds the result to; the model never sees it.

## Running it

Every run is a model run, so it is headed, in the real app (the deep-tasks probe), with
each task's own cap (`capS`: 15 min easy, 30 medium, 60 hard) and every file it makes kept:

    cd apps/desktop && HEADED=1 MODEL=<id> ENGINE=<engine/spec> \
      TASK_FILE=../../tools/visual-eval/suite/visual-suite.json \
      TASKS=$(node -e "console.log(require('../../tools/visual-eval/suite/visual-suite.json').map(t=>t.id).join(','))") \
      SHOT_DIR=<run dir> node tests/e2e/deep-tasks-probe.mjs

Then lay it out for looking (no model, headless):

    node tools/visual-eval/suite/sheets.mjs <run dir>

`<run dir>/suite-sheets/index.html` is the category × level grid: a 12-frame sheet per
film with the time on each frame, desktop and phone shots per page or SVG, the first slide
of a deck, the turn's time, the probe's checks and the checklist. Judge by looking, against
the checklist; a file that exists is not a pass.
