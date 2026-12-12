"""San Ventura Mini - cut a playable slice out of the Metropolis: San Ventura world data.

Reads (read-only) from the Metropolis project:
  world/san_ventura_layout.json   roads, blocks, zones
  world/dressing.json             road paint, street props
  blender/generator/export/manifest.json   the generated downtown + seafront buildings
Writes:
  assets/world.json   everything the game needs to lay the slice out
  tools/jobs.json     which FBX files Blender has to convert to GLB

Usage:  python tools/build_world.py <path to metropolis>
"""
import json
import os
import sys

if len(sys.argv) < 2:
    sys.exit("usage: build_world.py <path to the Metropolis project>")
SRC = sys.argv[1]
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

# play window (map metres; x east, y north, the sea is y < 0)
WX0, WX1 = -373.6, 8.0          # outer edges of the west and east perimeter streets
WY0, WY1 = -210.0, 520.7        # end of the pier .. outer edge of the north avenue
RING = 34.0                     # first row of lots across the perimeter roads gets a real building too
FAR = 420.0                     # beyond the window: plain boxes this far out


def load(rel):
    with open(os.path.join(SRC, rel), encoding="utf-8") as f:
        return json.load(f)


L = load("world/san_ventura_layout.json")
D = load("world/dressing.json")
M = load("blender/generator/export/manifest.json")
M = [m for m in M if m["y"] > 0]          # two stray lots sit on the pier; the real pier is ENV_Pier_01


def r2(v):
    return round(v, 2)


def overlaps(o, x0, y0, x1, y1):
    return o["x1"] > x0 and o["x0"] < x1 and o["y1"] > y0 and o["y0"] < y1


inner = [m for m in M if WX0 < m["x"] < WX1 and 100 < m["y"] < WY1]
ring = [m for m in M if m not in inner and WX0 - RING < m["x"] < WX1 + RING and 100 < m["y"] < WY1 + RING]
detailed = inner + ring
names = {m["name"] for m in detailed}

buildings = []
for m in detailed:
    buildings.append(dict(
        name=m["name"], x=r2(m["x"]), y=r2(m["y"]), w=r2(m["w"]), d=r2(m["d"]), yaw=m["yaw"],
        h=r2(m["height"]), kind=m["kind"], far=m["far"], inner=m in inner,
        doors=[[r2(d["x"]), r2(d["y"]), r2(d["z"]), d["yaw"]] for d in m["doors"]],
    ))

far = []
for m in M:
    if m["name"] in names:
        continue
    if WX0 - FAR < m["x"] < WX1 + FAR and m["y"] < WY1 + FAR:
        far.append([r2(m["x"]), r2(m["y"]), r2(m["w"]), r2(m["d"]), r2(m["height"])] + [round(c, 3) for c in m["far"]])

EX0, EY0, EX1, EY1 = WX0 - FAR, -900, WX1 + FAR, WY1 + FAR
roads = [dict(kind=r["kind"], x0=r2(max(r["x0"], EX0)), y0=r2(max(r["y0"], EY0)), x1=r2(min(r["x1"], EX1)), y1=r2(min(r["y1"], EY1)))
         for r in L["roads"] if overlaps(r, EX0, EY0, EX1, EY1)]
blocks = [dict(x0=r2(b["x0"]), y0=r2(b["y0"]), x1=r2(b["x1"]), y1=r2(b["y1"]))
          for b in L["blocks"] if overlaps(b, EX0, EY0, EX1, EY1)]
zones = [dict(kind=z["kind"], x0=r2(max(z["x0"], EX0 - 400)), y0=r2(max(z["y0"], -900)), x1=r2(min(z["x1"], EX1 + 400)), y1=r2(min(z["y1"], EY1 + 200)))
         for z in L["zones"] if z["kind"] in ("sand", "promenade", "park") and overlaps(z, EX0, EY0, EX1, EY1)]

PM = 70.0                                             # paint and props a little past the window so edges do not look bare
paint = [[p[0], r2(p[1]), r2(p[2]), r2(p[3]), r2(p[4])] for p in D["paint"]
         if p[3] > WX0 - PM and p[1] < WX1 + PM and p[4] > 100 and p[2] < WY1 + PM]
paint = [[p[0], max(p[1], WX0 - PM), p[2], min(p[3], WX1 + PM), p[4]] for p in paint]
props = [[p[0], p[1], p[2], p[3], p[4]] for p in D["props"]
         if WX0 - PM < p[1] < WX1 + PM and 0 < p[2] < WY1 + PM]
stalls = [s for s in D["stalls"] if WX0 < s[0] < WX1 and 0 < s[1] < WY1]

special = [dict(name="ENV_Pier_01", x=0, y=-90.0, yaw=0, w=16, d=180, h=2),
           dict(name="ENV_PierPavilion_01", x=0, y=-185.0, yaw=0, w=60, d=40, h=9)]

world = dict(
    window=dict(x0=WX0, y0=WY0, x1=WX1, y1=WY1),
    pave_top=0.18,
    start=dict(x=L["start"]["x"], y=L["start"]["y"], yaw=L["start"]["yaw"]),
    roads=roads, blocks=blocks, zones=zones, buildings=buildings, far=far,
    paint=paint, props=props, stalls=stalls, special=special,
)
os.makedirs(os.path.join(ROOT, "assets"), exist_ok=True)
with open(os.path.join(ROOT, "assets", "world.json"), "w", encoding="utf-8") as f:
    json.dump(world, f, separators=(",", ":"))

# ---- conversion jobs: [output name, [fbx, ...]]
gen = os.path.join(SRC, "blender", "generator", "export")
prp = os.path.join(SRC, "blender", "props", "export")
spc = os.path.join(SRC, "blender", "generator", "export_special")
apt = os.path.join(SRC, "blender", "buildings", "ENV_Building_Brick_Apartments_01", "export")
jobs = []
missing = []


def job(out, folder, *stems):
    files = [os.path.join(folder, s + ".fbx") for s in stems]
    have = [f for f in files if os.path.exists(f)]
    if not have or not os.path.exists(files[0]):
        missing.append(out)
        return
    jobs.append([out, have])


for b in buildings:
    job(b["name"], gen, b["name"], b["name"] + "_Glass")
for p in sorted({p[0] for p in props}):
    job(p, prp, p, p + "_Glass")
for s in special:
    job(s["name"], spc, s["name"], s["name"] + "_Glass")
job("PROP_Door_Entrance_01", apt, "PROP_Door_Entrance_01")
with open(os.path.join(HERE, "jobs.json"), "w", encoding="utf-8") as f:
    json.dump(jobs, f, indent=0)

print("buildings: %d inner + %d ring = %d (%.2f M tris)" % (len(inner), len(ring), len(detailed), sum(m["tris"] for m in detailed) / 1e6))
print("far boxes:", len(far), " roads:", len(roads), " blocks:", len(blocks), " zones:", len(zones))
print("paint:", len(paint), " props:", len(props), " stalls:", len(stalls))
print("jobs:", len(jobs), " missing:", missing)
print("world.json: %.0f KB" % (os.path.getsize(os.path.join(ROOT, "assets", "world.json")) / 1024))
