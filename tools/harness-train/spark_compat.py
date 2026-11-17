"""Spark-X2.6 under transformers 5.x, trained fast. Import before loading the model.

Both pieces are taken from the RealTimeLLM project's SparkVL (spark_vl/model.py on
the training box), which measured them; credited there.

1. RoPE validation. Spark pins transformers 4.57.1 and computes RoPE itself from a
   per-layer-type `rope_parameters` dict. transformers 5.x validates that dict on
   config init and misreads it ('float' object has no attribute 'get'); the strict
   dataclass decorator also captured the validator, so the class list is patched
   too. Skipped for spark2_5 only.

2. Attention. Spark's remote code uses eager attention, which materialises an
   L x L matrix per head (~16 GB at 16k tokens). For training passes (batch 1,
   q_len == k_len, no padding) this routes full-attention layers to SDPA's causal
   flash kernel and the 27 sliding-window layers to FlexAttention with a
   block-sparse 512-token window mask, with small tiles (head_dim 256 overflows the
   3090 Ti's shared memory at the default flex block sizes). Measured there at 8k
   tokens, fwd+bwd per layer: 0.43 s -> 0.065 s (full) / 0.020 s (sliding), same
   outputs to bf16 rounding. Anything else keeps the exact masked path.
"""
from __future__ import annotations

import os
import sys

import torch
import torch.nn.functional as F


def allow_spark_rope() -> None:
    from transformers import modeling_rope_utils as R

    if not hasattr(R, "RotaryEmbeddingConfigMixin"):
        return
    orig = R.RotaryEmbeddingConfigMixin.validate_rope
    if getattr(orig, "_spark_ok", False):
        return

    def validate_rope(self):
        if getattr(self, "model_type", None) == "spark2_5":
            return None
        return orig(self)

    validate_rope._spark_ok = True
    R.RotaryEmbeddingConfigMixin.validate_rope = validate_rope
    from transformers import PreTrainedConfig

    PreTrainedConfig.__class_validators__ = [validate_rope if v is orig else v for v in PreTrainedConfig.__class_validators__]


_FLEX = None
_BLOCK_MASKS: dict = {}


def _sliding_block_mask(L, W, device):
    from torch.nn.attention.flex_attention import create_block_mask

    key = (L, W, str(device))
    if key not in _BLOCK_MASKS:
        if len(_BLOCK_MASKS) > 256:
            _BLOCK_MASKS.clear()
        _BLOCK_MASKS[key] = create_block_mask(
            lambda b, h, q, k: (q >= k) & (q - k < W), None, None, L, L, device=device, _compile=True
        )
    return _BLOCK_MASKS[key]


def sdpa_attention_forward(module, query, key, value, attention_mask=None, scaling=None, dropout=0.0, **kw):
    global _FLEX
    L = query.shape[-2]
    if os.environ.get("SPARK_FAST_ATTN", "1") == "1" and L == key.shape[-2] and query.shape[0] == 1 and dropout == 0.0 and L > 1:
        W = getattr(module, "sliding_window", None)
        if W is not None and L > W:
            if _FLEX is None:
                from torch.nn.attention.flex_attention import flex_attention

                _FLEX = torch.compile(flex_attention)
            out = _FLEX(
                query, key, value, block_mask=_sliding_block_mask(L, W, query.device), enable_gqa=True, scale=scaling,
                kernel_options={"BLOCK_M": 32, "BLOCK_N": 32, "num_stages": 1, "BLOCK_M1": 16, "BLOCK_N1": 32, "BLOCK_M2": 32, "BLOCK_N2": 16},
            )
            return out, None
        out = F.scaled_dot_product_attention(query, key, value, is_causal=True, scale=scaling, enable_gqa=True)
        return out, None
    n_rep = module.num_key_value_groups
    if n_rep > 1:
        key = key.repeat_interleave(n_rep, dim=1)
        value = value.repeat_interleave(n_rep, dim=1)
    mask = None
    if attention_mask is not None:
        mask = attention_mask[:, :, :, : key.shape[-2]]
        if mask.dtype != torch.bool:
            mask = mask.to(query.dtype)
    out = F.scaled_dot_product_attention(query, key, value, attn_mask=mask, dropout_p=dropout, scale=scaling)
    return out, None


def install_fast_attention(model) -> str:
    """Swap the loaded model's eager attention for the routed SDPA/Flex one.
    Call after loading and before the first forward (compiled regions trace lazily)."""
    base = model
    for attr in ("get_base_model",):
        if hasattr(base, attr):
            base = getattr(base, attr)()
    name = type(base).__module__
    mod = sys.modules[name]
    if not hasattr(mod, "eager_attention_forward"):
        raise RuntimeError(f"{name} has no eager_attention_forward to replace")
    mod.eager_attention_forward = sdpa_attention_forward
    return name


def allow_spark_tied_weights() -> None:
    """Spark's remote code lists its tied weights as a list (transformers 4.57);
    transformers 5 expects {target: source}. Its output layer is tied to the input
    embedding (`model.embedding.weight`). Unsloth repairs this when it loads the
    model for training; a plain load (the merge) needs it here."""
    from transformers import modeling_utils as MU

    orig = MU.PreTrainedModel.get_expanded_tied_weights_keys
    if getattr(orig, "_spark_ok", False):
        return

    def patched(self, *a, **k):
        tw = getattr(type(self), "_tied_weights_keys", None)
        if isinstance(tw, list) and getattr(getattr(self, "config", None), "model_type", "") == "spark2_5":
            type(self)._tied_weights_keys = {name: "model.embedding.weight" for name in tw}
        return orig(self, *a, **k)

    patched._spark_ok = True
    MU.PreTrainedModel.get_expanded_tied_weights_keys = patched


allow_spark_rope()
allow_spark_tied_weights()
