"""Where do the Mac's and the reference's TRELLIS.2 meshes part ways? Counts per stage.

Mac (MLX, run from the trellis2-apple checkout, PI_GEN3D_MLX_WEIGHTS set):
    python stage_counts.py mac OUT cutout.png
CUDA (the box, from inside the trellis2 repo):
    python stage_counts.py cuda OUT cutout.png [slat.npz]

Prints the sparse-structure voxels, the cascade's tokens and resolution, the
decoder's voxels after each upsampling and the faces it meshes; saves the shape
latent (slat.npz) so the OTHER decoder can be handed exactly the same one, and
the decoded mesh (decoded-<who>.ply). With a slat.npz, CUDA skips sampling and
decodes that latent.
"""
import json
import os
import sys
import time

import numpy as np
import torch
from PIL import Image

who, out, img = sys.argv[1], sys.argv[2], sys.argv[3]
given = sys.argv[4] if len(sys.argv) > 4 else None
os.makedirs(out, exist_ok=True)


def say(**row):
    print(json.dumps(row), flush=True)


if who == "mac":
    sys.path.insert(0, os.getcwd())
    from mlx_backend.pipeline import create_mlx_pipeline
    pipe = create_mlx_pipeline(weights_path=os.environ["PI_GEN3D_MLX_WEIGHTS"])
    pipe.rembg_model.model.float()
else:
    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    from trellis2.pipelines import Trellis2ImageTo3DPipeline
    pipe = Trellis2ImageTo3DPipeline.from_pretrained(
        os.path.expanduser("~/bobble-train-big/trellis2-weights/trellis2-4b"), config_file="pipeline-local.json")
    pipe.cuda()

from trellis2.modules.sparse import SparseTensor  # noqa: E402

dev = "cuda" if who == "cuda" else "cpu"
if given is None:
    image = pipe.preprocess_image(Image.open(img))
    torch.manual_seed(42)
    t = time.time()
    c512 = pipe.get_cond([image], 512)
    c1024 = pipe.get_cond([image], 1024)
    coords = pipe.sample_sparse_structure(c512, 32, 1, {})
    say(stage="sparse structure", voxels=int(coords.shape[0]), s=round(time.time() - t, 1))
    t = time.time()
    slat, res = pipe.sample_shape_slat_cascade(
        c512, c1024, pipe.models["shape_slat_flow_model_512"], pipe.models["shape_slat_flow_model_1024"],
        512, 1024, coords, {}, 49152)
    say(stage="shape latent (cascade)", tokens=int(slat.feats.shape[0]), resolution=int(res), s=round(time.time() - t, 1))
    np.savez(os.path.join(out, f"slat-{who}.npz"), coords=slat.coords.cpu().numpy(),
             feats=slat.feats.float().cpu().numpy(), res=res)
else:
    z = np.load(given)
    res = int(z["res"])
    slat = SparseTensor(coords=torch.from_numpy(z["coords"]).int().to(dev),
                        feats=torch.from_numpy(z["feats"]).float().to(dev))
    say(stage="shape latent (given)", tokens=int(slat.feats.shape[0]), resolution=res)
t = time.time()
meshes, subs = pipe.decode_shape_slat(slat, res)
m = meshes[0]
say(stage="decoded", faces=int(m.faces.shape[0]), vertices=int(m.vertices.shape[0]),
    subs=[int(s.coords.shape[0]) if hasattr(s, "coords") else None for s in subs], s=round(time.time() - t, 1))
import trimesh  # noqa: E402
trimesh.Trimesh(m.vertices.detach().float().cpu().numpy(), m.faces.cpu().numpy(), process=False).export(
    os.path.join(out, f"decoded-{who}{'-given' if given else ''}.ply"))
