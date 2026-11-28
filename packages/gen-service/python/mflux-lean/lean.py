#!/usr/bin/env python3
"""Make an mflux source tree LEAN, before `uv build` turns it into the wheel Bobble ships.

    python3 lean.py <mflux source tree>      # the folder holding pyproject.toml and src/mflux

mflux declares torch, opencv-python, matplotlib and twine as runtime requirements, so
every image env carried ~1.1 GB of them. MEASURED 2026-11-27: 72 packages, 1129 MB for
`mflux==0.18.0`; torch alone is 573 MB, opencv 120 MB. None of the paths Bobble runs
needs them:

  - torch is imported at the top of the shared weight loader, but only its torch_*
    loading modes use it (fibo, fibo_vlm, depth_pro: models Bobble never runs; every
    model it runs loads `mlx_native` / `single` / `multi_*` through `mx.load`). The
    Qwen 2.1 port imports it at the top of the PID decoder's mapping, used only when
    `pid_decode` is asked for. Mage-Flow drew its watermark noise with torch's CPU
    generator; `torch_free_noise.py` reproduces that stream bit for bit in numpy.
  - opencv is imported only by the controlnet / openpose variants; matplotlib only by
    concept attention; twine and requests only by `mflux/release/`, the project's own
    publishing tool, which this deletes.

So: every top-level import of those modules moves INTO the functions that use it
(behaviour is the same where the package is installed; where it is not, only those
functions fail, and Bobble calls none of them), the Mage-Flow noise is swapped for the
numpy one, `release/` goes, and the requirements are dropped from pyproject.toml along
with the two that only they needed (fonttools for matplotlib, hf-transfer, which nothing
imports and Bobble never enables), and Pillow is capped below 13. Exits non-zero, naming the file, the moment a tree
does not look the way this expects — a new upstream commit is reviewed, not guessed at.
"""

from __future__ import annotations

import ast
import re
import shutil
import sys
from pathlib import Path

HEAVY = ("torch", "torchvision", "cv2", "matplotlib", "twine", "safetensors.torch")
DROP_REQUIREMENTS = (
    "torch",
    "torchvision",
    "opencv-python",
    "matplotlib",
    "twine",
    "fonttools",
    "hf-transfer",
    "requests",
)
HERE = Path(__file__).resolve().parent


class LeanError(Exception):
    pass


def _heavy(module: str) -> bool:
    return any(module == h or module.startswith(h + ".") for h in HEAVY)


def _bound_names(node: ast.stmt) -> list[str]:
    if isinstance(node, ast.Import):
        return [a.asname or a.name.split(".")[0] for a in node.names]
    assert isinstance(node, ast.ImportFrom)
    return [a.asname or a.name for a in node.names]


def _annotation_nodes(tree: ast.AST) -> set[int]:
    """ids of every node inside an annotation (never evaluated under PEP 563)."""
    out: set[int] = set()

    def mark(n: ast.AST | None) -> None:
        if n is not None:
            for sub in ast.walk(n):
                out.add(id(sub))

    for n in ast.walk(tree):
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)):
            mark(n.returns)
            for a in [*n.args.posonlyargs, *n.args.args, *n.args.kwonlyargs]:
                mark(a.annotation)
            mark(n.args.vararg.annotation if n.args.vararg else None)
            mark(n.args.kwarg.annotation if n.args.kwarg else None)
        elif isinstance(n, ast.AnnAssign):
            mark(n.annotation)
    return out


def _uses(node: ast.AST, names: set[str], skip: set[int]) -> bool:
    return any(
        isinstance(n, ast.Name) and n.id in names and id(n) not in skip for n in ast.walk(node)
    )


def lazify(path: Path) -> bool:
    """Move a module's top-level heavy imports into the functions that use them."""
    src = path.read_text(encoding="utf-8")
    tree = ast.parse(src)
    moved: list[tuple[ast.stmt, list[str], str]] = []
    for node in tree.body:
        if isinstance(node, ast.Import):
            heavy = [_heavy(a.name) for a in node.names]
            if any(heavy) and not all(heavy):
                raise LeanError(f"{path}:{node.lineno}: mixed heavy and light import")
            if all(heavy):
                moved.append((node, _bound_names(node), ast.get_source_segment(src, node) or ""))
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module and _heavy(node.module):
            moved.append((node, _bound_names(node), ast.get_source_segment(src, node) or ""))
    if not moved:
        return False
    names = {n for _, bound, _ in moved for n in bound}
    annotations = _annotation_nodes(tree)

    # Outermost functions (methods count; a class body is not a function).
    functions: list[ast.FunctionDef | ast.AsyncFunctionDef] = []

    def collect(n: ast.AST) -> None:
        for child in ast.iter_child_nodes(n):
            if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef)):
                functions.append(child)
            else:
                collect(child)

    collect(tree)
    inside = {id(sub) for f in functions for stmt in f.body for sub in ast.walk(stmt)}
    for n in ast.walk(tree):
        if (
            isinstance(n, ast.Name)
            and n.id in names
            and id(n) not in inside
            and id(n) not in annotations
        ):
            raise LeanError(f"{path}:{n.lineno}: `{n.id}` is used outside a function body")

    lines = src.splitlines(keepends=True)
    edits: list[tuple[int, int, list[str]]] = []  # (start line idx, end line idx, replacement)
    for f in functions:
        body = ast.Module(body=f.body, type_ignores=[])
        wanted = [text for _, bound, text in moved if _uses(body, set(bound), annotations)]
        if not wanted:
            continue
        first = f.body[0]
        is_doc = (
            isinstance(first, ast.Expr)
            and isinstance(first.value, ast.Constant)
            and isinstance(first.value.value, str)
        )
        anchor = f.body[1] if is_doc and len(f.body) > 1 else first
        if is_doc and len(f.body) == 1:
            raise LeanError(f"{path}:{f.lineno}: a docstring-only function uses a heavy name")
        if anchor.lineno == f.lineno:
            raise LeanError(f"{path}:{f.lineno}: a one-line function uses a heavy name")
        indent = " " * anchor.col_offset
        at = first.end_lineno if is_doc else anchor.lineno - 1
        edits.append((at, at, [f"{indent}{t}  # only this path needs it (Bobble's lean build)\n" for t in wanted]))
    for node, _, _ in moved:
        edits.append((node.lineno - 1, node.end_lineno, []))
    for start, end, repl in sorted(edits, key=lambda e: (e[0], e[1]), reverse=True):
        lines[start:end] = repl

    out = "".join(lines)
    # An annotation naming a moved import must stay a string (PEP 563).
    named_in_annotation = any(
        isinstance(n, ast.Name) and n.id in names and id(n) in annotations for n in ast.walk(tree)
    )
    if named_in_annotation and "from __future__ import annotations" not in out:
        body = ast.parse(out).body
        doc = body and isinstance(body[0], ast.Expr) and isinstance(getattr(body[0], "value", None), ast.Constant)
        pos = body[0].end_lineno if doc else 0
        out_lines = out.splitlines(keepends=True)
        out_lines.insert(pos, "from __future__ import annotations\n")
        out = "".join(out_lines)
    ast.parse(out)  # still Python
    path.write_text(out, encoding="utf-8")
    return True


MAGEFLOW_TORCH_NOISE = """\
        generator = torch.Generator(device="cpu").manual_seed(int(seed))
        uniform = torch.rand(count, generator=generator, dtype=torch.float64)
        half = torch.from_numpy(target_half)
        probability = ((half + uniform) / 2.0).clamp(1e-6, 1.0 - 1e-6)
        gaussian = torch.special.ndtri(probability).reshape(1, channels, height, width)
        return mx.array(gaussian.to(torch.float32).numpy()).astype(dtype)
"""
MAGEFLOW_NUMPY_NOISE = """\
        # torch's CPU generator and ndtri, in numpy: the same latents, bit for bit
        # (torch_free_noise.py; Bobble's lean build carries no torch).
        uniform = torch_cpu_rand_float64(int(seed), count)
        probability = np.clip((target_half + uniform) / 2.0, 1e-6, 1.0 - 1e-6)
        gaussian = ndtri(probability).reshape(1, channels, height, width)
        return mx.array(gaussian.astype(np.float32)).astype(dtype)
"""


def mageflow_noise(src_root: Path) -> bool:
    creator = src_root / "models" / "mage_flow" / "latent_creator" / "mage_flow_latent_creator.py"
    if not creator.exists():
        return False
    text = creator.read_text(encoding="utf-8")
    if MAGEFLOW_TORCH_NOISE not in text or "\nimport torch\n" not in text:
        raise LeanError(f"{creator}: the Mage-Flow noise is not the code this build replaces")
    text = text.replace(MAGEFLOW_TORCH_NOISE, MAGEFLOW_NUMPY_NOISE)
    text = text.replace(
        "\nimport torch\n",
        "\n\nfrom mflux.models.mage_flow.latent_creator.torch_free_noise import ndtri, torch_cpu_rand_float64\n",
        1,
    )
    if re.search(r"\btorch\.", text):
        raise LeanError(f"{creator}: torch is still used after the noise swap")
    ast.parse(text)
    creator.write_text(text, encoding="utf-8")
    shutil.copyfile(HERE / "torch_free_noise.py", creator.parent / "torch_free_noise.py")
    return True


def _imports_pil_typing(path: Path) -> bool:
    """An actual import of PIL._typing (0.24 only names it in a comment)."""
    for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
        if isinstance(node, ast.Import) and any(a.name.startswith("PIL._typing") for a in node.names):
            return True
        if isinstance(node, ast.ImportFrom) and node.level == 0 and node.module is not None:
            if node.module.startswith("PIL._typing"):
                return True
            if node.module == "PIL" and any(a.name == "_typing" for a in node.names):
                return True
    return False


def drop_requirements(pyproject: Path, cap_pillow: bool = True) -> list[str]:
    text = pyproject.read_text(encoding="utf-8")
    m = re.search(r"^dependencies = \[\n(.*?)^\]", text, re.S | re.M)
    if m is None:
        raise LeanError(f"{pyproject}: no `dependencies = [` block")
    kept, dropped = [], []
    for line in m.group(1).splitlines(keepends=True):
        req = re.match(r'\s*"([A-Za-z0-9._-]+)', line)
        name = req.group(1).lower().replace("_", "-") if req else None
        if name in DROP_REQUIREMENTS:
            dropped.append(line.strip().rstrip(","))
        elif name == "pillow" and cap_pillow and "<" not in line:
            # mflux imports Pillow's private PIL._typing, which in Pillow 13.0.0 imports
            # numbers._IntegralLike, a name no CPython has: every model exited 1 (MEASURED
            # 2026-11-21). The wheel says so itself, so no resolve can pick 13.
            kept.append(re.sub(r'(pillow[^"]*)"', r'\1,<13"', line, count=1))
            print(f"lean: capped {line.strip().rstrip(',')} below 13")
        else:
            kept.append(line)
    if "torch" not in " ".join(dropped):
        raise LeanError(f"{pyproject}: torch was not among the requirements — upstream changed")
    pyproject.write_text(text[: m.start(1)] + "".join(kept) + text[m.end(1) :], encoding="utf-8")
    return dropped


def main(tree: Path) -> None:
    src_root = tree / "src" / "mflux"
    if not src_root.is_dir():
        raise LeanError(f"{tree}: no src/mflux")
    release = src_root / "release"
    if release.is_dir():
        shutil.rmtree(release)
        print("lean: removed mflux/release (the project's own publishing tool)")
    if mageflow_noise(src_root):
        print("lean: Mage-Flow watermark noise now numpy (torch_free_noise.py)")
    for path in sorted(src_root.rglob("*.py")):
        if lazify(path):
            print(f"lean: heavy imports made local in {path.relative_to(src_root)}")
    # Only a release that imports PIL._typing needs Pillow below 13. mflux 0.24 stopped
    # importing it and itself requires pillow>=13: a cap there makes it unresolvable.
    private_pil = any(_imports_pil_typing(p) for p in src_root.rglob("*.py"))
    if not private_pil:
        print("lean: no PIL._typing import here, Pillow left as the release asks")
    for dep in drop_requirements(tree / "pyproject.toml", cap_pillow=private_pil):
        print(f"lean: dropped requirement {dep}")
    # Nothing heavy left at any module's top.
    for path in src_root.rglob("*.py"):
        for node in ast.parse(path.read_text(encoding="utf-8")).body:
            mods = (
                [a.name for a in node.names]
                if isinstance(node, ast.Import)
                else [node.module]
                if isinstance(node, ast.ImportFrom) and node.level == 0 and node.module
                else []
            )
            if any(_heavy(m) for m in mods):
                raise LeanError(f"{path}:{node.lineno}: a heavy import is still at the top")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    try:
        main(Path(sys.argv[1]).resolve())
    except LeanError as err:
        sys.exit(f"lean: {err}")
