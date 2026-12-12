"""San Ventura Mini - shrink the Metropolis colour textures (2048 px PNG) to 512 px JPG for the browser.

Run:  blender -b --factory-startup -P tools/shrink_textures.py -- <metropolis>/blender/textures/out assets/tex
"""
import os
import sys

import bpy

args = sys.argv[sys.argv.index("--") + 1:]
src, out = args[0], os.path.abspath(args[1])
os.makedirs(out, exist_ok=True)
NAMES = ["Brick_Red", "Limestone", "Concrete", "StoneTrim", "Granite_Dark", "Roof_Gravel", "Asphalt", "Pavement",
         "Plaster", "Grass", "Sand", "Wood_Grain", "Wood_Floor", "Tile"]
SIZE = 512
scene = bpy.context.scene
scene.render.image_settings.file_format = "JPEG"
scene.render.image_settings.quality = 88
scene.view_settings.view_transform = "Standard"
for n in NAMES:
    p = os.path.join(src, "T_SV_%s_C.png" % n)
    if not os.path.exists(p):
        print("MISSING", p)
        continue
    img = bpy.data.images.load(p)
    img.scale(SIZE, SIZE)
    dst = os.path.join(out, n + ".jpg")
    img.save_render(dst, scene=scene)
    print(n, os.path.getsize(dst) // 1024, "KB", flush=True)
print("DONE")
