# The reference TRELLIS.2 (CUDA, the box) on the Mac's own cut-outs: same picture,
# same seed, same pipeline type. Run from INSIDE the trellis2 repo (a script beside it
# shadows the package):
#   T2_TYPE=1024_cascade python box_trellis_compare.py OUT name=cutout.png ...
# Writes per name: <name>-raw.ply (the mesh pipe.run returns, untouched: what our
# geometry.glb is before weld/de-speck) and <name>-demo.glb (to_glb as the HF demo
# exports it: remesh on, 500k) and <name>-clean300k.glb (its clean-up branch at 300k).
import json
import os
import sys
import time

os.environ['PYTORCH_CUDA_ALLOC_CONF'] = 'expandable_segments:True'
os.environ['HF_HUB_OFFLINE'] = '1'
import torch
import trimesh
from PIL import Image

W = os.path.expanduser('~/bobble-train-big/trellis2-weights/trellis2-4b')
out_dir, jobs = sys.argv[1], sys.argv[2:]
os.makedirs(out_dir, exist_ok=True)
ptype = os.environ.get('T2_TYPE', '1024_cascade')
seed = int(os.environ.get('T2_SEED', '42'))

import o_voxel
from trellis2.pipelines import Trellis2ImageTo3DPipeline

t0 = time.time()
pipe = Trellis2ImageTo3DPipeline.from_pretrained(W, config_file='pipeline-local.json')
pipe.cuda()
if getattr(pipe, 'rembg_model', None) is not None:
    pipe.rembg_model.model.float()
print(json.dumps({'load_s': round(time.time() - t0, 1)}), flush=True)
for job in jobs:
    name, img = job.split('=', 1)
    torch.cuda.reset_peak_memory_stats()
    t = time.time()
    mesh = pipe.run(Image.open(img), seed=seed, pipeline_type=ptype)[0]
    gen = time.time() - t
    v = mesh.vertices.detach().float().cpu().numpy()
    f = mesh.faces.detach().cpu().numpy()
    trimesh.Trimesh(v, f, process=False).export(os.path.join(out_dir, f'{name}-raw.ply'))
    mesh.simplify(16777216)
    # The HF demo's export exactly (app.py: remesh on, band 1, project 0, 500k
    # faces by default), then the clean-up branch alone at our 300k budget.
    for tag, kw in (('demo', dict(decimation_target=500000, remesh=True, remesh_band=1, remesh_project=0)),
                    ('clean300k', dict(decimation_target=300000, remesh=False))):
        glb = o_voxel.postprocess.to_glb(
            vertices=mesh.vertices, faces=mesh.faces, attr_volume=mesh.attrs, coords=mesh.coords,
            attr_layout=mesh.layout, voxel_size=mesh.voxel_size, aabb=[[-0.5, -0.5, -0.5], [0.5, 0.5, 0.5]],
            texture_size=2048, verbose=False, **kw)
        glb.export(os.path.join(out_dir, f'{name}-{tag}.glb'), extension_webp=False)
    print(json.dumps({'name': name, 'gen_s': round(gen, 1), 'total_s': round(time.time() - t, 1),
                      'raw_faces': int(len(f)), 'peak_gb': round(torch.cuda.max_memory_allocated() / 2**30, 1)}), flush=True)
