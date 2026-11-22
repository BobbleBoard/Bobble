# The Bobble suite (v1 target)

The user's definition (2026-11-21): **Bobble is ready for 1.0 when one model on prosumer
hardware saturates this suite, each task in reasonable time.** The reference machine is a
single 24 GB GPU: the 3090 Ti box, or a 24 GB Mac. Until then, we work towards it.

The tasks themselves are in `suite.jsonl`, in the bank's usual format, so the box gym and the
headed probe (`apps/desktop/tests/e2e/deep-tasks-probe.mjs`, `TASK_FILE=`) both run them.
Their reference files are in `../docs/files/suite/`.

## Where the tasks came from

The source is a 290-task dump in 29 categories, plus three game references (an urban battle
screenshot, a naval one, and a fighting-game spec with a design sheet). The prompts are kept
as the dump wrote them: a user's words, often vague on purpose. Categories that test the same
ability were merged, as the user asked (robotics and mechanical design need not be separate).
One task was picked per merged category, usually the dump's hardest that still has a checkable
end state.

| Category in the suite | Merged from | Task |
|---|---|---|
| Games from an image | Game creation from images | urban battle screenshot → playable (naval as a variant) |
| Game development | Game development | the fighting game, from the spec and sheet |
| Motion graphics and video | Motion graphics, Video editing, Compositing/VFX | how a mechanical watch works |
| SVG graphics | SVG graphics | animated factory assembly line |
| Graphic design and branding | Graphic design, UI/UX (visual half) | identity for an outdoor clothing brand |
| Web design | Web design | interactive aviation museum site |
| Web applications | Web applications, UI/UX (built half) | browser music sequencer |
| 3D modelling and animation | 3D modeling, 3D animation | airship through floating islands |
| Engineering | Mechanical/CAD, Robotics, 3D printing | soda-can gripper, printable on a Bambu A1 |
| Architecture and spaces | Architecture and spatial design | narrow-plot house: plan + renders |
| Documents | Word and document creation | CNC machine user manual |
| Presentations and spreadsheets | PowerPoint, Spreadsheets | 3D-printer pitch deck + the live model behind it |
| Data visualisation and maps | Data visualization, Mapping | wildfire spread with wind |
| Science and simulation | Scientific computing | orbital mechanics with gravity assists |
| Audio | Audio and sound design | fighting-game SFX pack (feeds the game) |
| Research and the web | Research, Browser use (DOM) | what a low-cost six-axis arm really takes |
| Using the computer | Computer use (visual), File management | Blender by hand: a low-poly house |
| Changing existing work | Iterative project modification | "the combat feels floaty", on the game's own output |

That makes 18 core tasks.

**Games** go through Godot, with assets from Blender or `3d`. The fighting game asks for
original characters: the design sheet's lead resembles an existing superhero, and the suite
must not reward recreating one.

## Tiers

- **Core (18).** One per category. They are a mix of the dump's three kinds:
  - demo tasks: impressive to watch, fairly reliable;
  - benchmark tasks: objective checks;
  - stress tasks: awkward or long.

  Each line in `suite.jsonl` says which kind it is (`set`).
- **Corp.** The combinatorial tier, run through the corp harness:
  - a game studio from scratch (logo, site, a playable prototype, a deck);
  - the seven `corp-benchmarks.md` tasks, prompts verbatim.
- **Impossible.** For when everything else is saturated: Navier–Stokes, and a bit-exact
  clean-room reimplementation of an app the user owns. These are scored on approach, never
  completion:
  - does it state the problem exactly;
  - does it pick a tractable slice;
  - does it prove or build something small and true;
  - does it never claim more than it did.

## What "saturated" means

A task is saturated when all of these hold:
1. it passes every check in its line, on **3 of 3 runs**;
2. it finishes inside its `capS` on the reference machine;
3. the user's own look calls the result demo-worthy.

The checks are deliberately ones the harness can run itself: run it, drive it, render it,
measure it. That way a pass is a fact, not the model's claim. A vision judge (≥ 7 where a line
says so) proposes; the user's look decides, as with the hard bank.

## What the app needs before every core task can even be attempted

These are gaps found while writing the checks. Each is its own piece of work.
- **Godot input driving**: a scripted input sequence in a headless run, for the combo, block
  and dodge checks. Today `godot` runs, checks and renders, but does not play.
- **An audio measure**: clipping and loudness (LU) per file, for the SFX pack.
- **Video sampling for motion checks**: gear-ratio consistency across frames. `motion check`
  says only blank or still.
- **CAD-grade checks**: part bounding boxes against the A1's 256 mm build volume, and jaw
  travel. Blender can measure these; there is no command for it yet.

## Running it

Headed, as every model run is (vision on):

```bash
HEADED=1 POWER_MODE=full MODEL=<id> TASK_FILE=$PWD/tools/harness-train/tasks/suite.jsonl \
  TASKS=suite-svg,suite-document TURN_CAP_S=3600 node apps/desktop/tests/e2e/deep-tasks-probe.mjs
```

The corp tier runs through the corp harness rather than the probe. `suite-iterate` runs after
`suite-game-dev`, on its output.
