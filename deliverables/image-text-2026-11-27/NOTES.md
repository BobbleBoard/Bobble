# Words in the picture — Qwen-Image 2.1 recipes and the check-and-redraw loop (2026-11-28)

M5 Pro, 24 GB, mflux 0.24, 1024×1024, `--low-ram`. 13 prompts that quote the
words to paint (`prompts.json`; BOBBLE at seeds 132276796, 7 and 42, VISIT
KYOTO at 111872424, and nine signs/covers/labels). Seconds = one draw, model
load included (each draw is its own process, as in the app). Peak = the
process tree's physical footprint. Reading = Apple Vision via pi-mac (`--vision
ocr`, accurate, no language correction), the same reader the app uses.

Scripts: `scripts/text_bench.py` (draw, read, redraw at most twice),
`text_rescore.py` (re-read a finished run under the current rule),
`text_sheet.py` (contact sheet), `text_summary.py`.

## The rule (apps/desktop/electron/gen/text-check.ts)

A quoted phrase passes when consecutive recognised words spell it exactly
(spaces and punctuation aside, O≡0 and I≡1), or — for a title read
line-shuffled — when every word of it is painted exactly, each matched once.
BOBBBLE and BOBBLES fail. A reading is **unreadable** (keep the picture, no
redraw) only when the prompt asks for plain Latin text, a word is missing, the
recogniser answered in another script, AND no Latin word it read is within a
few edits of the missing one — so FOREAST beside Cyrillic junk still redraws.
The loop runs only on Qwen-Image 2.1 Turbo (`TEXT_CHECK_MODELS`).

Every rule was settled against the pictures by eye; three were changed by them:
Vision reads a raised "30TH" as Cyrillic in every right picture (English forced
or not, 0.5x or 2x); it read a right "30TH" as "3OTH"; and an earlier
"another script = unreadable" rule kept a cover that really said FOREAST.

## Results (first draw, then up to two redraws at new seeds)

| recipe | quant | steps | first draw right (reader) | first draw right (by eye) | after the loop (by eye) | s per draw (median) | peak | mean s per prompt incl. redraws |
|---|---|---|---|---|---|---|---|---|
| Turbo te8 (built here from Qwen/Qwen-Image-2.1-Turbo with the default's recipe) | DiT 4-bit, encoder 8-bit | 8 | 11/13 (+1 unreadable, right) | 12/13 | 13/13 | 38.1 | 6.02 GB | 44.0 |
| Turbo, current row (OsaurusAI mflux 4-bit) | 4-bit (DiT + encoder) | 8 | 11/13 | 12/13 | 12/13 (FOREAST at all three seeds) | 40.8 | 6.51 GB | 49.0 |
| Default (Qwen-Image 2.1) | DiT 4-bit, encoder 8-bit | 24 | 8/13 (+1 unreadable, right) | 11/13 (+ a borderline cursive cake) | — (no loop) | 111.6 | 8.03 GB | 114.7 (one draw) |

By eye, the misses: Turbo te8 — BOBBLE at seed 42 (BOBBBLE twice, right on
the 2nd redraw). Osaurus — BOBBLE at seed 42 (right on the 1st redraw) and
"THE QUIET FOREAST" — at all three seeds, so the loop could not save it. Default — BOBBBLE at seed 132276796, and a sloppy
cursive "30th" on the cake. The default's lettering is the most stylised, and
the reader misread 3 of its RIGHT pictures (KYOTO with Cyrillic letters,
BREW as PREW on a curved badge, QUIET as OUTET in a serif).

Sheets: `sheet-turbo-te8.png`; `sheet-all.png` (default | Osaurus | te8, every
draw captioned with what Vision read).

## Does the loop pay?

Yes, on Turbo. Turbo te8 with the check: a mean 44 s per prompt including
redraws (worst 115 s); Osaurus Turbo 49 s (worst 108 s) — against 112 s for
one default draw, 0.39–0.44x the time on average and about 1x at worst. te8
ends 13/13 by eye where one default draw is 11/13. On the default a false
alarm costs two 112 s redraws, so the loop is off there (`TEXT_CHECK_MODELS`).

## The Turbo row (item 5)

te8 meets the bar the user set — it spells at least as well as the default —
and the current Osaurus row does not: Osaurus painted "FOREAST" at all three
seeds (a systematic miss, not seed luck) where te8 painted FOREST first time.
te8 also drew ~3 s faster and peaked 0.5 GB lower. The cost is the install:
te8 is made on the Mac from the 32.5 GB official release (13 GB after
conversion), where Osaurus is a 12 GB download. (Whether the Turbo release's
encoder is the default's is not established: the converted files differ in
header and the VAE in size, so the download cannot be cut to the transformer
on this evidence.) Recommendation: make te8 the Turbo row; the user decides the
download.
