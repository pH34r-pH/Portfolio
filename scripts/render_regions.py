"""Isolated Cycles captures. Run with -- <output> <day|night> [garden|redwood].

For separate portrait inspection views, use render_redwood_close.py.
"""
import math
from pathlib import Path
import sys

import bpy

sys.path.insert(0, str(Path(__file__).parent))
import render_v15_hyperreal_3dgs as cycles

v = cycles.v4


def orbit(target, elevation, radius, count, phase):
    x, y, z = target
    height = math.radians(elevation)
    for i in range(count):
        a = (i + phase) * math.tau / count
        yield ((
            x + radius * math.cos(height) * math.sin(a),
            y + radius * math.sin(height),
            z + radius * math.cos(height) * math.cos(a)
        ), target)


def garden_views():
    # Complete silhouettes on an invisible background, even on the wall
    # side. Closer arcs supply surface detail for reachable sightlines.
    bed = (-1.18, .17, 1.04)
    for k, (elevation, distance) in enumerate([(13, 1.72), (33, 1.74), (58, 1.80)]):
        yield from orbit(bed, elevation, distance, 12, k / 3)
    for k, height in enumerate([4, 30]):
        yield from orbit((-1.38, .32, 1.30), height, .70, 9, .5 * k)
    for k, focus in enumerate([(-1.32, .04, .84), (-1.02, .04, 1.12)]):
        yield from orbit(focus, 48, .78, 5, .5 * k)


def redwood_views():
    # Thin needles need densely overlapping angles more than extreme zoom.
    for k, angle in enumerate([-4, 19, 45]):
        yield from orbit((-1.32, .67, -.78), angle, 1.04, 16, k/3)
    yield from orbit((-1.32, .44, -.78), 34, .79, 8, .25)


def build_redwood(scene, mats, root):
    # The V4 constructor also exports the moss and needle instance layouts.
    # Send them outside the site and check registration with the live geometry.
    source = v.OUT_V4
    v.OUT_V4 = root / "registration"
    v.OUT_V4.mkdir(exist_ok=True, parents=True)
    v.build_bonsai_and_table(mats, scene.collection, scene.collection)
    for name in ("moss_tufts.bin", "redwood_sprigs.bin"):
        if (source/name).read_bytes() != (v.OUT_V4/name).read_bytes():
            raise ValueError(f"Instance layout mismatch for {name}")
    for obj in scene.objects:
        if obj.name.startswith(("Bonsai_Table", "Bonsai_Leg", "Bonsai_Plaque", "Bonsai_Museum", "Slate_Riser")):
            obj.hide_render = True


def build(region, root):
    v.clear_scene()
    v.configure_cycles_cuda()
    scene = bpy.context.scene
    scene.cycles.max_bounces = 6
    scene.render.use_persistent_data = True
    mats = cycles.create_v15_hyperreal_materials()
    if region == "redwood":
        return build_redwood(scene, mats, root)
    stone = mats["lantern_stone"]
    cycles.enhance_mat_with_ao_and_micro_wear(stone, ao_dist=.066, noise_scale=44, bump_strength=.052)
    v.build_zen_sand_garden(mats, scene.collection, scene.collection)
    # Distribute ground-truth seed points across the bed instead of
    # relying only on four corner points of a single rectangular face.
    sand = bpy.data.objects["Zen_SandBed"]
    sub = sand.modifiers.new("Sand survey", "SUBSURF")
    sub.subdivision_type = "SIMPLE"
    sub.levels = sub.render_levels = 6
    bpy.context.view_layer.update()


def main():
    root, state, *args = sys.argv[sys.argv.index("--") + 1:]
    region = args[0] if args else "garden"
    view_set = {"garden": garden_views, "redwood": redwood_views}[region]
    assert state in ("day", "night")
    cycles.RES, cycles.SAMPLES, cycles.FOV_DEG = 928, 32, 58
    root = Path(root).resolve()
    build(region, root)
    if region != "garden":
        cycles.RES, cycles.SAMPLES = 832, 20
    cycles.OUT_ROOT = root / "training"
    cycles.render_state_dataset(state, list(view_set()))
    cycles.OUT_ROOT = root / "held-out"
    validation = {"garden": [
        ((-.47, .77, .22), (-1.18, .19, 1.04)),
        ((-1.43, .67, .16), (-1.38, .34, 1.30)),
        ((.12, 1.24, 1.58), (-1.05, .08, 1.12)),
    ], "redwood": [
        ((-.63, 1.20, .47), (-1.32, .62, -.78)),
        ((-.23, .72, -.97), (-1.32, .63, -.78)),
        ((-.8, 1.52, -1.42), (-1.32, .51, -.78)),
    ]}
    cycles.render_state_dataset(state, validation[region])


if __name__ == "__main__":
    main()
