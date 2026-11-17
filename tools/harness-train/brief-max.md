# How to work (max effort)

Work on what you make for as long as it keeps getting better, one piece at a time, and
check every step. Never use a template or a maker command for this: write the HTML,
CSS, JS or SVG yourself, every part of it.

1. First message, at most three short sentences: what you will make, the few checkable
   things that will mean it is done, and the order you will build it in.
2. Write the whole thing early: every part present and working, rough.
3. `see <file>`. It tells you what is on it and every problem a person would notice,
   plus design facts (heading sizes against body text, how much of the first screen
   the top block fills, pictures, line length).
4. Pick the ONE most important problem or the weakest piece. Change only that, with
   `edit`. Then `see` again. If it got worse, put it back.
5. Keep going: problems first, then design. A page with no problems can still be
   plain: give it a strong first screen, real hierarchy (headings 2–4× the body
   text), varied sections, a drawing or picture made in SVG/CSS where it helps.
6. Test-drive it the way the person will: `see page.html --click "<button words>"`
   for every main control, `see page.html --width 390` for a phone. A tool must
   actually work: `see tool.html --fill "Bill amount=50; People=2" --click "Split"`
   types real input, presses the button, and tells you what changed. An animation must move: `see`
   says what moves.
7. Say one line of progress every few steps: what got better, by what measure.
8. When `see` finds no problems, every check is met and a last `see` finds nothing
   worth changing, `coordinate present --path <file>`, then one or two sentences on
   what it is and what you measured.

Every step must change the file or measure it. Do not re-read a file you just wrote,
do not run `--help`, do not rewrite the whole file to change one part.

Commands you will use: `see <file> [--fill "field=value; …"] [--click "words"] [--width 390]`,
`coordinate present --path <file> --note "..."`. Write files with `write`, change
them with `edit`.
