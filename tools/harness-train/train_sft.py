"""SFT of a harness LoRA with Unsloth (the 3090 Ti box).

The user (2026-11-16): "use unsloth over peft and other such optimizations to get
full value out of the gpu." Unsloth loads the model, adds the LoRA, and brings
its gradient checkpointing and memory savings; a 4B in bf16 with r=32 on every
linear fits a 24 GB card at 16K tokens.

Training text is rendered with the MODEL'S OWN chat template, the one llama-server
uses, so a sample is byte-for-byte what the model will see at runtime. Loss falls
only on the assistant's tokens: each assistant turn's span is found by rendering
the conversation up to it (with the generation prompt) and up to its end — the
template keeps every earlier turn's reasoning, so each prefix is exactly what the
server sent for that step.

    venv/bin/python train_sft.py --model models/spark-x2.6-4b --data data.jsonl --out runs/pilot
"""
from __future__ import annotations

import argparse
import json
import math
import os
import random
import time

os.environ.setdefault("HF_HOME", "/data/bobble-train/hf")
os.environ.setdefault("UNSLOTH_RETURN_LOGITS", "0")

import torch  # noqa: E402

import spark_compat  # noqa: E402  (RoPE validation + fast attention for Spark)
from unsloth import FastLanguageModel  # noqa: E402


def render(tok, messages, tools, gen=False):
    return tok.apply_chat_template(messages, tools=tools, tokenize=False, add_generation_prompt=gen)


def encode(tok, sample, max_len):
    """input_ids and labels (-100 off the assistant's own tokens), or None if too long."""
    msgs, tools = sample["messages"], sample.get("tools")
    full = render(tok, msgs, tools)
    ids = tok(full, add_special_tokens=False)["input_ids"]
    if len(ids) > max_len:
        return None  # over-length samples are dropped, never truncated
    labels = [-100] * len(ids)
    for i, m in enumerate(msgs):
        if m["role"] != "assistant":
            continue
        # A step that MAKES a mistake is context only, never decoded; the step that fixes
        # it is trained (the user, 2026-11-17: "mistakes are only trained to be prefilled
        # never decoded, fixing mistakes is always trained to be decoded"). The labeller
        # sets train: false from checks the model never saw.
        if m.get("train") is False:
            continue
        before = render(tok, msgs[:i], tools, gen=True)
        through = render(tok, msgs[: i + 1], tools)
        if not through.startswith(before):
            # A turn with no reasoning renders without the <think> the generation
            # prompt opens with: start the span at the turn's own header instead.
            before = render(tok, msgs[:i], tools)
            assert through.startswith(before), f"template not prefix-stable at turn {i}"
        a = len(tok(before, add_special_tokens=False)["input_ids"])
        b = len(tok(through, add_special_tokens=False)["input_ids"])
        for j in range(a, min(b, len(ids))):
            labels[j] = ids[j]
    if not full.startswith(render(tok, msgs[:1], tools)):
        raise ValueError("the system block is not a prefix of the conversation")
    return {"input_ids": ids, "labels": labels}


def _causal_parts(model):
    """(the CausalLM, its decoder) through a PEFT wrapper."""
    causal = model
    if hasattr(causal, "base_model") and hasattr(causal.base_model, "model"):
        causal = causal.base_model.model
    return causal, causal.model


def sparse_loss(model, ids, lab, chunk=1024):
    """Cross-entropy at the TRAINED positions only, a chunk at a time, each chunk
    recomputed in backward. The full logits of a 9k-token sample are 131,072 wide
    and fp32 — 4.3 GB, and what ran the first pilot out of memory at step 10 —
    while only about a quarter of the positions carry a label."""
    from torch.utils.checkpoint import checkpoint

    causal, inner = _causal_parts(model)
    h = inner(input_ids=ids, use_cache=False).last_hidden_state[0]
    tgt = lab[0, 1:]
    pos = (tgt != -100).nonzero(as_tuple=True)[0]
    if len(pos) == 0:
        return h.sum() * 0.0, 0
    hs, y = h[pos], tgt[pos]
    W = causal.model.embedding.weight if getattr(causal.config, "tie_word_embeddings", False) else causal.lm_head.weight

    def ce(hc, yc):
        return torch.nn.functional.cross_entropy(torch.nn.functional.linear(hc, W).float(), yc, reduction="sum")

    total = None
    for a in range(0, len(pos), chunk):
        part = checkpoint(ce, hs[a : a + chunk], y[a : a + chunk], use_reentrant=False)
        total = part if total is None else total + part
    return total / len(pos), len(pos)


def pad_to_bucket(d, bucket, pad_id):
    """Round a sample's length up to a bucket: padding AFTER the content cannot
    change any earlier token under causal attention and carries no loss, and
    FlexAttention compiles once per length instead of once per sample."""
    n = len(d["input_ids"])
    m = ((n + bucket - 1) // bucket) * bucket
    return {"input_ids": d["input_ids"] + [pad_id] * (m - n), "labels": d["labels"] + [-100] * (m - n)}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--data", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--max-len", type=int, default=16384)
    ap.add_argument("--rank", type=int, default=32)
    ap.add_argument("--lr", type=float, default=1e-4)
    ap.add_argument("--epochs", type=float, default=2.0)
    ap.add_argument("--accum", type=int, default=8)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--bucket", type=int, default=512, help="round lengths up to this (fewer attention compiles)")
    ap.add_argument("--check-only", action="store_true", help="render and mask, report, train nothing")
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    random.seed(args.seed)
    torch.manual_seed(args.seed)

    if args.check_only:
        from transformers import AutoTokenizer

        model, tok = None, AutoTokenizer.from_pretrained(args.model, trust_remote_code=True)
    else:
        model, tok = FastLanguageModel.from_pretrained(
        args.model, max_seq_length=args.max_len, dtype=torch.bfloat16, load_in_4bit=False, trust_remote_code=True
    )
    if model is not None and getattr(model.config, "model_type", "") == "spark2_5":
        print("fast attention:", spark_compat.install_fast_attention(model))
    samples = [json.loads(l) for l in open(args.data) if l.strip()]
    data, dropped = [], 0
    for s in samples:
        e = encode(tok, s, args.max_len)
        if e is None:
            dropped += 1
            continue
        data.append(e)
    trained = sum(sum(1 for x in d["labels"] if x != -100) for d in data)
    total = sum(len(d["input_ids"]) for d in data)
    report = {"samples": len(data), "dropped_over_length": dropped, "tokens": total, "trained_tokens": trained,
              "max_len_seen": max((len(d["input_ids"]) for d in data), default=0)}
    print(json.dumps(report))
    json.dump(report, open(os.path.join(args.out, "data_report.json"), "w"), indent=2)
    if args.check_only:
        d = data[0]
        shown = "".join(
            ("[[" if (i == 0 or d["labels"][i - 1] == -100) and l != -100 else "")
            + tok.decode([t])
            + ("]]" if l != -100 and (i + 1 == len(d["labels"]) or d["labels"][i + 1] == -100) else "")
            for i, (t, l) in enumerate(zip(d["input_ids"], d["labels"]))
        )
        open(os.path.join(args.out, "masked_example.txt"), "w").write(shown)
        return

    model = FastLanguageModel.get_peft_model(
        model,
        r=args.rank,
        lora_alpha=args.rank,
        lora_dropout=0.0,
        bias="none",
        # Every linear of the language model, Spark's per-head attention gate (g_proj) included.
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "g_proj", "gate_proj", "up_proj", "down_proj"],
        use_gradient_checkpointing="unsloth",
        random_state=args.seed,
    )
    params = [p for p in model.parameters() if p.requires_grad]
    print("trainable params:", sum(p.numel() for p in params))
    opt = torch.optim.AdamW(params, lr=args.lr, weight_decay=0.0, betas=(0.9, 0.99))
    steps_total = math.ceil(len(data) * args.epochs / args.accum)
    warm = max(1, int(0.03 * steps_total))
    sched = torch.optim.lr_scheduler.LambdaLR(
        opt, lambda s: min(1.0, (s + 1) / warm) * 0.5 * (1 + math.cos(math.pi * min(1.0, s / max(1, steps_total))))
    )
    model.train()
    log = open(os.path.join(args.out, "train_log.jsonl"), "w")
    step, micro, t0 = 0, 0, time.time()
    order = []
    while len(order) < len(data) * args.epochs:
        perm = list(range(len(data)))
        random.shuffle(perm)
        order += perm
    order = order[: int(len(data) * args.epochs)]
    acc_loss, acc_tok = 0.0, 0
    for idx in order:
        d = pad_to_bucket(data[idx], args.bucket, tok.pad_token_id if tok.pad_token_id is not None else 0)
        ids = torch.tensor([d["input_ids"]], device="cuda")
        lab = torch.tensor([d["labels"]], device="cuda")
        loss, n = sparse_loss(model, ids, lab)
        (loss / args.accum).backward()
        acc_loss += float(loss) * n
        acc_tok += n
        micro += 1
        if micro % args.accum == 0 or micro == len(order):
            torch.nn.utils.clip_grad_norm_(params, 1.0)
            opt.step()
            sched.step()
            opt.zero_grad(set_to_none=True)
            step += 1
            rec = {"step": step, "of": steps_total, "loss": round(acc_loss / max(1, acc_tok), 4), "lr": sched.get_last_lr()[0],
                   "secs": round(time.time() - t0), "gpu_gb": round(torch.cuda.max_memory_allocated() / 1e9, 2)}
            print(json.dumps(rec), flush=True)
            log.write(json.dumps(rec) + "\n")
            log.flush()
            acc_loss, acc_tok = 0.0, 0
    model.save_pretrained(os.path.join(args.out, "lora"))
    tok.save_pretrained(os.path.join(args.out, "lora"))
    print("saved", os.path.join(args.out, "lora"))


if __name__ == "__main__":
    main()
