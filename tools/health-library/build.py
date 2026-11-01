#!/usr/bin/env python3
"""THE HEALTH LIBRARY: public health references, on this Mac.

The user (2026-10-31), on a route that looked things up live: "nothing should be
sent, linking nih and fda resources or citing them is totally fine". So a person's
question never reaches a service. This builds one file that ships with the app:

  - MedlinePlus's health topics (NLM, English), from its published daily XML;
  - FDA drug labels (openFDA's bulk export): for each generic name, the newest OTC
    and the newest prescription label, the sections a question turns on.

Both are US government works. PubMed is not here: its abstracts belong to their
publishers, so they are not ours to redistribute.

  python3 build.py <work dir> <out.json.gz>

Downloads about 1.8 GB into the work dir and keeps it, so a rerun is cheap.
Network happens here, at build time, and carries nothing about anybody.
"""
import gzip, html, io, json, re, sys, urllib.request, zipfile
from pathlib import Path

WORK, OUT = Path(sys.argv[1]), Path(sys.argv[2])
WORK.mkdir(parents=True, exist_ok=True)

SECTIONS = [
    ("boxed_warning", "Boxed warning"),
    ("dosage_and_administration", "Dosage"),
    ("contraindications", "Do not use if"),
    ("do_not_use", "Do not use if"),
    ("warnings_and_cautions", "Warnings"),
    ("warnings", "Warnings"),
    ("adverse_reactions", "Side effects"),
    ("drug_interactions", "Interactions"),
    ("stop_use", "Stop and ask a doctor if"),
    ("overdosage", "Overdose"),
]
SECTION_CHARS = 800


def fetch(url: str, name: str) -> Path:
    p = WORK / name
    if p.exists() and p.stat().st_size > 0:
        return p
    print("fetch", name, flush=True)
    req = urllib.request.Request(url, headers={"user-agent": "health-library-build"})
    with urllib.request.urlopen(req, timeout=600) as r, open(p, "wb") as f:
        while chunk := r.read(1 << 20):
            f.write(chunk)
    return p


def plain(s: str, chars: int) -> str:
    s = re.sub(r"<[^>]+>", " ", html.unescape(s))
    s = re.sub(r"\s+", " ", s).strip()
    if len(s) <= chars:
        return s
    cut = s[:chars]
    end = cut.rfind(". ")
    return cut[: end + 1] if end > chars / 2 else cut


def topics() -> list:
    page = urllib.request.urlopen("https://medlineplus.gov/xml.html", timeout=60).read().decode()
    url = re.search(r'href="(https://medlineplus\.gov/xml/mplus_topics_\d{4}-\d{2}-\d{2}\.xml)"', page).group(1)
    xml = fetch(url, url.rsplit("/", 1)[1]).read_text(encoding="utf8")
    out = []
    for m in re.finditer(r"<health-topic ([^>]*)>(.*?)</health-topic>", xml, re.S):
        attrs = dict(re.findall(r'([\w-]+)="([^"]*)"', m.group(1)))
        if attrs.get("language") != "English":
            continue
        body = m.group(2)
        summary = re.search(r"<full-summary>(.*?)</full-summary>", body, re.S)
        if summary is None:
            continue
        also = re.findall(r"<also-called>(.*?)</also-called>", body)
        out.append({
            "k": "topic",
            "t": html.unescape(attrs["title"]),
            "a": [html.unescape(a) for a in also],
            "u": attrs["url"],
            "x": plain(html.unescape(summary.group(1)), 2600),
        })
    print(len(out), "topics", flush=True)
    return out


def labels() -> list:
    index = json.load(urllib.request.urlopen("https://api.fda.gov/download.json", timeout=60))
    parts = index["results"]["drug"]["label"]["partitions"]
    best: dict = {}
    brands: dict = {}
    for part in parts:
        z = fetch(part["file"], part["file"].rsplit("/", 1)[1])
        with zipfile.ZipFile(z) as zf:
            with zf.open(zf.namelist()[0]) as f:
                records = json.load(io.TextIOWrapper(f, encoding="utf8"))["results"]
        for r in records:
            o = r.get("openfda") or {}
            names = o.get("generic_name") or []
            kind = (o.get("product_type") or [""])[0]
            set_id = r.get("set_id")
            if len(names) != 1 or not set_id or not kind.startswith("HUMAN"):
                continue
            name = names[0].strip().lower()
            # Combination products beyond three, and homeopathy, are not references.
            if name.count(",") + name.count(" and ") > 2 or len(name) > 60:
                continue
            blob = json.dumps(r.get("indications_and_usage", ""))[:600] + json.dumps(r.get("active_ingredient", ""))[:400]
            if re.search(r"homeopath|\bHPUS\b|\b\d+X\b|\b\d+C\b", blob):
                continue
            sections = []
            seen = set()
            for field, title in SECTIONS:
                v = r.get(field)
                if v and title not in seen:
                    seen.add(title)
                    text = plain(v[0], 100_000)
                    if field == "adverse_reactions":
                        # A long label opens with a list of its other sections; what a
                        # person asks about is where it says which are most common.
                        common = re.search(r"(?i)\b(the )?most (common|frequent)|\bcommon(ly reported)? (adverse|side)", text)
                        if common and common.start() > 200:
                            text = text[common.start():]
                    sections.append(f"{title}: {plain(text, SECTION_CHARS)}")
            if not any(s.startswith("Dosage") for s in sections):
                continue
            rx = "PRESCRIPTION" in kind
            for b in o.get("brand_name") or []:
                brands.setdefault(name, {}).setdefault(b.lower(), 0)
                brands[name][b.lower()] += 1
            key = (name, rx)
            have = best.get(key)
            when = r.get("effective_time", "0")
            if have is None or when > have["when"]:
                best[key] = {
                    "when": when,
                    "k": "label",
                    "t": f"{name}: {'prescription' if rx else 'over-the-counter'} drug label",
                    "a": sorted({b.lower() for b in (o.get("brand_name") or [])})[:6],
                    "n": name,
                    "u": f"https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid={set_id}",
                    "x": " ".join(sections),
                }
        print(part["file"].rsplit("/", 1)[1], len(best), flush=True)
    # Brand names from every label of a generic, not just the one kept: the commonest.
    for d in best.values():
        common = sorted(brands.get(d["n"], {}).items(), key=lambda kv: (-kv[1], kv[0]))
        d["a"] = [b for b, _ in common[:10]]
    return [{k: v for k, v in d.items() if k != "when"} for d in best.values()]


docs = topics() + labels()
OUT.parent.mkdir(parents=True, exist_ok=True)
with gzip.open(OUT, "wt", encoding="utf8", compresslevel=9) as f:
    json.dump({"docs": docs}, f, separators=(",", ":"))
print("docs", len(docs), "bytes", OUT.stat().st_size, flush=True)
print("HEALTHLIBDONE")
