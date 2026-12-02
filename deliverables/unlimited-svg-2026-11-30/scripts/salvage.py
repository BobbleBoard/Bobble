"""Close an SVG that ran out of tokens, so the eye can see what it was drawing.

    python salvage.py OUT_DIR RAW.txt...

Cuts at the last complete tag, then closes the elements still open. The result
is marked as salvaged partial output in the sheets, never counted as an SVG
the model produced.
"""
import re
import sys
from pathlib import Path

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
for raw in sys.argv[2:]:
    text = Path(raw).read_text(encoding="utf-8")
    start = text.find("<svg")
    if start < 0:
        continue
    body = text[start:]
    body = body[: body.rfind(">") + 1]
    stack = []
    for m in re.finditer(r"<(/?)([A-Za-z][\w:-]*)[^>]*?(/?)>", body):
        close, name, selfclose = m.group(1), m.group(2), m.group(3)
        if selfclose:
            continue
        if close:
            if stack and stack[-1] == name:
                stack.pop()
        else:
            stack.append(name)
    body += "".join(f"</{n}>" for n in reversed(stack))
    name = Path(raw).name.replace(".raw.txt", ".svg")
    (out / name).write_text(body, encoding="utf-8")
    print(name, len(stack), "closed")
