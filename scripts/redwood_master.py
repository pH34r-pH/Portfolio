"""Bring a full-resolution Three.js grove export into an isolated Cycles scene."""
import json
import math
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector


def read_batch(directory, entry):
    """The exporter writes packed world positions, linear RGB, UV and triangle indices."""
    path = (directory / entry["file"]).resolve()
    n, t = entry["vertices"], entry["triangles"]
    if path.parent != directory or min(n, t) <= 0 or path.stat().st_size != 32 * n + 12 * t:
        raise ValueError(f"Invalid geometry entry {entry}")
    with path.open("rb") as stream:
        data = np.fromfile(stream, "<f4", 8 * n)
        indices = np.fromfile(stream, "<u4", 3 * t)
    if not np.isfinite(data).all() or indices.max() >= n:
        raise ValueError(f"Invalid position, colour, UV or triangle index in {path}")
    xyz, rgb, uv = np.split(data, [3 * n, 6 * n])
    return xyz.reshape(n, 3), rgb.reshape(n, 3), uv.reshape(n, 2), indices.astype(np.int32)


def add_mesh(entry, arrays, material):
    xyz, rgb, uv, indices = arrays
    n, t = len(xyz), len(indices) // 3
    # Proper rotation (x,y,z) -> (x,-z,y) preserves the winding and the metric scale.
    coords = xyz[:, [0, 2, 1]]
    coords[:, 1] *= -1
    mesh = bpy.data.meshes.new(entry["name"])
    mesh.vertices.add(n)
    mesh.vertices.foreach_set("co", coords.ravel())
    mesh.loops.add(3 * t)
    mesh.loops.foreach_set("vertex_index", indices)
    mesh.polygons.add(t)
    mesh.polygons.foreach_set("loop_start", np.arange(0, 3 * t, 3, dtype=np.int32))
    mesh.polygons.foreach_set("use_smooth", np.ones(t, dtype=bool))
    mesh.update(calc_edges=True)
    albedo = mesh.color_attributes.new(name="albedo", type="FLOAT_COLOR", domain="POINT")
    rgba = np.ones((n, 4), dtype=np.float32)
    rgba[:, :3] = rgb
    albedo.data.foreach_set("color", rgba.ravel())
    if np.any(uv):
        mesh.uv_layers.new(name="UVMap", do_init=False).data.foreach_set("uv", uv[indices].ravel())
    mesh.materials.append(material)
    bpy.context.scene.collection.objects.link(bpy.data.objects.new(entry["name"], mesh))


# Aligned bark fibres follow the unwrapped stem UVs. All other grain is in
# metres, so a fleck on the slate keeps its size across different batches.
# Each entry specifies frequency, relief in metres, roughness, thin transmission.
SURFACE = {
    "bark": ((155, 29, 1), .00114, .90, 0),
    "slate": ((125, 125, 780), .00041, .66, 0),
    "soil": ((570, 570, 570), .00118, .9, 0),
    "stoneware": ((520, 520, 520), .000052, .51, 0),
    "fern": ((240, 240, 240), .000025, .50, .22),
    "needles": ((360, 360, 360), .000026, .42, .17),
    "moss": ((105, 105, 105), .000085, .64, .14),
    "spores": ((220, 220, 220), .00003, .55, .06),
}


def grain_maps(tree, kind, bump, color):
    """Restore fissures below vertex scale without applying the bark tint twice."""
    assets = Path(__file__).resolve().parents[1] / "site" / "experimental" / "assets"
    bark = kind == "bark"
    path = assets / ("textures_v3/bark" if bark else "v4/grey_slate")
    node, link = tree.nodes.new, tree.links.new
    uv = node("ShaderNodeVectorMath")
    uv.operation = "MULTIPLY"
    uv.inputs[1].default_value = (2, 4, 1) if bark else (2.5, 2.5, 1)
    link(node("ShaderNodeTexCoord").outputs["UV"], uv.inputs[0])

    def sample(channel):
        texture = node("ShaderNodeTexImage")
        texture.image = bpy.data.images.load(f"{path}_{channel}.webp", check_existing=True)
        if channel == "normal":
            texture.image.colorspace_settings.name = "Non-Color"
        link(uv.outputs[0], texture.inputs["Vector"])
        return texture.outputs[0]

    normal = node("ShaderNodeNormalMap")
    normal.inputs["Strength"].default_value = .94 if bark else .74
    link(sample("normal"), normal.inputs["Color"])
    link(normal.outputs[0], bump.inputs["Normal"])
    # Normalize the linear luminance of the two local texture sets, bounding
    # extreme flecks to preserve headroom under grazing light.
    luma = node("ShaderNodeRGBToBW")
    link(sample("albedo"), luma.inputs[0])
    tone = node("ShaderNodeMapRange")
    tone.inputs["From Max"].default_value = .159 if bark else .049
    tone.inputs["To Min"].default_value = .24
    tone.inputs["To Max"].default_value = 1.93
    link(luma.outputs[0], tone.inputs["Value"])
    flakes = node("ShaderNodeMixRGB")
    flakes.blend_type = "MULTIPLY"
    flakes.inputs[0].default_value = 1
    link(color, flakes.inputs[1])
    link(tone.outputs[0], flakes.inputs[2])
    return flakes.outputs[0]


def microrelief(tree, coord, grain, kind):
    # The soil crust also needs the hollows between adjacent crumbs.
    # On the swollen roots, break up UV stretch with real-space fibres.
    node, link = tree.nodes.new, tree.links.new
    if kind == "soil":
        fine = node("ShaderNodeTexVoronoi")
        fine.feature = "DISTANCE_TO_EDGE"
        fine.inputs["Scale"].default_value = 462
        link(coord.outputs["Object"], fine.inputs["Vector"])
        # Fibre roots and leaf litter share the soil material but are
        # identified by the second UV tile, just as in the web shader.
        tile = node("ShaderNodeSeparateXYZ")
        link(coord.outputs["UV"], tile.inputs[0])
        mask = node("ShaderNodeMath")
        mask.operation = "LESS_THAN"
        mask.inputs[1].default_value = .5
        link(tile.outputs[0], mask.inputs[0])
        amount = node("ShaderNodeMath")
        amount.operation = "MULTIPLY"
        amount.inputs[1].default_value = .54
        link(mask.outputs[0], amount.inputs[0])

    elif kind == "bark":
        basis = node("ShaderNodeVectorMath")
        basis.operation = "MULTIPLY"
        basis.inputs[1].default_value = (1380, 1380, 232)
        link(coord.outputs["Object"], basis.inputs[0])
        fine = node("ShaderNodeTexNoise")
        fine.inputs["Scale"].default_value = 1
        fine.inputs["Detail"].default_value = 3.5
        link(basis.outputs[0], fine.inputs["Vector"])
        amount = .45
    else:
        return grain
    blend = node("ShaderNodeMixRGB")
    if kind == "soil":
        link(amount.outputs[0], blend.inputs[0])
    else:
        blend.inputs[0].default_value = amount
    link(grain, blend.inputs[1])
    link(fine.outputs[0], blend.inputs[2])
    if kind == "bark":
        return broken_edges(tree, coord, blend.outputs[0])
    return blend.outputs[0]


def broken_edges(tree, coord, grain):
    # Narrow, torn secondary seams over the much longer modeled flutes.
    node, link = tree.nodes.new, tree.links.new
    scale = node("ShaderNodeVectorMath")
    scale.operation = "MULTIPLY"
    scale.inputs[1].default_value = (96, 14, 1)
    link(coord.outputs["UV"], scale.inputs[0])
    # A slight deflection keeps parallel splits from closing into a
    # regular polygon mesh, especially on the softer branch collars.
    drift = node("ShaderNodeTexNoise")
    drift.inputs["Scale"].default_value = .81
    drift.inputs["Detail"].default_value = 3.0
    link(scale.outputs[0], drift.inputs["Vector"])
    warp = node("ShaderNodeVectorMath")
    warp.operation = "MULTIPLY_ADD"
    link(drift.outputs["Color"], warp.inputs[0])
    warp.inputs[1].default_value = (.74, .22, 0)
    link(scale.outputs[0], warp.inputs[2])
    edge = node("ShaderNodeTexVoronoi")
    edge.voronoi_dimensions = "2D"
    edge.feature = "DISTANCE_TO_EDGE"
    edge.inputs["Scale"].default_value = 1
    link(warp.outputs[0], edge.inputs["Vector"])
    lip = node("ShaderNodeValToRGB")
    ramp = lip.color_ramp
    ramp.elements[0].color = (.02, .02, .02, 1)
    ramp.elements[1].position = .17
    ramp.elements[1].color = (.47, .47, .47, 1)
    ramp.elements.new(.086).color = (.72, .72, .72, 1)
    link(edge.outputs[0], lip.inputs[0])
    skin = node("ShaderNodeMixRGB")
    skin.inputs[0].default_value = .32
    link(grain, skin.inputs[1])
    link(lip.outputs[0], skin.inputs[2])
    return skin.outputs[0]


def relief(tree, kind, bsdf):
    scale, distance, _, _ = SURFACE[kind]
    node, link = tree.nodes.new, tree.links.new
    coord = node("ShaderNodeTexCoord")
    basis = node("ShaderNodeVectorMath")
    basis.operation = "MULTIPLY"
    basis.inputs[1].default_value = scale
    link(coord.outputs["UV" if kind == "bark" else "Object"], basis.inputs[0])
    grain = node("ShaderNodeTexNoise")
    grain.inputs["Scale"].default_value = 1
    grain.inputs["Detail"].default_value = 4
    grain.inputs["Roughness"].default_value = .6
    link(basis.outputs[0], grain.inputs["Vector"])
    bump = node("ShaderNodeBump")
    bump.inputs["Strength"].default_value = .52
    bump.inputs["Distance"].default_value = distance
    detail = microrelief(tree, coord, grain.outputs["Fac"], kind)
    link(detail, bump.inputs["Height"])
    link(bump.outputs[0], bsdf.inputs["Normal"])
    ramp = node("ShaderNodeValToRGB")
    dark, light = ramp.color_ramp.elements
    dark.position, light.position = .27, .73
    dark.color = (.44, .4, .38, 1) if kind == "bark" else (.73, .8, .77, 1)
    light.color = (1.34, 1.18, 1.02, 1) if kind == "moss" else (1.2, 1.15, 1.1, 1)
    if kind == "soil":
        dark.position, light.position = .17, .52
        dark.color, light.color = (.20,.15,.10,1), (1.8,1.68,1.57,1)
    if kind == "bark":
        dark.position, light.position = .343, .675
        dark.color, light.color = (.22,.19,.16,1), (1.32,1.29,1.18,1)
    link(detail, ramp.inputs[0])
    if kind in ("bark", "slate"):
        return grain_maps(tree, kind, bump, ramp.outputs[0])
    return ramp.outputs[0]


def leaf_light(tree, kind, pigment, bsdf, transmission):
    """Diffuse leaf transmission, with opaque stems and no second interior cuticle."""
    node, link = tree.nodes.new, tree.links.new
    thin = node("ShaderNodeBsdfTranslucent")
    tint = node("ShaderNodeMixRGB")
    tint.blend_type = "MULTIPLY"
    tint.inputs[0].default_value = 1
    tint.inputs[2].default_value = (.62, 1, .40, 1)
    link(pigment.outputs[0], tint.inputs[1])
    link(tint.outputs[0], thin.inputs["Color"])
    mix = node("ShaderNodeMixShader")
    mix.inputs[0].default_value = transmission
    link(bsdf.outputs[0], mix.inputs[1])
    link(thin.outputs[0], mix.inputs[2])
    if kind in ("needles", "fern"):
        needle = kind == "needles"
        uv = node("ShaderNodeSeparateXYZ")
        link(node("ShaderNodeTexCoord").outputs["UV"], uv.inputs[0])
        mask = node("ShaderNodeMath")
        mask.operation = "GREATER_THAN"
        mask.inputs[1].default_value = -.5 if needle else .5
        link(uv.outputs[int(needle)], mask.inputs[0])
        weight = node("ShaderNodeMath")
        weight.operation = "MULTIPLY"
        weight.inputs[1].default_value = transmission
        link(mask.outputs[0], weight.inputs[0])
        link(weight.outputs[0], mix.inputs[0])
        if needle:
            # A solid needle is a closed volume. A ray transmitted through
            # the near wall must leave the far wall without a second tint.
            inside = node("ShaderNodeMath")
            inside.operation = "MULTIPLY"
            link(mask.outputs[0], inside.inputs[0])
            link(node("ShaderNodeNewGeometry").outputs["Backfacing"], inside.inputs[1])
            exit_surface = node("ShaderNodeMixShader")
            link(inside.outputs[0], exit_surface.inputs[0])
            link(mix.outputs[0], exit_surface.inputs[1])
            link(node("ShaderNodeBsdfTransparent").outputs[0], exit_surface.inputs[2])
            mix = exit_surface
    link(mix.outputs[0], tree.nodes["Material Output"].inputs["Surface"])


def surface(kind):
    mat = bpy.data.materials.new(kind)
    mat.use_nodes = True
    tree = mat.node_tree
    node, link = tree.nodes.new, tree.links.new
    bsdf = tree.nodes["Principled BSDF"]
    _, _, roughness, transmission = SURFACE[kind]
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["IOR"].default_value = 1.42
    if kind == "bark":
        bsdf.inputs["Specular IOR Level"].default_value = .24
    attr = node("ShaderNodeAttribute")
    attr.attribute_name = "albedo"
    pigment = node("ShaderNodeMixRGB")
    pigment.blend_type = "MULTIPLY"
    pigment.inputs[0].default_value = 1
    link(attr.outputs["Color"], pigment.inputs[1])
    link(relief(tree, kind, bsdf), pigment.inputs[2])
    link(pigment.outputs[0], bsdf.inputs["Base Color"])
    if transmission:
        leaf_light(tree, kind, pigment, bsdf, transmission)
    return mat


def daylight(scene):
    world = bpy.data.worlds.new("Sky")
    scene.world = world
    world.use_nodes = True
    background = world.node_tree.nodes["Background"]
    background.inputs["Color"].default_value = (.76, .84, 1, 1)
    background.inputs["Strength"].default_value = .56

    def panel(name, pos, color, watts, width, height):
        light = bpy.data.lights.new(name, "AREA")
        light.shape = "RECTANGLE"
        light.size, light.size_y = width, height
        light.color, light.energy = color, watts
        obj = bpy.data.objects.new(name, light)
        obj.location = pos
        obj.rotation_euler = (Vector((-1.32, .78, .61)) - obj.location).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(obj)

    # The transparent capture omits the office. Supply its three principal
    # illuminants in Blender coordinates, including the warm desk bounce.
    panel("Window", (-.36, 1.66, 1.81), (.88, .94, 1), 110, 1.35, 1.2)
    panel("Room fill", (-1.85, -.13, 1.37), (1, .94, .86), 30, .88, 1.15)
    panel("Desk bounce", (-1, .05, .37), (1, .84, .69), 5, .93, .45)


def write_seeds(path, batches):
    seeds = np.concatenate(batches)
    header = (
        f"ply\nformat binary_little_endian 1.0\nelement vertex {len(seeds)}\n"
        "property float x\nproperty float y\nproperty float z\n"
        "property uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n"
    )
    with path.open("wb") as stream:
        stream.write(header.encode("ascii"))
        seeds.tofile(stream)


def build(regions, directory, root, seed_budget=120000):
    manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    total = sum(batch["vertices"] for batch in manifest)
    if not total:
        raise ValueError("Empty grove master")
    regions.v.clear_scene()
    regions.v.configure_cycles_cuda()
    scene = bpy.context.scene
    scene.render.use_persistent_data = True
    materials = {kind: surface(kind) for kind in {batch["kind"] for batch in manifest}}
    # Retain the original Three.js frame in the PLY. Use actual reflectance
    # instead of the unconnected default values of a shader's input sockets.
    rng = np.random.default_rng(1391960)
    seeds = []
    for entry in manifest:
        arrays = read_batch(directory, entry)
        add_mesh(entry, arrays, materials[entry["kind"]])
        xyz, rgb = arrays[:2]
        count = min(len(xyz), 512 + math.ceil(seed_budget * len(xyz) / total))
        ids = rng.choice(len(xyz), count, replace=False)
        sample = np.empty(count, dtype=[("p", "<f4", 3), ("rgb", "u1", 3)])
        sample["p"] = xyz[ids]
        linear = np.clip(rgb[ids], 0, 1)
        srgb = np.where(linear < .0031308, 12.92 * linear, 1.055 * linear ** (1 / 2.4) - .055)
        sample["rgb"] = np.rint(255 * srgb)
        seeds.append(sample)
    write_seeds(root / "points3d.ply", seeds)
    daylight(scene)
    print(f"Loaded {total:,} vertices in {len(manifest)} batches", flush=True)
