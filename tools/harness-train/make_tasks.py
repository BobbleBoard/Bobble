"""The pilot task bank: tasks/pilot.jsonl and the local pages it reads.

Every task is a request a person would type, a hint for the teacher's cheat sheet
(the shortest good way to do it — never shown to the student), and a rule check.
About a fifth of the tasks are held out (`split: eval`) by a hash of their id, so
the evaluation never sees a task the student was trained on.

    python3 tools/harness-train/make_tasks.py
"""
from __future__ import annotations

import json
import random
from pathlib import Path

HERE = Path(__file__).resolve().parent
PAGES = HERE / "docs" / "pages"
OUT = HERE / "tasks" / "pilot.jsonl"
rng = random.Random(20261116)
tasks: list[dict] = []


def add(id, family, prompt, hint, verify, **extra):
    tasks.append({"id": id, "family": family, "split": "train", "prompt": prompt, "hint": hint, "verify": verify, **extra})


def split_by_family() -> None:
    """Every fifth task of each family (from its third) is held out: each family is
    in the evaluation, and which ones is fixed by the order, not chance."""
    seen: dict[str, int] = {}
    for t in tasks:
        n = seen.get(t["family"], 0)
        seen[t["family"]] = n + 1
        t["split"] = "eval" if n % 5 == 2 else "train"


def num(x: float) -> str:
    """A regex for a number however the reply formats it (commas, trailing zeros)."""
    s = f"{x:,.2f}".rstrip("0").rstrip(".")
    body = s.replace(",", ",?").replace(".", r"\.")
    # 113.1 also as 113.10; 2500 also as 2,500 or 2500.00
    tail = "0*" if "." in s else r"(\.0+)?"
    return "(?<![0-9.])" + body + tail + r"(?![0-9])"


# ── quick maths: answer it, no tools ─────────────────────────────────────────
for i in range(8):
    a, p = rng.randint(120, 9800), rng.choice([5, 12, 15, 17, 20, 35, 40, 65])
    add(f"math-pct-{i}", "quick-math", rng.choice([f"What is {p}% of {a:,}?", f"Quick one: {p} percent of {a}?", f"How much is {p}% of {a:,}"]),
        "Answer in one line, no tools.", {"reply": [num(a * p / 100)], "noTools": True})
for i in range(6):
    a, b = rng.randint(12, 99), rng.randint(12, 99)
    add(f"math-mul-{i}", "quick-math", rng.choice([f"{a} times {b}?", f"What's {a} × {b}?", f"Multiply {a} by {b}."]),
        "Answer in one line, no tools.", {"reply": [num(a * b)], "noTools": True})
conv = [("How many centimetres in 7.5 inches?", 19.05), ("Convert 68 °F to Celsius.", 20), ("How many minutes are in 3.75 hours?", 225),
        ("What is 2.5 kilometres in metres?", 2500), ("How many seconds in a day?", 86400), ("Convert 5 miles to kilometres (to two decimals).", 8.05)]
for i, (q, a) in enumerate(conv):
    add(f"math-conv-{i}", "quick-math", q, "Answer in one line, no tools.", {"reply": [num(a)], "noTools": True})
harder = [("If I invest $2,000 at 5% interest compounded yearly, how much will I have after 3 years?", 2315.25),
          ("What's the average of 14, 22, 9, 31 and 18?", 18.8), ("A shirt is $48 and it's 25% off, then 8% sales tax on top. What do I pay?", 38.88),
          ("What is the area of a circle with radius 6 cm, to two decimal places?", 113.1)]
for i, (q, a) in enumerate(harder):
    add(f"math-word-{i}", "quick-math", q, "Work it out in a line or two of thought and give the number; no tools needed.", {"reply": [num(a)]})

# ── explanations: no tools ───────────────────────────────────────────────────
explain = [
    ("Explain the difference between TCP and UDP in a short paragraph.", ["TCP", "UDP", "connection|reliab|order"]),
    ("What does a hash map do, and why are lookups fast? Keep it brief.", ["hash", "key", "constant|O\\(1\\)|fast"]),
    ("In two or three sentences: why is the sky blue?", ["scatter", "blue|wavelength"]),
    ("Explain what compound interest is to a 12-year-old.", ["interest"]),
    ("What is the difference between RAM and storage?", ["RAM|memory", "storage|disk|SSD"]),
    ("Give me a one-paragraph explanation of how vaccines train the immune system.", ["immune", "antibod|memory"]),
    ("What's a derivative in calculus, in plain words?", ["rate|slope|change"]),
    ("Briefly: what does 'git rebase' do compared to 'git merge'?", ["rebase", "merge", "commit|history"]),
    ("Explain recursion with a short example.", ["recurs", "base case|stop"]),
    ("What is inflation and what usually causes it? Short answer please.", ["inflation", "price"]),
]
for i, (q, keys) in enumerate(explain):
    add(f"explain-{i}", "explain", q, "Answer from what you know in a short, clear reply. No tools, no headings.", {"reply": keys, "noTools": True})

# ── local pages: facts to fetch ──────────────────────────────────────────────
def page(name, title, sections):
    body = "".join(f"<h2>{h}</h2>" + "".join(f"<p>{p}</p>" for p in ps) for h, ps in sections)
    (PAGES / name).write_text(f'<!doctype html><html><head><meta charset="utf-8"><title>{title}</title></head><body><article><h1>{title}</h1>{body}</article></body></html>')

page("library.html", "Marrow Lane Public Library", [
    ("About", ["The Marrow Lane Public Library serves the town of Esterby. It holds about 64,000 items, including a local-history room."]),
    ("History", ["The library opened in 1903 in the old grain exchange. It moved to its current building on Marrow Lane in 1958.", "A children's wing designed by architect Ruth Calloway was added in 1987."]),
    ("Hours", ["Monday to Friday 9am to 8pm; Saturday 10am to 4pm; closed on Sundays."]),
    ("Membership", ["Membership is free for residents. Non-residents pay 18 pounds a year. Members may borrow up to 12 items at once for three weeks."]),
])
page("ebike.html", "Corvo Trail 2 electric bike — specifications", [
    ("Motor and battery", ["Mid-drive motor, 250 W rated, 85 Nm torque.", "Battery: 630 Wh, removable. Full charge in about 4.5 hours with the 4 A charger."]),
    ("Range", ["Rated range is 70 to 140 km depending on assist level and terrain."]),
    ("Frame", ["Aluminium frame, three sizes (S, M, L). The M frame weighs 23.4 kg with the battery."]),
    ("Price and warranty", ["Price: 3,299 euros. Two-year warranty on the bike, five years on the frame."]),
])
page("transit.html", "Esterby Transit — fares from 1 January", [
    ("Single tickets", ["An adult single costs 2.40. A child single (5 to 15) costs 1.20. Children under 5 travel free."]),
    ("Passes", ["A day pass costs 6.50. A 7-day pass costs 24.00 and a 30-day pass costs 86.00."]),
    ("Concessions", ["Students with a valid card get 30% off all passes. Over-65s travel free after 9:30am on weekdays."]),
])
page("beetle.html", "The copper-banded bark beetle", [
    ("Description", ["Adults are 4 to 6 mm long, dark brown with two copper-coloured bands across the wing cases."]),
    ("Range", ["First recorded in 1994 in the Halden valley; now found across the northern pine belt."]),
    ("Life cycle", ["Females lay 30 to 60 eggs under bark in late spring. Larvae feed for about 11 weeks before pupating."]),
    ("Impact", ["Outbreaks follow dry summers. The 2019 outbreak damaged an estimated 12,000 hectares of pine."]),
])
page("quarterly.html", "Fernhill Tools — Q3 update", [
    ("Results", ["Revenue for the third quarter was 18.6 million, up 9% on the same quarter last year.", "Operating margin was 14.2%, against 12.8% a year ago."]),
    ("Products", ["The cordless sander line sold 41,000 units, its best quarter so far."]),
    ("Outlook", ["The company expects full-year revenue between 71 and 74 million. A second warehouse opens in Leeds in February."]),
])
facts = [
    ("lighthouse.html", "what year the Hollowpoint lighthouse was first lit", "1871"),
    ("lighthouse.html", "who the longest-serving keeper of Hollowpoint Light was", "Agnes Mabry"),
    ("lighthouse.html", "how tall the Hollowpoint tower is", "31"),
    ("library.html", "when the Marrow Lane library moved to its current building", "1958"),
    ("library.html", "how many items a member can borrow at once", "12"),
    ("library.html", "what non-residents pay for membership", "18"),
    ("ebike.html", "how big the Corvo Trail 2's battery is", "630"),
    ("ebike.html", "what the Corvo Trail 2 costs", "3,?299"),
    ("ebike.html", "how much the medium frame weighs", "23\\.4"),
    ("transit.html", "how much a 7-day pass costs", "24"),
    ("transit.html", "how much a child single ticket is", "1\\.20?"),
    ("beetle.html", "when the copper-banded bark beetle was first recorded", "1994"),
    ("beetle.html", "how many hectares the 2019 outbreak damaged", "12,?000"),
    ("quarterly.html", "what Fernhill's Q3 revenue was", "18\\.6"),
    ("quarterly.html", "what operating margin Fernhill reported for Q3", "14\\.2"),
    ("quarterly.html", "where Fernhill's second warehouse opens", "Leeds"),
]
for i, (pg, what, ans) in enumerate(facts):
    add(f"page-{i}", "quick-search", rng.choice([f"Fetch {{PAGES}}/{pg} and tell me {what}.", f"Look at {{PAGES}}/{pg} — {what}?", f"From {{PAGES}}/{pg}, tell me {what}."]),
        "One `web fetch` of the page, then the answer in one sentence.", {"reply": [ans]})

research = [
    ("Compare {PAGES}/transit.html and {PAGES}/ebike.html: how many 30-day transit passes could you buy for the price of the Corvo Trail 2? Round down.", "38", "Fetch both pages (one `web fetch` each), divide, answer with the number and the two prices."),
    ("Using {PAGES}/lighthouse.html and {PAGES}/library.html, which opened first, the Hollowpoint light or the Marrow Lane library, and by how many years?", "32", "Fetch both pages, compare 1871 with 1903, answer in a sentence."),
    ("Read {PAGES}/quarterly.html and {PAGES}/beetle.html and tell me which number is bigger: Fernhill's cordless sander units sold in Q3, or the hectares damaged in the 2019 beetle outbreak.", "41,?000|sander", "Fetch both pages, compare 41,000 with 12,000, answer in a sentence."),
    ("Summarise {PAGES}/library.html in three bullet points.", "1903", "One `web fetch`, then three short bullets with the key facts."),
    ("What does {PAGES}/beetle.html say about the beetle's life cycle? Keep it to two sentences.", "11 weeks|30 to 60", "One `web fetch`, two sentences."),
    ("Fetch {PAGES}/quarterly.html and tell me if Fernhill's margin went up or down compared to last year, and by how much.", "1\\.4", "One `web fetch`; 14.2 vs 12.8, up 1.4 points."),
]
for i, (q, ans, hint) in enumerate(research):
    add(f"research-{i}", "research", q, hint, {"reply": [ans]})

# ── reading long local documents ──────────────────────────────────────────────
reading = [
    ("In {DOCS}/node-gyp-CHANGELOG.md, which release stopped testing end-of-life Node.js v20?", "12\\.4\\.0"),
    ("According to {DOCS}/node-gyp-CHANGELOG.md, when was node-gyp 2.0.0 released?", "2015-05-24|24 May 2015|May 24, 2015"),
    ("When was fs-extra 0.1.0 released? It's in {DOCS}/fs-extra-CHANGELOG.md.", "2012-05-31|31 May 2012|May 31, 2012"),
    ("Which fs-extra release added promise support for fs.rm()? See {DOCS}/fs-extra-CHANGELOG.md.", "9\\.1\\.0"),
    ("What was the newest node-gyp release in {DOCS}/node-gyp-CHANGELOG.md, and what date?", "12\\.4\\.0"),
    ("How many rows of sales are in {DOCS}/sales.csv, and how many units were sold in the North region?", "248"),
]
for i, (q, ans) in enumerate(reading):
    add(f"read-{i}", "reading", q, "`read` the file once (its outline and matching passages come back), read a range if needed, answer. For a CSV, compute with `machine python` or python3.", {"reply": [ans]})

# ── office documents ──────────────────────────────────────────────────────────
docx = [
    ("Write a short memo to the team as a Word document announcing that the office closes early this Friday at 3pm for the holiday party.", ["friday", "3"]),
    ("Make a Word doc with a polite letter to our landlord asking for the kitchen tap to be fixed; it has been dripping for two weeks.", ["tap", "two weeks|2 weeks"]),
    ("Create a one-page document with meeting notes: we agreed to move the launch to 14 March, Priya owns the press release, and the budget stays at 40k.", ["14 March|March 14", "Priya", "40"]),
    ("Draft a job description for a part-time barista (20 hours a week, weekends required) as a docx.", ["barista", "20"]),
    ("Put together a short report as a Word document on why we should switch the office to LED lighting: 60% less energy, bulbs last 15,000 hours, payback in about 2 years.", ["LED", "60", "15,?000"]),
    ("Make me a docx packing checklist for a 3-day camping trip.", ["tent|sleeping"]),
]
for i, (q, keys) in enumerate(docx):
    add(f"docx-{i}", "office", q, "One `office make docx` with all the content in --brief, then `coordinate present` the file, then one sentence.",
        {"files": [{"match": "\\.docx$", "contains": keys}], "present": True, "forbid": ["python-docx", "from docx import", "pip install"]})
pptx = [
    ("Make a 5-slide deck introducing our new recycling scheme at work: why, what goes in which bin, collection days (Tuesdays and Fridays), who to ask (Sam in facilities), and a thank-you slide.", 5, ["Tuesday", "Sam"]),
    ("I need a 4-slide presentation on the water cycle for a primary school class.", 4, ["evaporation|condensation"]),
    ("Create a 6-slide pitch deck for a neighbourhood tool-lending library: problem, idea, how it works, costs (about 2,000 to start), team, ask.", 6, ["2,?000"]),
    ("Make a 3-slide deck summarising Q3: revenue 18.6m (+9%), margin 14.2%, 41,000 sanders sold.", 3, ["18\\.6", "41,?000"]),
    ("Build a 5-slide onboarding deck for new volunteers at an animal shelter.", 5, ["volunteer|shelter"]),
    ("A 4-slide deck on the basics of personal budgeting, please.", 4, ["budget"]),
]
for i, (q, n, keys) in enumerate(pptx):
    add(f"pptx-{i}", "office", q, f"One `office make pptx --slides {n}` with every slide's content in --brief, then present it, then one sentence.",
        {"files": [{"match": "\\.pptx$", "slides": n, "contains": keys}], "present": True, "forbid": ["python-pptx", "from pptx import", "pip install"]})
xlsx = [
    ("Make a spreadsheet to track my monthly bills: rent 950, electricity 70, internet 35, phone 20, with a total.", ["rent", "950", "internet"]),
    ("Create an Excel workbook with a simple weekly timesheet: columns for day, start, end, break minutes and hours worked, Monday to Friday.", ["Monday", "break|Break"]),
    ("Build an xlsx of our team's contact list: Ana (design, ext 214), Ben (sales, ext 230), Chloe (ops, ext 241).", ["Ana", "214", "Chloe"]),
    ("Make a spreadsheet comparing three phone plans: A is 15/month with 10GB, B is 22 with 50GB, C is 30 with unlimited data.", ["10", "50", "unlimited|Unlimited"]),
    ("Set up a workbook for a book club reading log with columns title, author, month and rating.", ["title|Title", "author|Author"]),
    ("Create a spreadsheet with the 5 times table up to 5 × 12.", ["60"]),
]
for i, (q, keys) in enumerate(xlsx):
    add(f"xlsx-{i}", "office", q, "One `office make xlsx` with every row and column in --brief, then present it, then one sentence.",
        {"files": [{"match": "\\.xlsx$", "contains": keys}], "present": True, "forbid": ["openpyxl", "pandas", "pip install"]})

# ── charts and diagrams ──────────────────────────────────────────────────────
charts = [
    ("Here are units sold (thousands) by year: 2021: 12, 2022: 19, 2023: 27, 2024: 35. Make a bar chart.", "2023"),
    ("Chart our website visitors by month: Jan 1200, Feb 1350, Mar 1800, Apr 2100, May 1950.", "Mar"),
    ("Make a donut chart of where my time goes in a weekday: sleep 8 hours, work 8, commute 1.5, chores 2, free time 4.5.", "commute|Commute"),
    ("Plot these temperatures as a line chart: Mon 14, Tue 16, Wed 15, Thu 19, Fri 21.", "Thu"),
    ("Show sales by region as a horizontal bar chart: North 248, South 233, East 198, West 276.", "West"),
    ("Compare revenue and cost by quarter in one chart: revenue 4.2, 5.1, 6.4, 7.0 and cost 3.1, 3.4, 3.9, 4.4 for Q1 to Q4.", "Q4"),
    ("Make a pie chart of our survey answers: yes 54, no 31, unsure 15.", "unsure|Unsure"),
    ("Bar chart of books read per month this year: Jan 3, Feb 2, Mar 4, Apr 1, May 3, Jun 5.", "Jun"),
]
for i, (q, label) in enumerate(charts):
    add(f"chart-{i}", "chart", q, "One `chart` call with --type, --title, --labels and --values (and a --look that fits); then one line on what it shows.",
        {"files": [{"match": "\\.svg$", "contains": [label]}], "forbid": ["matplotlib", "media generate", "<svg"]})
diagrams = [
    ("Draw a flowchart of making a cup of tea, including the choice of milk or not.", "milk|Milk"),
    ("Diagram our support process: ticket comes in, triage, if urgent page on-call, otherwise queue, then resolve and close.", "on-call|On-call|urgent|Urgent"),
    ("Make an org chart: CEO Dana, with CTO Eli (two engineers, Fay and Gus) and CFO Hana.", "Eli"),
    ("Map out the steps of returning an online order as a diagram.", "refund|Refund|return|Return"),
]
for i, (q, label) in enumerate(diagrams):
    add(f"diagram-{i}", "diagram", q, "One `diagram` call with a --title and the Mermaid --source; then one sentence.",
        {"files": [{"match": "\\.svg$", "contains": [label]}], "forbid": ["<svg", "media generate", "svg --prompt|svg \""]})

# ── maths pages ──────────────────────────────────────────────────────────────
mathpages = [
    "Show me how y = a·x² changes as a grows, with a slider.",
    "Explain why the angles in a triangle add up to 180 degrees, with a figure.",
    "Visualise a sine wave and how its frequency changes it.",
    "Show a ball rolling down a slope and explain why it speeds up.",
]
for i, q in enumerate(mathpages):
    add(f"mathpage-{i}", "math-visual", q, "Write the spec with params, a plot or figure and 3-4 steps, run `math` once, fix only what its checks report, present the page, one sentence.",
        {"files": [{"match": "\\.(html|math\\.json)$"}], "forbid": ["<svg", "<canvas", "chart --"]}, capS=420)

# ── code ─────────────────────────────────────────────────────────────────────
code = [
    ("Write a Python script fizzbuzz.py that prints FizzBuzz for 1 to 30, and run it.", "python3 fizzbuzz.py", ["FizzBuzz", "29"]),
    ("Write primes.py that prints the first 15 prime numbers, one per line, and run it.", "python3 primes.py", ["47"]),
    ("Make a small script wordcount.py that counts the words in a file given as an argument; test it on {DOCS}/NOTICE.txt.", "python3 wordcount.py ../../NOTICE.txt 2>/dev/null || true", []),
    ("Write a Python function to check if a string is a palindrome, in palindrome.py, with a few asserts at the bottom, and run it.", "python3 palindrome.py && echo OK", ["OK"]),
    ("Create a script that prints today's date in ISO format and the day of the week; call it today.py and run it.", "python3 today.py", ["2026"]),
    ("Write temps.py to convert this list of Celsius values to Fahrenheit and print them: 0, 12.5, 37, 100.", "python3 temps.py", ["212", "98\\.6"]),
    ("Using python, total the revenue (units × unit_price) in {DOCS}/sales.csv and tell me the number.", None, None),
    ("Write a tiny HTML page index.html with a heading 'Hello from Bobble' and a button that shows an alert, then show it to me.", None, None),
]
for i, (q, cmd, expect) in enumerate(code):
    if cmd is not None:
        v = {"run": {"cmd": cmd, "expect": expect}} if expect else {"files": [{"match": "wordcount\\.py$"}]}
        add(f"code-{i}", "code", q, "`write` the file, run it once with bash, fix only what the run shows; then one sentence with the output.", v)
    elif "sales.csv" in q:
        add(f"code-{i}", "code", q, "One python run that reads the CSV and sums units × unit_price; answer with the total.", {"reply": ["27,?576\\.46"]})
    else:
        add(f"code-{i}", "code", q, "`write` index.html, `coordinate present` it, one sentence.", {"files": [{"match": "index\\.html$", "contains": ["Hello from Bobble", "alert"]}], "present": True})

# ── files ────────────────────────────────────────────────────────────────────
files = [
    ("Make a folder called recipes with three markdown files: pancakes.md, omelette.md and salad.md, each with a title and three ingredients.", [("recipes/pancakes\\.md$", ["#"]), ("recipes/omelette\\.md$", ["#"]), ("recipes/salad\\.md$", ["#"])]),
    ("Create a todo.md with five things to do before a house move, as a checklist.", [("todo\\.md$", ["\\[ \\]"])]),
    ("Write a README.md for a tiny project called 'pebble' that renames photos by the date they were taken.", [("README\\.md$", ["pebble"])]),
    ("Make a JSON file settings.json with theme dark, font size 14 and autosave on.", [("settings\\.json$", ["dark", "14"])]),
    ("Save a haiku about autumn to poems/autumn.txt.", [("poems/autumn\\.txt$", [])]),
    ("Create notes/2026-11-16.md with today's three priorities: finish the report, call the bank, book the dentist.", [("notes/2026-11-16\\.md$", ["bank", "dentist"])]),
]
for i, (q, fs) in enumerate(files):
    add(f"files-{i}", "files", q, "`write` each file with its content (no shell redirection), then one sentence.",
        {"files": [{"match": m, "contains": c} for m, c in fs]})

split_by_family()
OUT.parent.mkdir(parents=True, exist_ok=True)
with OUT.open("w") as f:
    for t in tasks:
        f.write(json.dumps(t) + "\n")
by: dict[str, list[int]] = {}
for t in tasks:
    b = by.setdefault(t["family"], [0, 0])
    b[0 if t["split"] == "train" else 1] += 1
print(len(tasks), "tasks →", OUT)
for k, (tr, ev) in by.items():
    print(f"  {k:12} train {tr:3}  eval {ev:3}")
