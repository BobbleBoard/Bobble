"""A glTF whose colour is COLOR_0 beside a material keeps that colour on load.

MEASURED 2026-11-17 on Idol: ComfyUI's SplatToMesh writes COLOR_0 and an unlit
material on the same primitive. trimesh reads that as TextureVisuals, and the
retopo worker's `load_concatenated` (force='mesh') dropped the colour, so the
quad mesh came out uncoloured. The file here is that shape, built by hand: one
triangle, a red, a green and a blue corner, an unlit material.
"""

from __future__ import annotations

from _skip import Skip

try:
    import numpy as np
    import trimesh  # noqa: F401
except ImportError as e:  # pragma: no cover
    raise Skip(f"needs the meshtools venv ({e})")

import json
import struct
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "workers"))
from _meshprep import load_concatenated  # noqa: E402
from _texbake import vertex_colour_source  # noqa: E402


def _glb_with_colour_and_material(path: Path) -> None:
    pos = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0]], dtype=np.float32)
    col = np.array([[1, 0, 0, 1], [0, 1, 0, 1], [0, 0, 1, 1]], dtype=np.float32)  # linear
    idx = np.array([0, 1, 2], dtype=np.uint16)
    blob = pos.tobytes() + col.tobytes() + idx.tobytes() + b"\x00\x00"  # pad to 4
    gltf = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "COLOR_0": 1}, "indices": 2, "material": 0}]}],
        "materials": [{
            "pbrMetallicRoughness": {"baseColorFactor": [1, 1, 1, 1], "metallicFactor": 0, "roughnessFactor": 1},
            "extensions": {"KHR_materials_unlit": {}},
            "doubleSided": True,
        }],
        "extensionsUsed": ["KHR_materials_unlit"],
        "buffers": [{"byteLength": len(blob)}],
        "bufferViews": [
            {"buffer": 0, "byteOffset": 0, "byteLength": 36},
            {"buffer": 0, "byteOffset": 36, "byteLength": 48},
            {"buffer": 0, "byteOffset": 84, "byteLength": 6},
        ],
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": 3, "type": "VEC3", "min": [0, 0, 0], "max": [1, 1, 0]},
            {"bufferView": 1, "componentType": 5126, "count": 3, "type": "VEC4"},
            {"bufferView": 2, "componentType": 5123, "count": 3, "type": "SCALAR"},
        ],
    }
    js = json.dumps(gltf).encode()
    js += b" " * (-len(js) % 4)
    body = struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(blob), 0x004E4942) + blob
    path.write_bytes(struct.pack("<III", 0x46546C67, 2, 12 + len(body)) + body)


def test_colour_beside_a_material_survives_the_load():
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / "splatmesh.glb"
        _glb_with_colour_and_material(f)
        mesh = load_concatenated(str(f))
        assert mesh.visual.kind == "vertex", mesh.visual.kind
        srgb = vertex_colour_source(mesh)
        assert srgb is not None
        # Each corner keeps its own channel (linear 1.0 is sRGB 255 too).
        order = np.argsort(np.asarray(mesh.vertices)[:, 0] + 2 * np.asarray(mesh.vertices)[:, 1])
        assert srgb[order].tolist() == [[255, 0, 0], [0, 255, 0], [0, 0, 255]], srgb.tolist()


def test_a_textured_mesh_is_left_alone():
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / "plain.glb"
        trimesh.creation.box().export(str(f))
        mesh = load_concatenated(str(f))
        assert vertex_colour_source(mesh) is None
