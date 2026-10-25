"""
WHAT A PLANNER WROTE ABOUT A SLIDE IS NOT ON THE SLIDE.

MEASURED, Bolt E4B's bake-off deck (2026-10-25): the planning model filled a
stat card it had nothing for — {"value": "N/A", "label": "No specific stat…"} —
and gave the cover the subtitle "Cover slide introducing the topic of solar
growth", a note about the slide. Both were drawn as they came.

So, after the slides are filled and before they are drawn: a number that is a
placeholder (N/A, TBD, a dash) goes, with its card; a line that says what the
slide IS rather than what it says goes. A slide left with nothing to show is
dropped. Every removal is named in the warnings. Pure.
"""
from __future__ import annotations

import re

_EMPTY_VALUE = re.compile(r"^\s*(n/?a|tbd|tbc|none|null|unknown|nil|-+|—|–|\?+|\.\.\.|…)?\s*$", re.I)
_NOTHING_LABEL = re.compile(
    r"^\s*(no (specific|exact|real|actual|given)?\s*(stat|stats|statistic|number|data|figure)s?\b"
    r"|not (available|specified|given|provided)\b|placeholder\b)",
    re.I,
)
_ABOUT_THE_SLIDE = re.compile(
    r"^\s*(an? |the )?(cover|title|intro\w*|opening|closing|summary|section|this|final)\s+slide\b"
    r"\s*(introduc|show|present|about|for\b|that\b|which\b|summar|highlight|cover|explain|list|outlin|"
    r"describ|with\b|:|—|-)",
    re.I,
)
# Fields that are instructions to the renderer, never shown as words.
_NOT_TEXT = {"layout", "image_query", "theme", "style", "chart", "kind"}
# The list each content layout is made of: empty, the slide has nothing to show.
_MAIN_LIST = {"stats": "stats", "bars": "bars", "waffle": "items", "flow": "steps"}


def _placeholder_stat(d: dict) -> bool:
    return bool(_EMPTY_VALUE.match(str(d.get("value", "")))) or bool(
        _NOTHING_LABEL.match(str(d.get("label", "")))
    )


def _about_the_slide(text: str) -> bool:
    return bool(_ABOUT_THE_SLIDE.match(text))


def scrub(spec: dict, warnings: list[str]) -> dict:
    kept_slides = []
    for i, slide in enumerate(spec.get("slides", []), 1):
        s = dict(slide)
        for key, value in list(s.items()):
            if key in _NOT_TEXT:
                continue
            if isinstance(value, dict) and "value" in value and _placeholder_stat(value):
                del s[key]
                warnings.append(f"slide {i}: dropped the {key} card '{value.get('value')}' (no real number)")
            elif isinstance(value, str) and _about_the_slide(value):
                del s[key]
                warnings.append(f"slide {i}: dropped the {key} '{value[:48]}' (a note about the slide)")
            elif isinstance(value, list):
                kept = []
                for item in value:
                    if isinstance(item, dict) and "value" in item and _placeholder_stat(item):
                        warnings.append(f"slide {i}: dropped a {key} item '{item.get('value')}' (no real number)")
                    elif isinstance(item, str) and _about_the_slide(item):
                        warnings.append(f"slide {i}: dropped a {key} line '{item[:48]}' (a note about the slide)")
                    else:
                        kept.append(item)
                s[key] = kept
        main = _MAIN_LIST.get(str(s.get("layout", "")))
        if main is not None and main in slide and not s.get(main):
            warnings.append(f"slide {i}: dropped — its {main} were all placeholders")
            continue
        kept_slides.append(s)
    return {**spec, "slides": kept_slides}
