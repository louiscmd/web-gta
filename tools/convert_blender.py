"""San Ventura Mini - turn the Metropolis FBX exports into small GLB files for the browser.

Run:  blender -b --factory-startup -P tools/convert_blender.py -- tools/jobs.json assets/models

Each job joins its FBX files (shell + glass) into one mesh, welds the vertices and writes positions and
material names only. The game shades everything flat and textures it by world position, exactly like the
Unreal triplanar materials do, so normals and UVs are not needed.
"""
import json
import os
import sys
import time

import bpy

args = sys.argv[sys.argv.index("--") + 1:]
jobs = json.load(open(args[0], encoding="utf-8"))
out_dir = os.path.abspath(args[1])
os.makedirs(out_dir, exist_ok=True)
only_missing = "--all" not in args


def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_fbx(path):
    if hasattr(bpy.ops.wm, "fbx_import"):
        bpy.ops.wm.fbx_import(filepath=path)
    else:
        bpy.ops.import_scene.fbx(filepath=path)


report = []
t0 = time.time()
for i, (name, files) in enumerate(jobs):
    out = os.path.join(out_dir, name + ".glb")
    if only_missing and os.path.exists(out):
        continue
    clear()
    for f in files:
        import_fbx(f)
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    if not meshes:
        report.append((name, "NO MESH"))
        continue
    for o in bpy.data.objects:
        o.select_set(o in meshes)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.0005)
    bpy.ops.object.mode_set(mode="OBJECT")
    ob.name = name
    ob.data.name = name
    me = ob.data
    for uv in list(me.uv_layers):
        me.uv_layers.remove(uv)
    for ca in list(me.color_attributes):
        me.color_attributes.remove(ca)
    tris = sum(len(p.vertices) - 2 for p in me.polygons)
    bb = [min(v.co[k] for v in me.vertices) for k in range(3)] + [max(v.co[k] for v in me.vertices) for k in range(3)]
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True, export_apply=True,
                              export_yup=True, export_normals=False, export_texcoords=False,
                              export_tangents=False, export_materials="EXPORT", export_animations=False,
                              export_skins=False, export_morph=False, export_cameras=False, export_lights=False,
                              export_extras=False)
    report.append((name, tris, len(me.vertices), [m.name for m in me.materials], [round(v, 2) for v in bb],
                   round(os.path.getsize(out) / 1024)))
    print("[%d/%d] %s  %d tris  %d KB  %.0fs" % (i + 1, len(jobs), name, tris, report[-1][-1], time.time() - t0), flush=True)

with open(os.path.join(out_dir, "_report.json"), "w", encoding="utf-8") as f:
    json.dump(report, f, indent=0)
print("DONE", len(report), "converted in %.0fs" % (time.time() - t0))
