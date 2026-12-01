"""Copy Unlimited-SVG's mmproj GGUF with the keys that ask for the authors' view.

    python mmproj_global_view.py LLAMA_CPP_DIR IN.gguf OUT.gguf [SIZE]

Unlimited-SVG is DeepSeek-OCR fine-tuned on one untiled 2048 x 2048 view. With
the llama.cpp patch in llama-deepseekocr-global-view.patch, a DeepSeek-OCR
projector may name its own global view; these keys do that:

    clip.vision.preproc_image_size = 2048   the global view
    clip.vision.preproc_min_tiles  = 0      no tiles
    clip.vision.preproc_max_tiles  = 0

Everything else is copied as it is (gguf-py's copy_with_new_metadata).
"""
import sys
from pathlib import Path

llama, src, dst = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3])
size = int(sys.argv[4]) if len(sys.argv) > 4 else 2048
sys.path.insert(0, f"{llama}/gguf-py")
import gguf  # noqa: E402
from gguf.scripts.gguf_new_metadata import MetadataDetails, copy_with_new_metadata, get_field_data  # noqa: E402

reader = gguf.GGUFReader(src, "r")
writer = gguf.GGUFWriter(dst, arch=get_field_data(reader, gguf.Keys.General.ARCHITECTURE), endianess=reader.endianess)
align = get_field_data(reader, gguf.Keys.General.ALIGNMENT)
if align is not None:
    writer.data_alignment = align
u32 = gguf.GGUFValueType.UINT32
copy_with_new_metadata(reader, writer, {
    "clip.vision.preproc_image_size": MetadataDetails(u32, size),
    "clip.vision.preproc_min_tiles": MetadataDetails(u32, 0),
    "clip.vision.preproc_max_tiles": MetadataDetails(u32, 0),
}, [])
print("wrote", dst)
