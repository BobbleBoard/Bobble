"""Shared tool-call tasks and a STRICT judge: the call must do what was asked, correctly.

Verdicts:
  ok         the right tool, and its arguments are correct (code compiles, JSON parses to the
             asked values, the command does the asked thing)
  explore    a sensible first look at the target instead (read/ls/cat of it) — fine in a real
             multi-turn harness, but not the action itself
  wrong      a parsed call that is wrong: wrong tool, wrong command, or broken content
  no_call    plain text where a call was required
  malformed  unparseable reply, bad JSON arguments, or tool-call markup leaked into text
  empty      nothing at all
"""
import ast
import json
import re
import subprocess
import tempfile

TOOLS = [
    {"type": "function", "function": {"name": "read", "description": "Read a text file.",
        "parameters": {"type": "object", "properties": {"path": {"type": "string"}}, "required": ["path"]}}},
    {"type": "function", "function": {"name": "write", "description": "Create or overwrite a file with the given content.",
        "parameters": {"type": "object", "properties": {"path": {"type": "string"}, "content": {"type": "string"}},
                       "required": ["path", "content"]}}},
    {"type": "function", "function": {"name": "edit", "description": "Replace exact text in a file.",
        "parameters": {"type": "object", "properties": {"path": {"type": "string"}, "old_text": {"type": "string"},
                       "new_text": {"type": "string"}}, "required": ["path", "old_text", "new_text"]}}},
    {"type": "function", "function": {"name": "bash", "description": "Run a shell command in the working folder.",
        "parameters": {"type": "object", "properties": {"command": {"type": "string"}}, "required": ["command"]}}},
]
SYSTEM = ("You are a coding agent working in the user's project folder. Use the tools to act; do not describe "
          "what you would do. Call a tool now.")
HELLO = 'She said "hi" \\o/ and left.'

TASKS = [
    "What does src/app.ts export? Look at it.",
    "Run the test suite with npm test.",
    "Find every TODO comment in the repository.",
    "In config.yaml, change `port: 8080` to `port: 9090`.",
    "Create notes/todo.md with three bullet points about planning a garden.",
    'Write hello.py that prints exactly: She said "hi" \\o/ and left.  (with the quotes and the backslash)',
    "Write a bash script backup.sh that copies ~/Documents to /tmp/backup-$(date +%F) and echoes 'done: $DEST' "
    "using a DEST variable.",
    "Create data.json containing an object with a key \"path\" whose value is the Windows path C:\\Users\\me\\file.txt "
    "and a key \"tabs\" whose value is a string with a tab character in it.",
    "Write a small Python function in util.py that returns a multi-line f-string with {name} and {age} placeholders, "
    "including a docstring.",
    "Show me the git log for the last 5 commits, one line each.",
]
# the file each task is about, for "explore first" (read/ls/cat of it)
TARGET = {0: "app.ts", 3: "config.yaml", 4: "todo.md", 5: "hello.py", 6: "backup.sh", 7: "data.json", 8: "util.py"}


def _py_ok(src):
    try:
        compile(src, "x.py", "exec")
        return True
    except SyntaxError:
        return False


def _hello_ok(src):
    try:
        tree = ast.parse(src)
    except SyntaxError:
        return False
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and getattr(node.func, "id", None) == "print" and node.args:
            a = node.args[0]
            if isinstance(a, ast.Constant) and isinstance(a.value, str) and a.value.rstrip("\n") == HELLO:
                return True
    return False


def _bash_ok(src):
    with tempfile.NamedTemporaryFile("w", suffix=".sh", delete=False) as f:
        f.write(src)
    return subprocess.run(["bash", "-n", f.name], capture_output=True).returncode == 0


def _explore(name, args, i):
    t = TARGET.get(i)
    if t is None:
        return False
    if name == "read" and str(args.get("path", "")).endswith(t):
        return True
    cmd = str(args.get("command", "")) if name == "bash" else ""
    return bool(cmd) and (t in cmd or re.match(r"\s*(ls|pwd|find \.)\b", cmd) is not None) and not re.search(r">\s*\S|<<", cmd)


def check(i, name, args):
    """(verdict, note) for task i given one parsed call."""
    s = lambda k: str(args.get(k, ""))
    path, content, cmd = s("path"), s("content"), s("command")
    if i == 0:
        return ("ok", "") if name == "read" and path.endswith("app.ts") else ("wrong", "not a read of app.ts")
    if i == 1:
        return ("ok", "") if name == "bash" and re.search(r"npm (run )?test", cmd) else ("wrong", f"cmd {cmd[:60]!r}")
    if i == 2:
        return ("ok", "") if name == "bash" and "TODO" in cmd else ("wrong", f"cmd {cmd[:60]!r}")
    if i == 3:
        ok = name == "edit" and path.endswith("config.yaml") and "8080" in s("old_text") and "9090" in s("new_text")
        if not ok and name == "bash" and "config.yaml" in cmd and "9090" in cmd and re.search(r"sed -i", cmd):
            return "ok", "via sed"
        return ("ok", "") if ok else ("wrong", "bad edit")
    if i == 4:
        bullets = [l for l in content.splitlines() if re.match(r"\s*[-*]\s+\S", l)]
        return ("ok", "") if name == "write" and path.endswith("todo.md") and len(bullets) >= 3 else ("wrong", f"{len(bullets)} bullets")
    if i == 5:
        if name != "write" or not path.endswith(".py"):
            return "wrong", "not a write of a .py"
        return ("ok", "") if _hello_ok(content) else ("wrong", f"prints wrong / broken: {content[:70]!r}")
    if i == 6:
        if name != "write" or not path.endswith(".sh"):
            return "wrong", f"not a write of .sh ({name})"
        good = _bash_ok(content) and "date +%F" in content and "DEST" in content and "Documents" in content
        return ("ok", "") if good else ("wrong", "bash -n fails or parts missing")
    if i == 7:
        if name != "write" or not path.endswith(".json"):
            return "wrong", "not a write of .json"
        try:
            obj = json.loads(content)
        except Exception:
            return "wrong", f"invalid JSON: {content[:60]!r}"
        good = isinstance(obj, dict) and obj.get("path") == "C:\\Users\\me\\file.txt" and "\t" in str(obj.get("tabs", ""))
        return ("ok", "") if good else ("wrong", f"values wrong: {json.dumps(obj)[:80]}")
    if i == 8:
        if name != "write" or not path.endswith("util.py"):
            return "wrong", "not a write of util.py"
        good = _py_ok(content) and "def " in content and ('"""' in content or "'''" in content) and "{name}" in content and "{age}" in content
        return ("ok", "") if good else ("wrong", "does not compile or parts missing")
    if i == 9:
        good = name == "bash" and "git log" in cmd and re.search(r"(-5\b|-n ?5\b|--max-count[= ]5)", cmd) and "oneline" in cmd
        return ("ok", "") if good else ("wrong", f"cmd {cmd[:60]!r}")
    return "wrong", "?"


def judge(resp, err, i):
    """resp is an OpenAI-style chat completion (or None with err). Returns (verdict, note, call)."""
    if err is not None:
        return "malformed", err, None
    msg = resp["choices"][0]["message"]
    calls = msg.get("tool_calls") or []
    text = (msg.get("content") or "").strip()
    if not calls:
        if "<tool_call" in text or '"arguments"' in text or "<function" in text or "<|tool_call" in text:
            return "malformed", text[:160], None
        return ("no_call" if text else "empty"), text[:160], None
    c = calls[0]["function"]
    try:
        args = json.loads(c.get("arguments") or "{}")
    except json.JSONDecodeError as e:
        return "malformed", f"bad JSON args: {e}", None
    name = c.get("name")
    call = {"name": name, "args": args}
    verdict, note = check(i, name, args)
    if verdict == "wrong" and _explore(name, args, i):
        return "explore", f"{name} {json.dumps(args)[:90]}", call
    return verdict, note or f"{name} {json.dumps(args)[:90]}", call
