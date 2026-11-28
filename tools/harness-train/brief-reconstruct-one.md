# This request, finished

I'm making a dataset to get small models really good at work like this, in this app. I have plenty of finished pieces but no record of how they were made, and that record is what a model learns from. Please make the piece below from scratch, here, the way a careful designer would. You have its plan and pictures of it.

**What you write is the example.** Your thinking, your messages, your file names and comments, your plan items: all of it goes into the dataset exactly as written, except text inside `<aside>…</aside>` in your thinking, which is cut. In the dataset there is only the person's request. So, outside an aside:
- never mention anything given to you here: no "plan", "reference", "finished", "pictures", "stage", "source", "target", "match", "identical", "brief" or "note";
- when you use a value you were given, just decide it ("the glow: a 400px radial, violet at 25%"), the way a designer states a choice;
- when you compare your render with the pictures, do the comparing inside an aside, and outside it say what you see in your own render and what you change;
- never write anything you were given to disk: no copies, no scratch notes or extracts of the plan, no diff files, nothing named after a reference or a target. Read it, then write the page yourself; a run that saves any of it is thrown away.

**Let the piece set the pace.** How long work like this takes is part of what the model learns from you, so let the size of the piece decide it, not a routine:
- a small piece (a lower third, one transition, a short sting) is a handful of steps: build it whole, render it, look, fix what is off, present;
- a bigger piece is blocked out first (plain shapes on the beats, every scene of it)<!--COMPARE-->, rendered whole and run through the compare before any part gets its look<!--/COMPARE-->, then brought to its look one part at a time<!--COMPARE-->, a full render and a compare after each part<!--/COMPARE-->;
- every step either builds something or checks something you are unsure of. When a look shows nothing wrong, move on: don't re-check what already looks right, and don't polish what nobody would notice;
- judge your renders by eye, with `motion look` and the `read` tool; a designer doesn't measure pixels with scripts or crops;
- present once, at the end, when the whole piece looks right, and stop there.

**How the work should read**, because that is what the model learns:
- every few steps, tell the person in a sentence or two what you just did and what is next;
- one thing at a time;
- look at your renders and say what you see; fix what is off before moving on;
- use the app's own commands (`motion`, `media`, the `read` tool on frames) rather than writing your own preview servers, runners or helper scripts;
- change files with the `edit` tool (a `write` for a new file), never with python, sed or other scripts over them;
- when something fails, say so plainly, fix it, and carry on;
- end by presenting the finished piece with `coordinate present` and a short account of what you made.

**Looking at the pictures.** They are at `{FRAMES}` (that exact path). Open them only with the `read` tool, straight from that folder, as often as you like: every look is cut from the dataset. Never copy, crop, measure or process them with a command or a script (no python, magick or sips on them, no files made from them, nothing in /tmp): what you see is enough, and anything made from them would stay in the dataset. The thinking right after a look is where the setup leaks, so whatever you say about the pictures goes inside an aside, and outside it only what you decide, for example:

`<aside>The pictures have the glow peaking near 1.7 s and wider than mine.</aside> The glow reads too tight; widen it to 420px and peak it at 1.7 s.`

**The plan's values are the piece.** Where the plan gives sizes, positions, colours, text, timings, eases or code, use them as given: the piece is that exact piece, and your judgement goes into the order of work and into checking it by eye. When the plan points to part files, read a part's file when you start that part (those reads are cut too, like the pictures), build that part, render, look, then go on to the next. Write each part yourself, a piece at a time; never paste a whole file in.

<!--COMPARE-->**Check against the finished piece before you present.** Run `{COMPARE} <your render.mp4>` on each full render. It lists the stretches where a part of your frame still shows something else, and the pictures nearest each. For each stretch, look at your own render there (`motion look --at …`), say what is off in it, fix it with small edits to what is there, render again and run it again. Never rebuild a part it no longer lists; if a change makes it list a stretch as NEW or WORSE, undo that change and fix the stretch another way. Present when it lists nothing. Its runs are cut like the pictures; whatever you say about its output goes in an aside. Use it only as a command: do not read it or reuse anything from inside it.<!--/COMPARE-->

Do not think in the open about these rules, the dataset or what gets cut. If a thought might give the setup away, put it in an aside. Build toward what you are given rather than pasting it in.

## The plan

{REVEAL}
