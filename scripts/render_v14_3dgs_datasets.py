"""
V14 Ultra-HD Blender Cycles Multi-View Renderer for 3D Gaussian Splatting (Night + Day).

Reuses our exact V11 12x12 ft Executive Sanctuary scene (`scripts/build_v4_cycles_room.py`) with:
  - Calibrated satin-matte honed basalt Resolute desktop (Roughness 0.56, Coat 0.0) & satin oil walnut
  - All 68,458 true-3D solid Coast Redwood needles + 3,200 true-3D velvet Kyoto moss tufts + Exhibit #139 plaque
  - Transparent panoramic window (`film_transparent = True`, RGBA PNGs) so Brush 3DGS trains ZERO splats
    in the window opening and our live animated Tokyo skyline + weather shine straight through!
  - Standard sRGB linear-compatible exposure so SparkJS `encodeLinear` + cameraPost AgX match live 3D meshes 1:1
  - 80 strategically distributed multi-view cameras (desk, bonsai macro, bookcase, frosted hallway, door,
    kotatsu, zen sand garden, carpet & ceiling) + exact 120,000-point ground-truth `points3d.ply` initialization!

Usage:
  "C:\\Users\\tyler\\.t3\\tools\\blender-4.2.9-windows-x64\\blender.exe" -b -P scripts/render_v14_3dgs_datasets.py
"""

import json
import math
import os
import random
import struct
import sys
import time
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "scripts"))

import build_v4_cycles_room as v4

OUT_ROOT = Path(r"C:\Users\tyler\.t3\scratch\v14_3dgs")
RES = 896
SAMPLES = 76
FOV_DEG = 64.0

# Exact 4x4 rotation mapping Blender (X-right, Y-forward, Z-up) -> Three.js (X-right, Y-up, Z-toward-viewer)
# Three.js (x, y, z) = (x_b, z_b, -y_b)
M_B2T = Matrix((
    (1.0,  0.0,  0.0, 0.0),
    (0.0,  0.0,  1.0, 0.0),
    (0.0, -1.0,  0.0, 0.0),
    (0.0,  0.0,  0.0, 1.0),
))


def create_v14_materials():
    """Exact V11 Cycles PBR materials with V14 calibrated satin-matte honed basalt desk & oil walnut."""
    TEX_V2 = v4.TEX_V2
    TEX_V3 = v4.TEX_V3
    OUT_V4 = v4.OUT_V4
    m = v4.make_pbr_mat
    return {
        "carpet": m("Mat_Carpet", TEX_V3 / "carpet_albedo.webp", TEX_V3 / "carpet_normal.webp", TEX_V3 / "carpet_roughness.webp", tint=(0.14, 0.15, 0.18), roughness=0.95, normal_strength=0.65, sheen=0.22),
        "wall": m("Mat_WallPlaster", TEX_V3 / "wall_albedo.webp", TEX_V3 / "wall_normal.webp", TEX_V3 / "wall_roughness.webp", tint=(0.145, 0.160, 0.192), roughness=0.94, normal_strength=0.16),
        "ceiling": m("Mat_Ceiling", TEX_V3 / "wall_albedo.webp", TEX_V3 / "wall_normal.webp", tint=(0.125, 0.140, 0.168), roughness=0.96, normal_strength=0.10),
        "walnut": m("Mat_Walnut", TEX_V3 / "walnut_albedo.webp", TEX_V3 / "walnut_normal.webp", TEX_V3 / "walnut_roughness.webp", tint=(0.34, 0.24, 0.17), roughness=0.58, normal_strength=0.26, coat=0.05, coat_rough=0.46),
        "walnut_dark": m("Mat_WalnutDark", TEX_V3 / "walnut_albedo.webp", TEX_V3 / "walnut_normal.webp", TEX_V3 / "walnut_roughness.webp", tint=(0.24, 0.17, 0.12), roughness=0.56, normal_strength=0.24, coat=0.05, coat_rough=0.46),
        "granite": m("Mat_Granite", TEX_V3 / "granite_albedo.webp", TEX_V3 / "granite_normal.webp", TEX_V3 / "granite_roughness.webp", tint=(0.24, 0.27, 0.31), roughness=0.62, normal_strength=0.38, coat=0.0, coat_rough=0.45),
        "granite_top": m("Mat_GraniteTop", TEX_V3 / "granite_albedo.webp", TEX_V3 / "granite_normal.webp", TEX_V3 / "granite_roughness.webp", tint=(0.20, 0.23, 0.27), roughness=0.56, normal_strength=0.38, coat=0.0, coat_rough=0.45),
        "granite_light": m("Mat_GraniteTable", TEX_V3 / "granite_albedo.webp", TEX_V3 / "granite_normal.webp", TEX_V3 / "granite_roughness.webp", tint=(0.17, 0.19, 0.22), roughness=0.58, normal_strength=0.24, uv_scale=(0.55, 0.55)),
        "riverbed": m("Mat_Riverbed", TEX_V3 / "granite_albedo.webp", TEX_V3 / "granite_normal.webp", tint=(0.28, 0.31, 0.35), roughness=0.42, normal_strength=0.45),
        "resolute_panel": m("Mat_ResolutePanel", TEX_V2 / "resolute_panel_albedo.webp", TEX_V2 / "resolute_panel_normal.webp", TEX_V2 / "resolute_panel_roughness.webp", tint=(0.85, 0.85, 0.85), roughness=0.58, normal_strength=1.1),
        "cushion": m("Mat_Cushion", TEX_V3 / "cushion_albedo.webp", TEX_V3 / "cushion_normal.webp", TEX_V3 / "cushion_roughness.webp", tint=(0.22, 0.25, 0.31), roughness=0.88, normal_strength=0.55, sheen=0.35),
        "kotatsu_quilt": m("Mat_KotatsuQuilt", TEX_V3 / "cushion_albedo.webp", TEX_V3 / "cushion_normal.webp", TEX_V3 / "cushion_roughness.webp", tint=(0.19, 0.22, 0.28), roughness=0.90, normal_strength=0.60, sheen=0.40),
        "sand": m("Mat_ZenSand", TEX_V3 / "sand_albedo.webp", TEX_V3 / "sand_normal.webp", TEX_V2 / "sand_roughness.webp", tint=(0.86, 0.84, 0.80), roughness=0.94, normal_strength=0.58),
        "bark": m("Mat_Bark", TEX_V3 / "bark_albedo.webp", TEX_V3 / "bark_normal.webp", TEX_V3 / "bark_roughness.webp", tint=(0.68, 0.62, 0.54), roughness=0.90, normal_strength=0.85),
        "redwood_bark": m("Mat_RedwoodBark", OUT_V4 / "redwood_bark_albedo.webp", OUT_V4 / "redwood_bark_normal.webp", OUT_V4 / "redwood_bark_roughness.webp", tint=(1.0, 1.0, 1.0), roughness=0.96, normal_strength=2.15),
        "museum_plaque": m("Mat_MuseumPlaque", OUT_V4 / "bonsai_plaque_albedo.webp", OUT_V4 / "bonsai_plaque_normal.webp", OUT_V4 / "bonsai_plaque_roughness.webp", tint=(1.0, 1.0, 1.0), roughness=0.46, metallic=0.35, normal_strength=0.55, coat=0.18, coat_rough=0.28),
        "slate": m("Mat_GreySlate", OUT_V4 / "grey_slate_albedo.webp", OUT_V4 / "grey_slate_normal.webp", OUT_V4 / "grey_slate_roughness.webp", tint=(0.56, 0.59, 0.64), roughness=0.95, normal_strength=2.35),
        "bonsai_needles": m("Mat_BonsaiNeedles", OUT_V4 / "redwood_frond_albedo.webp", OUT_V4 / "redwood_frond_normal.webp", tint=(1.0, 1.0, 1.0), roughness=0.74, normal_strength=0.95, alpha_cutout=True),
        "books_spine": m("Mat_BooksSpine", TEX_V2 / "books_albedo.webp", TEX_V2 / "books_normal.webp", TEX_V2 / "books_roughness.webp", roughness=0.78, normal_strength=0.8),
        "volcanic_rock": m("Mat_VolcanicRock", TEX_V3 / "granite_albedo.webp", TEX_V3 / "granite_normal.webp", tint=(0.20, 0.22, 0.26), roughness=0.82, normal_strength=0.9),
        "lantern_stone": m("Mat_LanternStone", TEX_V3 / "granite_albedo.webp", TEX_V3 / "granite_normal.webp", tint=(0.48, 0.50, 0.52), roughness=0.88, normal_strength=0.55),
        "lantern_washi": m("Mat_LanternWashi", tint=(1.0, 0.86, 0.62), roughness=0.85, emission_color=(1.0, 0.68, 0.30), emission_strength=2.6),
        "brass": m("Mat_Brass", tint=(0.44, 0.34, 0.20), roughness=0.38, metallic=0.86),
        "leather": m("Mat_Leather", normal_path=TEX_V3 / "cushion_normal.webp", tint=(0.14, 0.08, 0.05), roughness=0.48, normal_strength=0.35, coat=0.10, coat_rough=0.38),
        "paper_cream": m("Mat_PaperCream", tint=(0.76, 0.72, 0.64), roughness=0.92),
        "tea_liquid": m("Mat_TeaLiquid", tint=(0.18, 0.10, 0.03), roughness=0.06, coat=0.9, coat_rough=0.04),
        "titanium": m("Mat_Titanium", tint=(0.24, 0.27, 0.31), roughness=0.28, metallic=0.86),
        "frame_metal": m("Mat_FrameMetal", tint=(0.085, 0.095, 0.115), roughness=0.28, metallic=0.88),
        "aluminum": m("Mat_Aluminum", tint=(0.64, 0.68, 0.74), roughness=0.26, metallic=0.88),
        "stainless": m("Mat_Stainless", tint=(0.72, 0.76, 0.80), roughness=0.28, metallic=0.90),
        "rubber_gasket": m("Mat_RubberGasket", tint=(0.04, 0.045, 0.05), roughness=0.82, metallic=0.0),
        "dark_recess": m("Mat_DarkRecess", tint=(0.03, 0.035, 0.045), roughness=0.92, metallic=0.0),
        "pot_glaze": m("Mat_PotGlaze", tint=(0.11, 0.13, 0.16), roughness=0.32, coat=0.5, coat_rough=0.22),
        "moss": m("Mat_Moss", OUT_V4 / "kyoto_moss_albedo.webp", OUT_V4 / "kyoto_moss_normal.webp", OUT_V4 / "kyoto_moss_roughness.webp", tint=(1.0, 1.0, 1.0), roughness=0.95, normal_strength=1.15),
        "shelf_led": m("Mat_ShelfLED", tint=(1.0, 0.88, 0.65), emission_color=(1.0, 0.74, 0.42), emission_strength=2.2),
        "can_glow": m("Mat_CanGlow", tint=(1.0, 0.90, 0.74), emission_color=(1.0, 0.80, 0.54), emission_strength=2.4),
        "frosted_hall": m("Mat_FrostedHall", normal_path=TEX_V2 / "frosted_normal.webp", rough_path=TEX_V2 / "frosted_roughness.webp", tint=(0.76, 0.84, 0.94), roughness=0.56, normal_strength=0.25, emission_color=(0.78, 0.87, 0.98), emission_strength=1.55),
    }


def build_complete_sanctuary():
    v4.clear_scene()
    v4.configure_cycles_cuda()

    mats = create_v14_materials()

    coll_arch = bpy.data.collections.new("Atlas_Arch")
    coll_desk = bpy.data.collections.new("Atlas_Desk")
    coll_bonsai = bpy.data.collections.new("Atlas_Bonsai")
    coll_lounge = bpy.data.collections.new("Atlas_Lounge")
    coll_foliage = bpy.data.collections.new("Atlas_Foliage")
    for c in (coll_arch, coll_desk, coll_bonsai, coll_lounge, coll_foliage):
        bpy.context.scene.collection.children.link(c)

    v4.build_room_architecture(mats, coll_arch)
    v4.build_resolute_desk(mats, coll_desk)
    v4.add_beveled_box("Lamp_Plinth", (0.26, 0.42, 0.26), (-1.46, 0.21, -0.18), mats["walnut_dark"], 0.005, 2, 1.5, coll=coll_desk)
    v4.import_gltf_model("desk_lamp_arm_01", coll_desk, (-1.46, 0.42, -0.18), scale=0.82, rot_z_deg=-48, decimate_ratio=None, override_mat=mats["frame_metal"])

    v4.build_bonsai_and_table(mats, coll_bonsai, coll_foliage)
    v4.build_zen_sand_garden(mats, coll_arch, coll_bonsai)

    v4.build_bookcase(mats, coll_lounge)
    v4.add_tufted_zabuton("Zabuton_DeskFront", 0.58, 0.078, 0.54, (0.0, 0.002, v4.DESK_Z + 0.72), 0.04, mats["cushion"], coll=coll_lounge)
    kot_pos = (0.72, 0.0, 1.12)
    v4.add_beveled_box("Kotatsu_TableTop", (0.68, 0.036, 0.68), (kot_pos[0], 0.355, kot_pos[2]), mats["walnut"], 0.008, 3, 1.4, coll=coll_lounge)
    v4.build_cloth_simulated_kotatsu_blanket(kot_pos, mats["kotatsu_quilt"], coll_lounge)
    for idx, (ox, oz, ry) in enumerate(((-0.62, 0.0, 0.14), (0.02, -0.60, 0.05), (0.58, 0.04, -0.12))):
        v4.add_tufted_zabuton(f"Zabuton_Kot_{idx}", 0.44, 0.068, 0.42, (kot_pos[0] + ox, 0.002, kot_pos[2] + oz), ry, mats["cushion"], coll=coll_lounge)

    print("[V14 3DGS] Complete 12x12 ft sanctuary built cleanly in Blender Cycles.")


def export_ground_truth_points_ply(out_ply: Path, target_count: int = 120000):
    """Samples exact 3D surface vertices in Three.js world coordinates from every visible mesh for zero-floater 3DGS init."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    pts = []
    rng = random.Random(1391960)

    for obj in bpy.data.objects:
        if obj.type != "MESH" or obj.hide_render:
            continue
        eval_obj = obj.evaluated_get(depsgraph)
        mesh = eval_obj.to_mesh()
        if not mesh or len(mesh.vertices) == 0:
            eval_obj.to_mesh_clear()
            continue

        # Approximate base RGB from first material for clean initial SH DC colors
        rgb = (128, 128, 128)
        if obj.data.materials and obj.data.materials[0]:
            mat = obj.data.materials[0]
            if mat.use_nodes:
                for n in mat.node_tree.nodes:
                    if n.type == "BSDF_PRINCIPLED" and "Base Color" in n.inputs:
                        c = n.inputs["Base Color"].default_value
                        rgb = (
                            int(max(12, min(245, (c[0] ** (1.0 / 2.2)) * 255))),
                            int(max(12, min(245, (c[1] ** (1.0 / 2.2)) * 255))),
                            int(max(12, min(245, (c[2] ** (1.0 / 2.2)) * 255))),
                        )
                        break

        mw = eval_obj.matrix_world
        n_verts = len(mesh.vertices)
        # Keep denser coverage on hero objects (bonsai, needles, desk, plaque, books)
        step = max(1, n_verts // 4000) if n_verts > 4000 else 1
        for i in range(0, n_verts, step):
            wb = mw @ mesh.vertices[i].co
            wt = v4.b2t(wb)
            # Keep strictly inside the 12x12 ft sanctuary bounds
            if -1.95 <= wt.x <= 2.35 and -0.05 <= wt.y <= 3.05 and -1.95 <= wt.z <= 1.95:
                pts.append((wt.x, wt.y, wt.z, rgb[0], rgb[1], rgb[2]))
        eval_obj.to_mesh_clear()

    if len(pts) > target_count:
        rng.shuffle(pts)
        pts = pts[:target_count]

    header = (
        "ply\n"
        "format binary_little_endian 1.0\n"
        f"element vertex {len(pts)}\n"
        "property float x\n"
        "property float y\n"
        "property float z\n"
        "property uchar red\n"
        "property uchar green\n"
        "property uchar blue\n"
        "end_header\n"
    ).encode("ascii")

    out_ply.parent.mkdir(parents=True, exist_ok=True)
    with open(out_ply, "wb") as f:
        f.write(header)
        buf = bytearray()
        for x, y, z, r, g, b in pts:
            buf.extend(struct.pack("<fffBBB", x, y, z, r, g, b))
        f.write(buf)
    print(f"[V14 3DGS] Exported {len(pts):,} exact Three.js-space seed points -> {out_ply}")


def generate_camera_rig():
    """Returns 80 carefully placed (eye_three, target_three) viewpoints covering 100% of the 12x12 ft room."""
    views = []

    def clamp_eye(x, y, z):
        return (
            max(-1.66, min(1.66, x)),
            max(0.26, min(2.74, y)),
            max(-1.62, min(1.66, z)),
        )

    # 1. 26 Desk & Front-Room Hero Views (full arc around Resolute desk, front shield, zabuton & window mullions)
    desk_tgt = (0.0, 0.46, v4.DESK_Z)
    for i in range(14):
        ang = -1.25 + (2.50 * i / 13.0)
        r = 1.68 if i % 2 == 0 else 1.24
        y = 0.94 if i % 3 == 0 else (1.38 if i % 3 == 1 else 0.62)
        ex = desk_tgt[0] + math.sin(ang) * r
        ez = desk_tgt[2] + math.cos(ang) * r
        views.append((clamp_eye(ex, y, ez), desk_tgt))

    for i in range(12):
        ang = -0.95 + (1.90 * i / 11.0)
        r = 0.88 if i % 2 == 0 else 1.48
        y = 0.56 + (i % 4) * 0.28
        ex = math.sin(ang) * r
        ez = v4.DESK_Z + math.cos(ang) * r
        views.append((clamp_eye(ex, y, ez), (0.0, 0.40, v4.DESK_Z - 0.05)))

    # 2. 22 Coast Redwood Bonsai + Exhibit #139 Plaque + Fractured Grey Slate Macro Ring!
    bonsai_tgt = (-1.24, 0.48, -0.78)
    for i in range(14):
        ang = -0.4 + (math.pi * 1.45 * i / 13.0)
        r = 0.58 if i % 2 == 0 else 0.86
        y = 0.46 + (i % 3) * 0.24
        ex = bonsai_tgt[0] + math.sin(ang) * r
        ez = bonsai_tgt[2] + math.cos(ang) * r
        views.append((clamp_eye(ex, y, ez), bonsai_tgt))

    # Dedicated close-up views of Exhibit #139 bronze plaque, root flare, moss tufts & slate texture
    plaque_tgt = (-1.14, 0.34, -0.60)
    for ex, ey, ez in (
        (-0.84, 0.50, -0.24),
        (-0.92, 0.68, -0.18),
        (-0.68, 0.44, -0.52),
        (-0.76, 0.88, -0.32),
        (-1.42, 0.72, -0.16),
        (-1.02, 0.42, -0.22),
        (-0.62, 0.62, -0.82),
        (-0.96, 1.05, -0.45),
    ):
        views.append((clamp_eye(ex, ey, ez), plaque_tgt if ey < 0.6 else bonsai_tgt))

    # 3. 20 Full-Room 360° Interior Panorama Views (Bookcase, Frosted Hallway, Solid Door, Kotatsu, Zen Garden!)
    centers = [
        (0.08, 1.02, 0.65),
        (-0.45, 1.15, 0.35),
        (0.45, 1.12, 0.25),
        (0.0, 1.32, -0.10),
    ]
    targets_360 = [
        (1.65, 1.15, -1.05),   # Bookcase upper
        (1.65, 0.55, -1.05),   # Bookcase lower
        (1.75, 1.35, 0.19),    # Frosted hallway glass center
        (1.75, 1.15, 1.32),    # Solid walnut door + stainless lever
        (0.72, 0.34, 1.12),    # Kotatsu lounge + quilted blanket
        (0.25, 0.25, 1.48),    # Rear wall & zabuton cushions
        (-1.18, 0.32, 1.12),   # Zen sand garden + stone lantern
        (-1.55, 0.95, 0.65),   # Left acoustic wall + rear corner
        (-1.38, 0.88, -0.25),  # Architect lamp & plinth
        (0.0, 0.85, -1.78),    # Panoramic window mullions & sill
    ]
    for idx, tgt in enumerate(targets_360):
        c1 = centers[idx % len(centers)]
        c2 = centers[(idx + 2) % len(centers)]
        views.append((clamp_eye(*c1), tgt))
        views.append((clamp_eye(c2[0] * 0.8, c2[1] - 0.18, c2[2] + 0.15), tgt))

    # 4. 12 High/Low Framing Views (Ceiling coves, floor carpet, behind-desk angle looking back into room)
    extra = [
        ((0.0, 1.05, -1.35), (0.0, 0.85, 1.45)),    # From window looking back across desk & lounge!
        ((-0.85, 1.12, -1.25), (0.95, 0.95, 0.95)), # Window-left looking across desk to door/kotatsu!
        ((0.92, 1.12, -1.25), (-0.95, 0.65, 0.85)), # Window-right looking across desk to zen garden!
        ((0.10, 0.55, 1.35), (0.0, 2.55, -0.20)),   # Low looking up at ceiling coves & lamp
        ((-0.65, 0.65, 0.85), (0.65, 2.45, -0.35)), # Looking up toward ceiling & hallway transom
        ((0.85, 1.55, 0.85), (-0.95, 0.22, 0.85)),  # High looking down at zen sand garden & grate
        ((-0.55, 1.58, 0.95), (0.72, 0.28, 1.05)),  # High looking down at kotatsu & zabutons
        ((0.95, 1.45, -0.15), (1.72, 1.10, -1.08)), # Close-up on real-title books on bookcase!
        ((0.88, 0.82, 0.15), (1.72, 0.72, -0.95)),  # Mid bookcase close-up!
        ((0.72, 1.18, 0.62), (1.75, 1.12, 1.25)),   # Close-up on walnut door & Lutron dimmer/outlet
        ((-0.35, 1.42, 0.45), (0.0, 0.35, -0.52)),  # Top-down honed basalt desk & weir trough
        ((0.45, 1.48, 0.35), (-0.25, 0.42, -0.62)), # Top-down desk + bonsai corner
    ]
    for e, t in extra:
        views.append((clamp_eye(*e), t))

    return views


def render_state_dataset(state_name: str, views: list):
    out_dir = OUT_ROOT / state_name
    img_dir = out_dir / "images"
    img_dir.mkdir(parents=True, exist_ok=True)

    v4.setup_cycles_lighting(state_name)
    scene = bpy.context.scene

    # Render Standard sRGB (clean linear-convertible for SparkJS `encodeLinear` -> cameraPost AgX!)
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    # Calibrate exposure so Night & Day match our Three.js linear dynamic range cleanly before AgX
    scene.view_settings.exposure = -0.35 if state_name == "night" else -1.15
    scene.view_settings.gamma = 1.0

    scene.render.engine = "CYCLES"
    scene.cycles.samples = SAMPLES
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.025
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    scene.render.resolution_x = RES
    scene.render.resolution_y = RES
    scene.render.resolution_percentage = 100

    # Export ground-truth initial point cloud directly in Three.js world coordinates
    ply_path = out_dir / "points3d.ply"
    if not ply_path.exists():
        export_ground_truth_points_ply(ply_path, target_count=120000)

    cam_data = bpy.data.cameras.new(f"Cam_{state_name}")
    cam_data.lens_unit = "FOV"
    cam_data.angle = math.radians(FOV_DEG)
    cam_data.clip_start = 0.04
    cam_data.clip_end = 100.0
    cam_obj = bpy.data.objects.new(f"Cam_{state_name}", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    fl = 0.5 * RES / math.tan(0.5 * math.radians(FOV_DEG))
    frames = []
    t0 = time.time()

    for idx, (eye_t, tgt_t) in enumerate(views):
        eye_b = v4.t2b(*eye_t)
        tgt_b = v4.t2b(*tgt_t)
        cam_obj.location = eye_b
        direction = tgt_b - eye_b
        cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        bpy.context.view_layer.update()

        fname = f"frame_{idx:04d}.png"
        fpath = img_dir / fname
        if not fpath.exists():
            scene.render.filepath = str(fpath)
            bpy.ops.render.render(write_still=True)

        # Convert camera-to-world cleanly into Three.js world space (X-right, Y-up, Z-toward-viewer)!
        c2w_three = M_B2T @ cam_obj.matrix_world
        mat_list = [[round(float(c2w_three[r][c]), 6) for c in range(4)] for r in range(4)]
        frames.append({
            "file_path": f"images/{fname}",
            "transform_matrix": mat_list,
        })

        if (idx + 1) % 10 == 0 or idx == len(views) - 1:
            elapsed = time.time() - t0
            rate = elapsed / (idx + 1)
            rem = rate * (len(views) - (idx + 1))
            print(f"[{state_name}] Rendered {idx + 1}/{len(views)} ({elapsed:.1f}s elapsed, ~{rem:.0f}s left)", flush=True)

    transforms = {
        "camera_angle_x": math.radians(FOV_DEG),
        "fl_x": fl,
        "fl_y": fl,
        "cx": RES * 0.5,
        "cy": RES * 0.5,
        "w": RES,
        "h": RES,
        "ply_file_path": "points3d.ply",
        "frames": frames,
    }
    (out_dir / "transforms.json").write_text(json.dumps(transforms, indent=2), encoding="utf-8")
    bpy.data.objects.remove(cam_obj, do_unlink=True)
    bpy.data.cameras.remove(cam_data, do_unlink=True)
    print(f"[V14 3DGS] Saved {state_name} dataset ({len(frames)} views) -> {out_dir}", flush=True)


def main():
    states = os.environ.get("V14_STATES", "night,day").split(",")
    build_complete_sanctuary()
    views = generate_camera_rig()
    print(f"[V14 3DGS] Camera rig ready: {len(views)} viewpoints @ {RES}x{RES} ({SAMPLES} spp CUDA OIDN).", flush=True)
    for st in states:
        st = st.strip()
        if st:
            render_state_dataset(st, views)


if __name__ == "__main__":
    main()
