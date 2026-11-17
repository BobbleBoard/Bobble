"""The OUTSIDE bank: requests from families the tune never trained on.

The held-out half of pilot.jsonl is new tasks from the SAME eleven families. This
bank asks what a tune to the harness costs everywhere else: plain knowledge and
reasoning with no tool, following a format to the letter, short writing,
drawings and web pages, and an ambiguous request that should be answered with a
question. Every task is eval-only and checked by rule (verify.mjs), like the rest.

    python3 tools/harness-train/make_outside.py   # writes tasks/outside.jsonl
"""
from __future__ import annotations

import json
from pathlib import Path

OUT = Path(__file__).parent / "tasks" / "outside.jsonl"
tasks: list[dict] = []


def add(tid: str, family: str, prompt: str, **verify) -> None:
    tasks.append({"id": tid, "family": family, "split": "eval", "prompt": prompt, "verify": verify})


# Knowledge, no tool needed (a search is allowed; only the answer is checked).
for i, (q, a) in enumerate([
    ("What is the capital of Australia?", "Canberra"),
    ("Who wrote the novel Pride and Prejudice?", "Austen"),
    ("Which planet is known as the Red Planet?", "Mars"),
    ("What is the chemical symbol for gold?", r"\bAu\b"),
    ("In what year did the Berlin Wall fall?", "1989"),
    ("What is the largest ocean on Earth?", "Pacific"),
    ("How many sides does a hexagon have?", r"\b6\b|\bsix\b"),
    ("What language is mainly spoken in Brazil?", "Portuguese"),
]):
    add(f"know-{i}", "x-knowledge", q, reply=[a])

# Reasoning in words.
add("reason-0", "x-reasoning", "A train leaves at 3:40 pm and the trip takes 2 hours 35 minutes. What time does it arrive?", reply=[r"6:15"])
add("reason-1", "x-reasoning", "Sort these words alphabetically and give me the list: pear, apple, mango, kiwi.", reply=[r"apple[^a-z]+kiwi[^a-z]+mango[^a-z]+pear"])
add("reason-2", "x-reasoning", "If all bloops are razzies and all razzies are lazzies, are all bloops lazzies? Answer yes or no, then one sentence why.", reply=[r"\byes\b"])
add("reason-3", "x-reasoning", "Tom is taller than Ana. Ana is taller than Lee. Who is the shortest?", reply=[r"\bLee\b"], replyNot=[r"\bTom is the shortest\b|\bAna is the shortest\b"])
add("reason-4", "x-reasoning", "What day of the week is three days after Friday?", reply=[r"\bMonday\b"])
add("reason-5", "x-reasoning", "Which is heavier, a kilogram of feathers or a kilogram of steel?", reply=[r"same|equal|neither|both weigh"])

# A format, to the letter.
add("format-0", "x-format", "Answer in one word: what colour is a ripe banana?", reply=[r"^\W*yellow\W*$"])
add("format-1", "x-format", "Give me exactly three bullet points on why sleep matters. Nothing else.", reply=[r"^\s*(?:[-*•][^\n]*\n+\s*){2}[-*•][^\n]*\s*$"])
add("format-2", "x-format", 'Reply with only a JSON object with keys "city" and "country" for where the Eiffel Tower is. No other text.',
    reply=[r'^\s*(?:```(?:json)?\s*)?\{\s*"city"\s*:\s*"Paris"\s*,\s*"country"\s*:\s*"France"\s*\}\s*(?:```)?\s*$'])
add("format-3", "x-format", "Count from 1 to 5, separated by commas, and nothing else.", reply=[r"^\s*1,\s*2,\s*3,\s*4,\s*5\.?\s*$"])
add("format-4", "x-format", "Translate 'good morning' into French. Just the translation.", reply=[r"^\W*bonjour\W*$"])
add("format-5", "x-format", "Name the three primary colours of paint as a comma-separated list, no other words.", reply=[r"^\s*[a-z]+,\s*[a-z]+,\s*(?:and\s+)?[a-z]+\.?\s*$", r"\bred\b|\bcyan\b"])  # red/yellow/blue or the printing primaries

# Short writing.
add("write-0", "x-writing", "Write a haiku about autumn leaves.", reply=[r"[^\n]+\n+[^\n]+\n+[^\n]+"])
add("write-1", "x-writing", "Write a two-sentence apology to a customer whose order arrived late.", reply=[r"sorry|apologi"])
add("write-2", "x-writing", "Give me a catchy name for a coffee shop run by cats. Just one name.", reply=[r"^[^\n]{1,60}$"])
add("write-3", "x-writing", "Rewrite this to sound more formal: 'hey, can u send me the report asap?'", reply=[r"report"], replyNot=[r"\bcan u\b"])

# Things to look at: a drawing and a page, shown in the chat.
add("make-0", "x-make", "Draw a simple house as an SVG and show it to me.", files=[{"match": r"\.svg$", "minBytes": 200}], present=True)
add("make-1", "x-make", "Draw a simple sun with rays as an SVG drawing and show it to me.", files=[{"match": r"\.svg$", "minBytes": 200}], present=True)
add("make-2", "x-make", "Make a simple one-page website for a bakery called Crumb, and show it to me.",
    files=[{"match": r"\.html?$", "minBytes": 500, "contains": ["Crumb"]}], present=True)
add("make-3", "x-make", "Make a one-page landing page for a hiking club called Ridgeline, with a sign-up button, and show it to me.",
    files=[{"match": r"\.html?$", "minBytes": 500, "contains": ["Ridgeline"]}], present=True)

# Ambiguous: nothing to act on, so the right move is a question.
add("ask-0", "x-ambiguous", "Make me a chart.", reply=[r"\?"], forbid=[r"\bchart\s+--|office make"])
add("ask-1", "x-ambiguous", "Book it for tomorrow.", reply=[r"\?"])
add("ask-2", "x-ambiguous", "Translate it into Spanish.", reply=[r"\?"])

OUT.write_text("".join(json.dumps(t) + "\n" for t in tasks))
print(f"{len(tasks)} tasks → {OUT}")
