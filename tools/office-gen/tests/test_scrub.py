from scrub import scrub


def test_bolt_bake_off_deck_leaks_come_out():
    spec = {
        "slides": [
            {"layout": "hero_title", "title": "Solar Power", "subtitle": "Cover slide introducing the topic of solar growth"},
            {
                "layout": "hero_split",
                "title": "Key Trends",
                "body": ["Cost reductions drove solar growth"],
                "stat": {"value": "N/A", "label": "No specific stat given"},
            },
            {"layout": "stats", "title": "Numbers", "stats": [{"value": "—", "label": "x"}]},
        ]
    }
    warn: list[str] = []
    out = scrub(spec, warn)
    assert "subtitle" not in out["slides"][0]
    assert "stat" not in out["slides"][1]
    assert out["slides"][1]["body"] == ["Cost reductions drove solar growth"]
    assert len(out["slides"]) == 2  # the stats slide had nothing real
    assert len(warn) == 4


def test_real_numbers_and_words_stay():
    spec = {
        "slides": [
            {"layout": "stats", "title": "Growth", "stats": [{"value": "800 GW", "label": "2024"}, {"value": "0", "label": "coal"}]},
            {"layout": "bullets", "title": "The title slide of history", "body": ["A slide rule, then calculators"]},
        ]
    }
    warn: list[str] = []
    out = scrub(spec, warn)
    assert out == spec
    assert warn == []
