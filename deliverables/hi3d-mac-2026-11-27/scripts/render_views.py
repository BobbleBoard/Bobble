# Blender (background): render each mesh from five views and at three zoom levels,
# so a judgement never rests on one angle.
#
#   blender -b -P render_views.py -- OUT_DIR MODE file.glb [file.glb ...]
#
# MODE: clay (Workbench, grey with cavity shading: geometry only) or tex (Cycles,
# the file's own materials). Writes OUT_DIR/<name>-<view>.png for the views
#   front, q34 (front three-quarter), side, back, top,
#   z2 (three-quarter at 2x on the centre), z4 (three-quarter at 4x on the upper third).
# Every file is framed by its OWN bounding box, so a mesh and its refinement are
# compared at the same framing whatever their scale.
import sys

import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1 :]
out_dir, mode, files = args[0], args[1], args[2:]

VIEWS = {
    #        direction from the centre (x, y, z),  zoom, aim (fraction of height above centre)
    "front": ((0.0, -1.0, 0.18), 1.0, 0.0),
    "q34": ((0.72, -0.72, 0.38), 1.0, 0.0),
    "side": ((1.0, 0.0, 0.18), 1.0, 0.0),
    "back": ((0.0, 1.0, 0.18), 1.0, 0.0),
    "top": ((0.08, -0.25, 1.0), 1.0, 0.0),
    "z2": ((0.72, -0.72, 0.38), 2.0, 0.0),
    "z4": ((0.72, -0.72, 0.38), 4.0, 0.28),
}

for f in files:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=f)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    sc = bpy.context.scene
    if mode == "clay":
        mat = bpy.data.materials.new("clay")
        for o in meshes:
            o.data.materials.clear()
            o.data.materials.append(mat)
            for p in o.data.polygons:
                p.use_smooth = False
    pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    centre, ext = (lo + hi) / 2, hi - lo
    size = max(ext.x, ext.y, ext.z)
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    sc.world = world
    if mode == "clay":
        sc.render.engine = "BLENDER_WORKBENCH"
        sh = sc.display.shading
        sh.light = "STUDIO"
        sh.color_type = "SINGLE"
        sh.single_color = (0.80, 0.78, 0.74)
        sh.show_cavity = True
        sh.cavity_type = "BOTH"
        sh.cavity_ridge_factor = 1.0
        sh.cavity_valley_factor = 1.0
        sh.show_shadows = True
        sh.shadow_intensity = 0.45
        sh.show_backface_culling = False
        world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.16, 0.17, 0.19, 1)
        sc.render.film_transparent = False
    else:
        world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.8, 0.82, 0.86, 1)
        world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.9
        for i, (loc, e) in enumerate([((3, -3, 4), 3.5), ((-4, -1, 2), 1.2), ((0, 4, 3), 1.5)]):
            light = bpy.data.objects.new(f"l{i}", bpy.data.lights.new(f"l{i}", "SUN"))
            light.data.energy = e
            light.location = centre + Vector(loc)
            light.rotation_euler = (centre - light.location).to_track_quat("-Z", "Y").to_euler()
            sc.collection.objects.link(light)
        sc.render.engine = "CYCLES"
        sc.cycles.samples = 24
        sc.cycles.device = "CPU"
    sc.render.resolution_x = sc.render.resolution_y = 640
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.lens = 50
    name = f.rsplit("/", 1)[-1].rsplit(".", 1)[0]
    for tag, (direction, zoom, aim_up) in VIEWS.items():
        d = Vector(direction).normalized()
        target = centre + Vector((0, 0, ext.z * aim_up))
        dist = size * 2.1
        cam.location = target + d * dist
        cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
        cam.data.lens = 50 * zoom
        sc.render.filepath = f"{out_dir}/{name}-{tag}.png"
        bpy.ops.render.render(write_still=True)
    print("RENDERED", name, len(meshes), sum(len(o.data.polygons) for o in meshes))
