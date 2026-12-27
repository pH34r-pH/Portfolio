"""Offline lighting study with the live grove export and the Cycles office.

blender -b --factory-startup --python-exit-code 1 -P scripts/render_redwood_desk.py -- <master> <output> [--draft]

Uses the original Cycles room/desk proxy. The desk's active simulations are
omitted. The display stand, label and cup follow the current web dimensions.
"""
import argparse
import json
import math
from pathlib import Path
import subprocess
import sys

import bpy
import numpy as np
from mathutils import Euler, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import redwood_master
import render_regions as regions

v = regions.v


def display(mats):
    # roomBuilder.js uses a 0.33 rad rotation about the stand's centre.
    origin = v.t2b(-1.32, 0, -.78)
    rot = Euler((0, 0, .33)).to_matrix()

    def part(name, size, offset, mat, bevel):
        obj = v.add_beveled_box(name, size, (0, 0, 0), mat, bevel, 2, 1.5)
        obj.location = origin + rot @ v.t2b(*offset)
        obj.rotation_euler.z = .33
        return obj

    part("Slate stand", (.64, .044, .5), (0, .26, 0), mats["slate"], .006)
    for x in (-.26, .26):
        for z in (-.20, .20):
            part("Steel", (.036, .24, .036), (x, .12, z), mats["frame_metal"], .003)
    # gallery.js. Tilt the nameplate back toward the visitor.
    holder = origin + rot @ v.t2b(.228, .282, .133)
    yaw = .33 + .45
    base = v.add_beveled_box("Foot", (.112, .008, .035), (0, 0, 0), mats["brass"], .002)
    base.location = holder + Euler((0, 0, yaw)).to_matrix() @ v.t2b(0, .004, .009)
    base.rotation_euler.z = yaw
    face = v.add_beveled_box("Label", (.127, .061, .004), (0, 0, 0), mats["brass"], .0014)
    face.location = holder + Vector((0, 0, .032))
    face.rotation_euler = Euler((-math.pi / 6, 0, yaw))
    card = v.add_beveled_box("Card", (.124, .058, .00018), (0, 0, .0021), mats["paper_cream"], 0)
    card.parent = face
    stripe = v.add_beveled_box("Seal", (.0034, .058, .0001), (-.06, 0, .00225),
                               v.make_pbr_mat("Stamp", tint=(.23, .035, .023)), 0)
    stripe.parent = face
    lines = [
        ("STUDY AFTER PACIFIC BONSAI MUSEUM    /    139", .020, .0041),
        ("Coast Redwood", .006, .012),
        ("Sequoia sempervirens", -.002, .0068),
        ("Toichi Domoto", -.017, .0063),
        ("In training since 1960", -.023, .0045),
    ]
    for line, y, size in lines:
        font = bpy.data.curves.new("Caption", type="FONT")
        font.body, font.size = line, size
        font.materials.append(mats["dark_recess"])
        obj = bpy.data.objects.new("Caption", font)
        bpy.context.scene.collection.objects.link(obj)
        obj.parent = face
        obj.location = v.t2b(-.053, y, .0023)
        obj.rotation_euler.x = math.pi / 2


def cup(mats, coll):
    for name in ("Desk_YunomiCup", "Desk_TeaLiquid", "Desk_TeaCoaster"):
        bpy.data.objects[name].hide_render = True
    # Millimetre profile from workspaceProps.js. Static approximation of the
    # fired glaze and tea, with the liquid seated just inside the lip.
    profile = [(0, 2.3), (22, 2.3), (23, 0), (26, 0), (26, 3), (25, 4), (25, 5),
               (28, 7), (30, 10), (32.5, 16), (34, 22), (34.3, 24), (34.5, 27),
               (35.3, 30), (35.6, 34), (36.2, 38), (36.4, 42), (37, 46), (37.1, 49),
               (37.9, 55), (38.6, 63), (39.1, 69.5), (39, 71.5), (38.5, 72.6),
               (37, 73), (35.8, 72.7), (35.1, 71.6), (34.5, 57), (31, 20), (0, 14)]
    glaze = v.make_pbr_mat("Fired celadon", tint=(.044, .08, .083), roughness=.35, coat=.48, coat_rough=.19)
    regions.cycles.enhance_mat_with_ao_and_micro_wear(glaze, ao_dist=.004, noise_scale=280, bump_strength=.07)
    bowl = v.add_lathe("Tea bowl", [(r / 1000, h / 1000) for r, h in profile], 96,
                       (-.64, .42, -.7), glaze, coll=coll)
    bowl.data.materials.append(v.make_pbr_mat("Oxide", tint=(.21, .10, .044), roughness=.4))
    for poly in bowl.data.polygons:
        if poly.center.z > .0715 or poly.center.z < .005:
            poly.material_index = 1
    v.add_lathe("Tea", [(.0346, .0011), (.0342, .00028), (.0333, 0), (0, 0)], 96,
                (-.64, .477, -.7), mats["tea_liquid"], coll=coll)


def slab():
    # Use the production bevels and unfolded UVs around the weir. Geometry
    # creation is pure Three.js and runs under Node without a browser.
    script = """
      import {createSlab} from './site/experimental/src/v2/stoneSlab.js';
      const {position,uv} = createSlab().attributes;
      console.log(JSON.stringify([[...position.array],[...uv.array]]));
    """
    raw = subprocess.check_output(["node", "--input-type=module", "-e", script], cwd=Path(__file__).resolve().parents[1])
    xyz, uv = json.loads(raw)
    xyz = np.array(xyz, dtype=np.float32).reshape(-1, 3)
    xyz += (0, v.DESK_Y - .024, v.DESK_Z)
    uv = np.array(uv, dtype=np.float32).reshape(-1, 2)
    arrays = xyz, np.ones_like(xyz), uv, np.arange(len(xyz), dtype=np.int32)
    stone = v.make_pbr_mat("Honed slate", v.OUT_V4 / "grey_slate_albedo.webp",
                           v.OUT_V4 / "grey_slate_normal.webp", v.OUT_V4 / "grey_slate_roughness.webp",
                           tint=(.69, .67, .64), roughness=.41, normal_strength=.026, coat=.045, coat_rough=.28)
    redwood_master.add_mesh({"name": "Honed desk"}, arrays, stone)
    for obj in bpy.context.scene.objects:
        if obj.name.startswith(("Desk_BackSlab", "Desk_FrontLip", "Desk_Cheek")):
            obj.hide_render = True


def room(scene):
    mats = regions.cycles.create_v15_hyperreal_materials()
    v.build_room_architecture(mats, scene.collection)
    v.build_resolute_desk(mats, scene.collection)
    slab()
    display(mats)
    cup(mats, scene.collection)
    # Replace the isolated studio panels with the architectural rig. Keep
    # the web scene's directions, with wattages calibrated for Cycles.
    regions.cycles.setup_v15_architectural_lighting("day")
    sun = bpy.data.objects["Light_DaySun"]
    sun.location = v.t2b(1.96, 3.42, -5.02)
    sun.rotation_euler = (v.t2b(-.15, .35, -.35) - sun.location).to_track_quat("-Z", "Y").to_euler()
    sun.data.energy = 5.65
    lamp = bpy.data.objects["Light_ArchitectDeskLamp"]
    lamp.rotation_euler = (v.t2b(.05, .36, v.DESK_Z) - lamp.location).to_track_quat("-Z", "Y").to_euler()
    lamp.data.spot_size = .68 * math.pi
    lamp.data.spot_blend = .80


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("master", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--draft", action="store_true")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    out = args.output.resolve()
    out.mkdir(parents=True, exist_ok=True)
    redwood_master.build(regions, args.master.resolve(), out)
    scene = bpy.context.scene
    room(scene)
    data = bpy.data.cameras.new("Desk portrait")
    data.sensor_fit = "VERTICAL"
    data.angle_y = math.radians(42)
    camera = bpy.data.objects.new("Desk portrait", data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.location = v.t2b(.12, 1.01, -.28)
    aim = v.t2b(-1.23, .575, -.80) - camera.location
    camera.rotation_euler = aim.to_track_quat("-Z", "Y").to_euler()
    data.dof.use_dof = True
    data.dof.focus_distance = (v.t2b(-1.30, .65, -.77) - camera.location).length
    data.dof.aperture_fstop = 3.5
    scene.cycles.samples = 9 if args.draft else 96
    scene.cycles.adaptive_threshold = .012
    scene.render.resolution_x, scene.render.resolution_y = 1440, 1800
    scene.render.resolution_percentage = 40 if args.draft else 100
    scene.render.film_transparent = False
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = .12
    scene.render.filepath = str(out / ("draft.png" if args.draft else "desk.png"))
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main()
