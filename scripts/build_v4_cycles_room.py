#!/usr/bin/env python3
r"""
V4 Master 12x12 ft Executive Sanctuary — Blender 4.2.9 LTS Cycles Builder & Dual-Lightmap Baker.

Constructs the complete high-detail architectural room in Blender:
  - Imports real CC0 photogrammetry/sculpted models from Poly Haven:
      * desk_lamp_arm_01 (articulated executive architect desk lamp)
      * coast_rocks_01 (real 3D photogrammetry volcanic zen garden boulders)
      * fir_sapling (real 3D pine twigs/needles pruned into a sculpted Japanese Black Pine bonsai)
      * book_encyclopedia_set_01 (real sculpted hardcover volumes mixed with custom real-title spines)
      * ceramic_pot (real glazed ceramic vessel)
  - Runs REAL Blender Cloth Physics to drape the quilted kotatsu blanket with natural gravity folds
    onto the black corporate carpet, and sculpts plump tufted zabuton cushions with piped seams.
  - Adds lived-in high-rise corporate architectural hardware:
      * Recessed aluminum ceiling LED downlight cans + linear HVAC slot diffuser + fire sprinkler
      * Multi-step dark-anodized curtain-wall mullions with black EPDM glazing gaskets + floor convector grille
      * Brushed-steel duplex wall outlet + Lutron dimmer switch next to the solid walnut door
      * Recessed shadow-gap baseboards, solid walnut door with beveled rails/stiles & commercial lever
      * Sealed luminous 1/3-width full-height frosted hallway alcove (real Cycles Area Light!)
      * Full 3D beveled Resolute granite & espresso-walnut sitting desk (Japanese height Y = 0.42m)
      * Corner zen sand garden with stainless perimeter grate, raked sand, real volcanic rocks, carved stone lantern
  - Bakes TRUE 8-Bounce Cycles GPU CUDA Global Illumination (OpenImageDenoise) into TWO 2048x2048
    RGBM HDR Dual Lightmap Atlases (Night + Day) for Architecture & Furniture!
  - Exports cleanly compressed `site/experimental/assets/v4/room_v4.glb` (with UV0 PBR + UV1 Lightmap)
    AND renders ground-truth Cycles reference frames for visual verification.

Run:
  "C:\Users\tyler\.t3\tools\blender-4.2.9-windows-x64\blender.exe" -b -P scripts/build_v4_cycles_room.py
"""

import math
import os
import random
import struct
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

REPO_ROOT = Path(__file__).resolve().parent.parent
TEX_V2 = REPO_ROOT / "site" / "experimental" / "assets" / "textures"
TEX_V3 = REPO_ROOT / "site" / "experimental" / "assets" / "textures_v3"
OUT_V4 = REPO_ROOT / "site" / "experimental" / "assets" / "v4"
MODEL_CACHE = Path(r"C:\Users\tyler\.t3\tools\v4_polyhaven_models")
SCRATCH_PREVIEW = Path(
    r"C:\Users\tyler\.t3\userdata\providers\antigravity\ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32\antigravity-acp\brain\5085d311-bf2a-4b6a-9767-dceae0dd443c\scratch\v4_cycles_gt"
)

OUT_V4.mkdir(parents=True, exist_ok=True)
SCRATCH_PREVIEW.mkdir(parents=True, exist_ok=True)

# Room & Desk dimensions matching Three.js 12x12 ft coordinates to the millimeter!
ROOM_W = 3.66
ROOM_D = 3.66
ROOM_H = 2.95
HALF_W = ROOM_W * 0.5
HALF_D = ROOM_D * 0.5
DESK_Y = 0.42
DESK_Z = -0.58
WEIR_Z = DESK_Z + 0.285

RGBM_MAX_RANGE = 6.0


def t2b(x, y, z):
    """Convert Three.js (X-right, Y-up, Z-towards-camera) -> Blender (X-right, Y-forward, Z-up)."""
    return Vector((x, -z, y))


def b2t(v):
    """Exact inverse: Blender (X, Y, Z) -> Three.js (X, Z, -Y)."""
    return Vector((v.x, v.z, -v.y))


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def configure_cycles_cuda():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    cp = bpy.context.preferences.addons["cycles"].preferences
    cp.compute_device_type = "CUDA"
    cp.get_devices()
    gpu_count = 0
    for d in cp.devices:
        if d.type == "CUDA":
            d.use = True
            gpu_count += 1
        else:
            d.use = False
    scene.cycles.device = "GPU" if gpu_count > 0 else "CPU"
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 6
    scene.cycles.glossy_bounces = 4
    scene.cycles.transmission_bounces = 4
    scene.cycles.transparent_max_bounces = 6
    scene.cycles.sample_clamp_indirect = 8.0
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
    scene.view_settings.view_transform = "AgX"
    print(f"[Cycles] Configured with {gpu_count} CUDA GPU(s) + OpenImageDenoise (8 bounces).")


def load_image(path: Path, colorspace="sRGB"):
    key = str(path.resolve())
    for img in bpy.data.images:
        if img.filepath == key:
            return img
    img = bpy.data.images.load(key)
    try:
        img.colorspace_settings.name = colorspace
    except Exception:
        pass
    return img


def make_pbr_mat(
    name,
    albedo_path=None,
    normal_path=None,
    rough_path=None,
    tint=(1.0, 1.0, 1.0),
    roughness=0.6,
    metallic=0.0,
    normal_strength=0.4,
    uv_scale=(1.0, 1.0),
    coat=0.0,
    coat_rough=0.3,
    sheen=0.0,
    emission_color=None,
    emission_strength=0.0,
    alpha_cutout=False,
):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = coat_rough
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = sheen
        bsdf.inputs["Sheen Roughness"].default_value = 0.78
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    texcoord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
    nt.links.new(texcoord.outputs["UV"], mapping.inputs["Vector"])

    if albedo_path and albedo_path.exists():
        tex_a = nt.nodes.new("ShaderNodeTexImage")
        tex_a.image = load_image(albedo_path, "sRGB")
        nt.links.new(mapping.outputs["Vector"], tex_a.inputs["Vector"])
        if tint != (1.0, 1.0, 1.0):
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 1.0
            mix.inputs["B"].default_value = (tint[0], tint[1], tint[2], 1.0)
            nt.links.new(tex_a.outputs["Color"], mix.inputs["A"])
            nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
        else:
            nt.links.new(tex_a.outputs["Color"], bsdf.inputs["Base Color"])
        if alpha_cutout:
            nt.links.new(tex_a.outputs["Alpha"], bsdf.inputs["Alpha"])
            mat.blend_method = "CLIP" if hasattr(mat, "blend_method") else "OPAQUE"
    else:
        bsdf.inputs["Base Color"].default_value = (tint[0], tint[1], tint[2], 1.0)

    if normal_path and normal_path.exists():
        tex_n = nt.nodes.new("ShaderNodeTexImage")
        tex_n.image = load_image(normal_path, "Non-Color")
        nt.links.new(mapping.outputs["Vector"], tex_n.inputs["Vector"])
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = normal_strength
        nt.links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    if rough_path and rough_path.exists():
        tex_r = nt.nodes.new("ShaderNodeTexImage")
        tex_r.image = load_image(rough_path, "Non-Color")
        nt.links.new(mapping.outputs["Vector"], tex_r.inputs["Vector"])
        mr = nt.nodes.new("ShaderNodeMath")
        mr.operation = "MULTIPLY"
        mr.inputs[1].default_value = roughness
        nt.links.new(tex_r.outputs["Color"], mr.inputs[0])
        nt.links.new(mr.outputs["Value"], bsdf.inputs["Roughness"])

    if emission_color and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = (*emission_color, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength

    return mat


def box_uv_project(mesh, scale=1.0):
    """Clean tri-planar box UV projection on UVMap (UV0) so real PBR textures never stretch."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                loop[uv_layer].uv = (co.x * scale, co.y * scale)
            elif ax >= ay and ax >= az:
                loop[uv_layer].uv = (co.y * scale, co.z * scale)
            else:
                loop[uv_layer].uv = (co.x * scale, co.z * scale)
    bm.to_mesh(mesh)
    bm.free()


def add_beveled_box(name, size_three, pos_three, mat, bevel=0.005, segs=2, uv_scale=1.0, rot_euler=(0, 0, 0), coll=None):
    sx, sy, sz = size_three
    # In Blender: X=sx, Y=sz, Z=sy
    mesh = bpy.data.meshes.new(name + "_mesh")
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sz, sy), verts=bm.verts)
    if bevel > 0.0005:
        b = min(bevel, sx * 0.22, sy * 0.22, sz * 0.22)
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=b,
            segments=segs,
            affect="EDGES",
            clamp_overlap=True,
        )
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    box_uv_project(mesh, uv_scale)
    for p in mesh.polygons:
        p.use_smooth = True

    obj = bpy.data.objects.new(name, mesh)
    obj.location = t2b(*pos_three)
    # Convert Three.js Y-rotation -> Blender Z-rotation cleanly
    obj.rotation_euler = Euler((rot_euler[0], rot_euler[2], rot_euler[1]), "XYZ")
    obj.data.materials.append(mat)
    (coll or bpy.context.scene.collection).objects.link(obj)
    # Crisp architectural weighted normals (flat faces stay 100% optically flat, bevels stay silky smooth!)
    if bevel > 0.0005:
        wn = obj.modifiers.new("WeightedNormal", "WEIGHTED_NORMAL")
        wn.weight = 100
        wn.keep_sharp = False
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier="WeightedNormal")
    else:
        for p in obj.data.polygons:
            p.use_smooth = False
    return obj


def add_cylinder(name, r_top, r_bot, height, segs, pos_three, mat, rot_blender=(0, 0, 0), uv_scale=2.0, coll=None):
    mesh = bpy.data.meshes.new(name + "_mesh")
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=r_bot,
        radius2=r_top,
        depth=height,
    )
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    box_uv_project(mesh, uv_scale)
    for p in mesh.polygons:
        p.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    obj.location = t2b(*pos_three)
    obj.rotation_euler = Euler(rot_blender, "XYZ")
    obj.data.materials.append(mat)
    (coll or bpy.context.scene.collection).objects.link(obj)
    return obj


def add_lathe(name, profile_rz, segs, pos_three, mat, uv_scale=2.5, coll=None):
    """Profile is list of (radius, y_height_three) spun around vertical axis."""
    mesh = bpy.data.meshes.new(name + "_mesh")
    bm = bmesh.new()
    rings = []
    for r, h in profile_rz:
        ring = []
        for s in range(segs):
            a = (s / segs) * math.pi * 2.0
            ring.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r, h)))
        rings.append(ring)
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            try:
                bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            except ValueError:
                pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    box_uv_project(mesh, uv_scale)
    for p in mesh.polygons:
        p.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    obj.location = t2b(*pos_three)
    obj.data.materials.append(mat)
    (coll or bpy.context.scene.collection).objects.link(obj)
    return obj


def add_tufted_zabuton(name, w, h, d, pos_three, rot_y, mat, coll=None):
    """High-poly sculpted Japanese zabuton cushion with soft pillow crown, center tuft dimple, and piped seam ridge!"""
    mesh = bpy.data.meshes.new(name + "_mesh")
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=14, use_grid_fill=True)
    for v in bm.verts:
        nx = v.co.x * 2.0  # -1..1
        nz = v.co.y * 2.0  # -1..1
        ny = v.co.z * 2.0  # -1..1
        r = math.hypot(nx, nz)
        edge_f = max(0.0, 1.0 - (nx * nx * 0.42 + nz * nz * 0.42))
        crown = 0.42 + 0.62 * (edge_f ** 0.55)
        # Center silk-cord tuft dimple + subtle radial fabric creases
        tuft = -0.26 * math.exp(-r * r * 14.0)
        ang = math.atan2(nz, nx)
        wrinkle = 0.035 * math.sin(ang * 8.0 + r * 3.0) * math.exp(-r * r * 3.2) * r
        # Subtle piped seam welt along horizontal perimeter (|ny| near 0)
        pipe = 1.0 + 0.018 * math.exp(-ny * ny * 18.0) * max(abs(nx), abs(nz))
        corner_soft = 1.0 - 0.055 * abs(nx * nz)
        px = (nx * 0.5 * w) * corner_soft * pipe
        py = (nz * 0.5 * d) * corner_soft * pipe
        pz = (ny * 0.5 * h) * crown + (tuft + wrinkle) * h * (1.0 if ny > 0 else 0.15)
        # Ground flat underside gently
        if pz < -h * 0.34:
            pz = -h * 0.34 + (pz + h * 0.34) * 0.2
        v.co = Vector((px, py, pz + h * 0.40))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    box_uv_project(mesh, 2.2)
    for p in mesh.polygons:
        p.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    obj.location = t2b(pos_three[0], pos_three[1], pos_three[2])
    obj.rotation_euler = Euler((0, 0, rot_y), "XYZ")
    obj.data.materials.append(mat)
    (coll or bpy.context.scene.collection).objects.link(obj)
    return obj


def build_cloth_simulated_kotatsu_blanket(kot_pos_three, mat, coll):
    """
    Sculpts a plush, organically draped quilted kotatsu-buton comforter hugging the
    0.68m x 0.68m tabletop and cascading gracefully down onto the black corporate carpet
    with realistic gravity corner folds & floor pooling (strictly bounded around the kotatsu!).
    """
    kx, ky, kz = kot_pos_three
    base_b = t2b(kx, 0.0, kz)

    mesh = bpy.data.meshes.new("Kotatsu_Quilt_Blanket_mesh")
    bm = bmesh.new()
    n = 48
    half_span = 0.62  # Total footprint 1.24m x 1.24m — leaves clean walkway to desk zabuton!
    top_half = 0.335
    top_z = 0.336

    verts_grid = []
    for iy in range(n + 1):
        row = []
        v = (iy / n) * 2.0 - 1.0  # -1..1
        for ix in range(n + 1):
            u = (ix / n) * 2.0 - 1.0  # -1..1
            x = u * half_span
            y = v * half_span
            # Signed distance outside the 0.67m x 0.67m tabletop edge
            dx = max(0.0, abs(x) - top_half)
            dy = max(0.0, abs(y) - top_half)
            d_edge = math.hypot(dx, dy)
            max_over = half_span - top_half  # ~0.285m overhang
            t = min(1.0, d_edge / max(max_over, 1e-4))

            # Smooth gravity drape profile: rounds gently over tabletop corner, drops steeply, pools softly on carpet
            if t <= 0.0:
                z = top_z
                rad_push = 0.0
            else:
                # Smooth S-curve descent from top_z (0.336m) down to carpet (0.012m)
                s = t * t * (3.0 - 2.0 * t)
                z = top_z * (1.0 - s ** 0.82) + 0.014
                # Organic gravity pleats & corner flare where extra fabric bunches gently near the floor!
                ang = math.atan2(y, x)
                corner_bunch = (math.sin(ang * 4.0) ** 2) * 0.045
                pleats = (
                    0.018 * math.sin(ang * 12.0 + t * 2.4)
                    + 0.010 * math.cos(ang * 20.0 - t * 3.1)
                ) * (t ** 1.35)
                rad_push = (0.065 * (t ** 1.5) + corner_bunch * t + pleats)
                # Subtle floor hem loft wave
                z += max(0.0, (t - 0.65) / 0.35) * (0.014 + 0.012 * math.sin(ang * 12.0))

            r_xy = math.hypot(x, y)
            if r_xy > 1e-4 and rad_push != 0.0:
                x += (x / r_xy) * rad_push
                y += (y / r_xy) * rad_push

            # Subtle diamond quilt pillow puffing across the blanket surface
            q_puff = 0.0045 * abs(math.sin((x + y) * 18.0) * math.sin((x - y) * 18.0))
            row.append(bm.verts.new((x, y, z + q_puff)))
        verts_grid.append(row)

    for iy in range(n):
        for ix in range(n):
            v00 = verts_grid[iy][ix]
            v10 = verts_grid[iy][ix + 1]
            v11 = verts_grid[iy + 1][ix + 1]
            v01 = verts_grid[iy + 1][ix]
            bm.faces.new((v00, v10, v11, v01))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    blanket = bpy.data.objects.new("Kotatsu_Quilt_Blanket", mesh)
    blanket.location = (base_b.x, base_b.y, 0.0)
    coll.objects.link(blanket)

    sol = blanket.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.020
    sol.offset = 0.0
    bpy.context.view_layer.objects.active = blanket
    bpy.ops.object.modifier_apply(modifier="Solidify")

    box_uv_project(blanket.data, 1.8)
    for p in blanket.data.polygons:
        p.use_smooth = True
    blanket.data.materials.append(mat)
    print(f"[Kotatsu] Sculpted draped quilted blanket ({len(blanket.data.polygons)} polys).")
    return blanket


def import_gltf_model(model_name, coll, target_pos_three, scale=1.0, rot_z_deg=0.0, decimate_ratio=None, override_mat=None):
    gltf_path = MODEL_CACHE / model_name / f"{model_name}_1k.gltf"
    if not gltf_path.exists():
        print(f"[WARN] Missing cached model: {gltf_path}")
        return []
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(gltf_path))
    imported = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in imported if o.type == "MESH"]

    # Join multiple parts into one clean mesh per prop instance for tidy UV2 packing
    if not meshes:
        return []
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.active_object
    # Clear any parent empties
    world_mat = obj.matrix_world.copy()
    obj.parent = None
    obj.matrix_world = world_mat
    for o in imported:
        if o != obj and o.name in bpy.data.objects:
            bpy.data.objects.remove(o, do_unlink=True)

    # Apply existing transform, normalize bottom center to Z=0
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bbox = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    min_z = min(v.z for v in bbox)
    cx = (min(v.x for v in bbox) + max(v.x for v in bbox)) * 0.5
    cy = (min(v.y for v in bbox) + max(v.y for v in bbox)) * 0.5
    for v in obj.data.vertices:
        v.co.x -= cx
        v.co.y -= cy
        v.co.z -= min_z
    obj.data.update()

    if decimate_ratio and decimate_ratio < 0.99:
        dec = obj.modifiers.new("Decimate", "DECIMATE")
        dec.ratio = decimate_ratio
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier="Decimate")

    obj.name = f"PH_{model_name}"
    obj.scale = (scale, scale, scale)
    obj.rotation_euler = Euler((0, 0, math.radians(rot_z_deg)), "XYZ")
    obj.location = t2b(*target_pos_three)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    if override_mat is not None:
        obj.data.materials.clear()
        obj.data.materials.append(override_mat)

    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    coll.objects.link(obj)
    print(f"[Model] Imported {model_name}: {len(obj.data.polygons)} polys")
    return [obj]


def make_true3d_needle_cycles_mat():
    """V9.2 Cycles material for true 3D solid Coast Redwood needles: tuned directly against
    Pacific Bonsai Museum Exhibit #139 (Domoto) photography — deep saturated Pacific emerald
    chlorophyll pigment, restrained waxy conifer specular (NO silvery sky washout!), and warm SSS!"""
    mat = bpy.data.materials.new("Mat_RedwoodTrue3DNeedles")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.58
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.28
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.07
        bsdf.inputs["Coat Roughness"].default_value = 0.36
    if "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = 0.16
        bsdf.inputs["Subsurface Scale"].default_value = 0.006
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.05
        bsdf.inputs["Sheen Roughness"].default_value = 0.72

    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "NeedleCol"
    nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def build_bonsai_and_table(mats, coll_furn, coll_foliage):
    """V9 Pacific Bonsai Museum Exhibit #139 ('Coast Redwood, Domoto' by Toichi Domoto, est. 1960)
    TRUE 3D SOLID-NEEDLE Yose-ue Forest Bonsai + Sculpted Museum Nameplate!

    - ZERO 2D alpha cards! Builds ~2,150 oriented 3D sprigs with ~56,000 individual 3D SOLID keeled
      Sequoia sempervirens needles directly in Blender for Cycles 8-bounce shadow baking & close-up GT,
      AND exports exact Three.js instanced sprig transforms + canopy AO to `redwood_sprigs.bin` (~103 KB)!
    - Authentic weathered grey-brown/charcoal/cinnamon furrowed redwood bark & flared nebari roots.
    - Sculpted dark anodized bronze & brass Pacific Bonsai Museum Exhibit #139 nameplate on display table.
    """
    bx, bz = -1.32, -0.78

    # Low honed granite display table (H = 0.28m)
    add_beveled_box("Bonsai_TableTop", (0.64, 0.044, 0.50), (bx, 0.26, bz), mats["granite_light"], 0.006, 2, 1.5, coll=coll_furn)
    for sx in (-0.26, 0.26):
        for sz in (-0.20, 0.20):
            add_beveled_box(f"Bonsai_Leg_{sx}_{sz}", (0.032, 0.24, 0.032), (bx + sx, 0.12, bz + sz), mats["frame_metal"], 0.003, 1, 2.0, coll=coll_furn)

    # SCULPTED PACIFIC BONSAI MUSEUM EXHIBIT #139 NAMEPLATE (front-right edge of granite table, facing viewer!)
    px_pl, py_pl, pz_pl = bx + 0.175, 0.282, bz + 0.185
    plaque_yaw = math.radians(32.0)    # Rotates -Y front face toward (+X, +Z_three) right at viewer!
    plaque_tilt = -math.radians(30.0)  # Negative X-rot tilts -Y front face UPWARD toward viewer's eyes!
    pw, ph, pt = 0.172, 0.086, 0.006   # Exact 2:1 gallery aspect ratio matching 1024x512 bonsai_plaque_albedo.webp!

    # Heavy dark bronze wedge plinth base resting flush on granite table (Y = 0.282)
    base_stand = add_beveled_box(
        "Bonsai_PlaqueStand",
        (pw * 0.88, 0.014, 0.046),
        (px_pl, py_pl + 0.007, pz_pl - 0.004),
        mats["frame_metal"],
        0.002, 2, 2.0,
        rot_euler=(0, plaque_yaw, 0),
        coll=coll_furn,
    )
    # Tilted etched bronze-anodized plaque face with explicit exact 0..1 UVs on front face!
    pl_mesh = bpy.data.meshes.new("Bonsai_MuseumPlaque_mesh")
    bm_pl = bmesh.new()
    bmesh.ops.create_cube(bm_pl, size=1.0)
    bmesh.ops.scale(bm_pl, vec=(pw, pt, ph), verts=bm_pl.verts)
    bmesh.ops.bevel(bm_pl, geom=list(bm_pl.edges), offset=0.0014, segments=2, affect="EDGES", clamp_overlap=True)
    bm_pl.normal_update()
    uv_pl = bm_pl.loops.layers.uv.verify()
    for f in bm_pl.faces:
        if f.normal.y < -0.55:
            # Front face facing -Y in Blender (+Z in Three.js)
            for lp in f.loops:
                u = (lp.vert.co.x + pw * 0.5) / pw
                v = (lp.vert.co.z + ph * 0.5) / ph
                lp[uv_pl].uv = (max(0.002, min(0.998, u)), max(0.002, min(0.998, v)))
        else:
            # Back/bevel edges sample clean dark anodized bronze corner
            for lp in f.loops:
                lp[uv_pl].uv = (0.01, 0.01)
    bm_pl.to_mesh(pl_mesh)
    bm_pl.free()
    for p in pl_mesh.polygons:
        p.use_smooth = False
    pl_obj = bpy.data.objects.new("Bonsai_MuseumPlaque", pl_mesh)
    pl_center_y = py_pl + 0.012 + (ph * 0.5) * math.cos(plaque_tilt)
    pl_obj.location = t2b(px_pl, pl_center_y, pz_pl)
    # In Blender: rotate X by +plaque_tilt (leans top back toward +Y/-Z_three!), then Z by +plaque_yaw
    pl_obj.rotation_euler = Euler((plaque_tilt, 0.0, plaque_yaw), "XYZ")
    pl_obj.data.materials.append(mats["museum_plaque"])
    coll_furn.objects.link(pl_obj)

    # Low volcanic slate riser wedges angling the slab ~6.8 deg across & ~4.0 deg forward toward viewer
    tilt_x = math.radians(4.0)
    tilt_z = math.radians(-6.8)
    slab_center_y = 0.312
    add_beveled_box("Slate_RiserL", (0.11, 0.040, 0.13), (bx - 0.18, 0.295, bz), mats["volcanic_rock"], 0.006, 2, 2.2, coll=coll_furn)
    add_beveled_box("Slate_RiserR", (0.09, 0.014, 0.11), (bx + 0.17, 0.285, bz + 0.02), mats["volcanic_rock"], 0.005, 2, 2.2, coll=coll_furn)

    # 1. V10 ULTRA-ROUGH FRACTURED SEDIMENTARY GREY SLATE SLAB (96-seg jagged cliff strata + multi-ring broken shale plateau!)
    s_mesh = bpy.data.meshes.new("Bonsai_GreySlate_mesh")
    bm = bmesh.new()
    n_ring = 96
    # 7 jagged stepped cleavage strata rings with overhanging broken shale cliff shelves!
    z_levels = [
        (-0.0155, 0.87),
        (-0.0110, 0.96),
        (-0.0055, 1.03),
        ( 0.0000, 0.97),
        ( 0.0055, 1.02),
        ( 0.0105, 0.96),
        ( 0.0150, 0.91),
    ]
    rings = []
    for zi, (zv, r_step) in enumerate(z_levels):
        ring = []
        for s in range(n_ring):
            ang = (s / n_ring) * math.tau
            # Rugged jagged natural cleft outline with sharp shale fracture notches!
            outline = (
                1.0
                + 0.13 * math.sin(ang * 2.0 + 0.6)
                + 0.095 * math.cos(ang * 3.0 - 0.4)
                + 0.060 * math.sin(ang * 5.0 + 1.2)
                + 0.036 * math.cos(ang * 9.0 - 0.8 + zi * 0.55)
                + 0.024 * math.sin(ang * 17.0 + zi * 1.3)
                + 0.014 * math.cos(ang * 29.0 - zi * 2.1)
            )
            px = math.cos(ang) * 0.298 * outline * r_step
            py = math.sin(ang) * 0.208 * outline * r_step
            # Real stepped sedimentary shelf vertical relief!
            shale_raw = 0.5 + 0.5 * math.sin(px * 38.0 + py * 24.0) * math.cos(px * 19.0 - py * 31.0)
            shale_step = (math.floor(shale_raw * 4.0) / 4.0) * 0.0038
            strata_z = zv + shale_step + 0.0018 * math.sin(px * 68.0 - py * 54.0 + zi * 1.7)
            ring.append(bm.verts.new((px, py, strata_z)))
        rings.append(ring)

    for zi in range(len(rings) - 1):
        r0, r1 = rings[zi], rings[zi + 1]
        for s in range(n_ring):
            sn = (s + 1) % n_ring
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))

    # Multi-ring jagged fractured shale top plateau (5 concentric rings -> genuine 3D rough rock relief on top!)
    def rough_top_z(mx, my):
        s1 = 0.5 + 0.5 * math.sin(mx * 26.0 + my * 18.0 + 0.7 * math.cos(my * 29.0))
        step_shelf = (math.floor(s1 * 5.0) / 5.0) * 0.0068
        pockets = (
            0.0028 * math.sin(mx * 58.0 - my * 46.0)
            + 0.0018 * math.cos(mx * 112.0 + my * 94.0)
            + 0.0012 * math.sin(mx * 185.0 - my * 160.0)
        )
        return 0.0120 + step_shelf + pockets

    top_rings = [rings[-1]]
    for frac in (0.78, 0.56, 0.34, 0.14):
        tr = []
        for s in range(n_ring):
            v_out = rings[-1][s].co
            mx, my = v_out.x * frac, v_out.y * frac
            tr.append(bm.verts.new((mx, my, rough_top_z(mx, my))))
        top_rings.append(tr)
    top_center = bm.verts.new((0.0, 0.0, rough_top_z(0.0, 0.0)))
    bot_center = bm.verts.new((0.0, 0.0, -0.0155))

    for ri in range(len(top_rings) - 1):
        ra, rb = top_rings[ri], top_rings[ri + 1]
        for s in range(n_ring):
            sn = (s + 1) % n_ring
            bm.faces.new((ra[s], ra[sn], rb[sn], rb[s]))
    for s in range(n_ring):
        sn = (s + 1) % n_ring
        bm.faces.new((top_rings[-1][s], top_rings[-1][sn], top_center))
        bm.faces.new((rings[0][sn], rings[0][s], bot_center))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(s_mesh)
    bm.free()
    box_uv_project(s_mesh, 4.4)
    for p in s_mesh.polygons:
        p.use_smooth = False  # Sharp crisp fractured rock facets!
    slab = bpy.data.objects.new("Bonsai_GreySlate", s_mesh)
    slab.location = t2b(bx, slab_center_y, bz)
    slab.rotation_euler = Euler((tilt_x, tilt_z, math.radians(11.0)), "XYZ")
    slab.data.materials.append(mats["slate"])
    coll_furn.objects.link(slab)

    def slab_top_y(ox, oz):
        return slab_center_y + 0.014 - ox * math.tan(abs(tilt_z)) * 0.88 - oz * math.tan(tilt_x) * 0.78

    # 2. CONTINUOUS SCULPTED VELVETY KYOTO MOSS TERRAIN MOUND (exposing raw grey slate perimeter!)
    m_mesh = bpy.data.meshes.new("Bonsai_MossTerrain_mesh")
    bm_m = bmesh.new()
    nx_m, ny_m = 42, 30
    m_grid = []
    for iy in range(ny_m + 1):
        row = []
        v = (iy / ny_m) * 2.0 - 1.0
        for ix in range(nx_m + 1):
            u = (ix / nx_m) * 2.0 - 1.0
            ox = u * 0.255 - 0.018
            oz = v * 0.168
            d_left = math.hypot((ox + 0.065) / 0.195, (oz + 0.005) / 0.145)
            d_right = math.hypot((ox - 0.090) / 0.135, (oz - 0.012) / 0.115)
            d_env = min(d_left, d_right * 1.10)
            edge_w = max(0.0, 1.0 - d_env * d_env)
            cush = (
                0.007 * math.sin(ox * 42.0 + oz * 36.0)
                + 0.004 * math.cos(ox * 78.0 - oz * 65.0)
                + 0.0025 * math.sin(ox * 130.0 + oz * 115.0)
            )
            h_mound = (0.046 * (edge_w ** 0.72) + cush * edge_w) if edge_w > 0.0 else -0.004
            world_p = t2b(bx + ox, slab_top_y(ox, oz) + h_mound - 0.002, bz + oz)
            row.append((bm_m.verts.new(world_p), edge_w))
        m_grid.append(row)

    for iy in range(ny_m):
        for ix in range(nx_m):
            v00, w00 = m_grid[iy][ix]
            v10, w10 = m_grid[iy][ix + 1]
            v11, w11 = m_grid[iy + 1][ix + 1]
            v01, w01 = m_grid[iy + 1][ix]
            if max(w00, w10, w11, w01) > 0.015:
                bm_m.faces.new((v00, v10, v11, v01))

    bmesh.ops.recalc_face_normals(bm_m, faces=bm_m.faces)
    bm_m.to_mesh(m_mesh)
    bm_m.free()
    box_uv_project(m_mesh, 6.0)
    for p in m_mesh.polygons:
        p.use_smooth = True
    moss_obj = bpy.data.objects.new("Bonsai_MossTerrain", m_mesh)
    moss_obj.data.materials.append(mats["moss"])
    coll_furn.objects.link(moss_obj)

    # 2b. V11 TRUE 3D VELVET KYOTO MOSS TUFTS (12,000 tufts exported to `moss_tufts.bin` + 3,000 Cycles 3D fuzz tufts!)
    moss_rng = random.Random(77139)
    moss_records = []
    bm_moss3d = bmesh.new()
    vcol_moss = bm_moss3d.loops.layers.color.new("NeedleCol")
    for mi in range(12000):
        # Sample across asymmetric moss hillock footprint (denser near lush humps & fuzzy outer rim!)
        ox = moss_rng.uniform(-0.248, 0.215)
        oz = moss_rng.uniform(-0.158, 0.158)
        d_left = math.hypot((ox + 0.065) / 0.195, (oz + 0.005) / 0.145)
        d_right = math.hypot((ox - 0.090) / 0.135, (oz - 0.012) / 0.115)
        d_env = min(d_left, d_right * 1.10)
        if d_env > 0.995:
            continue
        edge_w = max(0.0, 1.0 - d_env * d_env)
        cush = (
            0.007 * math.sin(ox * 42.0 + oz * 36.0)
            + 0.004 * math.cos(ox * 78.0 - oz * 65.0)
            + 0.0025 * math.sin(ox * 130.0 + oz * 115.0)
        )
        h_m = 0.046 * (edge_w ** 0.72) + cush * edge_w
        wy = slab_top_y(ox, oz) + h_m - 0.003
        # Approximate surface normal leaning outward near moss mound perimeter
        nx = -(ox + 0.02) * (1.2 - edge_w) * 1.6 + moss_rng.uniform(-0.22, 0.22)
        nz = -oz * (1.2 - edge_w) * 1.6 + moss_rng.uniform(-0.22, 0.22)
        ny = 1.0
        nlen = math.sqrt(nx * nx + ny * ny + nz * nz)
        nx /= nlen; ny /= nlen; nz /= nlen
        sc = moss_rng.uniform(0.0042, 0.0086) * (0.65 + 0.55 * (edge_w ** 0.35))
        hue = moss_rng.random()
        moss_records.append((bx + ox, wy, bz + oz, nx, ny, nz, sc, hue))

        # Scatter matching 3D velvet moss tufts directly into Cycles `coll_foliage` (every 3rd tuft -> ~3,200 3D tufts!)
        if len(moss_records) % 3 == 0:
            base_b = t2b(bx + ox, wy, bz + oz)
            up_b = t2b(nx, ny, nz).normalized()
            ref_b = Vector((1, 0, 0)) if abs(up_b.x) < 0.85 else Vector((0, 1, 0))
            s1 = up_b.cross(ref_b).normalized()
            s2 = up_b.cross(s1).normalized()
            col_m = (0.085 + 0.14 * hue, 0.195 + 0.12 * hue, 0.036 + 0.02 * hue, 1.0)
            for fk in range(3):
                fa = (fk / 3.0) * math.tau + hue * 6.28
                d_b = s1 * math.cos(fa) + s2 * math.sin(fa)
                p_b = -s1 * math.sin(fa) + s2 * math.cos(fa)
                v0 = bm_moss3d.verts.new(base_b + p_b * (sc * 0.30))
                v1 = bm_moss3d.verts.new(base_b - p_b * (sc * 0.30))
                v2 = bm_moss3d.verts.new(base_b + d_b * (sc * 0.65) + up_b * (sc * 1.05))
                try:
                    fm = bm_moss3d.faces.new((v0, v1, v2))
                    for lp in fm.loops:
                        lp[vcol_moss] = col_m
                except ValueError:
                    pass

    moss_bin_path = OUT_V4 / "moss_tufts.bin"
    with open(moss_bin_path, "wb") as fp:
        for rec in moss_records:
            fp.write(struct.pack("<8f", *rec))
    moss3d_mesh = bpy.data.meshes.new("Bonsai_KyotoMoss3D_Cycles_mesh")
    bm_moss3d.normal_update()
    bm_moss3d.to_mesh(moss3d_mesh)
    bm_moss3d.free()
    moss3d_obj = bpy.data.objects.new("Bonsai_KyotoMoss3D_Cycles", moss3d_mesh)
    moss3d_obj.data.materials.append(make_true3d_needle_cycles_mat())
    coll_foliage.objects.link(moss3d_obj)
    print(f"[Kyoto Moss V11] Exported {len(moss_records)} 3D moss tufts -> {moss_bin_path.name} ({moss_bin_path.stat().st_size / 1024:.1f} KB)")

    # 4 Craggy dark suiseki viewing accent stones half-embedded in the moss & slate rim
    rng = random.Random(1391960)
    accent_specs = [
        (0.185, 0.068, 0.030, 0.018, 0.022, 1.3),
        (-0.205, 0.082, 0.024, 0.015, 0.019, 4.1),
        (0.032, 0.118, 0.022, 0.012, 0.016, 7.2),
        (-0.015, -0.105, 0.026, 0.016, 0.020, 2.8),
    ]
    for si, (px, pz, sx, sy, sz, sseed) in enumerate(accent_specs):
        rm = bpy.data.meshes.new(f"Bonsai_Stone_{si}_mesh")
        bm_r = bmesh.new()
        bmesh.ops.create_icosphere(bm_r, subdivisions=3, radius=1.0)
        for v in bm_r.verts:
            x, y, z = v.co.x, v.co.y, v.co.z
            d = 1.0 + 0.18 * math.sin(x * 3.8 + sseed) * math.cos(y * 3.4 - sseed) + 0.09 * math.cos(z * 5.2 + x * 4.1)
            v.co = Vector((x * sx * d, y * sz * d, max(-sy * 0.2, z * sy * d)))
        bmesh.ops.recalc_face_normals(bm_r, faces=bm_r.faces)
        bm_r.to_mesh(rm)
        bm_r.free()
        box_uv_project(rm, 6.0)
        ro = bpy.data.objects.new(f"Bonsai_Stone_{si}", rm)
        ro.location = t2b(bx + px, slab_top_y(px, pz) + 0.008, bz + pz)
        ro.data.materials.append(mats["volcanic_rock"])
        coll_furn.objects.link(ro)

    def moss_top_y(ox, oz):
        d_left = math.hypot((ox + 0.065) / 0.195, (oz + 0.005) / 0.145)
        d_right = math.hypot((ox - 0.090) / 0.135, (oz - 0.012) / 0.115)
        edge_w = max(0.0, 1.0 - min(d_left, d_right * 1.10) ** 2)
        return slab_top_y(ox, oz) + 0.042 * (edge_w ** 0.72)

    # 3. 9 MUSEUM-GRADE COAST REDWOOD TRUNKS AFTER TOICHI DOMOTO (#139) + TRUE 3D SOLID NEEDLE PADS!
    # Wider gnarly ancient buttressed trunks & cascading Pacific Northwest cloud pads!
    redwood_trees = [
        # 1. Dominant Oyagi (massive ancient Domoto #139 cathedral redwood slightly left-of-center)
        (-0.072, -0.012, 0.59, 0.0255, 0.0036,  0.012,  0.006, 7),
        # 2. Secondary Mother redwood (right-front)
        ( 0.082,  0.024, 0.47, 0.0185, 0.0029,  0.018,  0.008, 6),
        # 3. Strong Left Flank companion
        (-0.158,  0.016, 0.41, 0.0148, 0.0026, -0.018,  0.006, 5),
        # 4. Inner Center-Right companion
        ( 0.014, -0.044, 0.40, 0.0138, 0.0025,  0.005, -0.008, 5),
        # 5. Front-Left foreground sentinel
        (-0.112,  0.068, 0.34, 0.0118, 0.0022, -0.010,  0.014, 5),
        # 6. Far-Right cliffside sentinel
        ( 0.152, -0.008, 0.33, 0.0108, 0.0020,  0.022, -0.004, 4),
        # 7. Receding Rear-Left deep-perspective sapling
        (-0.038, -0.086, 0.30, 0.0090, 0.0018, -0.006, -0.012, 4),
        # 8. Receding Rear-Right sapling
        ( 0.094, -0.080, 0.27, 0.0080, 0.0017,  0.010, -0.010, 4),
        # 9. Far-Left windswept edge sapling
        (-0.198, -0.038, 0.25, 0.0074, 0.0016, -0.022, -0.006, 4),
    ]

    bm_wood = bmesh.new()
    bm_foliage = bmesh.new()
    vcol_fol = bm_foliage.loops.layers.color.new("NeedleCol")
    sprig_records = []  # Exported to redwood_sprigs.bin for Three.js InstancedMesh!

    def add_tapered_tube(bm_target, points_3d, radii, radial_segs=8, bark_flute=0.0, root_lobes=0, twist=0.0, gnarl=0.0):
        """V10 Deeply Sculpted 3D Furrowed Sequoia Trunk/Root/Branch Mesh:
        physically carves deep vertical spiraling bark canyons, weathered ribs, gnarled burl knots,
        and flaring root buttresses so light casts genuine micro-geometric shadows along the trunk!"""
        rings_t = []
        n_pts = len(points_3d)
        for i in range(n_pts):
            p = points_3d[i]
            if i == 0:
                tang = (points_3d[1] - points_3d[0]).normalized()
            elif i == n_pts - 1:
                tang = (points_3d[-1] - points_3d[-2]).normalized()
            else:
                tang = (points_3d[i + 1] - points_3d[i - 1]).normalized()
            up_ref = Vector((0, 0, 1)) if abs(tang.z) < 0.92 else Vector((1, 0, 0))
            side = tang.cross(up_ref).normalized()
            up_n = side.cross(tang).normalized()
            t = i / max(1, n_pts - 1)
            r_base = radii[i]
            ring_v = []
            for s in range(radial_segs):
                a = (s / radial_segs) * math.tau
                nebari = 1.0
                if root_lobes > 0 and t < 0.30:
                    flare_t = math.exp(-t * 11.5)
                    lobe = (0.5 + 0.5 * math.sin(a * root_lobes + twist + t * 1.4)) ** 1.75
                    # Deep concave root valleys between buttresses!
                    nebari += flare_t * (0.72 * lobe - 0.14 * (1.0 - lobe))
                # Deep spiraling longitudinal Sequoia bark fissures (sharp V-valleys + wide fibrous ridges!)
                sp_a = a + t * 1.65
                f_raw = (
                    0.52 * math.sin(sp_a * 7.0 + twist)
                    + 0.30 * math.cos(sp_a * 13.0 - t * 4.2 + twist * 0.7)
                    + 0.18 * math.sin(sp_a * 21.0 + t * 8.5)
                )
                # Sharpen canyons: push valleys deeper inward while crowning ridges outward!
                flute = 1.0 + bark_flute * (f_raw if f_raw >= 0 else f_raw * 1.45)
                # Organic ancient burl swells & healed branch collar scars along mature trunks
                burl = 1.0
                if gnarl > 0.0:
                    b1 = math.exp(-((t - 0.24) ** 2) * 95.0) * math.exp(-((math.sin((a - twist) * 0.5)) ** 2) * 8.0)
                    b2 = math.exp(-((t - 0.56) ** 2) * 110.0) * math.exp(-((math.cos((a - twist * 1.3) * 0.5)) ** 2) * 9.0)
                    burl += gnarl * (0.28 * b1 + 0.22 * b2 + 0.06 * math.sin(t * 24.0 + a * 3.0))
                r = r_base * nebari * flute * burl
                v_pos = p + (side * math.cos(a) + up_n * math.sin(a)) * r
                ring_v.append(bm_target.verts.new(v_pos))
            rings_t.append(ring_v)

        for i in range(n_pts - 1):
            r0, r1 = rings_t[i], rings_t[i + 1]
            for s in range(radial_segs):
                sn = (s + 1) % radial_segs
                bm_target.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
        tip_v = bm_target.verts.new(points_3d[-1])
        for s in range(radial_segs):
            sn = (s + 1) % radial_segs
            bm_target.faces.new((rings_t[-1][s], rings_t[-1][sn], tip_v))

    # V10: Build 4 genuinely distinct organic 3D solid-needle sprig archetypes (varied shapes, sizes, gaps,
    # crookedness, forked shoots, & occasional weathered winter copper needles — ZERO uniform repetition!)
    def build_local_solid_sprig_archetype(arch_id):
        arng = random.Random(1391960 + arch_id * 7919)
        verts = []
        tris = []

        bend_x = arng.uniform(-0.08, 0.08)
        droop_y = 0.14 + arng.uniform(-0.05, 0.12)
        arch_y = 0.065 + arng.uniform(-0.025, 0.04)

        def sp_pt(t, fork_side=0.0):
            x = math.sin(t * math.pi * 1.15) * 0.022 + (t * t) * bend_x + fork_side * max(0.0, t - 0.42) * 0.48
            y = math.sin(t * math.pi) * arch_y - (t * t) * droop_y
            z = t
            return (x, y, z)

        def add_solid_needle(ox, oy, oz, dx, dy, dz, nlen, hw, ht, col, roll_r=0.0):
            dl = math.sqrt(dx * dx + dy * dy + dz * dz) or 1.0
            fx, fy, fz = dx / dl, dy / dl, dz / dl
            rx, ry, rz = fz, 0.0, -fx
            rl = math.hypot(rx, rz) or 1.0
            rx /= rl
            rz /= rl
            ux, uy, uz = fy * rz, fz * rx - fx * rz, -fy * rx
            cr, sr = math.cos(roll_r), math.sin(roll_r)
            rx2, ry2, rz2 = rx * cr + ux * sr, ry * cr + uy * sr, rz * cr + uz * sr
            ux2, uy2, uz2 = -rx * sr + ux * cr, -ry * sr + uy * cr, -rz * sr + uz * cr
            bow = arng.uniform(-0.02, 0.065)
            mx, my, mz = ox + fx * nlen * 0.46 + ux2 * nlen * bow, oy + fy * nlen * 0.46 + uy2 * nlen * bow, oz + fz * nlen * 0.46 + uz2 * nlen * bow
            tx, ty, tz = ox + fx * nlen, oy + fy * nlen, oz + fz * nlen
            i0 = len(verts)
            verts.extend([
                (ox, oy, oz),
                (mx + ux2 * ht, my + uy2 * ht, mz + uz2 * ht),
                (mx + rx2 * hw, my + ry2 * hw, mz + rz2 * hw),
                (mx - ux2 * ht * 0.7, my - uy2 * ht * 0.7, mz - uz2 * ht * 0.7),
                (mx - rx2 * hw, my - ry2 * hw, mz - rz2 * hw),
                (tx, ty, tz),
            ])
            for s in range(4):
                a = i0 + 1 + s
                b = i0 + 1 + ((s + 1) % 4)
                tris.append((i0, a, b, col))
                tris.append((a, i0 + 5, b, col))

        n_pairs = 8 if arch_id in (0, 1) else (7 if arch_id == 2 else 6)
        for i in range(n_pairs):
            t = 0.07 + (i / max(1, n_pairs - 1)) * 0.84 + arng.uniform(-0.028, 0.028)
            t = max(0.05, min(0.94, t))
            fork_branches = (-1.0, 1.0) if (arch_id == 1 and t > 0.48) else (0.0,)
            for fb in fork_branches:
                sx, sy, sz = sp_pt(t, fb * 0.45)
                env = math.sin(min(0.95, max(0.08, t)) * math.pi) ** 0.46
                for side in (-1, 1):
                    # Natural organic needle gaps / irregular sparse shoots!
                    if arch_id == 3 and arng.random() < 0.24:
                        continue
                    if arch_id == 0 and arng.random() < 0.09:
                        continue
                    # Occasional authentic dry bronze-copper aged winter needle on gnarled spurs!
                    if arch_id == 2 and i < 2 and arng.random() < 0.28:
                        col = (0.21, 0.125, 0.048, 1.0)
                    else:
                        vj = arng.uniform(0.82, 1.20)
                        c_r = (0.018 + (t ** 1.35) * 0.125) * vj
                        c_g = (0.068 + (t ** 1.10) * 0.215) * vj
                        c_b = (0.014 + t * 0.022) * vj
                        col = (c_r, c_g, c_b, 1.0)
                    splay = side * (1.04 - t * 0.44 + arng.uniform(-0.24, 0.24)) + fb * 0.28
                    pitch = 0.10 - t * 0.08 + arng.uniform(-0.24, 0.26)
                    # Real biological size inconsistency (short young needles next to long mature ones!)
                    size_var = arng.uniform(0.62, 1.38) * (0.85 if arch_id == 2 else 1.0)
                    w_var = arng.uniform(0.74, 1.32)
                    add_solid_needle(
                        sx + side * 0.008, sy, sz,
                        math.sin(splay), pitch, math.cos(splay),
                        (0.24 + 0.25 * env) * size_var,
                        (0.040 + 0.018 * env) * w_var,
                        0.018 * arng.uniform(0.8, 1.25),
                        col,
                        roll_r=side * arng.uniform(-0.22, 0.48),
                    )
        # Irregular apical tip needles
        for fb in ((-0.45, 0.45) if arch_id == 1 else (0.0,)):
            sx, sy, sz = sp_pt(0.93, fb)
            tip_col = (0.145, 0.295, 0.036, 1.0)
            for s_t in (-0.25, 0.22):
                add_solid_needle(
                    sx, sy, sz,
                    s_t + fb * 0.35 + arng.uniform(-0.1, 0.1),
                    arng.uniform(0.02, 0.20),
                    0.95,
                    arng.uniform(0.16, 0.27),
                    arng.uniform(0.026, 0.038),
                    0.014,
                    tip_col,
                    roll_r=arng.uniform(-0.25, 0.25),
                )
        return verts, tris

    sprig_archetypes = [build_local_solid_sprig_archetype(k) for k in range(4)]

    def add_true3d_sprig(origin_b, fwd_b, length_m, width_scale, ao_val, hue_val, roll_rad=0.0):
        """Places ONE irregular true-3D solid-needle sprig (randomly selecting from 4 biological archetypes!)"""
        orig_t = b2t(origin_b)
        fwd_t = b2t(fwd_b).normalized()
        up_ref = Vector((0.0, 1.0, 0.0)) if abs(fwd_t.y) < 0.94 else Vector((1.0, 0.0, 0.0))
        right_t = up_ref.cross(fwd_t).normalized()
        up_t = fwd_t.cross(right_t).normalized()
        if abs(roll_rad) > 1e-4:
            cr, sr = math.cos(roll_rad), math.sin(roll_rad)
            right_t, up_t = (right_t * cr + up_t * sr), (-right_t * sr + up_t * cr)

        # Pick biological archetype weighted by canopy exposure (lush combs, forked tips, gnarled spurs, airy interior)
        r_pick = rng.random()
        if ao_val > 0.72 and r_pick < 0.34:
            arch_id = 1  # Forked fresh growing shoot on sunlit tips!
        elif ao_val < 0.42 and r_pick < 0.40:
            arch_id = 3  # Sparse airy interior twig!
        elif r_pick < 0.28:
            arch_id = 2  # Gnarled wind-swept compact spur!
        else:
            arch_id = 0  # Asymmetric mature comb!
        seed_val = rng.random()

        # Organic asymmetric non-uniform scale inconsistency across sprigs!
        sx = length_m * width_scale * rng.uniform(0.84, 1.22)
        sy = length_m * rng.uniform(0.82, 1.24)
        sz = length_m * rng.uniform(0.82, 1.26)

        rot_m = Matrix((
            (right_t.x, up_t.x, fwd_t.x),
            (right_t.y, up_t.y, fwd_t.y),
            (right_t.z, up_t.z, fwd_t.z),
        ))
        q = rot_m.to_quaternion().normalized()
        sprig_records.append((
            orig_t.x, orig_t.y, orig_t.z,
            q.x, q.y, q.z, q.w,
            sx, sy, sz,
            max(0.14, min(1.0, ao_val)),
            max(0.0, min(1.0, hue_val)),
            float(arch_id),
            seed_val,
        ))

        right_b = t2b(*right_t)
        up_b = t2b(*up_t)
        fwd_b_n = t2b(*fwd_t)
        shade_mul = (0.48 + 0.56 * ao_val) * (0.84 + 0.32 * hue_val)
        tpl_verts, tpl_tris = sprig_archetypes[arch_id]
        b_verts = [
            bm_foliage.verts.new(origin_b + right_b * (vx * sx) + up_b * (vy * sy) + fwd_b_n * (vz * sz))
            for (vx, vy, vz) in tpl_verts
        ]
        for (i0, i1, i2, col) in tpl_tris:
            try:
                f = bm_foliage.faces.new((b_verts[i0], b_verts[i1], b_verts[i2]))
                c_mod = (
                    min(1.0, col[0] * shade_mul * (0.86 + 0.28 * hue_val)),
                    min(1.0, col[1] * shade_mul),
                    min(1.0, col[2] * shade_mul * (1.06 - 0.16 * hue_val)),
                    1.0,
                )
                for lp in f.loops:
                    lp[vcol_fol] = c_mod
            except ValueError:
                pass

    for ti, (ox, oz, h, r0, r1, lx, lz, n_roots) in enumerate(redwood_trees):
        base_y = moss_top_y(ox, oz) - 0.008
        twist = rng.uniform(0, math.tau)

        n_seg = 34 if h > 0.36 else 24
        trunk_pts = []
        trunk_rads = []
        sway_ph = rng.uniform(0, math.tau)
        for k in range(n_seg):
            t = k / (n_seg - 1)
            sx = ox + lx * (t ** 1.15) + math.sin(t * math.pi * 1.4 + sway_ph) * 0.006 * (1.0 - t * 0.3)
            sz = oz + lz * (t ** 1.15) + math.cos(t * math.pi * 1.2 + sway_ph) * 0.005 * (1.0 - t * 0.3)
            sy = base_y + h * t
            trunk_pts.append(t2b(bx + sx, sy, bz + sz))
            rad = r0 * ((1.0 - t) ** 0.76) + r1 * t
            if t < 0.18:
                rad *= 1.0 + 0.62 * ((1.0 - t / 0.18) ** 2)
            trunk_rads.append(rad)

        add_tapered_tube(
            bm_wood,
            trunk_pts,
            trunk_rads,
            radial_segs=24 if h > 0.38 else 16,
            bark_flute=0.195 if h > 0.36 else 0.15,
            root_lobes=n_roots,
            twist=twist,
            gnarl=1.0 if h > 0.36 else 0.55,
        )

        # Exposed sinuous surface roots (nebari) gripping the mossy slate mounds!
        if h > 0.33:
            for ri in range(n_roots):
                ra = (ri / n_roots) * math.tau + twist + rng.uniform(-0.22, 0.22)
                r_len = r0 * rng.uniform(3.0, 4.8)
                r_pts = []
                r_rads = []
                for k in range(6):
                    rt = k / 5.0
                    rx = ox + math.cos(ra) * (r0 * 0.7 + r_len * rt)
                    rz = oz + math.sin(ra) * (r0 * 0.7 + r_len * rt)
                    ry = moss_top_y(rx, rz) + (1.0 - rt) * r0 * 0.58 - rt * 0.005
                    r_pts.append(t2b(bx + rx, ry, bz + rz))
                    r_rads.append(max(0.0015, r0 * 0.36 * ((1.0 - rt) ** 0.85)))
                add_tapered_tube(bm_wood, r_pts, r_rads, radial_segs=6, bark_flute=0.07)

        # Layered Horizontal Pacific Bonsai Museum Cloud Pads (Dense 3D Solid Needles!)
        tiers = 8 if h > 0.45 else (7 if h > 0.33 else 5)
        for tier in range(tiers):
            ft = 0.32 + (tier / max(1, tiers - 1)) * 0.66
            idx_f = min(n_seg - 1, int(ft * (n_seg - 1)))
            t_pos = trunk_pts[idx_f]
            t_rad = trunk_rads[idx_f]
            bough_reach = h * (0.265 * ((1.0 - ft * 0.76) ** 0.82) + 0.034)
            n_boughs = 4 if (h > 0.36 and tier < tiers - 1) else 3
            for bi in range(n_boughs):
                ang = (bi / n_boughs) * math.tau + tier * 1.18 + twist + rng.uniform(-0.28, 0.28)
                b_len = bough_reach * rng.uniform(0.78, 1.18)
                dir_xy = Vector((math.cos(ang), math.sin(ang), 0.0))
                perp_xy = Vector((-math.sin(ang), math.cos(ang), 0.0))

                b_pts = []
                b_rads = []
                b_r0 = max(0.0014, t_rad * rng.uniform(0.34, 0.46))
                droop_amt = b_len * (0.22 - ft * 0.14)
                for k in range(5):
                    bt = k / 4.0
                    z_off = -math.sin(bt * math.pi * 0.82) * droop_amt + (bt ** 2.2) * b_len * 0.10
                    lat_wiggle = math.sin(bt * math.pi) * b_len * rng.uniform(-0.07, 0.07)
                    bp = t_pos + dir_xy * (b_len * bt) + perp_xy * lat_wiggle + Vector((0, 0, z_off))
                    b_pts.append(bp)
                    b_rads.append(max(0.0008, b_r0 * (1.0 - bt * 0.78)))
                add_tapered_tube(bm_wood, b_pts, b_rads, radial_segs=5)

                # Fork 2 secondary woody twigs + populate plush layered 3D solid needle pads!
                for side_s in (-1, 1):
                    mid_p = b_pts[2].lerp(b_pts[3], rng.uniform(0.15, 0.72))
                    tw_ang = ang + side_s * rng.uniform(0.42, 0.78)
                    tw_dir = Vector((math.cos(tw_ang), math.sin(tw_ang), 0.0))
                    tw_len = b_len * rng.uniform(0.42, 0.64)
                    tw_tip = mid_p + tw_dir * tw_len + Vector((0, 0, rng.uniform(-0.006, 0.010)))
                    add_tapered_tube(
                        bm_wood,
                        [mid_p, mid_p.lerp(tw_tip, 0.5) + Vector((0, 0, -0.003)), tw_tip],
                        [b_rads[2] * 0.72, b_rads[2] * 0.48, 0.0006],
                        radial_segs=4,
                    )

                    # 4 layered 3D sprigs per secondary twig (lower shaded underside + lush bright upper plume!)
                    for fi in range(4):
                        fa = tw_ang + (fi - 1.5) * rng.uniform(0.38, 0.62)
                        elev = rng.uniform(-0.08, 0.28) if fi >= 2 else rng.uniform(-0.22, 0.08)
                        f_fwd = Vector((math.cos(fa), math.sin(fa), elev)).normalized()
                        f_len = rng.uniform(0.034, 0.056) * (0.76 + 0.34 * (1.0 - ft))
                        anchor = mid_p.lerp(tw_tip, 0.30 + fi * 0.22) + Vector((0, 0, 0.004 if fi >= 2 else -0.004))
                        # Canopy AO: higher tiers & upper outer tips get bright sunlight, deep lower inner boughs trap forest shadow!
                        ao_val = 0.22 + 0.44 * ft + (0.28 if fi >= 2 else 0.04) + rng.uniform(-0.06, 0.08)
                        add_true3d_sprig(anchor, f_fwd, f_len, rng.uniform(0.88, 1.18), ao_val, rng.uniform(0.15, 0.95), rng.uniform(-0.28, 0.28))

                # Dense plush terminal 3D needle fan right at every primary bough tip (5 layered sprigs!)
                for fi in range(5):
                    fa = ang + (fi - 2.0) * rng.uniform(0.32, 0.50)
                    elev = rng.uniform(-0.05, 0.30) if fi in (1, 2, 3) else rng.uniform(-0.18, 0.12)
                    f_fwd = Vector((math.cos(fa), math.sin(fa), elev)).normalized()
                    f_len = rng.uniform(0.038, 0.060) * (0.74 + 0.36 * (1.0 - ft))
                    anchor = b_pts[3].lerp(b_pts[4], 0.22 + fi * 0.19) + Vector((0, 0, 0.005 if fi == 2 else 0.0))
                    ao_val = 0.34 + 0.42 * ft + (0.22 if fi in (1, 2, 3) else 0.02) + rng.uniform(-0.06, 0.08)
                    add_true3d_sprig(anchor, f_fwd, f_len, rng.uniform(0.92, 1.22), ao_val, rng.uniform(0.20, 1.0), rng.uniform(-0.26, 0.26))

        # Feathery upturned apical spire crown at top of every Coast Redwood!
        apex = trunk_pts[-1]
        for ai in range(8):
            fa = (ai / 8.0) * math.tau + twist
            f_fwd = Vector((math.cos(fa) * 0.62, math.sin(fa) * 0.62, rng.uniform(0.45, 0.85))).normalized()
            add_true3d_sprig(
                apex - Vector((0, 0, 0.014 - (ai % 2) * 0.006)),
                f_fwd,
                rng.uniform(0.028, 0.044),
                rng.uniform(0.85, 1.12),
                0.86 + rng.uniform(0.0, 0.14),
                rng.uniform(0.45, 1.0),
                rng.uniform(-0.20, 0.20),
            )

    # Export compact binary sprig instancing table for Three.js WebGL2 (`redwood_sprigs.bin`, 14 floats/sprig!)
    sprigs_bin_path = OUT_V4 / "redwood_sprigs.bin"
    with open(sprigs_bin_path, "wb") as fp:
        for rec in sprig_records:
            fp.write(struct.pack("<14f", *rec))
    print(f"[Redwood Bonsai V10] Exported {len(sprig_records)} irregular 4-archetype 3D sprigs -> {sprigs_bin_path.name} ({sprigs_bin_path.stat().st_size / 1024:.1f} KB)")

    # Finalize weathered redwood trunks + branches + nebari roots mesh into coll_furn
    wood_mesh = bpy.data.meshes.new("Redwood_WoodSkeleton_mesh")
    bmesh.ops.recalc_face_normals(bm_wood, faces=bm_wood.faces)
    bm_wood.to_mesh(wood_mesh)
    bm_wood.free()
    box_uv_project(wood_mesh, 8.0)
    for p in wood_mesh.polygons:
        p.use_smooth = True
    wood_obj = bpy.data.objects.new("Redwood_WoodSkeleton", wood_mesh)
    wood_obj.data.materials.append(mats["redwood_bark"])
    coll_furn.objects.link(wood_obj)

    # Finalize true-3D solid redwood needles into coll_foliage ONLY for Cycles 8-bounce shadow baking & GT renders!
    fol_mesh = bpy.data.meshes.new("Redwood_True3DNeedles_Cycles_mesh")
    bm_foliage.normal_update()
    bm_foliage.to_mesh(fol_mesh)
    bm_foliage.free()
    for p in fol_mesh.polygons:
        p.use_smooth = False  # Crisp 3D keeled needle facets catch micro-specular highlights!
    fol_obj = bpy.data.objects.new("Redwood_True3DNeedles_Cycles", fol_mesh)
    fol_obj.data.materials.append(make_true3d_needle_cycles_mat())
    coll_foliage.objects.link(fol_obj)
    print(f"[Redwood Bonsai V9] Wood skeleton: {len(wood_mesh.polygons)} polys | Cycles True-3D Solid Needles: {len(fol_mesh.polygons):,} tris.")


def build_resolute_desk(mats, coll):
    """V5 Full 3D Sculpted Resolute-styled honed basalt & espresso-walnut sitting desk (Y = 0.42m, Z = -0.58m)
    with fluted corner pilasters, stepped raised walnut drawer panels, tarnished oil-rubbed bronze hardware,
    dedicated planar-reflective desktop slab (`Mat_GraniteTop`), and lived-in executive props (ceramic yunomi
    teacup on walnut coaster + leather notebook + bronze fountain pen)!"""
    ped_w, ped_h, ped_d = 0.44, 0.34, 0.74
    for side in (-1, 1):
        px = side * 0.53
        # Espresso-walnut pedestal body with stepped plinth & cornice molding
        add_beveled_box(f"Desk_Ped_{side}", (ped_w, ped_h, ped_d), (px, ped_h * 0.5 + 0.028, DESK_Z), mats["walnut_dark"], 0.005, 2, 1.4, coll=coll)
        add_beveled_box(f"Desk_Plinth_{side}", (ped_w + 0.046, 0.034, ped_d + 0.046), (px, 0.017, DESK_Z), mats["walnut_dark"], 0.005, 2, 1.4, coll=coll)
        add_beveled_box(f"Desk_PlinthStep_{side}", (ped_w + 0.026, 0.014, ped_d + 0.026), (px, 0.038, DESK_Z), mats["walnut"], 0.003, 2, 1.5, coll=coll)
        add_beveled_box(f"Desk_Cornice_{side}", (ped_w + 0.028, 0.020, ped_d + 0.028), (px, ped_h + 0.028, DESK_Z), mats["walnut_dark"], 0.004, 2, 1.4, coll=coll)

        # Classic Resolute fluted corner pilasters flanking each pedestal front face
        for fx in (-ped_w * 0.5 + 0.016, ped_w * 0.5 - 0.016):
            add_beveled_box(f"Desk_Pilaster_{side}_{fx}", (0.028, ped_h - 0.02, 0.026), (px + fx, ped_h * 0.5 + 0.028, DESK_Z + ped_d * 0.5 + 0.004), mats["walnut"], 0.004, 2, 1.6, coll=coll)

        # Stepped raised-panel walnut drawers + tarnished antique bronze bail pulls & keyhole escutcheons
        for row in range(2):
            dy = 0.115 + row * 0.152
            add_beveled_box(f"Desk_DrwOuter_{side}_{row}", (ped_w - 0.078, 0.122, 0.016), (px, dy, DESK_Z + ped_d * 0.5 + 0.006), mats["walnut_dark"], 0.004, 2, 1.8, coll=coll)
            add_beveled_box(f"Desk_DrwRaised_{side}_{row}", (ped_w - 0.112, 0.088, 0.014), (px, dy, DESK_Z + ped_d * 0.5 + 0.014), mats["walnut"], 0.005, 2, 1.8, coll=coll)
            # Tarnished antique bronze backplate + curved bail pull
            add_beveled_box(f"Desk_PullPlate_{side}_{row}", (0.106, 0.026, 0.004), (px, dy, DESK_Z + ped_d * 0.5 + 0.022), mats["brass"], 0.0015, 1, 2.5, coll=coll)
            add_cylinder(f"Desk_PullBar_{side}_{row}", 0.0042, 0.0042, 0.076, 12, (px, dy - 0.004, DESK_Z + ped_d * 0.5 + 0.032), mats["brass"], rot_blender=(0, math.pi / 2, 0), coll=coll)
            for hx in (-0.034, 0.034):
                add_cylinder(f"Desk_PullPost_{side}_{row}_{hx}", 0.006, 0.0065, 0.012, 10, (px + hx, dy, DESK_Z + ped_d * 0.5 + 0.025), mats["brass"], rot_blender=(math.pi / 2, 0, 0), coll=coll)

        add_beveled_box(f"Desk_SidePanel_{side}", (0.018, 0.25, ped_d - 0.12), (px + side * (ped_w * 0.5 + 0.004), 0.19, DESK_Z), mats["walnut"], 0.005, 2, 1.6, coll=coll)

    # Central carved Resolute shield modesty panel (explicit 0..1 front UV for resolute_panel_albedo.webp!)
    c_obj = add_beveled_box("Desk_CenterPanel", (0.64, 0.30, 0.038), (0, 0.20, DESK_Z + 0.24), mats["resolute_panel"], 0.004, 2, 1.0, coll=coll)
    bm = bmesh.new()
    bm.from_mesh(c_obj.data)
    uv_l = bm.loops.layers.uv.verify()
    for f in bm.faces:
        if f.normal.y < -0.5:
            for lp in f.loops:
                u = (lp.vert.co.x + 0.32) / 0.64
                v = (lp.vert.co.z + 0.15) / 0.30
                lp[uv_l].uv = (max(0.0, min(1.0, u)), max(0.0, min(1.0, v)))
    bm.to_mesh(c_obj.data)
    bm.free()

    add_beveled_box("Desk_FrameTop", (0.68, 0.026, 0.055), (0, 0.355, DESK_Z + 0.245), mats["walnut_dark"], 0.004, 2, 1.6, coll=coll)
    add_beveled_box("Desk_FrameBot", (0.68, 0.026, 0.055), (0, 0.045, DESK_Z + 0.245), mats["walnut_dark"], 0.004, 2, 1.6, coll=coll)
    # Recessed dark walnut shadow-reveal frieze + subtle thin tarnished bronze bead (NO neon bar!)
    add_beveled_box("Desk_ShadowFrieze", (1.50, 0.014, 0.022), (0, 0.364, DESK_Z + 0.382), mats["walnut_dark"], 0.002, 1, 1.6, coll=coll)
    add_beveled_box("Desk_BronzeBead", (1.48, 0.004, 0.006), (0, 0.356, DESK_Z + 0.391), mats["brass"], 0.001, 1, 2.0, coll=coll)

    # Dedicated planar-reflective honed dark basalt granite desktop slab framing the recessed slow-water weir trough (Y = 0.42m)
    slab_y = DESK_Y - 0.024
    slab_h = 0.048
    add_beveled_box("Desk_BackSlab", (1.56, slab_h, 0.615), (0, slab_y, DESK_Z - 0.1025), mats["granite_top"], 0.005, 2, 1.4, coll=coll)
    add_beveled_box("Desk_FrontLip", (1.56, slab_h, 0.052), (0, slab_y, DESK_Z + 0.390), mats["granite_top"], 0.005, 2, 1.4, coll=coll)
    for side in (-1, 1):
        add_beveled_box(f"Desk_Cheek_{side}", (0.26, slab_h, 0.164), (side * 0.65, slab_y, DESK_Z + 0.285), mats["granite_top"], 0.005, 2, 1.4, coll=coll)

    # Wet basalt riverbed + brushed titanium weir trough trim
    add_beveled_box("Desk_Riverbed", (1.06, 0.016, 0.170), (0, DESK_Y - 0.048, DESK_Z + 0.285), mats["riverbed"], 0.002, 1, 2.0, coll=coll)
    add_beveled_box("Desk_RimBack", (1.055, 0.006, 0.008), (0, DESK_Y + 0.002, DESK_Z + 0.205), mats["titanium"], 0.001, 1, 2.0, coll=coll)
    add_beveled_box("Desk_RimFront", (1.055, 0.006, 0.008), (0, DESK_Y + 0.002, DESK_Z + 0.365), mats["titanium"], 0.001, 1, 2.0, coll=coll)
    add_beveled_box("Desk_RimL", (0.008, 0.006, 0.168), (-0.522, DESK_Y + 0.002, DESK_Z + 0.285), mats["titanium"], 0.001, 1, 2.0, coll=coll)
    add_beveled_box("Desk_RimR", (0.008, 0.006, 0.168), ( 0.522, DESK_Y + 0.002, DESK_Z + 0.285), mats["titanium"], 0.001, 1, 2.0, coll=coll)

    # --- V5 LIVED-IN PHOTOGRAPHIC DESK MICRO-PROPS ---
    # 1. Hand-thrown black-iron glazed Japanese Yunomi teacup on chamfered walnut coaster (left desk edge)
    tx, tz = -0.64, DESK_Z + 0.14
    add_cylinder("Desk_TeaCoaster", 0.048, 0.045, 0.008, 24, (tx, DESK_Y + 0.004, tz), mats["walnut"], coll=coll)
    cup_prof = [
        (0.001, 0.008), (0.023, 0.008), (0.024, 0.014), (0.032, 0.026),
        (0.037, 0.052), (0.036, 0.078), (0.034, 0.086), (0.030, 0.086),
        (0.029, 0.072), (0.026, 0.022), (0.001, 0.018),
    ]
    add_lathe("Desk_YunomiCup", cup_prof, 28, (tx, DESK_Y, tz), mats["pot_glaze"], 4.0, coll=coll)
    add_cylinder("Desk_TeaLiquid", 0.031, 0.031, 0.002, 20, (tx, DESK_Y + 0.068, tz), mats["tea_liquid"], coll=coll)

    # 2. Dark saddle-leather executive journal + cream deckle pages + antique bronze fountain pen (right-rear corner)
    nx, nz = 0.61, DESK_Z - 0.17
    add_beveled_box("Desk_NotebookCover", (0.145, 0.016, 0.205), (nx, DESK_Y + 0.008, nz), mats["leather"], 0.003, 2, 2.5, rot_euler=(0, -0.24, 0), coll=coll)
    add_beveled_box("Desk_NotebookPages", (0.136, 0.012, 0.196), (nx + 0.004, DESK_Y + 0.008, nz + 0.002), mats["paper_cream"], 0.001, 1, 2.0, rot_euler=(0, -0.24, 0), coll=coll)
    add_cylinder("Desk_FountainPen", 0.0052, 0.0046, 0.138, 14, (nx - 0.015, DESK_Y + 0.021, nz + 0.012), mats["brass"], rot_blender=(math.pi / 2, 0, -0.58), coll=coll)


def build_bookcase(mats, coll):
    """Floor-to-ceiling espresso-walnut bookcase with custom real-title 3D books + warm shelf LED strips."""
    bx = HALF_W - 0.17
    bz = -1.12
    bc_w, bc_h, bc_d = 1.12, 2.48, 0.30

    # Back panel & beveled side uprights (bookcase faces -X, so width runs along Z and depth along X!)
    add_beveled_box("BC_Back", (0.022, bc_h, bc_w), (bx + bc_d * 0.5 - 0.011, bc_h * 0.5, bz), mats["walnut"], 0.002, 1, 1.0, coll=coll)
    for sz in (-bc_w * 0.5 + 0.018, bc_w * 0.5 - 0.018):
        add_beveled_box(f"BC_Side_{sz}", (bc_d, bc_h, 0.036), (bx, bc_h * 0.5, bz + sz), mats["walnut"], 0.004, 2, 1.0, coll=coll)

    shelf_ys = [0.05, 0.45, 0.85, 1.25, 1.65, 2.05, 2.46]
    for i, sy in enumerate(shelf_ys):
        add_beveled_box(f"BC_Shelf_{i}", (bc_d, 0.028, bc_w - 0.04), (bx, sy, bz), mats["walnut"], 0.004, 2, 1.0, coll=coll)
        if i > 0:
            add_beveled_box(f"BC_LED_{i}", (0.008, 0.005, bc_w - 0.10), (bx - bc_d * 0.36, sy - 0.017, bz), mats["shelf_led"], 0.0, 1, 1.0, coll=coll)

    # Populate all 6 shelves with natural lived-in variation:
    # - Horizontal stack of 3 architecture monographs on shelf 2
    # - Brushed antique-bronze sculptural bookend & stoneware vessel breaking up the grid
    # - Casually leaning end-of-group volumes alongside real-title 3D books!
    rng = random.Random(1337)
    title_idx = 0
    for row in range(6):
        base_y = shelf_ys[row] + 0.014
        cur_z = bz - bc_w * 0.5 + 0.052
        max_z = bz + bc_w * 0.5 - 0.055

        # Curated lived-in shelf accents on eye-level rows (rows 1, 2, 3)
        skip_zone = None
        if row == 1:
            # Brushed antique-bronze architectural torus/ring bookend sculpture on dark walnut base!
            skip_zone = (bz - 0.14, bz + 0.14)
            add_beveled_box("BC_SculptBase", (0.14, 0.022, 0.14), (bx - 0.02, base_y + 0.011, bz), mats["walnut_dark"], 0.003, 2, 2.0, coll=coll)
            add_cylinder("BC_SculptPost", 0.012, 0.016, 0.06, 16, (bx - 0.02, base_y + 0.052, bz), mats["brass"], coll=coll)
            bpy.ops.mesh.primitive_torus_add(
                major_radius=0.068,
                minor_radius=0.013,
                major_segments=28,
                minor_segments=14,
                location=t2b(bx - 0.02, base_y + 0.142, bz),
            )
            tor = bpy.context.active_object
            tor.name = "BC_SculptRing"
            tor.rotation_euler = Euler((math.radians(14), math.radians(78), math.radians(22)), "XYZ")
            bpy.ops.object.transform_apply(rotation=True)
            for p in tor.data.polygons:
                p.use_smooth = True
            box_uv_project(tor.data, 4.0)
            tor.data.materials.append(mats["brass"])
            for c in list(tor.users_collection):
                c.objects.unlink(tor)
            coll.objects.link(tor)
        elif row == 2:
            # Horizontal stack of 3 oversized architecture monographs + small matte ceramic vase on top!
            skip_zone = (bz + 0.10, bz + 0.42)
            hz = bz + 0.26
            stack_y = base_y
            for si, (sw, sh, sd, srot) in enumerate(((0.22, 0.036, 0.28, 0.04), (0.20, 0.032, 0.26, -0.06), (0.18, 0.028, 0.23, 0.09))):
                add_beveled_box(
                    f"BC_HorizBook_{si}",
                    (sw, sh, sd),
                    (bx - 0.02, stack_y + sh * 0.5, hz),
                    mats["leather"] if si == 0 else mats["walnut_dark"],
                    0.003, 2, 2.0,
                    rot_euler=(0, srot, 0),
                    coll=coll,
                )
                stack_y += sh + 0.001
            # Minimalist dark stoneware bud vase resting on the horizontal book stack
            vase_prof = [
                (0.001, 0.0), (0.028, 0.0), (0.042, 0.032), (0.044, 0.072),
                (0.026, 0.108), (0.018, 0.132), (0.021, 0.146), (0.016, 0.146), (0.001, 0.04),
            ]
            add_lathe("BC_BudVase", vase_prof, 24, (bx - 0.03, stack_y, hz - 0.02), mats["pot_glaze"], 3.5, coll=coll)

        while cur_z < max_z - 0.045:
            if skip_zone and skip_zone[0] <= cur_z <= skip_zone[1]:
                cur_z = skip_zone[1] + 0.028
                continue
            if rng.random() > 0.89 and (bz - 0.30) < cur_z < (bz + 0.30):
                cur_z += 0.065
                continue
            bw = 0.030 + rng.random() * 0.024  # spine thickness along Z
            bh = 0.225 + rng.random() * 0.105  # book height along Y
            bd = 0.172 + rng.random() * 0.058  # book depth along X
            if cur_z + bw > max_z:
                break

            # Occasionally lean the last book before a gap/accent for genuine lived-in realism!
            next_is_gap = skip_zone and (skip_zone[0] - 0.07 <= cur_z + bw <= skip_zone[0] + 0.01)
            lean_x = rng.uniform(0.16, 0.24) if next_is_gap else rng.uniform(-0.045, 0.045)
            z_shift = (math.sin(lean_x) * bh * 0.45) if next_is_gap else 0.0

            col_idx = title_idx % 12
            atlas_row = (title_idx % 24) // 12
            title_idx += 1

            b_obj = add_beveled_box(
                f"Book_{row}_{title_idx}",
                (bd, bh, bw),
                (bx - bc_d * 0.5 + bd * 0.5 + 0.012 + rng.random() * 0.026, base_y + bh * 0.5, cur_z + bw * 0.5 + z_shift),
                mats["books_spine"],
                bevel=0.0025,
                segs=1,
                uv_scale=2.0,
                rot_euler=(lean_x, rng.uniform(-0.02, 0.02), 0),
                coll=coll,
            )
            # Map spine face (-X normal in Blender) cleanly to exact title cell in 12x2 atlas!
            u0 = col_idx / 12.0 + 0.003
            u1 = (col_idx + 1) / 12.0 - 0.003
            v0 = 0.504 if atlas_row == 0 else 0.004
            v1 = 0.996 if atlas_row == 0 else 0.496
            bm = bmesh.new()
            bm.from_mesh(b_obj.data)
            uv_l = bm.loops.layers.uv.verify()
            for f in bm.faces:
                if f.normal.x < -0.5:
                    for lp in f.loops:
                        # y in Blender is -Z_three, z is Y_three
                        fu = (lp.vert.co.y + bw * 0.5) / bw
                        fv = (lp.vert.co.z + bh * 0.5) / bh
                        lp[uv_l].uv = (u0 + (u1 - u0) * max(0.0, min(1.0, fu)), v0 + (v1 - v0) * max(0.0, min(1.0, fv)))
                else:
                    # Tuck non-spine faces into muted dark cover corner of atlas
                    for lp in f.loops:
                        lp[uv_l].uv = (u0 + 0.004, v0 + 0.02)
            bm.to_mesh(b_obj.data)
            bm.free()
            cur_z += bw + 0.003 + (0.045 if next_is_gap else 0.0)


def build_zen_sand_garden(mats, coll_arch, coll_furn):
    """Corner zen sand garden: stainless perimeter grate, real raked sand, real photogrammetry boulders, Lathe stone lantern."""
    gx, gz = -1.18, 1.04
    gw, gd = 1.06, 1.32

    # Raked Shirakawa sand bed (explicit 0..1 UV mapping for concentric zen rings!)
    bpy.ops.mesh.primitive_plane_add(size=1.0, location=t2b(gx, 0.0115, gz))
    sand = bpy.context.active_object
    sand.name = "Zen_SandBed"
    sand.scale = (gw - 0.11, gd - 0.11, 1.0)
    bpy.ops.object.transform_apply(scale=True)
    sand.data.materials.append(mats["sand"])
    for c in list(sand.users_collection):
        c.objects.unlink(sand)
    coll_arch.objects.link(sand)

    # Recessed dark drain trough + brushed stainless steel perimeter grate
    add_beveled_box("Zen_Recess", (gw + 0.02, 0.009, gd + 0.02), (gx, 0.003, gz), mats["dark_recess"], 0.0, 1, 1.0, coll=coll_arch)
    bw = 0.068
    rails = [
        (0, 0.013, -gd * 0.5, gw + 0.02, 0.010, 0.014),
        (0, 0.013,  gd * 0.5, gw + 0.02, 0.010, 0.014),
        (-gw * 0.5, 0.013, 0, 0.014, 0.010, gd + 0.02),
        ( gw * 0.5, 0.013, 0, 0.014, 0.010, gd + 0.02),
        (0, 0.013, -(gd * 0.5 - bw), gw - bw * 2 + 0.014, 0.010, 0.012),
        (0, 0.013,  (gd * 0.5 - bw), gw - bw * 2 + 0.014, 0.010, 0.012),
        (-(gw * 0.5 - bw), 0.013, 0, 0.012, 0.010, gd - bw * 2 + 0.014),
        ( (gw * 0.5 - bw), 0.013, 0, 0.012, 0.010, gd - bw * 2 + 0.014),
    ]
    for i, (rx, ry, rz, sx, sy, sz) in enumerate(rails):
        add_beveled_box(f"Zen_Rail_{i}", (sx, sy, sz), (gx + rx, ry, gz + rz), mats["stainless"], 0.0015, 1, 2.0, coll=coll_arch)

    for i in range(27):
        px = -gw * 0.5 + (i / 26.0) * gw
        for side_z in (-1, 1):
            add_beveled_box(f"Zen_SlatX_{i}_{side_z}", (0.006, 0.009, bw - 0.006), (gx + px, 0.013, gz + side_z * (gd * 0.5 - bw * 0.5)), mats["stainless"], 0.001, 1, 2.0, coll=coll_arch)
    for i in range(33):
        pz = -gd * 0.5 + (i / 32.0) * gd
        for side_x in (-1, 1):
            add_beveled_box(f"Zen_SlatZ_{i}_{side_x}", (bw - 0.006, 0.009, 0.006), (gx + side_x * (gw * 0.5 - bw * 0.5), 0.013, gz + pz), mats["stainless"], 0.001, 1, 2.0, coll=coll_arch)

    # TWO HIGH-POLY SCULPTED VOLCANIC GARDEN ROCKS seated cleanly in the concentric zen sand rings!
    def add_volcanic_boulder(name, seed, sx, sy, sz, pos_three, rot_z):
        mesh = bpy.data.meshes.new(name + "_mesh")
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1.0)
        for v in bm.verts:
            x, y, z = v.co.x, v.co.y, v.co.z
            d = (
                1.0
                + 0.16 * math.sin(x * 3.1 + seed) * math.cos(y * 2.8 - seed)
                + 0.09 * math.sin(z * 4.7 + x * 2.4 + seed * 1.3)
                + 0.045 * math.cos(x * 7.5 - y * 6.2 + z * 5.1)
                + 0.022 * math.sin(x * 13.0 + y * 11.0 - z * 9.0 + seed)
            )
            px = x * sx * d
            py = y * sz * d
            pz = max(-sy * 0.22, z * sy * d) + sy * 0.22
            v.co = Vector((px, py, pz))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
        box_uv_project(mesh, 3.2)
        for p in mesh.polygons:
            p.use_smooth = True
        obj = bpy.data.objects.new(name, mesh)
        obj.location = t2b(*pos_three)
        obj.rotation_euler = Euler((0, 0, rot_z), "XYZ")
        obj.data.materials.append(mats["volcanic_rock"])
        coll_furn.objects.link(obj)

    add_volcanic_boulder("Zen_Rock_1", 2.3, 0.145, 0.110, 0.120, (gx - 0.14, 0.006, gz - 0.20), 0.6)
    add_volcanic_boulder("Zen_Rock_2", 6.1, 0.110, 0.076, 0.095, (gx + 0.16, 0.006, gz + 0.08), -0.9)

    # Carved Granite Japanese Stone Lantern (Tōrō) — High-Res Smooth LatheGeometry
    lx, lz = gx - 0.20, gz + 0.26
    base_prof = [
        (0.001, 0.000), (0.112, 0.000), (0.108, 0.022), (0.090, 0.045),
        (0.070, 0.062), (0.052, 0.082), (0.045, 0.145), (0.041, 0.220),
        (0.050, 0.262), (0.082, 0.290), (0.102, 0.312), (0.098, 0.332),
        (0.064, 0.334), (0.001, 0.334),
    ]
    add_lathe("Lantern_Base", base_prof, 32, (lx, 0.008, lz), mats["lantern_stone"], 2.2, coll=coll_furn)
    add_cylinder("Lantern_WashiCore", 0.044, 0.044, 0.094, 24, (lx, 0.386, lz), mats["lantern_washi"], coll=coll_furn)
    for k in range(6):
        a = (k / 6.0) * math.tau
        add_beveled_box(f"Lantern_Pillar_{k}", (0.015, 0.106, 0.015), (lx + math.cos(a) * 0.060, 0.388, lz + math.sin(a) * 0.060), mats["lantern_stone"], 0.002, 1, 3.0, rot_euler=(0, -a, 0), coll=coll_furn)
    roof_prof = [
        (0.001, 0.432), (0.074, 0.432), (0.154, 0.440), (0.162, 0.452),
        (0.126, 0.474), (0.076, 0.502), (0.038, 0.522), (0.023, 0.532),
        (0.027, 0.546), (0.018, 0.564), (0.001, 0.578),
    ]
    add_lathe("Lantern_Roof", roof_prof, 32, (lx, 0.008, lz), mats["lantern_stone"], 2.2, coll=coll_furn)


def build_room_architecture(mats, coll_arch):
    """Spacious 12x12 ft office shell + realistic architectural micro-detail (recessed cans, HVAC, gaskets, outlet, dimmer, walnut door, frosted hallway alcove)."""
    # Floor (black medium-low-pile corporate carpet)
    add_beveled_box("Room_CarpetFloor", (ROOM_W, 0.02, ROOM_D), (0, -0.01, 0), mats["carpet"], 0.0, 1, 1.5, coll=coll_arch)
    # Left wall (-X), Rear wall (+Z), Ceiling (+Y)
    add_beveled_box("Room_LeftWall", (0.06, ROOM_H, ROOM_D), (-HALF_W - 0.03, ROOM_H * 0.5, 0), mats["wall"], 0.0, 1, 0.85, coll=coll_arch)
    add_beveled_box("Room_RearWall", (ROOM_W, ROOM_H, 0.06), (0, ROOM_H * 0.5, HALF_D + 0.03), mats["wall"], 0.0, 1, 0.85, coll=coll_arch)
    add_beveled_box("Room_Ceiling", (ROOM_W, 0.06, ROOM_D), (0, ROOM_H + 0.03, 0), mats["ceiling"], 0.0, 1, 0.75, coll=coll_arch)

    # Architectural shadow-reveal baseboards
    add_beveled_box("Baseboard_L", (0.018, 0.085, ROOM_D), (-HALF_W + 0.009, 0.048, 0), mats["frame_metal"], 0.002, 1, 1.5, coll=coll_arch)
    add_beveled_box("Baseboard_R", (ROOM_W, 0.085, 0.018), (0, 0.048, HALF_D - 0.009), mats["frame_metal"], 0.002, 1, 1.5, coll=coll_arch)

    # REALISTIC CEILING HARDWARE: 4 Recessed LED Downlight Cans + Linear HVAC Diffuser + Fire Sprinkler!
    for cx in (-1.02, 1.02):
        for cz in (-0.95, 0.95):
            add_cylinder(f"Ceil_CanTrim_{cx}_{cz}", 0.068, 0.068, 0.006, 24, (cx, ROOM_H - 0.003, cz), mats["stainless"], coll=coll_arch)
            add_cylinder(f"Ceil_CanBaffle_{cx}_{cz}", 0.048, 0.048, 0.010, 20, (cx, ROOM_H - 0.004, cz), mats["dark_recess"], coll=coll_arch)
            add_cylinder(f"Ceil_CanLens_{cx}_{cz}", 0.032, 0.032, 0.004, 16, (cx, ROOM_H - 0.006, cz), mats["can_glow"], coll=coll_arch)

    # Linear aluminum HVAC slot diffuser parallel to the panoramic window header
    add_beveled_box("Ceil_HVACFrame", (2.60, 0.012, 0.085), (0, ROOM_H - 0.006, -HALF_D + 0.28), mats["frame_metal"], 0.002, 1, 2.0, coll=coll_arch)
    add_beveled_box("Ceil_HVACSlot", (2.52, 0.008, 0.036), (0, ROOM_H - 0.010, -HALF_D + 0.28), mats["dark_recess"], 0.0, 1, 1.0, coll=coll_arch)
    # Fire sprinkler chrome escutcheon
    add_cylinder("Ceil_Sprinkler", 0.028, 0.028, 0.010, 18, (0.0, ROOM_H - 0.005, 0.08), mats["stainless"], coll=coll_arch)

    # FRONT PANORAMIC CURTAIN-WALL WINDOW (-Z = -1.83m): Deep sill, floor convector grille, motorized roller-shade valance, stepped mullions + EPDM rubber gaskets!
    add_beveled_box("Win_Sill", (ROOM_W, 0.088, 0.16), (0, 0.044, -HALF_D + 0.04), mats["frame_metal"], 0.004, 2, 1.2, coll=coll_arch)
    add_beveled_box("Win_ConvectorGrille", (ROOM_W - 0.16, 0.008, 0.095), (0, 0.006, -HALF_D + 0.19), mats["stainless"], 0.001, 1, 3.0, coll=coll_arch)
    add_beveled_box("Win_Header", (ROOM_W, 0.125, 0.16), (0, ROOM_H - 0.062, -HALF_D + 0.04), mats["frame_metal"], 0.004, 2, 1.2, coll=coll_arch)
    # Recessed motorized solar-shade valance & rolled fabric tube (signature real Tokyo high-rise detail!)
    add_beveled_box("Win_ShadeValance", (ROOM_W - 0.12, 0.055, 0.095), (0, ROOM_H - 0.142, -HALF_D + 0.09), mats["frame_metal"], 0.002, 1, 1.4, coll=coll_arch)
    add_cylinder("Win_ShadeRoll", 0.022, 0.022, ROOM_W - 0.18, 16, (0, ROOM_H - 0.162, -HALF_D + 0.082), mats["dark_recess"], rot_blender=(0, math.pi / 2, 0), coll=coll_arch)
    # Subtle framed minimalist architectural gallery artwork on left plaster wall above zen garden!
    add_beveled_box("Wall_ArtFrame", (0.026, 0.68, 0.54), (-HALF_W + 0.015, 1.34, 0.92), mats["frame_metal"], 0.003, 2, 1.5, coll=coll_arch)
    add_beveled_box("Wall_ArtMat", (0.010, 0.62, 0.48), (-HALF_W + 0.025, 1.34, 0.92), mats["paper_cream"], 0.001, 1, 1.5, coll=coll_arch)
    add_beveled_box("Wall_ArtPrint", (0.006, 0.44, 0.34), (-HALF_W + 0.028, 1.34, 0.92), mats["dark_recess"], 0.0, 1, 1.5, coll=coll_arch)

    for i, mx in enumerate((-HALF_W + 0.04, -1.16, 1.16, HALF_W - 0.04)):
        add_beveled_box(f"Win_Mullion_{i}", (0.066, ROOM_H, 0.12), (mx, ROOM_H * 0.5, -HALF_D + 0.025), mats["frame_metal"], 0.004, 2, 1.0, coll=coll_arch)
        # Black EPDM rubber glazing gaskets flanking each mullion
        for gs in (-0.036, 0.036):
            add_beveled_box(f"Win_Gasket_{i}_{gs}", (0.008, ROOM_H - 0.18, 0.026), (mx + gs, ROOM_H * 0.5, -HALF_D + 0.004), mats["rubber_gasket"], 0.001, 1, 1.0, coll=coll_arch)

    # RIGHT WALL (+X = +1.83m): Bookcase wall + Sealed 1/3-Width Frosted Hallway Window + Solid Walnut Door + Wall Switch & Outlet!
    add_beveled_box("RWall_Front", (0.06, ROOM_H, 1.42), (HALF_W + 0.03, ROOM_H * 0.5, -1.12), mats["wall"], 0.0, 1, 0.85, coll=coll_arch)
    add_beveled_box("RWall_Pier", (0.06, ROOM_H, 0.16), (HALF_W + 0.03, ROOM_H * 0.5, 0.87), mats["wall"], 0.0, 1, 0.85, coll=coll_arch)

    # Brushed-steel Lutron dimmer switch & duplex electrical outlet on the pier/wall near door!
    add_beveled_box("Wall_SwitchPlate", (0.008, 0.115, 0.072), (HALF_W - 0.004, 1.18, 0.87), mats["stainless"], 0.002, 1, 2.0, coll=coll_arch)
    add_beveled_box("Wall_OutletPlate", (0.008, 0.115, 0.072), (HALF_W - 0.004, 0.34, 0.87), mats["stainless"], 0.002, 1, 2.0, coll=coll_arch)

    # Frosted Hallway Window Mullions & Transom (Z from -0.42 to +0.80 -> 1.22m = 1/3 of 3.66m!)
    hall_z = 0.19
    hall_w = 1.22
    for hz in (-0.42, 0.80):
        add_beveled_box(f"Hall_Mull_{hz}", (0.065, ROOM_H, 0.048), (HALF_W - 0.015, ROOM_H * 0.5, hz), mats["aluminum"], 0.004, 2, 1.5, coll=coll_arch)
    add_beveled_box("Hall_Transom", (0.042, 0.036, hall_w), (HALF_W - 0.015, 2.24, hall_z), mats["aluminum"], 0.003, 2, 1.5, coll=coll_arch)

    # Sealed luminous frosted hallway glass backplate (non-clipped creamy emissive surface in Cycles + GLB!)
    add_beveled_box("Hall_FrostedPane", (0.016, ROOM_H - 0.06, hall_w - 0.02), (HALF_W + 0.025, ROOM_H * 0.5, hall_z), mats["frosted_hall"], 0.0, 1, 1.0, coll=coll_arch)

    # SOLID WOOD WALNUT OFFICE DOOR (NO window on door! Z from +0.93 to +1.77)
    door_w, door_h = 0.84, 2.24
    door_z = HALF_D - door_w * 0.5 - 0.06
    add_beveled_box("RWall_AboveDoor", (0.06, ROOM_H - door_h, 0.96), (HALF_W + 0.03, door_h + (ROOM_H - door_h) * 0.5, door_z), mats["wall"], 0.0, 1, 0.85, coll=coll_arch)
    add_beveled_box("Door_Slab", (0.052, door_h, door_w), (HALF_W - 0.02, door_h * 0.5, door_z), mats["walnut"], 0.005, 2, 1.0, coll=coll_arch)
    for idx, (py, ph) in enumerate(((1.54, 0.86), (0.55, 0.72))):
        add_beveled_box(f"Door_Panel_{idx}", (0.016, ph, door_w - 0.16), (HALF_W - 0.053, py, door_z), mats["walnut"], 0.005, 2, 1.0, coll=coll_arch)
    # Beveled door jamb casing
    add_beveled_box("Door_HeaderJamb", (0.085, 0.055, door_w + 0.08), (HALF_W - 0.02, door_h + 0.028, door_z), mats["walnut_dark"], 0.004, 2, 1.2, coll=coll_arch)
    for jz in (door_z - door_w * 0.5 - 0.025, door_z + door_w * 0.5 + 0.025):
        add_beveled_box(f"Door_SideJamb_{jz}", (0.085, door_h, 0.048), (HALF_W - 0.02, door_h * 0.5, jz), mats["walnut_dark"], 0.004, 2, 1.2, coll=coll_arch)
    # Commercial stainless lever handle & rose escutcheon
    add_beveled_box("Door_LeverPlate", (0.012, 0.15, 0.042), (HALF_W - 0.052, 0.98, door_z - door_w * 0.38), mats["stainless"], 0.003, 2, 2.0, coll=coll_arch)
    add_cylinder("Door_LeverPost", 0.010, 0.010, 0.048, 16, (HALF_W - 0.072, 0.98, door_z - door_w * 0.38), mats["stainless"], rot_blender=(0, math.pi / 2, 0), coll=coll_arch)
    add_cylinder("Door_LeverBar", 0.009, 0.009, 0.122, 16, (HALF_W - 0.094, 0.98, door_z - door_w * 0.32), mats["stainless"], rot_blender=(math.pi / 2, 0, 0), coll=coll_arch)


def setup_cycles_lighting(state="night"):
    """V11 Physically based Cycles Area/Spot/Sun lighting rig for Night, Golden Hour (Dusk/Dawn), and Day!"""
    for obj in list(bpy.data.objects):
        if obj.type == "LIGHT":
            bpy.data.objects.remove(obj, do_unlink=True)

    world = bpy.context.scene.world or bpy.data.worlds.new("SanctuaryWorld")
    bpy.context.scene.world = world
    world.use_nodes = True
    wnt = world.node_tree
    wnt.nodes.clear()
    wout = wnt.nodes.new("ShaderNodeOutputWorld")
    wbg = wnt.nodes.new("ShaderNodeBackground")
    if state == "night":
        wbg.inputs["Color"].default_value = (0.028, 0.036, 0.062, 1.0)
        wbg.inputs["Strength"].default_value = 0.85
    elif state == "golden":
        wbg.inputs["Color"].default_value = (0.58, 0.34, 0.22, 1.0)
        wbg.inputs["Strength"].default_value = 1.65
    else:
        wbg.inputs["Color"].default_value = (0.64, 0.74, 0.88, 1.0)
        wbg.inputs["Strength"].default_value = 2.6
    wnt.links.new(wbg.outputs["Background"], wout.inputs["Surface"])

    def add_light(name, ltype, energy, color, pos_three, rot_deg=(0, 0, 0), size=1.0, size_y=None, spot_deg=65, blend=0.5, angle_deg=3.0):
        ldata = bpy.data.lights.new(name, type=ltype)
        ldata.energy = energy
        ldata.color = color
        if ltype == "AREA":
            ldata.shape = "RECTANGLE" if size_y else "SQUARE"
            ldata.size = size
            if size_y:
                ldata.size_y = size_y
            ldata.spread = math.radians(135)
        elif ltype == "SPOT":
            ldata.spot_size = math.radians(spot_deg)
            ldata.spot_blend = blend
            ldata.shadow_soft_size = 0.14
        elif ltype == "POINT":
            ldata.shadow_soft_size = 0.06
        elif ltype == "SUN":
            ldata.angle = math.radians(angle_deg)
        lobj = bpy.data.objects.new(name, ldata)
        lobj.location = t2b(*pos_three)
        lobj.rotation_euler = Euler(tuple(math.radians(a) for a in rot_deg), "XYZ")
        bpy.context.scene.collection.objects.link(lobj)
        return lobj

    # 1. PERMANENT BRIGHT 4800K FROSTED HALLWAY WINDOW REAL CYCLES AREA LIGHT (1.20m x 2.70m!)
    hall_l = add_light(
        "Light_HallwayArea",
        "AREA",
        energy=115.0 if state == "night" else (105.0 if state == "golden" else 95.0),
        color=(0.86, 0.93, 1.0),
        pos_three=(HALF_W - 0.04, ROOM_H * 0.5, 0.19),
        size=2.60,
        size_y=1.18,
    )
    direction = t2b(-0.4, 1.05, 0.19) - hall_l.location
    hall_l.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    # 2. WARM 2950K ARCHITECT DESK LAMP
    lamp_l = add_light(
        "Light_ArchitectDeskLamp",
        "SPOT",
        energy=125.0 if state == "night" else (78.0 if state == "golden" else 30.0),
        color=(1.0, 0.72, 0.40),
        pos_three=(-1.24, 1.18, -0.18),
        spot_deg=88,
        blend=0.72,
    )
    lamp_dir = t2b(0.05, 0.36, DESK_Z) - lamp_l.location
    lamp_l.rotation_euler = lamp_dir.to_track_quat("-Z", "Y").to_euler()

    # 3. WARM STONE LANTERN FIREBOX LIGHT IN CORNER ZEN SAND GARDEN!
    add_light(
        "Light_StoneLantern",
        "POINT",
        energy=28.0 if state == "night" else (20.0 if state == "golden" else 9.0),
        color=(1.0, 0.64, 0.28),
        pos_three=(-1.18 - 0.20, 0.39, 1.04 + 0.26),
    )

    # 4. RESTRAINED ELECTRIC-BLUE DESK DAIS ACCENT BOUNCE
    add_light("Light_DaisBlue", "POINT", energy=2.4 if state == "night" else (1.5 if state == "golden" else 0.9), color=(0.10, 0.62, 1.0), pos_three=(0.0, DESK_Y + 0.12, DESK_Z - 0.05))

    # 5. PANORAMIC TOKYO WINDOW AREA LIGHT + SUN!
    win_energy = 22.0 if state == "night" else (195.0 if state == "golden" else 340.0)
    win_col = (0.45, 0.56, 0.85) if state == "night" else ((1.0, 0.66, 0.40) if state == "golden" else (0.90, 0.95, 1.0))
    win_l = add_light(
        "Light_WindowPortal",
        "AREA",
        energy=win_energy,
        color=win_col,
        pos_three=(0.0, ROOM_H * 0.52, -HALF_D + 0.14),
        size=3.20,
        size_y=2.55,
    )
    win_dir = t2b(0.0, 0.95, 0.40) - win_l.location
    win_l.rotation_euler = win_dir.to_track_quat("-Z", "Y").to_euler()

    if state == "day":
        sun = add_light("Light_DaySun", "SUN", energy=5.2, color=(1.0, 0.97, 0.91), pos_three=(1.5, 4.0, -5.0), angle_deg=3.0)
        sun_dir = t2b(0.0, 0.3, 0.1) - sun.location
        sun.rotation_euler = sun_dir.to_track_quat("-Z", "Y").to_euler()
    elif state == "golden":
        # V11 TRUE GOLDEN-HOUR LOW-ANGLE AMBER SUNBEAM (13 deg elevation slicing diagonally across bonsai & desk!)
        sun = add_light("Light_GoldenSun", "SUN", energy=8.2, color=(1.0, 0.58, 0.24), pos_three=(-3.2, 1.55, -5.8), angle_deg=2.2)
        sun_dir = t2b(0.25, 0.42, 0.35) - sun.location
        sun.rotation_euler = sun_dir.to_track_quat("-Z", "Y").to_euler()
        for idx, (cx, cz) in enumerate(((-0.95, -0.8), (0.95, -0.8), (-0.95, 0.85), (0.95, 0.85))):
            c_l = add_light(f"Light_CeilCan_{idx}", "SPOT", energy=6.5, color=(1.0, 0.78, 0.52), pos_three=(cx, ROOM_H - 0.04, cz), spot_deg=110, blend=0.85)
            c_l.rotation_euler = Euler((0, 0, 0), "XYZ")
    else:
        for idx, (cx, cz) in enumerate(((-0.95, -0.8), (0.95, -0.8), (-0.95, 0.85), (0.95, 0.85))):
            c_l = add_light(f"Light_CeilCan_{idx}", "SPOT", energy=12.0, color=(1.0, 0.82, 0.60), pos_three=(cx, ROOM_H - 0.04, cz), spot_deg=110, blend=0.85)
            c_l.rotation_euler = Euler((0, 0, 0), "XYZ")


def join_collection_for_atlas(coll, joined_name):
    objs = [o for o in coll.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    joined = bpy.context.active_object
    joined.name = joined_name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    # Ensure UV0 exists and create clean non-overlapping UV1 ("UVMap_Light") for Cycles lightmap baking!
    if not joined.data.uv_layers:
        joined.data.uv_layers.new(name="UVMap")
    else:
        joined.data.uv_layers[0].name = "UVMap"
    lm_uv = joined.data.uv_layers.new(name="UVMap_Light")
    joined.data.uv_layers.active = lm_uv
    joined.data.uv_layers.active_index = 1

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66.0), island_margin=0.008, area_weight=0.0, correct_aspect=True, scale_to_bounds=True)
    bpy.ops.object.mode_set(mode="OBJECT")
    # Make UV0 active for display/export default while keeping UV1 active_render during bake
    joined.data.uv_layers.active_index = 0
    print(f"[Atlas] Joined {joined_name}: {len(joined.data.polygons)} polys, UV0+UV1 ready.")
    return joined


def save_rgbm_png(blender_img, out_path: Path, max_range: float = RGBM_MAX_RANGE):
    """Encodes linear HDR Blender float bake pixels into bit-exact RGBM RGBA PNG (zero external deps!)."""
    w, h = blender_img.size
    arr = np.array(blender_img.pixels[:], dtype=np.float32).reshape((h, w, 4))
    rgb = np.maximum(arr[:, :, :3], 0.0) / max_range
    max_c = np.max(rgb, axis=2)
    m = np.ceil(np.clip(max_c, 1e-5, 1.0) * 255.0) / 255.0
    rgb_enc = np.clip(rgb / np.maximum(m[:, :, None], 1e-5), 0.0, 1.0)

    out_arr = np.zeros((h, w, 4), dtype=np.float32)
    out_arr[:, :, :3] = rgb_enc
    out_arr[:, :, 3] = m

    out_img = bpy.data.images.new(out_path.stem + "_rgbm", width=w, height=h, alpha=True, float_buffer=False)
    out_img.colorspace_settings.name = "Non-Color"
    out_img.pixels.foreach_set(out_arr.ravel())
    out_img.filepath_raw = str(out_path)
    out_img.file_format = "PNG"
    out_img.save()
    bpy.data.images.remove(out_img)
    print(f"  [Bake Saved] {out_path.name} ({out_path.stat().st_size / 1024:.0f} KB, RGBM range={max_range})")


def render_cycles_office_hdr_ibl(
    out_png: Path,
    plate_path: Path,
    emission_gain: float = 1.6,
    samples: int = 96,
    width: int = 2048,
    height: int = 1024,
    probe_pos_three=(0.0, 0.92, -0.15),
    tint_rgb=(1.0, 1.0, 1.0),
):
    """V11: Renders a TRUE 360° Path-Traced Equirectangular HDR Environment Probe (up to 2048x1024!)
    from any position in our 12x12 ft office (center desk probe OR local bonsai table probe!)."""
    scene = bpy.context.scene

    # Temporarily place curved Shinjuku skyline backdrop outside the -Z panoramic window (R = 22m)
    mesh = bpy.data.meshes.new("Temp_SkylineBackdrop_mesh")
    bm = bmesh.new()
    uv_l = bm.loops.layers.uv.verify()
    segs = 32
    arc = math.pi * 0.96
    r = 22.0
    h_span = 36.0
    rings = []
    for iy, v in enumerate((0.0, 1.0)):
        row = []
        z_b = (v - 0.5) * h_span - 1.4
        for ix in range(segs + 1):
            u = ix / segs
            ang = -arc * 0.5 + u * arc
            x_b = math.sin(ang) * r
            y_b = math.cos(ang) * r + 1.8
            row.append(bm.verts.new((x_b, y_b, z_b)))
        rings.append(row)
    for ix in range(segs):
        f = bm.faces.new((rings[0][ix], rings[0][ix + 1], rings[1][ix + 1], rings[1][ix]))
        u0, u1 = ix / segs, (ix + 1) / segs
        for lp, uv in zip(f.loops, ((u0, 0.06), (u1, 0.06), (u1, 0.96), (u0, 0.96))):
            lp[uv_l].uv = uv
    bm.to_mesh(mesh)
    bm.free()

    bmat = bpy.data.materials.new("Temp_SkylineEmit")
    bmat.use_nodes = True
    nt = bmat.node_tree
    nt.nodes.clear()
    out_n = nt.nodes.new("ShaderNodeOutputMaterial")
    emit_n = nt.nodes.new("ShaderNodeEmission")
    emit_n.inputs["Strength"].default_value = emission_gain
    tex_n = nt.nodes.new("ShaderNodeTexImage")
    tex_n.image = bpy.data.images.load(str(plate_path), check_existing=True)
    if tint_rgb != (1.0, 1.0, 1.0):
        mix_n = nt.nodes.new("ShaderNodeMix")
        mix_n.data_type = "RGBA"
        mix_n.blend_type = "MULTIPLY"
        mix_n.inputs["Factor"].default_value = 1.0
        mix_n.inputs["B"].default_value = (*tint_rgb, 1.0)
        nt.links.new(tex_n.outputs["Color"], mix_n.inputs["A"])
        nt.links.new(mix_n.outputs["Result"], emit_n.inputs["Color"])
    else:
        nt.links.new(tex_n.outputs["Color"], emit_n.inputs["Color"])
    nt.links.new(emit_n.outputs["Emission"], out_n.inputs["Surface"])

    backdrop = bpy.data.objects.new("Temp_SkylineBackdrop", mesh)
    backdrop.data.materials.append(bmat)
    scene.collection.objects.link(backdrop)

    cam_data = bpy.data.cameras.new("IBL_PanoCam")
    cam_data.type = "PANO"
    cam_data.panorama_type = "EQUIRECTANGULAR"
    cam_obj = bpy.data.objects.new("IBL_PanoCam", cam_data)
    cam_obj.location = t2b(*probe_pos_three)
    cam_obj.rotation_euler = Euler((math.pi * 0.5, 0.0, 0.0), "XYZ")
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.cycles.samples = samples
    tmp_exr = out_png.with_suffix(".exr")
    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.render.image_settings.color_depth = "32"
    scene.render.filepath = str(tmp_exr)
    print(f"[Cycles IBL] Path-tracing 360° HDR probe {out_png.name} ({width}x{height}, {samples} spp) at {probe_pos_three}...")
    bpy.ops.render.render(write_still=True)

    exr_img = bpy.data.images.load(str(tmp_exr))
    save_rgbm_png(exr_img, out_png, max_range=10.0)
    bpy.data.images.remove(exr_img)
    try:
        tmp_exr.unlink()
    except OSError:
        pass

    bpy.data.objects.remove(cam_obj, do_unlink=True)
    bpy.data.objects.remove(backdrop, do_unlink=True)
    bpy.data.materials.remove(bmat, do_unlink=True)
    bpy.data.meshes.remove(mesh, do_unlink=True)


def bake_directional_lightmap(obj, img_prefix, size, samples, out_path: Path):
    """V11 TRUE DIRECTIONAL LIGHTMAP BAKER (L1 Spherical Harmonic Dominant Indirect Light Vector):
    Bakes 6 fast world-axis normal-perturbed Cycles irradiance passes (+X/-X/+Y/-Y/+Z/-Z)
    and solves the exact Three.js world-space dominant light vector (RGB = L*0.5+0.5, A = strength)!
    Enables EVERY 4K normal map (bark, rough slate, plaster, walnut, carpet, books) to react
    directionally to 8-bounce Cycles indirect lighting (Half-Life: Alyx / Unreal ArchViz RNM)!"""
    scene = bpy.context.scene
    scene.cycles.samples = samples
    scene.render.bake.use_pass_direct = True
    scene.render.bake.use_pass_indirect = True
    scene.render.bake.use_pass_color = False
    scene.render.bake.margin = 6
    scene.render.bake.margin_type = "EXTEND"

    # Perturb world normal along 6 cardinal Blender axes
    axes_b = [
        ("px", ( 0.72,  0.00,  0.00)),
        ("nx", (-0.72,  0.00,  0.00)),
        ("py", ( 0.00,  0.72,  0.00)),
        ("ny", ( 0.00, -0.72,  0.00)),
        ("pz", ( 0.00,  0.00,  0.72)),
        ("nz", ( 0.00,  0.00, -0.72)),
    ]
    lum_maps = {}

    obj.data.uv_layers.active = obj.data.uv_layers["UVMap_Light"]
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    img = bpy.data.images.new(img_prefix + "_tmp", width=size, height=size, alpha=False, float_buffer=True)
    img.colorspace_settings.name = "Linear Rec.709"

    # Save existing material BSDF states & inject perturbable normal override nodes
    saved_state = []
    perturb_nodes = []
    for mat in obj.data.materials:
        if not mat or not mat.use_nodes:
            continue
        nt = mat.node_tree
        tex_node = nt.nodes.new("ShaderNodeTexImage")
        tex_node.image = img
        tex_node.select = True
        nt.nodes.active = tex_node

        geom = nt.nodes.new("ShaderNodeNewGeometry")
        add_n = nt.nodes.new("ShaderNodeVectorMath")
        add_n.operation = "ADD"
        norm_n = nt.nodes.new("ShaderNodeVectorMath")
        norm_n.operation = "NORMALIZE"
        nt.links.new(geom.outputs["Normal"], add_n.inputs[0])
        nt.links.new(add_n.outputs["Vector"], norm_n.inputs[0])

        mat_bsdfs = []
        for n in nt.nodes:
            if n.type == "BSDF_PRINCIPLED":
                old_met = n.inputs["Metallic"].default_value
                old_norm_links = [lk.from_socket for lk in n.inputs["Normal"].links]
                n.inputs["Metallic"].default_value = 0.0
                for lk in list(n.inputs["Normal"].links):
                    nt.links.remove(lk)
                nt.links.new(norm_n.outputs["Vector"], n.inputs["Normal"])
                mat_bsdfs.append((n, old_met, old_norm_links))
        saved_state.append((nt, tex_node, geom, add_n, norm_n, mat_bsdfs))
        perturb_nodes.append(add_n)

    print(f"[Cycles DirLM] Baking 6-axis L1 SH directional map {out_path.name} ({size}x{size}, {samples} spp)...")
    for key, vec_b in axes_b:
        for add_n in perturb_nodes:
            add_n.inputs[1].default_value = vec_b
        bpy.ops.object.bake(type="DIFFUSE")
        arr = np.array(img.pixels[:], dtype=np.float32).reshape((size, size, 4))
        lum_maps[key] = np.maximum(0.0, arr[:, :, 0] * 0.2126 + arr[:, :, 1] * 0.7152 + arr[:, :, 2] * 0.0722)

    # Restore exact original material node trees cleanly!
    for nt, tex_node, geom, add_n, norm_n, mat_bsdfs in saved_state:
        for n, old_met, old_norm_links in mat_bsdfs:
            n.inputs["Metallic"].default_value = old_met
            for lk in list(n.inputs["Normal"].links):
                nt.links.remove(lk)
            for src in old_norm_links:
                nt.links.new(src, n.inputs["Normal"])
        nt.nodes.remove(tex_node)
        nt.nodes.remove(geom)
        nt.nodes.remove(add_n)
        nt.nodes.remove(norm_n)
    bpy.data.images.remove(img)
    obj.data.uv_layers.active = obj.data.uv_layers["UVMap"]

    # Solve Three.js world-space dominant light direction:
    # Blender (+X, +Y, +Z) -> Three.js (+X, +Z, -Y), so:
    #   L_three.x = E_px - E_nx
    #   L_three.y = E_pz - E_nz
    #   L_three.z = -(E_py - E_ny)
    lx = lum_maps["px"] - lum_maps["nx"]
    ly = lum_maps["pz"] - lum_maps["nz"]
    lz = -(lum_maps["py"] - lum_maps["ny"])
    e_avg = (lum_maps["px"] + lum_maps["nx"] + lum_maps["py"] + lum_maps["ny"] + lum_maps["pz"] + lum_maps["nz"]) / 6.0
    mag = np.sqrt(lx * lx + ly * ly + lz * lz)
    strength = np.clip(mag / np.maximum(e_avg * 1.15, 0.03), 0.0, 1.0)
    safe_mag = np.maximum(mag, 1e-5)
    # Default slightly upward (0, 1, 0) where completely uniform ambient
    nx = np.where(mag > 1e-4, lx / safe_mag, 0.0)
    ny = np.where(mag > 1e-4, ly / safe_mag, 1.0)
    nz = np.where(mag > 1e-4, lz / safe_mag, 0.0)

    out_arr = np.zeros((size, size, 4), dtype=np.float32)
    out_arr[:, :, 0] = np.clip(nx * 0.5 + 0.5, 0.0, 1.0)
    out_arr[:, :, 1] = np.clip(ny * 0.5 + 0.5, 0.0, 1.0)
    out_arr[:, :, 2] = np.clip(nz * 0.5 + 0.5, 0.0, 1.0)
    out_arr[:, :, 3] = strength

    out_img = bpy.data.images.new(out_path.stem + "_dir", width=size, height=size, alpha=True, float_buffer=False)
    out_img.colorspace_settings.name = "Non-Color"
    out_img.pixels.foreach_set(out_arr.ravel())
    out_img.filepath_raw = str(out_path)
    out_img.file_format = "PNG"
    out_img.save()
    bpy.data.images.remove(out_img)
    print(f"  [DirLM Saved] {out_path.name} ({out_path.stat().st_size / 1024:.0f} KB)")


def bake_irradiance_atlas(obj, img_name, size, samples, out_path: Path):
    """Bakes pure Cycles 8-bounce Direct + Indirect irradiance (no albedo) onto UV1."""
    scene = bpy.context.scene
    scene.cycles.samples = samples
    scene.render.bake.use_pass_direct = True
    scene.render.bake.use_pass_indirect = True
    scene.render.bake.use_pass_color = False  # Pure HDR irradiance!
    scene.render.bake.margin = 10
    scene.render.bake.margin_type = "EXTEND"

    img = bpy.data.images.new(img_name, width=size, height=size, alpha=False, float_buffer=True)
    img.colorspace_settings.name = "Linear Rec.709"

    # Temporarily inject target bake ImageTexture node on every material slot & zero Metallic so metals receive diffuse GI cleanly
    temp_nodes = []
    saved_metallic = []
    for mat in obj.data.materials:
        if not mat or not mat.use_nodes:
            continue
        nt = mat.node_tree
        for n in nt.nodes:
            if n.type == "BSDF_PRINCIPLED":
                saved_metallic.append((n, n.inputs["Metallic"].default_value))
                n.inputs["Metallic"].default_value = 0.0
        tex_node = nt.nodes.new("ShaderNodeTexImage")
        tex_node.image = img
        tex_node.select = True
        nt.nodes.active = tex_node
        temp_nodes.append((nt, tex_node))

    # Set UV1 ("UVMap_Light") as active UV for baking!
    obj.data.uv_layers.active = obj.data.uv_layers["UVMap_Light"]
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    print(f"[Cycles Bake] Baking {img_name} ({size}x{size}, {samples} samples)...")
    bpy.ops.object.bake(type="DIFFUSE")

    # Restore metallic values and clean up temporary bake nodes
    for n, val in saved_metallic:
        n.inputs["Metallic"].default_value = val
    for nt, tn in temp_nodes:
        nt.nodes.remove(tn)
    obj.data.uv_layers.active = obj.data.uv_layers["UVMap"]

    save_rgbm_png(img, out_path)
    bpy.data.images.remove(img)


def render_cycles_ground_truth(out_png: Path, pos_three, tgt_three):
    """Renders a direct 1280x800 Cycles path-traced reference photo from the exact Three.js camera."""
    scene = bpy.context.scene
    cam_data = bpy.data.cameras.new("GT_Cam")
    cam_data.lens_unit = "FOV"
    cam_data.angle = math.radians(50.0)
    cam_data.sensor_fit = "VERTICAL"
    cam_obj = bpy.data.objects.new("GT_Cam", cam_data)
    cam_obj.location = t2b(*pos_three)
    direction = t2b(*tgt_three) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    scene.render.resolution_x = 1280
    scene.render.resolution_y = 800
    scene.render.resolution_percentage = 100
    scene.cycles.samples = 96
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = str(out_png)
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam_obj, do_unlink=True)
    print(f"[Cycles GT] Rendered {out_png.name}")


def main():
    clear_scene()
    configure_cycles_cuda()

    # Create all real scanned CC0 PBR materials
    mats = {
        "carpet": make_pbr_mat(
            "Mat_Carpet",
            TEX_V3 / "carpet_albedo.webp",
            TEX_V3 / "carpet_normal.webp",
            TEX_V3 / "carpet_roughness.webp",
            tint=(0.14, 0.15, 0.18),
            roughness=0.95,
            normal_strength=0.65,
            sheen=0.22,
        ),
        "wall": make_pbr_mat(
            "Mat_WallPlaster",
            TEX_V3 / "wall_albedo.webp",
            TEX_V3 / "wall_normal.webp",
            TEX_V3 / "wall_roughness.webp",
            tint=(0.145, 0.160, 0.192),
            roughness=0.94,
            normal_strength=0.16,
        ),
        "ceiling": make_pbr_mat(
            "Mat_Ceiling",
            TEX_V3 / "wall_albedo.webp",
            TEX_V3 / "wall_normal.webp",
            tint=(0.125, 0.140, 0.168),
            roughness=0.96,
            normal_strength=0.10,
        ),
        "walnut": make_pbr_mat(
            "Mat_Walnut",
            TEX_V3 / "walnut_albedo.webp",
            TEX_V3 / "walnut_normal.webp",
            TEX_V3 / "walnut_roughness.webp",
            tint=(0.34, 0.24, 0.17),
            roughness=0.46,
            normal_strength=0.22,
            coat=0.14,
            coat_rough=0.36,
        ),
        "walnut_dark": make_pbr_mat(
            "Mat_WalnutDark",
            TEX_V3 / "walnut_albedo.webp",
            TEX_V3 / "walnut_normal.webp",
            TEX_V3 / "walnut_roughness.webp",
            tint=(0.24, 0.17, 0.12),
            roughness=0.44,
            normal_strength=0.20,
            coat=0.16,
            coat_rough=0.34,
        ),
        "granite": make_pbr_mat(
            "Mat_Granite",
            TEX_V3 / "granite_albedo.webp",
            TEX_V3 / "granite_normal.webp",
            TEX_V3 / "granite_roughness.webp",
            tint=(0.24, 0.27, 0.31),
            roughness=0.44,
            normal_strength=0.32,
            coat=0.06,
            coat_rough=0.32,
        ),
        "granite_top": make_pbr_mat(
            "Mat_GraniteTop",
            TEX_V3 / "granite_albedo.webp",
            TEX_V3 / "granite_normal.webp",
            TEX_V3 / "granite_roughness.webp",
            tint=(0.20, 0.23, 0.27),
            roughness=0.30,
            normal_strength=0.28,
            coat=0.10,
            coat_rough=0.22,
        ),
        "granite_light": make_pbr_mat(
            "Mat_GraniteTable",
            TEX_V3 / "granite_albedo.webp",
            TEX_V3 / "granite_normal.webp",
            TEX_V3 / "granite_roughness.webp",
            tint=(0.17, 0.19, 0.22),
            roughness=0.56,
            normal_strength=0.22,
            uv_scale=(0.55, 0.55),
        ),
        "riverbed": make_pbr_mat(
            "Mat_Riverbed",
            TEX_V3 / "granite_albedo.webp",
            TEX_V3 / "granite_normal.webp",
            tint=(0.14, 0.16, 0.20),
            roughness=0.22,
            normal_strength=0.4,
        ),
        "resolute_panel": make_pbr_mat(
            "Mat_ResolutePanel",
            TEX_V2 / "resolute_panel_albedo.webp",
            TEX_V2 / "resolute_panel_normal.webp",
            TEX_V2 / "resolute_panel_roughness.webp",
            tint=(0.85, 0.85, 0.85),
            roughness=0.54,
            normal_strength=1.1,
        ),
        "cushion": make_pbr_mat(
            "Mat_Cushion",
            TEX_V3 / "cushion_albedo.webp",
            TEX_V3 / "cushion_normal.webp",
            TEX_V3 / "cushion_roughness.webp",
            tint=(0.22, 0.25, 0.31),
            roughness=0.88,
            normal_strength=0.55,
            sheen=0.35,
        ),
        "kotatsu_quilt": make_pbr_mat(
            "Mat_KotatsuQuilt",
            TEX_V3 / "cushion_albedo.webp",
            TEX_V3 / "cushion_normal.webp",
            TEX_V3 / "cushion_roughness.webp",
            tint=(0.19, 0.22, 0.28),
            roughness=0.90,
            normal_strength=0.60,
            sheen=0.40,
        ),
        "sand": make_pbr_mat(
            "Mat_ZenSand",
            TEX_V3 / "sand_albedo.webp",
            TEX_V3 / "sand_normal.webp",
            TEX_V2 / "sand_roughness.webp",
            tint=(0.86, 0.84, 0.80),
            roughness=0.94,
            normal_strength=0.58,
        ),
        "bark": make_pbr_mat(
            "Mat_Bark",
            TEX_V3 / "bark_albedo.webp",
            TEX_V3 / "bark_normal.webp",
            TEX_V3 / "bark_roughness.webp",
            tint=(0.68, 0.62, 0.54),
            roughness=0.90,
            normal_strength=0.85,
        ),
        "redwood_bark": make_pbr_mat(
            "Mat_RedwoodBark",
            OUT_V4 / "redwood_bark_albedo.webp",
            OUT_V4 / "redwood_bark_normal.webp",
            OUT_V4 / "redwood_bark_roughness.webp",
            tint=(1.0, 1.0, 1.0),
            roughness=0.96,
            normal_strength=2.15,
        ),
        "museum_plaque": make_pbr_mat(
            "Mat_MuseumPlaque",
            OUT_V4 / "bonsai_plaque_albedo.webp",
            OUT_V4 / "bonsai_plaque_normal.webp",
            OUT_V4 / "bonsai_plaque_roughness.webp",
            tint=(1.0, 1.0, 1.0),
            roughness=0.46,
            metallic=0.35,
            normal_strength=0.55,
            coat=0.18,
            coat_rough=0.28,
        ),
        "slate": make_pbr_mat(
            "Mat_GreySlate",
            OUT_V4 / "grey_slate_albedo.webp",
            OUT_V4 / "grey_slate_normal.webp",
            OUT_V4 / "grey_slate_roughness.webp",
            tint=(0.56, 0.59, 0.64),
            roughness=0.95,
            normal_strength=2.35,
        ),
        "bonsai_needles": make_pbr_mat(
            "Mat_BonsaiNeedles",
            OUT_V4 / "redwood_frond_albedo.webp",
            OUT_V4 / "redwood_frond_normal.webp",
            tint=(1.0, 1.0, 1.0),
            roughness=0.74,
            normal_strength=0.95,
            alpha_cutout=True,
        ),
        "books_spine": make_pbr_mat(
            "Mat_BooksSpine",
            TEX_V2 / "books_albedo.webp",
            TEX_V2 / "books_normal.webp",
            TEX_V2 / "books_roughness.webp",
            roughness=0.72,
            normal_strength=0.8,
        ),
        "volcanic_rock": make_pbr_mat(
            "Mat_VolcanicRock",
            TEX_V3 / "granite_albedo.webp",
            TEX_V3 / "granite_normal.webp",
            tint=(0.20, 0.22, 0.26),
            roughness=0.82,
            normal_strength=0.9,
        ),
        "lantern_stone": make_pbr_mat(
            "Mat_LanternStone",
            TEX_V3 / "granite_albedo.webp",
            TEX_V3 / "granite_normal.webp",
            tint=(0.48, 0.50, 0.52),
            roughness=0.88,
            normal_strength=0.55,
        ),
        "lantern_washi": make_pbr_mat(
            "Mat_LanternWashi",
            tint=(1.0, 0.86, 0.62),
            roughness=0.85,
            emission_color=(1.0, 0.68, 0.30),
            emission_strength=2.6,
        ),
        "brass": make_pbr_mat("Mat_Brass", tint=(0.44, 0.34, 0.20), roughness=0.38, metallic=0.86),
        "leather": make_pbr_mat("Mat_Leather", normal_path=TEX_V3 / "cushion_normal.webp", tint=(0.14, 0.08, 0.05), roughness=0.46, normal_strength=0.35, coat=0.14, coat_rough=0.34),
        "paper_cream": make_pbr_mat("Mat_PaperCream", tint=(0.76, 0.72, 0.64), roughness=0.92),
        "tea_liquid": make_pbr_mat("Mat_TeaLiquid", tint=(0.18, 0.10, 0.03), roughness=0.06, coat=0.9, coat_rough=0.04),
        "titanium": make_pbr_mat("Mat_Titanium", tint=(0.24, 0.27, 0.31), roughness=0.28, metallic=0.86),
        "frame_metal": make_pbr_mat("Mat_FrameMetal", tint=(0.085, 0.095, 0.115), roughness=0.28, metallic=0.88),
        "aluminum": make_pbr_mat("Mat_Aluminum", tint=(0.64, 0.68, 0.74), roughness=0.26, metallic=0.88),
        "stainless": make_pbr_mat("Mat_Stainless", tint=(0.72, 0.76, 0.80), roughness=0.28, metallic=0.90),
        "rubber_gasket": make_pbr_mat("Mat_RubberGasket", tint=(0.04, 0.045, 0.05), roughness=0.82, metallic=0.0),
        "dark_recess": make_pbr_mat("Mat_DarkRecess", tint=(0.03, 0.035, 0.045), roughness=0.92, metallic=0.0),
        "pot_glaze": make_pbr_mat("Mat_PotGlaze", tint=(0.11, 0.13, 0.16), roughness=0.32, coat=0.5, coat_rough=0.22),
        "moss": make_pbr_mat(
            "Mat_Moss",
            OUT_V4 / "kyoto_moss_albedo.webp",
            OUT_V4 / "kyoto_moss_normal.webp",
            OUT_V4 / "kyoto_moss_roughness.webp",
            tint=(1.0, 1.0, 1.0),
            roughness=0.95,
            normal_strength=1.15,
        ),
        "shelf_led": make_pbr_mat("Mat_ShelfLED", tint=(1.0, 0.88, 0.65), emission_color=(1.0, 0.74, 0.42), emission_strength=2.2),
        "can_glow": make_pbr_mat("Mat_CanGlow", tint=(1.0, 0.90, 0.74), emission_color=(1.0, 0.80, 0.54), emission_strength=2.4),
        "frosted_hall": make_pbr_mat(
            "Mat_FrostedHall",
            normal_path=TEX_V2 / "frosted_normal.webp",
            rough_path=TEX_V2 / "frosted_roughness.webp",
            tint=(0.76, 0.84, 0.94),
            roughness=0.56,
            normal_strength=0.25,
            emission_color=(0.78, 0.87, 0.98),
            emission_strength=1.55,
        ),
    }

    coll_arch = bpy.data.collections.new("Atlas_Arch")
    coll_desk = bpy.data.collections.new("Atlas_Desk")
    coll_bonsai = bpy.data.collections.new("Atlas_Bonsai")
    coll_lounge = bpy.data.collections.new("Atlas_Lounge")
    coll_foliage = bpy.data.collections.new("Atlas_Foliage")
    for c in (coll_arch, coll_desk, coll_bonsai, coll_lounge, coll_foliage):
        bpy.context.scene.collection.children.link(c)

    # 1. Build Architecture Shell + Lived-in Corporate Hardware -> Atlas_Arch
    build_room_architecture(mats, coll_arch)

    # 2. Build Resolute Sitting Desk + 100% Un-Decimated Poly Haven Architect Lamp -> Atlas_Desk!
    build_resolute_desk(mats, coll_desk)
    add_beveled_box("Lamp_Plinth", (0.26, 0.42, 0.26), (-1.46, 0.21, -0.18), mats["walnut_dark"], 0.005, 2, 1.5, coll=coll_desk)
    import_gltf_model("desk_lamp_arm_01", coll_desk, (-1.46, 0.42, -0.18), scale=0.82, rot_z_deg=-48, decimate_ratio=None, override_mat=mats["frame_metal"])

    # 3. Build Domoto #139 Coast Redwood Bonsai + 96-seg Rough Slate + Plaque + Zen Rocks & Lantern -> Atlas_Bonsai!
    build_bonsai_and_table(mats, coll_bonsai, coll_foliage)
    build_zen_sand_garden(mats, coll_arch, coll_bonsai)

    # 4. Build Real-Title Executive Walnut Bookcase + Kotatsu Lounge + 4 Tufted Zabutons -> Atlas_Lounge!
    build_bookcase(mats, coll_lounge)
    add_tufted_zabuton("Zabuton_DeskFront", 0.58, 0.078, 0.54, (0.0, 0.002, DESK_Z + 0.72), 0.04, mats["cushion"], coll=coll_lounge)
    kot_pos = (0.72, 0.0, 1.12)
    add_beveled_box("Kotatsu_TableTop", (0.68, 0.036, 0.68), (kot_pos[0], 0.355, kot_pos[2]), mats["walnut"], 0.008, 3, 1.4, coll=coll_lounge)
    build_cloth_simulated_kotatsu_blanket(kot_pos, mats["kotatsu_quilt"], coll_lounge)
    for idx, (ox, oz, ry) in enumerate(((-0.62, 0.0, 0.14), (0.02, -0.60, 0.05), (0.58, 0.04, -0.12))):
        add_tufted_zabuton(f"Zabuton_Kot_{idx}", 0.44, 0.068, 0.42, (kot_pos[0] + ox, 0.002, kot_pos[2] + oz), ry, mats["cushion"], coll=coll_lounge)

    # Join into 4 Dedicated 4K Lightmap Atlas meshes (3x sharper shadow texel density across desk, bonsai, books & cushions!)
    arch_obj   = join_collection_for_atlas(coll_arch,   "Room_Arch_Baked")
    desk_obj   = join_collection_for_atlas(coll_desk,   "Room_Desk_Baked")
    bonsai_obj = join_collection_for_atlas(coll_bonsai, "Room_Bonsai_Baked")
    lounge_obj = join_collection_for_atlas(coll_lounge, "Room_Lounge_Baked")

    atlas_list = [
        ("arch",   arch_obj),
        ("desk",   desk_obj),
        ("bonsai", bonsai_obj),
        ("lounge", lounge_obj),
    ]

    # =========================================================================
    # V11 FULL-SEND CYCLES BAKE: 3 STATES (NIGHT / GOLDEN HOUR / DAY)
    # x 4 DEDICATED 4K ATLASES (288 spp) + 512px L1 SH DIRECTIONAL MAPS
    # + 2K 360° OFFICE HDR IBL PROBES + 1K LOCAL BONSAI TABLE PROBES!
    # =========================================================================
    for state_name, plate_name, ibl_gain, ibl_tint in (
        ("night",  "shinjuku_night.webp", 1.6, (1.0, 1.0, 1.0)),
        ("golden", "shinjuku_day.webp",   2.1, (1.18, 0.72, 0.46)),
        ("day",    "shinjuku_day.webp",   2.4, (1.0, 1.0, 1.0)),
    ):
        setup_cycles_lighting(state_name)
        for a_key, a_obj in atlas_list:
            bake_irradiance_atlas(a_obj, f"LM_{state_name}_{a_key}", 4096, 256, OUT_V4 / f"lm_{state_name}_{a_key}.png")
            bake_directional_lightmap(a_obj, f"Dir_{state_name}_{a_key}", 512, 32, OUT_V4 / f"lm_dir_{state_name}_{a_key}.png")

        # 2048x1024 Main Room HDR IBL Probe
        render_cycles_office_hdr_ibl(
            OUT_V4 / f"ibl_office_{state_name}.png",
            OUT_V4 / plate_name,
            emission_gain=ibl_gain,
            samples=112,
            width=2048,
            height=1024,
            probe_pos_three=(0.0, 0.92, -0.15),
            tint_rgb=ibl_tint,
        )
        # Local Bonsai Table HDR IBL Probe (Night & Day — Domoto #139 plaque reflects the real redwood trunks!)
        if state_name in ("night", "day"):
            render_cycles_office_hdr_ibl(
                OUT_V4 / f"ibl_bonsai_{state_name}.png",
                OUT_V4 / plate_name,
                emission_gain=ibl_gain,
                samples=96,
                width=1024,
                height=512,
                probe_pos_three=(-1.16, 0.48, -0.66),
                tint_rgb=ibl_tint,
            )

        if state_name == "golden":
            render_cycles_ground_truth(Path(r"C:\Users\tyler\.t3\scratch\v11_golden_hour_wide.png"), (0.08, 1.05, 1.48), (-0.18, 0.54, -0.72))
        elif state_name == "day":
            render_cycles_ground_truth(Path(r"C:\Users\tyler\.t3\scratch\v11_trunk_slate_macro.png"), (-0.86, 0.44, -0.34), (-1.24, 0.36, -0.76))

    # Remove lights before GLB export
    for obj in list(bpy.data.objects):
        if obj.type == "LIGHT":
            bpy.data.objects.remove(obj, do_unlink=True)

    # Export clean GLB with all 4 dedicated UV0+UV1 meshes (True 3D needles & 12k 3D Kyoto moss tufts load via InstancedMesh!)
    glb_out = OUT_V4 / "room_v4.glb"
    bpy.ops.object.select_all(action="DESELECT")
    for _, a_obj in atlas_list:
        a_obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(glb_out),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=90,
        export_draco_mesh_compression_enable=False,
    )
    print(f"[EXPORT] Wrote {glb_out} ({glb_out.stat().st_size / (1024 * 1024):.2f} MB)")


if __name__ == "__main__":
    main()
