"""Run llama.cpp's convert_hf_to_gguf.py with one table entry added in memory.

    python convert_wrap.py LLAMA_CPP_DIR <converter args...>

Unlimited-SVG's tokenizer.json has DeepSeek-V3's pre-tokenizer verbatim (digits
in ones to threes, the CJK split, the same regex, byte-level), but its hash
over the converter's test text (7f0463bb…) is not in the table — its vocabulary
is its own. llama.cpp then needs only the pre-tokenizer NAME, so an unknown
hash is answered "deepseek-v3". Nothing in the llama.cpp checkout is changed.
"""
import runpy
import sys

llama = sys.argv[1]
sys.path.insert(0, llama)
import conversion.base as base  # noqa: E402

_orig = base.TextModel.get_vocab_base_pre


def get_vocab_base_pre(self, tokenizer):
    try:
        return _orig(self, tokenizer)
    except NotImplementedError:
        return "deepseek-v3"


base.TextModel.get_vocab_base_pre = get_vocab_base_pre
sys.argv = [f"{llama}/convert_hf_to_gguf.py"] + sys.argv[2:]
runpy.run_path(f"{llama}/convert_hf_to_gguf.py", run_name="__main__")
