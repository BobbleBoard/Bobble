"""
Make the Qwen-Image 2.1 folder Bobble draws AND edits with, from the official release.

    uv run --no-project --python 3.12 --with mflux==0.24.0 \
        python qwen21_export.py --source <release folder> --dest <folder>

THE RECIPE is the one the words-in-pictures benchmark chose (2026-09-20, see the catalog
entry): the 7B diffusion transformer at 4 bits, the Qwen3-VL-8B encoder at 8 bits, the
VAE as released. A 4-bit encoder flipped one letter in ten; the DiT at 4 bits renders what
it is told. The encoder here is the WHOLE Qwen3-VL — language model, vision tower and its
generation head — because editing reads the picture through the vision tower, and the
text-only export from before (mflux-save on the 0.19 port) dropped it.

Nothing from that older folder is reused. Its VAE lacks the per-frame time_conv layers the
edit loader checks for, and its transformer quantized the modulation, time-embedding and
output-norm layers that mflux 0.24 keeps in full precision (MEASURED 2026-11-25: both refused
by the loader's checkpoint validation). The release is fetched whole, once, and removed after.

ONE SHARD AT A TIME. mflux's own save keeps every quantized tensor in memory until the
last shard is written: MEASURED on a 24 GB Mac, the encoder alone took free memory from
75% to 29% and the machine to 30k swapped pages a second, and the freeze guard killed it.
Here each shard is computed, written and released before the next is read.

The saved encoder is labelled 4-bit like the transformer: mflux refuses components with
different labels, and reads each layer's real width from its stored shape anyway.
"""

import argparse
import json
import shutil
import sys
from pathlib import Path

ENCODER_BITS = 8
DIT_BITS = 4
GROUP = 64
SHARD_BYTES = 1 << 30


def te8_predicate(base):
    """The stock predicate, with every eligible text/vision-encoder layer at 8 bits."""

    def predicate(path, module, *rest):
        if not base(path, module):
            return False
        if path.startswith(("language_model.", "visual.", "lm_head")):
            return {"bits": ENCODER_BITS, "group_size": GROUP}
        return True

    return predicate


def copy_small(source: Path, dest: Path) -> None:
    for rel in ("model_index.json", "scheduler/scheduler_config.json"):
        if (source / rel).exists():
            (dest / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source / rel, dest / rel)
    proc = dest / "processor"
    proc.mkdir(parents=True, exist_ok=True)
    for f in (source / "processor").iterdir():
        if f.is_file():
            shutil.copy2(f, proc / f.name)


def stream_save(params: dict, out: Path, label_bits: int, dtype=None) -> None:
    """Write `params` (name -> lazy array) as mflux shards, evaluating and freeing one at a time."""
    import mlx.core as mx
    from mflux.utils.version_util import VersionUtil

    out.mkdir(parents=True, exist_ok=True)
    meta = {"quantization_level": str(label_bits), "mflux_version": VersionUtil.get_mflux_version()}
    names = list(params.keys())
    shards, current, size = [], [], 0
    for name in names:
        n = params[name].nbytes
        if current and size + n > SHARD_BYTES:
            shards.append(current)
            current, size = [], 0
        current.append(name)
        size += n
    if current:
        shards.append(current)
    weight_map = {}
    for i, keys in enumerate(shards):
        shard = {k: params.pop(k) for k in keys}
        if dtype is not None:
            shard = {k: v.astype(dtype) if mx.issubdtype(v.dtype, mx.floating) else v for k, v in shard.items()}
        mx.eval(list(shard.values()))
        mx.save_safetensors(str(out / f"{i}.safetensors"), shard, meta)
        for k in keys:
            weight_map[k] = f"{i}.safetensors"
        del shard
        mx.clear_cache()
        print(f"  {out.name}: shard {i + 1}/{len(shards)}", flush=True)
    (out / "model.safetensors.index.json").write_text(json.dumps({"metadata": meta, "weight_map": weight_map}, indent=2))


def export_component(source: Path, dest: Path, name: str) -> None:
    """Load one component from the release at the recipe's widths and stream it to dest/name."""
    from mlx.utils import tree_flatten
    from mflux.models.qwen21.model.qwen21_text_encoder.text_encoder import QwenImage21TextEncoder
    from mflux.models.qwen21.model.qwen21_transformer.qwen_image21_transformer import QwenImage21Transformer
    from mflux.models.qwen21.model.qwen21_vae.vae import QwenImage21VAE
    from mflux.models.qwen21.qwen21_initializer import Qwen21Initializer
    from mflux.models.qwen21.weights.qwen_image21_weight_definition import QwenImage21WeightDefinition as D
    from mflux.models.common.weights.loading.safetensors_reader import SafetensorsReader

    class One(D):
        @staticmethod
        def get_components():
            return [c for c in D.get_components() if c.name == name]

    config = json.loads((source / name / "config.json").read_text())
    build = {"text_encoder": QwenImage21TextEncoder, "transformer": QwenImage21Transformer, "vae": QwenImage21VAE}

    class Holder:
        pass

    holder = Holder()
    setattr(holder, name, build[name](config))
    # The label is the transformer's 4; the predicate puts the encoder's layers at 8; the VAE
    # skips quantization and is written in the dtype the release stores it in.
    Qwen21Initializer.load_components(holder, source, One, DIT_BITS, validate=True)
    params = dict(tree_flatten(getattr(holder, name).parameters()))
    delattr(holder, name)
    dtype = SafetensorsReader.stored_float_dtype(source / "vae") if name == "vae" else None
    stream_save(params, dest / name, DIT_BITS, dtype)
    (dest / name / "config.json").write_text(json.dumps(config, indent=2))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", required=True, help="the official Qwen/Qwen-Image-2.1 files")
    ap.add_argument("--dest", required=True)
    args = ap.parse_args()
    source, dest = Path(args.source), Path(args.dest)

    import mlx.core as mx
    from mflux.models.qwen21.weights.qwen_image21_weight_definition import QwenImage21WeightDefinition as D

    D.quantization_predicate = staticmethod(te8_predicate(D.quantization_predicate))
    # MLX keeps freed buffers for reuse; on a shared 24 GB machine they are the
    # difference between a fitting export and a swapping one.
    mx.set_cache_limit(256 << 20)

    # Write beside the destination and move in at the end: a half-written folder is
    # never the one the app finds.
    work = dest.with_name(dest.name + ".partial")
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True)
    export_component(source, work, "text_encoder")
    export_component(source, work, "vae")
    export_component(source, work, "transformer")
    copy_small(source, work)
    if dest.exists():
        shutil.rmtree(dest)
    work.rename(dest)
    print(f"EXPORTED {dest}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
