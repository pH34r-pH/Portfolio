"""Sanctuary inspection portraits and whole-tree orbit captures.

blender -b --factory-startup --python-exit-code 1 -P scripts/render_redwood_close.py -- <output> [--proof] [--orbit] [--master <directory>] [--samples 32]

Use --master with the directory produced by export_redwood_master.mjs.
Proof renders two validation poses from V4 (16 spp) or the live grove (48 spp).
Full captures use 96 spp and add overlapping training views. The optional
--samples override applies to both splits. Train only on close/training/day.
The default arcs cover the inspection areas. With --master --orbit,
render 54 whole-tree images plus two validation angles instead.
Use a fresh output directory. V17 datasets and the published splat stay intact.
"""
import argparse
import json
import math
from pathlib import Path
import shutil
import struct
import sys


# sanctuary-macro.mjs places both cameras inside the walk collision margin.
# roomNavigation.js constrainCamera moves them to this same x,z corner.
POSES = (("needles", .74, .58, -.25), ("moss", .55, .51, -.46))
FOV = 62
WIDTH, HEIGHT = 860, 1864


def orbit_views(training):
    # Front follows the museum portrait, then an oblique view. Keep both
    # out of training, including the corresponding camera elevations.
    target = (-1.32, .637, -.78)
    distance = 1.155
    poses = [("front", .84, 6), ("side", 1.86, 21)]
    if training:
        poses = [(f"{layer}-{i}", .84 + math.tau * (i + layer / 3) / 18, elevation)
                 for layer, elevation in enumerate((-5, 16, 39)) for i in range(18)]
    for name, yaw, elevation in poses:
        pitch = math.radians(elevation)
        radius = distance * math.cos(pitch)
        eye = (target[0] + radius * math.sin(yaw), target[1] + distance * math.sin(pitch),
               target[2] + radius * math.cos(yaw))
        yield name, eye, target


def specimen_views(training):
    # Fixed close views for checking the crotch, foot and substrate in
    # isolation. These are intentionally excluded from the training set.
    for name, y, a, elev, dist, shift in [
        ("union", .584, .79, -.09, .22, 0),
        ("side-union", .579, .17, -.31, .153, 0),
        ("foot", .385, .74, .29, .32, -.009),
        ("soil", .361, 1.25, .72, .20, .043)
    ]:
        x, z = -1.32 + shift * math.cos(.84), -.78 - shift * math.sin(.84)
        eye = (x + dist * math.sin(a) * math.cos(elev), y + dist * math.sin(elev),
               z + dist * math.cos(a) * math.cos(elev))
        yield name, eye, (x, y, z)


def portrait_views(training):
    for name, y, yaw, pitch in POSES:
        eye = (-1.085, y, -.205)
        # Walk uses Y up and looks towards local -Z. Hold the subject in
        # frame as training cameras orbit it at two nearby elevations.
        distance = .59
        radius = distance * math.cos(pitch)
        x = eye[0] - radius * math.sin(yaw)
        z = eye[2] - radius * math.cos(yaw)
        target = (x, y + distance * math.sin(pitch), z)
        if not training:
            yield name, eye, target
            continue
        for dy in (-.045, .045):
            for step in range(-4, 5):
                angle = yaw + math.radians(step * 5)
                yield name, (x + radius * math.sin(angle), y + dy, z + radius * math.cos(angle)), target


def render_v4(regions, views, out):
    cycles = regions.cycles
    cycles.OUT_ROOT = out.parent
    # The square V15 rig uses a horizontal FOV. A centred horizontal crop
    # preserves its focal length, making that same angle our vertical FOV.
    render = regions.bpy.context.scene.render
    render.use_border = render.use_crop_to_border = True
    left = (HEIGHT - WIDTH) // 2
    # Keep both edges inside the intended pixel when Blender truncates
    # the normalized single-precision border coordinates to integer pixels.
    render.border_min_x = (left + .25) / HEIGHT
    render.border_max_x = (left + WIDTH + .25) / HEIGHT
    cycles.render_state_dataset("day", [(eye, target) for _, eye, target in views])
    path = out / "transforms.json"
    meta = json.loads(path.read_text(encoding="utf-8"))
    meta.update(
        w=WIDTH, cx=WIDTH / 2, camera_angle_y=math.radians(FOV),
        camera_angle_x=2 * math.atan(WIDTH / (2 * meta["fl_x"])),
    )
    return meta


def render_master(regions, views, out):
    bpy, cycles = regions.bpy, regions.cycles
    scene = bpy.context.scene
    scene.cycles.samples = cycles.SAMPLES
    scene.cycles.adaptive_threshold = .009
    scene.render.resolution_x, scene.render.resolution_y = WIDTH, HEIGHT
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.exposure = -.4
    data = bpy.data.cameras.new("Portrait")
    data.clip_start = .008
    data.sensor_fit = "VERTICAL"
    data.angle_y = math.radians(FOV)
    camera = bpy.data.objects.new("Portrait", data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    (out / "images").mkdir(parents=True)
    shutil.copyfile(out.parent.parent / "points3d.ply", out / "points3d.ply")
    frames = []
    for index, (_, eye, target) in enumerate(views):
        camera.location = regions.v.t2b(*eye)
        aim = regions.v.t2b(*target) - camera.location
        camera.rotation_euler = aim.to_track_quat("-Z", "Y").to_euler()
        bpy.context.view_layer.update()
        file = f"images/frame_{index:04d}.png"
        scene.render.filepath = str(out / file)
        bpy.ops.render.render(write_still=True)
        frames.append({"file_path": file, "transform_matrix": [list(row) for row in cycles.M_B2T @ camera.matrix_world]})
    # Derive intrinsics from the same projection Blender used for the render.
    proj = camera.calc_matrix_camera(bpy.context.evaluated_depsgraph_get(), x=WIDTH, y=HEIGHT)
    fx, fy = proj[0][0] * WIDTH / 2, proj[1][1] * HEIGHT / 2
    if abs(fx - fy) > .01 or abs(fy - HEIGHT / (2 * math.tan(math.radians(FOV) / 2))) > .01:
        raise ValueError("Master camera does not match the portrait lens")
    bpy.data.objects.remove(camera, do_unlink=True)
    bpy.data.cameras.remove(data, do_unlink=True)
    return dict(w=WIDTH, h=HEIGHT, cx=WIDTH / 2, cy=HEIGHT / 2, fl_x=fx, fl_y=fy,
                camera_angle_x=2 * math.atan(WIDTH / (2 * fx)), camera_angle_y=math.radians(FOV),
                frames=frames, ply_file_path="points3d.ply")


def capture(regions, root, training, renderer, poses):
    views = list(poses(training))
    out = root / ("training" if training else "held-out") / "day"
    meta = renderer(regions, views, out)
    for frame, (name, eye, target) in zip(meta["frames"], views, strict=True):
        image = out / frame["file_path"]
        with image.open("rb") as f:
            size = struct.unpack(">II", f.read(24)[16:])
        if size != (WIDTH, HEIGHT):
            raise ValueError(f"Unexpected render dimensions {size}")
        matrix = frame["transform_matrix"]
        depth = math.dist(eye, target)
        projected = [row[3] - row[2] * depth for row in matrix[:3]]
        if math.dist(projected, target) > 1e-5 or matrix[1][1] <= 0:
            raise ValueError(f"Unexpected camera orientation for {image}")
        if not training:
            frame["file_path"] = f"images/{name}.png"
            image.rename(out / frame["file_path"])
    (out / "transforms.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")


def arguments():
    global WIDTH, HEIGHT, FOV
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--orbit", action="store_true", help="Full tree and pot at three orbit heights")
    parser.add_argument("--specimen", action="store_true", help="Four macro views of the tree and soil")
    parser.add_argument("--proof", action="store_true")
    parser.add_argument("--master", type=Path, help="Directory containing the exported grove manifest.json")
    parser.add_argument("--samples", type=int, help="Cycles samples per pixel for every view in this run")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    if args.orbit:
        if not args.master:
            parser.error("--orbit requires --master")
        WIDTH, HEIGHT, FOV = 896, 896, 45
    poses = orbit_views if args.orbit else portrait_views
    if args.specimen:
        if args.orbit or not args.master:
            parser.error("--specimen needs a master and a separate output from --orbit")
        args.proof = True
        WIDTH, HEIGHT, FOV = 896, 896, 30
        poses = specimen_views
    if args.samples is not None and args.samples < 1:
        parser.error("--samples must be a positive integer")
    return args, poses


def main():
    args, poses = arguments()
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import render_regions as regions

    root = args.output.resolve() / ("close-proof" if args.proof else "close")
    # V15 skips existing frames. A fresh directory prevents stale images
    # from silently being paired with a different set of camera poses.
    root.mkdir(parents=True, exist_ok=False)
    if args.master:
        import redwood_master
        redwood_master.build(regions, args.master.resolve(), root, 39000 if args.orbit else 120000)
    else:
        regions.build("redwood", root)
    regions.cycles.RES, regions.cycles.FOV_DEG = HEIGHT, FOV
    default_samples = (48 if args.master else 16) if args.proof else 96
    regions.cycles.SAMPLES = args.samples or default_samples
    renderer = render_master if args.master else render_v4
    capture(regions, root, False, renderer, poses)
    if not args.proof:
        capture(regions, root, True, renderer, poses)


if __name__ == "__main__":
    main()
