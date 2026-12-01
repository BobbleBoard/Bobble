"""Unlimited-SVG (baidu/Unlimited-SVG) on Apple silicon: picture -> SVG on MPS, BF16.

    python usvg_mps.py MODEL_DIR OUT_DIR IMAGE... [--temp T] [--max-new N] [--cap-s S] [--tag TAG]

A REFERENCE PATH ONLY, and a heavy one on a 24 GB Mac: two copies of the 6.7 GB
weights while loading, ~14 GB at the 2048 encoder, and ~4 MB more per generated
token that is never given back (see LoopOrCap). It pushed the Mac into swap
four times on 2026-11-30. Use usvg_llama.py (the GGUF under llama.cpp) for
anything but the authors' 2048 reference. Run it only under
`node scripts/with-lock.mjs heavy -- …`, alone; it refuses to start below 70%
free memory.

The authors ship CUDA-only inference (README: transformers 4.46.3 + torch 2.6, or
vLLM). This is their transformers path with four changes, none of which alters
the arithmetic:

0. An MPS bug worked around: `masked_scatter_` (how the picture's features are
   put into the prompt) does nothing on MPS here; the rows are written by index.
1. Device. Their code calls `.cuda()` on the image mask inside forward(); here a
   tensor's `.cuda()` moves it to MPS, and the inputs are built on MPS.
2. The SAM encoder's global-attention layers, chunked by query rows. At their
   2048 x 2048 input the encoder sees 128 x 128 = 16,384 patches, and the global
   layers build a dense relative-position bias of 12 heads x 16,384 x 16,384
   (6.4 GB in BF16) before one scaled_dot_product_attention. Attention rows are
   independent, so the same bias and the same attention are computed 1,024 query
   rows at a time (~0.4 GB a chunk).
3. A loop stop. Greedy decoding can repeat one block until max_new_tokens
   (30,000 in their README); a run whose last tokens are the same block of >= 16
   tokens four times over is stopped there and marked `loop`, and a wall-clock
   cap marks `cap`.

Everything else is theirs: the picture flattened onto white, padded to 2048 x
2048 on grey (127) with BICUBIC, `<image> SVG:` as the prompt (the "plain"
template), crop_mode off, base_size = image_size = 2048, greedy decoding with
repetition_penalty 1 and no n-gram block (README overrides), or sampling at
--temp T for photos, as their README suggests.

Writes OUT_DIR/<name>.raw.txt, OUT_DIR/<name>.svg (the first complete <svg>…</svg>),
and one JSON line per picture in OUT_DIR/results.jsonl with load/prefill/decode
times, tokens, tok/s and the process's peak physical footprint (proc_pid_rusage,
which counts Metal buffers; RSS does not).
"""
from __future__ import annotations

import ctypes
import json
import os
import re
import subprocess
import sys
import threading
import time
from pathlib import Path
from xml.etree import ElementTree

os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

import torch  # noqa: E402
from PIL import Image, ImageOps  # noqa: E402
from safetensors import safe_open  # noqa: E402
from safetensors.torch import load_file  # noqa: E402
from transformers import AutoModel, AutoTokenizer, StoppingCriteria, StoppingCriteriaList  # noqa: E402
from transformers.generation.streamers import BaseStreamer  # noqa: E402

DEV = torch.device("mps")
torch.Tensor.cuda = lambda self, *a, **k: self.to(DEV)  # their forward() calls .cuda()

# MEASURED 2026-11-30 (torch 2.6.0, M5 Pro): on MPS, `masked_scatter_` into a
# view (their forward: `inputs_embeds[idx].masked_scatter_(mask, features)`)
# changes NOTHING, and out-of-place `masked_scatter` gives the same wrong
# answer, so the picture never reaches the decoder and the model writes
# SVG-shaped noise (first smoke run: "</text>", then `M0 0 0 0` to a loop).
# Writing the rows by index is exact (max diff 0.0 against CPU).
_masked_scatter_ = torch.Tensor.masked_scatter_


def _masked_scatter_rows(self, mask, source):
    if self.device.type != "mps" or self.dim() != 2 or mask.dim() != 2 or mask.shape[-1] != 1:
        return _masked_scatter_(self, mask, source)
    rows = mask[:, 0].nonzero().squeeze(1)
    self[rows] = source.reshape(-1, self.shape[1])[: rows.numel()].to(self.dtype)
    return self


torch.Tensor.masked_scatter_ = _masked_scatter_rows

_libc = ctypes.CDLL("/usr/lib/libSystem.B.dylib")


class _R(ctypes.Structure):
    _fields_ = [("u", ctypes.c_uint8 * 16)] + [(n, ctypes.c_uint64) for n in "a b c d e f g fp".split()] + [
        ("r", ctypes.c_uint64 * 40)
    ]


def footprint_gb() -> float:
    r = _R()
    ok = _libc.proc_pid_rusage(os.getpid(), 4, ctypes.byref(r)) == 0
    return r.fp / 1024**3 if ok else 0.0


def free_pct() -> int:
    out = subprocess.run(["sysctl", "-n", "kern.memorystatus_level"], capture_output=True, text=True).stdout
    return int(out.strip() or 100)


class Peak:
    """Samples this process's physical footprint every 0.2 s; reset per picture."""

    def __init__(self) -> None:
        self.value = 0.0
        threading.Thread(target=self._run, daemon=True).start()

    def _run(self) -> None:
        while True:
            self.value = max(self.value, footprint_gb())
            time.sleep(0.2)

    def reset(self) -> None:
        self.value = footprint_gb()


def chunked_sam_attention(attn_cls, rel_pos_fn, rows: int = 1024):
    def forward(self, x: torch.Tensor) -> torch.Tensor:
        B, H, W, _ = x.shape
        qkv = self.qkv(x).reshape(B, H * W, 3, self.num_heads, -1).permute(2, 0, 3, 1, 4)
        q, k, v = qkv.reshape(3, B * self.num_heads, H * W, -1).unbind(0)
        if not self.use_rel_pos:
            q = q.view(B, self.num_heads, H * W, -1)
            k = k.view(B, self.num_heads, H * W, -1)
            v = v.view(B, self.num_heads, H * W, -1)
            x = torch.nn.functional.scaled_dot_product_attention(q, k, v)
        else:
            rel_h, rel_w = rel_pos_fn(q, self.rel_pos_h, self.rel_pos_w, (H, W), (H, W))
            q = q.view(B, self.num_heads, H * W, -1)
            k = k.view(B, self.num_heads, H * W, -1)
            v = v.view(B, self.num_heads, H * W, -1)
            rel_h = rel_h.view(B, self.num_heads, rel_h.size(1), rel_h.size(2), rel_h.size(3))
            rel_w = rel_w.view(B, self.num_heads, rel_w.size(1), rel_w.size(2), rel_w.size(3))
            outs = []
            for s in range(0, H * W, rows):
                e = min(H * W, s + rows)
                bias = (rel_h[:, :, s:e] + rel_w[:, :, s:e]).view(B, self.num_heads, e - s, H * W)
                outs.append(torch.nn.functional.scaled_dot_product_attention(q[:, :, s:e], k, v, attn_mask=bias))
            x = torch.cat(outs, dim=2)
        x = x.view(B, self.num_heads, H, W, -1).permute(0, 2, 3, 1, 4).reshape(B, H, W, -1)
        return self.proj(x)

    attn_cls.forward = forward


class Clock(BaseStreamer):
    """Counts generated tokens and stamps the first one (the prompt is put() first)."""

    def __init__(self) -> None:
        self.prompt_seen = False
        self.first = None
        self.n = 0

    def put(self, value) -> None:
        if not self.prompt_seen:
            self.prompt_seen = True
            return
        if self.first is None:
            self.first = time.time()
        self.n += int(value.numel())

    def end(self) -> None:
        pass


class LoopOrCap(StoppingCriteria):
    """Stops a loop, the wall-clock cap, or a footprint over `mem_cap_gb`.

    MEASURED 2026-11-30 (second smoke run, 1,612 tokens): without releasing
    the MPS allocator's cache the footprint grew with every token to 31 GB on a
    24 GB Mac (the KV cache grows by concatenation, and each freed block of the
    old size stays cached), and the Mac swapped at up to 12k pages/s. The
    freeze guard did not act: a python from a scratchpad venv is not one of
    its workloads. So the cache is released every 32 tokens, and the run stops
    itself (`mem`) rather than push the machine: when the Mac's free memory
    (kern.memorystatus_level, the figure memory_pressure prints) falls under
    `min_free_pct`, or the footprint passes `mem_cap_gb`. (A 15 GB footprint
    cap alone was wrong: after the first picture the footprint stays ~15.6 GB
    with the cache released while the Mac is 75% free, and seven pictures
    stopped at their first token.)
    """

    def __init__(self, prompt_len: int, cap_s: float, mem_cap_gb: float, min_free_pct: int = 20) -> None:
        self.prompt_len = prompt_len
        self.deadline = time.time() + cap_s
        self.mem_cap_gb = mem_cap_gb
        self.min_free_pct = min_free_pct
        self.reason = None

    def __call__(self, input_ids, scores, **kwargs) -> bool:
        ids = input_ids[0, self.prompt_len :].tolist()
        n = len(ids)
        if time.time() > self.deadline:
            self.reason = "cap"
            return True
        if n % 32 == 1:
            torch.mps.empty_cache()
            if footprint_gb() > self.mem_cap_gb or free_pct() < self.min_free_pct:
                self.reason = f"mem (free {free_pct()}%, footprint {footprint_gb():.1f} GB)"
                return True
        if n >= 64 and n % 32 == 0:
            for p in range(16, min(400, n // 4) + 1):
                if ids[-p:] == ids[-2 * p : -p] == ids[-3 * p : -2 * p] == ids[-4 * p : -3 * p]:
                    self.reason = f"loop(period {p})"
                    return True
        return False


def flatten_alpha(image: Image.Image) -> Image.Image:
    if image.mode not in ("RGBA", "LA", "PA") and "transparency" not in image.info:
        return image.convert("RGB")
    rgba = image.convert("RGBA")
    white = Image.new("RGB", rgba.size, (255, 255, 255))
    white.paste(rgba, mask=rgba.getchannel("A"))
    return white


def main() -> None:
    args = sys.argv[1:]

    def opt(name: str, default: str) -> str:
        if name in args:
            i = args.index(name)
            v = args[i + 1]
            del args[i : i + 2]
            return v
        return default

    temp = float(opt("--temp", "0"))
    max_new = int(opt("--max-new", "30000"))
    cap_s = float(opt("--cap-s", "1500"))
    mem_cap = float(opt("--mem-cap-gb", "20"))
    tag = opt("--tag", "")
    carry_s = float(opt("--carry-s", "0"))
    resume = "--resume" in args
    if resume:
        args.remove("--resume")
    model_dir, out_dir, images = args[0], Path(args[1]), args[2:]
    out_dir.mkdir(parents=True, exist_ok=True)
    if free_pct() < 70:
        sys.exit(f"usvg_mps: only {free_pct()}% of memory is free; this load needs a quiet Mac (>= 70%)")
    peak = Peak()

    t0 = time.time()
    tok = AutoTokenizer.from_pretrained(model_dir, trust_remote_code=True)
    options: dict = {"low_cpu_mem_usage": True}
    weights = list(Path(model_dir).glob("model*.safetensors"))
    if len(weights) == 1:
        with safe_open(weights[0], framework="pt", device="cpu") as shard:
            if shard.metadata() is None:
                # The file carries no metadata, which transformers refuses to read
                # itself, so the state dict is handed in, as the authors' README
                # does: onto the CPU, low_cpu_mem_usage=False, then moved to MPS —
                # two copies while it loads (MEASURED 2026-11-30: the Mac went
                # from ~80% to 34% free in seconds, freeze-guard log 05:26Z).
                # TRIED AND WORSE: load_file(device="mps") with
                # low_cpu_mem_usage=True failed in transformers on the missing
                # metadata ('NoneType' … 'get') after the process had reached a
                # 19.5 GB footprint in 11.7 s; the Mac hit 0% free and the guard
                # killed it (07:56Z). Do not retry that here.
                options = {"low_cpu_mem_usage": False, "state_dict": load_file(weights[0])}
    model = AutoModel.from_pretrained(
        model_dir, trust_remote_code=True, use_safetensors=True, torch_dtype=torch.bfloat16,
        attn_implementation="eager", **options,
    ).eval().to(DEV)
    options.clear()
    mod = sys.modules[type(model).__module__]
    enc = sys.modules[type(model.model.sam_model).__module__]
    chunked_sam_attention(type(model.model.sam_model.blocks[0].attn), enc.add_decomposed_rel_pos)
    load_s = time.time() - t0
    pos = model.model.vision_model.embeddings.position_ids
    print(json.dumps({"loaded_s": round(load_s, 1), "footprint_gb": round(footprint_gb(), 2),
                      "clip_position_ids_ok": bool((pos[0].cpu() == torch.arange(pos.shape[-1])).all())}), flush=True)

    size = 2048
    for img_path in images:
        name = Path(img_path).stem + (f".{tag}" if tag else "")
        peak.reset()
        t_start = time.time()
        with Image.open(img_path) as im:
            prepared = ImageOps.pad(flatten_alpha(ImageOps.exif_transpose(im)), (size, size),
                                    method=Image.Resampling.BICUBIC, color=(127, 127, 127))
        # infer(): crop_mode=False, base_size = image_size = 2048, prompt "<image> SVG:".
        conversation = [{"role": "<|User|>", "content": "<image> SVG:", "images": [img_path]},
                        {"role": "<|Assistant|>", "content": ""}]
        prompt = mod.format_messages(conversations=conversation, sft_format="plain", system_prompt="")
        transform = mod.BasicImageTransform(mean=(0.5, 0.5, 0.5), std=(0.5, 0.5, 0.5), normalize=True)
        image_token_id = 128815
        splits = prompt.split("<image>")
        ids: list[int] = []
        mask: list[bool] = []
        for text in splits[:-1]:
            t = mod.text_encode(tok, text, bos=False, eos=False)
            ids += t
            mask += [False] * len(t)
            global_view = ImageOps.pad(prepared, (size, size), color=tuple(int(x * 255) for x in transform.mean))
            images_ori = transform(global_view).to(torch.bfloat16).unsqueeze(0)
            nq = -(-(size // 16) // 4)
            img_tokens = ([image_token_id] * nq + [image_token_id]) * nq + [image_token_id]
            ids += img_tokens
            mask += [True] * len(img_tokens)
        t = mod.text_encode(tok, splits[-1], bos=False, eos=False)
        ids = [0] + ids + t
        mask = [False] + mask + [False] * len(t)
        prompt_len = len(ids)
        # A SEGMENT (see usvg_seg.py): the tokens an earlier process generated
        # before its memory guard stopped it are read back after the prompt, and
        # greedy decoding goes on from there.
        ids_file = out_dir / f"{name}.ids.json"
        prefix: list[int] = json.loads(ids_file.read_text()) if resume and ids_file.exists() else []
        ids = ids + prefix
        mask = mask + [False] * len(prefix)
        input_ids = torch.LongTensor(ids).unsqueeze(0).to(DEV)
        seq_mask = torch.tensor(mask, dtype=torch.bool).unsqueeze(0).to(DEV)
        images_crop = torch.zeros((1, 3, size, size))
        spatial = torch.tensor([[1, 1]], dtype=torch.long)

        clock = Clock()
        stop = LoopOrCap(prompt_len, cap_s, mem_cap)
        gen = dict(max_new_tokens=max(1, max_new - len(prefix)), no_repeat_ngram_size=0, repetition_penalty=1.0,
                   eos_token_id=tok.eos_token_id, use_cache=True, streamer=clock,
                   stopping_criteria=StoppingCriteriaList([stop]))
        if temp > 0:
            gen.update(do_sample=True, temperature=temp, top_p=1.0, top_k=0)
        else:
            gen.update(do_sample=False)
        with torch.no_grad():
            out = model.generate(input_ids, images=[(images_crop.to(DEV), images_ori.to(DEV))],
                                 images_seq_mask=seq_mask, images_spatial_crop=spatial, **gen)
        t_end = time.time()
        seg_new = out[0, input_ids.shape[1]:].tolist()
        new = prefix + seg_new
        ids_file.write_text(json.dumps(new))
        raw = tok.decode(new)
        ended_eos = len(new) > 0 and new[-1] == tok.eos_token_id
        raw = raw.removesuffix("<｜end▁of▁sentence｜>").strip()
        (out_dir / f"{name}.raw.txt").write_text(raw, encoding="utf-8")
        m = re.search(r"<svg\b.*?</svg>", raw, re.DOTALL)
        valid = False
        if m is not None:
            svg = m.group()
            try:
                ElementTree.fromstring(svg)
                valid = True
            except ElementTree.ParseError:
                pass
            (out_dir / f"{name}.svg").write_text(svg, encoding="utf-8")
        first = clock.first or t_end
        decode_s = max(1e-6, t_end - first)
        row = {
            "image": Path(img_path).name, "name": name, "quant": "BF16", "device": "mps",
            "temp": temp, "prompt_tokens": prompt_len, "tokens": len(new), "segment_tokens": len(seg_new),
            "resumed_from": len(prefix),
            "stop": stop.reason or ("eos" if ended_eos else ("max" if len(new) >= max_new else "other")),
            "svg_complete": m is not None, "xml_valid": valid,
            "prefill_s": round(first - t_start, 2), "decode_s": round(decode_s, 1),
            "tok_s": round(max(0, clock.n - 1) / decode_s, 1), "total_s": round(carry_s + t_end - t_start, 1),
            "peak_gb": round(peak.value, 2), "load_s": round(load_s, 1),
        }
        with (out_dir / "results.jsonl").open("a") as f:
            f.write(json.dumps(row) + "\n")
        print(json.dumps(row), flush=True)
        torch.mps.empty_cache()


if __name__ == "__main__":
    main()
