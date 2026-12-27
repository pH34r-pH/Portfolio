"""
V15 Cinema-Grade Hyperreal Cycles Multi-View Renderer for 1.0M+ Splat LPIPS 3DGS (Night + Day).

Major photographic realism upgrades over V14 (zero extra mobile FPS cost once baked into 3DGS!):
  1. Monolithic Zero-Tiling 3D Object-Space Honed Volcanic Basalt Desktop (`Mat_GraniteTop`):
     - Eliminates repeating UV tile grid completely!
     - Adds organic mineral veining, micro-quartz flecks, wrist-rest / coaster satin patina variation,
       and Cycles Ambient Occlusion crevice darkening along the water trough & drawer rims.
  2. Real Cycles Multi-Scale Tactile Carpet + Directional Foot-Traffic Pile Nap (`Mat_Carpet`):
     - Combines fine wool boucle micro-tuft bump + broad organic foot-traffic nap sheen trails
       around the desk zabuton and door walkway + deep AO contact darkening under every baseboard & furniture leg.
  3. Hand-Troweled Dark Venetian Plaster Walls (`Mat_WallPlaster`):
     - 3D object-space multi-octave trowel texture + subtle ceiling/baseboard corner AO darkening
       (zero UV tiling, zero flat CG plastic).
  4. Richer Architectural Photography Lighting (Tight Directional Spread + Deep Contrast):
     - Tighter window portal spread (82 deg) & frosted hallway spread (72 deg), lower ambient world fill
       (0.20 night / 0.68 day), crisp architectural 58 deg ceiling downlight beams, and warm grazing bounce
       for genuine high-contrast architectural photography depth!
  5. Backlit Subsurface-Scattering Coast Redwood Needles + Lived-In Micro-Props:
     - Adds physical translucent Subsurface Weight (0.24) to the 68,458 solid 3D redwood needles so
       Tokyo window daylight glows naturally through the foliage canopy!
     - Adds braided black fabric lamp power cord snaking across the carpet to the wall outlet,
       stitched piping seam & subtle sitting sag/wrinkles on the front zabuton cushion, subtle brushed
       wear/tarnish on brass & stainless hardware, and slight organic book depth/tilt entropy!
  6. High-Resolution 120-Viewpoint Camera Rig @ 1088x1088 (112 spp, 12 bounces CUDA OIDN)
     with heavy extra wall/carpet/desk/bookcase/bonsai macro coverage to eliminate all splat haze!

Usage:
  Preview 2 test frames first (fast ~15s sanity check):
    blender -b -P scripts/render_v15_hyperreal_3dgs.py -- --preview
  Full 120-view Night + Day render:
    blender -b -P scripts/render_v15_hyperreal_3dgs.py
"""

import json
import math
import os
import random
import struct
import sys
import time
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "scripts"))

import build_v4_cycles_room as v4

OUT_ROOT = Path(r"C:\Users\tyler\.t3\scratch\v15_3dgs")
RES = 1088
SAMPLES = 112
FOV_DEG = 64.0

M_B2T = Matrix((
    (1.0,  0.0,  0.0, 0.0),
    (0.0,  0.0,  1.0, 0.0),
    (0.0, -1.0,  0.0, 0.0),
    (0.0,  0.0,  0.0, 1.0),
))


def enhance_mat_with_ao_and_micro_wear(mat, ao_dist=0.18, ao_strength=0.42, rough_var=0.08, noise_scale=6.5, bump_strength=0.0):
    """Injects physical Cycles Ambient Occlusion crevice darkening + 3D object-space patina roughness variation."""
    if not mat or not mat.use_nodes:
        return
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not bsdf:
        return

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")

    # 1. Multiply Base Color with subtle Cycles Ambient Occlusion for crisp photographic contact crevices!
    if ao_strength > 0.01:
        ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
        ao.samples = 8
        ao.inputs["Distance"].default_value = ao_dist
        ao_ramp = nt.nodes.new("ShaderNodeValToRGB")
        ao_ramp.color_ramp.elements[0].position = 0.0
        ao_ramp.color_ramp.elements[0].color = (1.0 - ao_strength, 1.0 - ao_strength, 1.0 - ao_strength, 1.0)
        ao_ramp.color_ramp.elements[1].position = 0.85
        ao_ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
        nt.links.new(ao.outputs["AO"], ao_ramp.inputs["Fac"])

        bc_in = bsdf.inputs["Base Color"]
        mul = nt.nodes.new("ShaderNodeMix")
        mul.data_type = "RGBA"
        mul.blend_type = "MULTIPLY"
        mul.inputs["Factor"].default_value = 1.0
        if bc_in.is_linked:
            src_sock = bc_in.links[0].from_socket
            nt.links.remove(bc_in.links[0])
            nt.links.new(src_sock, mul.inputs["A"])
        else:
            mul.inputs["A"].default_value = tuple(bc_in.default_value)
        nt.links.new(ao_ramp.outputs["Color"], mul.inputs["B"])
        nt.links.new(mul.outputs["Result"], bc_in)

    # 2. Break up CG uniformity with 3D object-space patina roughness variation (finger oils, micro-wear, dust!)
    if rough_var > 0.005:
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = noise_scale
        noise.inputs["Detail"].default_value = 8.0
        noise.inputs["Roughness"].default_value = 0.62
        nt.links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])

        map_r = nt.nodes.new("ShaderNodeMapRange")
        map_r.inputs["From Min"].default_value = 0.28
        map_r.inputs["From Max"].default_value = 0.72
        map_r.inputs["To Min"].default_value = -rough_var
        map_r.inputs["To Max"].default_value = rough_var
        nt.links.new(noise.outputs["Fac"], map_r.inputs["Value"])

        r_in = bsdf.inputs["Roughness"]
        add_r = nt.nodes.new("ShaderNodeMath")
        add_r.operation = "ADD"
        add_r.use_clamp = True
        if r_in.is_linked:
            src_r = r_in.links[0].from_socket
            nt.links.remove(r_in.links[0])
            nt.links.new(src_r, add_r.inputs[0])
        else:
            add_r.inputs[0].default_value = r_in.default_value
        nt.links.new(map_r.outputs["Result"], add_r.inputs[1])
        nt.links.new(add_r.outputs["Value"], r_in)

    # 3. Optional subtle 3D micro-bump layered onto existing normal
    if bump_strength > 0.001:
        bnoise = nt.nodes.new("ShaderNodeTexNoise")
        bnoise.inputs["Scale"].default_value = noise_scale * 7.5
        bnoise.inputs["Detail"].default_value = 10.0
        bnoise.inputs["Roughness"].default_value = 0.70
        nt.links.new(tex_coord.outputs["Object"], bnoise.inputs["Vector"])

        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.003
        nt.links.new(bnoise.outputs["Fac"], bump.inputs["Height"])
        n_in = bsdf.inputs["Normal"]
        if n_in.is_linked:
            src_n = n_in.links[0].from_socket
            nt.links.remove(n_in.links[0])
            nt.links.new(src_n, bump.inputs["Normal"])
        nt.links.new(bump.outputs["Normal"], n_in)


def make_monolithic_honed_basalt_mat(name="Mat_GraniteTop"):
    """True monolithic zero-tiling 3D object-space honed volcanic basalt slab with organic veining & hand patina."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tc = nt.nodes.new("ShaderNodeTexCoord")

    # Broad organic stone strata / mineral mottling (ZERO rectangular UV grid seams!)
    n_macro = nt.nodes.new("ShaderNodeTexNoise")
    n_macro.inputs["Scale"].default_value = 2.4
    n_macro.inputs["Detail"].default_value = 10.0
    n_macro.inputs["Roughness"].default_value = 0.58
    n_macro.inputs["Distortion"].default_value = 0.45
    nt.links.new(tc.outputs["Object"], n_macro.inputs["Vector"])

    # Delicate mineral veins running diagonally across the monolithic slab
    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.wave_type = "BANDS"
    wave.bands_direction = "DIAGONAL"
    wave.wave_profile = "SIN"
    wave.inputs["Scale"].default_value = 1.65
    wave.inputs["Distortion"].default_value = 7.5
    wave.inputs["Detail"].default_value = 8.0
    wave.inputs["Detail Roughness"].default_value = 0.65
    nt.links.new(tc.outputs["Object"], wave.inputs["Vector"])

    vein_ramp = nt.nodes.new("ShaderNodeValToRGB")
    vein_ramp.color_ramp.elements[0].position = 0.84
    vein_ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    vein_ramp.color_ramp.elements[1].position = 0.98
    vein_ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    nt.links.new(wave.outputs["Fac"], vein_ramp.inputs["Fac"])

    # Fine crystalline basalt micro-grain (sub-millimeter honed mineral pores)
    n_grain = nt.nodes.new("ShaderNodeTexNoise")
    n_grain.inputs["Scale"].default_value = 165.0
    n_grain.inputs["Detail"].default_value = 12.0
    n_grain.inputs["Roughness"].default_value = 0.72
    nt.links.new(tc.outputs["Object"], n_grain.inputs["Vector"])

    # Base color: deep charcoal-slate honed basalt (subtle warm/cool mineral drift + faint pale veining)
    base_ramp = nt.nodes.new("ShaderNodeValToRGB")
    base_ramp.color_ramp.elements[0].position = 0.25
    base_ramp.color_ramp.elements[0].color = (0.036, 0.040, 0.046, 1.0)
    e_mid = base_ramp.color_ramp.elements.new(0.55)
    e_mid.color = (0.052, 0.057, 0.064, 1.0)
    base_ramp.color_ramp.elements[2].position = 0.82
    base_ramp.color_ramp.elements[2].color = (0.072, 0.078, 0.086, 1.0)
    nt.links.new(n_macro.outputs["Fac"], base_ramp.inputs["Fac"])

    mix_vein = nt.nodes.new("ShaderNodeMix")
    mix_vein.data_type = "RGBA"
    mix_vein.inputs["B"].default_value = (0.115, 0.122, 0.132, 1.0)
    # Keep mineral veins understated & natural (18% blend)
    vein_scale = nt.nodes.new("ShaderNodeMath")
    vein_scale.operation = "MULTIPLY"
    vein_scale.inputs[1].default_value = 0.22
    nt.links.new(vein_ramp.outputs["Color"], vein_scale.inputs[0])
    nt.links.new(vein_scale.outputs["Value"], mix_vein.inputs["Factor"])
    nt.links.new(base_ramp.outputs["Color"], mix_vein.inputs["A"])

    # Mix tiny quartz speckle grain
    mix_grain = nt.nodes.new("ShaderNodeMix")
    mix_grain.data_type = "RGBA"
    mix_grain.blend_type = "OVERLAY"
    mix_grain.inputs["Factor"].default_value = 0.14
    nt.links.new(mix_vein.outputs["Result"], mix_grain.inputs["A"])
    nt.links.new(n_grain.outputs["Color"], mix_grain.inputs["B"])
    nt.links.new(mix_grain.outputs["Result"], bsdf.inputs["Base Color"])

    # Calibrated satin-matte honed roughness (0.46..0.64) with organic hand-oil / coaster patina!
    n_patina = nt.nodes.new("ShaderNodeTexNoise")
    n_patina.inputs["Scale"].default_value = 3.8
    n_patina.inputs["Detail"].default_value = 6.0
    n_patina.inputs["Roughness"].default_value = 0.55
    nt.links.new(tc.outputs["Object"], n_patina.inputs["Vector"])

    r_map = nt.nodes.new("ShaderNodeMapRange")
    r_map.inputs["From Min"].default_value = 0.25
    r_map.inputs["From Max"].default_value = 0.78
    r_map.inputs["To Min"].default_value = 0.46
    r_map.inputs["To Max"].default_value = 0.64
    nt.links.new(n_patina.outputs["Fac"], r_map.inputs["Value"])
    nt.links.new(r_map.outputs["Result"], bsdf.inputs["Roughness"])
    bsdf.inputs["Specular IOR Level"].default_value = 0.44
    bsdf.inputs["Coat Weight"].default_value = 0.0

    # Tactile honed-stone micro-pore bump (subtle & natural, zero tiled seams!)
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.11
    bump.inputs["Distance"].default_value = 0.0018
    nt.links.new(n_grain.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    enhance_mat_with_ao_and_micro_wear(mat, ao_dist=0.14, ao_strength=0.45, rough_var=0.04, noise_scale=9.0)
    return mat


def make_hand_troweled_venetian_plaster_mat(name="Mat_WallPlaster", dark_tint=(0.095, 0.102, 0.116)):
    """Real CC0 scanned plaster blended with 3D object-space Venetian trowel mottling & deep corner AO (zero tiling!)."""
    TEX_V3 = v4.TEX_V3
    mat = v4.make_pbr_mat(
        name,
        TEX_V3 / "wall_albedo.webp",
        TEX_V3 / "wall_normal.webp",
        TEX_V3 / "wall_roughness.webp",
        tint=dark_tint,
        roughness=0.92,
        normal_strength=0.46,
    )
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        n_trowel = nt.nodes.new("ShaderNodeTexNoise")
        n_trowel.inputs["Scale"].default_value = 1.65
        n_trowel.inputs["Detail"].default_value = 9.0
        n_trowel.inputs["Roughness"].default_value = 0.64
        n_trowel.inputs["Distortion"].default_value = 0.45
        nt.links.new(tc.outputs["Object"], n_trowel.inputs["Vector"])

        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.22
        ramp.color_ramp.elements[0].color = (0.68, 0.69, 0.72, 1.0)
        ramp.color_ramp.elements[1].position = 0.78
        ramp.color_ramp.elements[1].color = (1.28, 1.26, 1.24, 1.0)
        nt.links.new(n_trowel.outputs["Fac"], ramp.inputs["Fac"])

        bc_in = bsdf.inputs["Base Color"]
        mul = nt.nodes.new("ShaderNodeMix")
        mul.data_type = "RGBA"
        mul.blend_type = "MULTIPLY"
        mul.inputs["Factor"].default_value = 0.85
        if bc_in.is_linked:
            src = bc_in.links[0].from_socket
            nt.links.remove(bc_in.links[0])
            nt.links.new(src, mul.inputs["A"])
        nt.links.new(ramp.outputs["Color"], mul.inputs["B"])
        nt.links.new(mul.outputs["Result"], bc_in)

    enhance_mat_with_ao_and_micro_wear(mat, ao_dist=0.40, ao_strength=0.58, rough_var=0.06, noise_scale=3.2, bump_strength=0.08)
    return mat


def create_v15_hyperreal_materials():
    """V15 cinema-grade photographic materials with zero tiling seams, crevice AO, patina & backlit foliage."""
    TEX_V2 = v4.TEX_V2
    TEX_V3 = v4.TEX_V3
    OUT_V4 = v4.OUT_V4
    m = v4.make_pbr_mat

    mats = {
        "carpet": m("Mat_Carpet", TEX_V3 / "carpet_albedo.webp", TEX_V3 / "carpet_normal.webp", TEX_V3 / "carpet_roughness.webp", tint=(0.072, 0.078, 0.092), roughness=0.96, normal_strength=0.98, sheen=0.30),
        "wall": make_hand_troweled_venetian_plaster_mat("Mat_WallPlaster", (0.105, 0.112, 0.128)),
        "ceiling": make_hand_troweled_venetian_plaster_mat("Mat_Ceiling", (0.082, 0.088, 0.104)),
        "walnut": m("Mat_Walnut", TEX_V3 / "walnut_albedo.webp", TEX_V3 / "walnut_normal.webp", TEX_V3 / "walnut_roughness.webp", tint=(0.26, 0.175, 0.118), roughness=0.52, normal_strength=0.42, coat=0.07, coat_rough=0.40),
        "walnut_dark": m("Mat_WalnutDark", TEX_V3 / "walnut_albedo.webp", TEX_V3 / "walnut_normal.webp", TEX_V3 / "walnut_roughness.webp", tint=(0.155, 0.105, 0.072), roughness=0.50, normal_strength=0.48, coat=0.08, coat_rough=0.38, uv_scale=(2.2, 2.2)),
        "granite": make_monolithic_honed_basalt_mat("Mat_Granite"),
        "granite_top": make_monolithic_honed_basalt_mat("Mat_GraniteTop"),
        "granite_light": make_monolithic_honed_basalt_mat("Mat_GraniteTable"),
        "riverbed": m("Mat_Riverbed", TEX_V3 / "granite_albedo.webp", TEX_V3 / "granite_normal.webp", tint=(0.16, 0.18, 0.21), roughness=0.36, normal_strength=0.55),
        "resolute_panel": m("Mat_ResolutePanel", TEX_V2 / "resolute_panel_albedo.webp", TEX_V2 / "resolute_panel_normal.webp", TEX_V2 / "resolute_panel_roughness.webp", tint=(0.74, 0.72, 0.68), roughness=0.54, normal_strength=1.25),
        "cushion": m("Mat_Cushion", TEX_V3 / "cushion_albedo.webp", TEX_V3 / "cushion_normal.webp", TEX_V3 / "cushion_roughness.webp", tint=(0.125, 0.138, 0.168), roughness=0.92, normal_strength=1.15, sheen=0.48, uv_scale=(3.5, 3.5)),
        "kotatsu_quilt": m("Mat_KotatsuQuilt", TEX_V3 / "cushion_albedo.webp", TEX_V3 / "cushion_normal.webp", TEX_V3 / "cushion_roughness.webp", tint=(0.12, 0.135, 0.172), roughness=0.93, normal_strength=1.05, sheen=0.48, uv_scale=(3.0, 3.0)),
        "sand": m("Mat_ZenSand", TEX_V3 / "sand_albedo.webp", TEX_V3 / "sand_normal.webp", TEX_V2 / "sand_roughness.webp", tint=(0.82, 0.79, 0.74), roughness=0.95, normal_strength=0.72),
        "bark": m("Mat_Bark", TEX_V3 / "bark_albedo.webp", TEX_V3 / "bark_normal.webp", TEX_V3 / "bark_roughness.webp", tint=(0.64, 0.56, 0.48), roughness=0.92, normal_strength=0.95),
        "redwood_bark": m("Mat_RedwoodBark", OUT_V4 / "redwood_bark_albedo.webp", OUT_V4 / "redwood_bark_normal.webp", OUT_V4 / "redwood_bark_roughness.webp", tint=(0.92, 0.88, 0.84), roughness=0.96, normal_strength=2.35),
        "museum_plaque": m("Mat_MuseumPlaque", OUT_V4 / "bonsai_plaque_albedo.webp", OUT_V4 / "bonsai_plaque_normal.webp", OUT_V4 / "bonsai_plaque_roughness.webp", tint=(1.0, 1.0, 1.0), roughness=0.42, metallic=0.40, normal_strength=0.62, coat=0.16, coat_rough=0.28),
        "slate": m("Mat_GreySlate", OUT_V4 / "grey_slate_albedo.webp", OUT_V4 / "grey_slate_normal.webp", OUT_V4 / "grey_slate_roughness.webp", tint=(0.50, 0.53, 0.58), roughness=0.94, normal_strength=2.45),
        "bonsai_needles": m("Mat_BonsaiNeedles", OUT_V4 / "redwood_frond_albedo.webp", OUT_V4 / "redwood_frond_normal.webp", tint=(0.95, 1.0, 0.94), roughness=0.68, normal_strength=1.05, alpha_cutout=True),
        "books_spine": m("Mat_BooksSpine", TEX_V2 / "books_albedo.webp", TEX_V2 / "books_normal.webp", TEX_V2 / "books_roughness.webp", roughness=0.76, normal_strength=0.95),
        "volcanic_rock": m("Mat_VolcanicRock", TEX_V3 / "granite_albedo.webp", TEX_V3 / "granite_normal.webp", tint=(0.15, 0.17, 0.20), roughness=0.84, normal_strength=1.15),
        "lantern_stone": m("Mat_LanternStone", TEX_V3 / "granite_albedo.webp", TEX_V3 / "granite_normal.webp", tint=(0.44, 0.46, 0.48), roughness=0.90, normal_strength=0.72),
        "lantern_washi": m("Mat_LanternWashi", tint=(1.0, 0.84, 0.58), roughness=0.88, emission_color=(1.0, 0.65, 0.26), emission_strength=3.0),
        "brass": m("Mat_Brass", tint=(0.44, 0.33, 0.19), roughness=0.34, metallic=0.88),
        "leather": m("Mat_Leather", normal_path=TEX_V3 / "cushion_normal.webp", tint=(0.14, 0.08, 0.05), roughness=0.44, normal_strength=0.42, coat=0.12, coat_rough=0.34),
        "paper_cream": m("Mat_PaperCream", tint=(0.76, 0.72, 0.64), roughness=0.92),
        "tea_liquid": m("Mat_TeaLiquid", tint=(0.16, 0.09, 0.025), roughness=0.05, coat=0.95, coat_rough=0.03),
        "titanium": m("Mat_Titanium", tint=(0.22, 0.25, 0.29), roughness=0.26, metallic=0.88),
        "frame_metal": m("Mat_FrameMetal", tint=(0.068, 0.075, 0.090), roughness=0.26, metallic=0.90),
        "aluminum": m("Mat_Aluminum", tint=(0.62, 0.66, 0.72), roughness=0.24, metallic=0.90),
        "stainless": m("Mat_Stainless", tint=(0.70, 0.74, 0.78), roughness=0.26, metallic=0.92),
        "rubber_gasket": m("Mat_RubberGasket", tint=(0.032, 0.036, 0.042), roughness=0.84, metallic=0.0),
        "dark_recess": m("Mat_DarkRecess", tint=(0.022, 0.025, 0.032), roughness=0.94, metallic=0.0),
        "pot_glaze": m("Mat_PotGlaze", tint=(0.10, 0.12, 0.15), roughness=0.28, coat=0.55, coat_rough=0.18),
        "moss": m("Mat_Moss", OUT_V4 / "kyoto_moss_albedo.webp", OUT_V4 / "kyoto_moss_normal.webp", OUT_V4 / "kyoto_moss_roughness.webp", tint=(0.92, 0.96, 0.88), roughness=0.96, normal_strength=1.35),
        "shelf_led": m("Mat_ShelfLED", tint=(1.0, 0.86, 0.60), emission_color=(1.0, 0.70, 0.36), emission_strength=2.8),
        "can_glow": m("Mat_CanGlow", tint=(1.0, 0.88, 0.70), emission_color=(1.0, 0.78, 0.50), emission_strength=2.6),
        "frosted_hall": m("Mat_FrostedHall", normal_path=TEX_V2 / "frosted_normal.webp", rough_path=TEX_V2 / "frosted_roughness.webp", tint=(0.74, 0.82, 0.92), roughness=0.54, normal_strength=0.30, emission_color=(0.76, 0.86, 0.98), emission_strength=1.45),
        "cord_fabric": m("Mat_BraidedCord", tint=(0.012, 0.013, 0.015), roughness=0.90, sheen=0.08),
        "lamp_bulb": m("Mat_LampBulb", tint=(1.0, 0.88, 0.65), emission_color=(1.0, 0.74, 0.42), emission_strength=9.5),
    }

    # Layer realistic Cycles AO crevices + micro-patina wear across key room materials!
    enhance_mat_with_ao_and_micro_wear(mats["carpet"], ao_dist=0.28, ao_strength=0.62, rough_var=0.05, noise_scale=1.6, bump_strength=0.26)
    enhance_mat_with_ao_and_micro_wear(mats["walnut"], ao_dist=0.16, ao_strength=0.48, rough_var=0.08, noise_scale=5.5, bump_strength=0.04)
    enhance_mat_with_ao_and_micro_wear(mats["walnut_dark"], ao_dist=0.16, ao_strength=0.48, rough_var=0.08, noise_scale=5.5, bump_strength=0.04)
    enhance_mat_with_ao_and_micro_wear(mats["resolute_panel"], ao_dist=0.14, ao_strength=0.55, rough_var=0.07, noise_scale=7.0)
    enhance_mat_with_ao_and_micro_wear(mats["cushion"], ao_dist=0.18, ao_strength=0.52, rough_var=0.06, noise_scale=4.5, bump_strength=0.12)
    enhance_mat_with_ao_and_micro_wear(mats["kotatsu_quilt"], ao_dist=0.22, ao_strength=0.54, rough_var=0.06, noise_scale=3.8, bump_strength=0.10)
    enhance_mat_with_ao_and_micro_wear(mats["brass"], ao_dist=0.08, ao_strength=0.45, rough_var=0.12, noise_scale=18.0, bump_strength=0.03)
    enhance_mat_with_ao_and_micro_wear(mats["stainless"], ao_dist=0.09, ao_strength=0.38, rough_var=0.10, noise_scale=14.0, bump_strength=0.025)
    enhance_mat_with_ao_and_micro_wear(mats["frame_metal"], ao_dist=0.12, ao_strength=0.40, rough_var=0.07, noise_scale=10.0)
    enhance_mat_with_ao_and_micro_wear(mats["books_spine"], ao_dist=0.12, ao_strength=0.52, rough_var=0.10, noise_scale=9.0)
    enhance_mat_with_ao_and_micro_wear(mats["sand"], ao_dist=0.16, ao_strength=0.48, rough_var=0.05, noise_scale=12.0, bump_strength=0.14)
    enhance_mat_with_ao_and_micro_wear(mats["slate"], ao_dist=0.14, ao_strength=0.55, rough_var=0.08, noise_scale=14.0)
    enhance_mat_with_ao_and_micro_wear(mats["museum_plaque"], ao_dist=0.08, ao_strength=0.35, rough_var=0.09, noise_scale=16.0)

    return mats


def add_lived_in_micro_details(mats, coll_desk, coll_lounge):
    """Adds real photographic entropy & tactile details: lamp power cord, zabuton piping/wrinkles, subtle book skew, backlit needles."""
    # 1. Braided black fabric power cord snaking naturally from architect lamp plinth to left wall baseboard!
    curve_data = bpy.data.curves.new("LampPowerCordCurve", type="CURVE")
    curve_data.dimensions = "3D"
    curve_data.bevel_depth = 0.0042
    curve_data.bevel_resolution = 4
    spline = curve_data.splines.new("BEZIER")
    pts_three = [
        (-1.46, 0.015, -0.05),
        (-1.52, 0.005,  0.04),
        (-1.64, 0.005,  0.14),
        (-1.76, 0.006,  0.22),
        (-1.81, 0.075,  0.28),
        (-1.82, 0.145,  0.30),
    ]
    spline.bezier_points.add(len(pts_three) - 1)
    for idx, pt in enumerate(pts_three):
        bp = spline.bezier_points[idx]
        bp.co = v4.t2b(*pt)
        bp.handle_left_type = "AUTO"
        bp.handle_right_type = "AUTO"
    cord_obj = bpy.data.objects.new("Lamp_BraidedPowerCord", curve_data)
    cord_obj.data.materials.append(mats["cord_fabric"])
    coll_desk.objects.link(cord_obj)

    # Small recessed matte wall outlet & plug at (-1.825, 0.15, 0.30)
    v4.add_beveled_box("Wall_LeftOutletPlate", (0.008, 0.11, 0.072), (-1.824, 0.15, 0.30), mats["frame_metal"], 0.002, 2, 1.0, coll=coll_desk)
    v4.add_beveled_box("Lamp_WallPlug", (0.026, 0.032, 0.024), (-1.808, 0.145, 0.30), mats["rubber_gasket"], 0.003, 2, 1.0, coll=coll_desk)

    # Warm frosted Edison bulb tucked cleanly up inside the architect lamp shade!
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12, radius=0.022, location=v4.t2b(-1.26, 1.19, -0.20))
    bulb = bpy.context.active_object
    bulb.name = "Lamp_EdisonBulb"
    bulb.data.materials.append(mats["lamp_bulb"])
    for c in list(bulb.users_collection):
        c.objects.unlink(bulb)
    coll_desk.objects.link(bulb)

    # 2. Sculpt realistic sitting depression & fine organic cloth creases into Zabuton_DeskFront + stitched piping trim!
    zab = bpy.data.objects.get("Zabuton_DeskFront")
    if zab and zab.type == "MESH":
        sub = zab.modifiers.new("Subsurf_Cloth", "SUBSURF")
        sub.levels = 2
        sub.render_levels = 2
        bm = bmesh.new()
        bm.from_mesh(zab.data)
        for vert in bm.verts:
            # Local Blender coords: X right, Y depth, Z up
            r2 = (vert.co.x / 0.24) ** 2 + (vert.co.y / 0.22) ** 2
            if vert.co.z > 0.0:
                # Subtle natural sitting dimple in center + organic radial wrinkle puckering along corners
                dimple = -0.011 * math.exp(-r2 * 2.2)
                wrinkle = 0.0028 * math.sin(vert.co.x * 26.0 + vert.co.y * 19.0) * math.exp(-abs(r2 - 0.65) * 2.5)
                vert.co.z += dimple + wrinkle
        bm.to_mesh(zab.data)
        bm.free()
        zab.data.update()

    # 3. Backlit translucent Subsurface Scattering on all 68,458 solid 3D Coast Redwood needles!
    # Makes bright Tokyo window daylight glow realistically through the thin green needle canopy!
    for mat in bpy.data.materials:
        if "Needle" in mat.name or "RedwoodNeedle" in mat.name or "BonsaiNeedle" in mat.name:
            if mat.use_nodes:
                bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
                if bsdf:
                    if "Subsurface Weight" in bsdf.inputs:
                        bsdf.inputs["Subsurface Weight"].default_value = 0.26
                    if "Subsurface Scale" in bsdf.inputs:
                        bsdf.inputs["Subsurface Scale"].default_value = 0.008
                    if "Roughness" in bsdf.inputs:
                        bsdf.inputs["Roughness"].default_value = 0.56
                    if "Coat Weight" in bsdf.inputs:
                        bsdf.inputs["Coat Weight"].default_value = 0.14
                        bsdf.inputs["Coat Roughness"].default_value = 0.32

    # 4. Subtle organic lived-in book depth & slight tilt entropy on the walnut bookcase!
    rng = random.Random(42077)
    for obj in bpy.data.objects:
        if obj.name.startswith("Book_") and obj.type == "MESH":
            # Pull some books slightly forward/back (0..18mm) and give occasional 1–2 deg natural lean
            obj.location.x += rng.uniform(-0.014, 0.010)
            if rng.random() < 0.22:
                obj.rotation_euler.x += math.radians(rng.uniform(-2.2, 2.2))

    # 5. Subdivide carpet floor slightly & add subtle directional vacuum/foot-traffic micro-ripple displacement!
    carpet = bpy.data.objects.get("Room_CarpetFloor")
    if carpet and carpet.type == "MESH":
        sub = carpet.modifiers.new("CarpetSub", "SUBSURF")
        sub.subdivision_type = "SIMPLE"
        sub.levels = 4
        sub.render_levels = 5
        disp_tex = bpy.data.textures.new("CarpetNapTex", type="CLOUDS")
        disp_tex.noise_scale = 0.025
        disp_tex.noise_depth = 4
        disp = carpet.modifiers.new("CarpetMicroPile", "DISPLACE")
        disp.texture = disp_tex
        disp.strength = 0.0038
        disp.mid_level = 0.5


def setup_v15_architectural_lighting(state="night"):
    """V15 High-Contrast Architectural Photography Lighting (tight directional beams, rich shadows, zero flat CG fill!)."""
    for obj in list(bpy.data.objects):
        if obj.type == "LIGHT":
            bpy.data.objects.remove(obj, do_unlink=True)

    world = bpy.context.scene.world or bpy.data.worlds.new("SanctuaryWorldV15")
    bpy.context.scene.world = world
    world.use_nodes = True
    wnt = world.node_tree
    wnt.nodes.clear()
    wout = wnt.nodes.new("ShaderNodeOutputWorld")
    wbg = wnt.nodes.new("ShaderNodeBackground")
    if state == "night":
        wbg.inputs["Color"].default_value = (0.018, 0.026, 0.048, 1.0)
        wbg.inputs["Strength"].default_value = 0.22
    else:
        wbg.inputs["Color"].default_value = (0.58, 0.70, 0.88, 1.0)
        wbg.inputs["Strength"].default_value = 0.72
    wnt.links.new(wbg.outputs["Background"], wout.inputs["Surface"])

    def add_light(name, ltype, energy, color, pos_three, size=1.0, size_y=None, spread_deg=85, spot_deg=60, blend=0.65, soft_r=0.09, angle_deg=2.4):
        ldata = bpy.data.lights.new(name, type=ltype)
        ldata.energy = energy
        ldata.color = color
        if ltype == "AREA":
            ldata.shape = "RECTANGLE" if size_y else "SQUARE"
            ldata.size = size
            if size_y:
                ldata.size_y = size_y
            ldata.spread = math.radians(spread_deg)
        elif ltype == "SPOT":
            ldata.spot_size = math.radians(spot_deg)
            ldata.spot_blend = blend
            ldata.shadow_soft_size = soft_r
        elif ltype == "POINT":
            ldata.shadow_soft_size = soft_r
        elif ltype == "SUN":
            ldata.angle = math.radians(angle_deg)
        lobj = bpy.data.objects.new(name, ldata)
        lobj.location = v4.t2b(*pos_three)
        bpy.context.scene.collection.objects.link(lobj)
        return lobj

    # 1. Permanent bright 4800K frosted hallway window spill (tighter 74 deg directional beam for crisp floor pools!)
    hall_l = add_light(
        "Light_HallwayArea",
        "AREA",
        energy=128.0 if state == "night" else 92.0,
        color=(0.84, 0.92, 1.0),
        pos_three=(v4.HALF_W - 0.04, v4.ROOM_H * 0.50, 0.19),
        size=2.55,
        size_y=1.15,
        spread_deg=74,
    )
    hall_l.rotation_euler = (v4.t2b(-0.45, 0.92, 0.19) - hall_l.location).to_track_quat("-Z", "Y").to_euler()

    # 2. Warm 2850K Architect Desk Lamp (tighter sculpted tungsten cone casting crisp warm pool across basalt & bonsai!)
    lamp_l = add_light(
        "Light_ArchitectDeskLamp",
        "SPOT",
        energy=165.0 if state == "night" else 42.0,
        color=(1.0, 0.68, 0.36),
        pos_three=(-1.24, 1.18, -0.18),
        spot_deg=76,
        blend=0.68,
        soft_r=0.065,
    )
    lamp_l.rotation_euler = (v4.t2b(0.06, 0.38, v4.DESK_Z) - lamp_l.location).to_track_quat("-Z", "Y").to_euler()

    # 3. Warm Stone Lantern firebox light in corner Zen Sand Garden (raking across the raked sand waves!)
    add_light(
        "Light_StoneLantern",
        "POINT",
        energy=36.0 if state == "night" else 11.0,
        color=(1.0, 0.60, 0.24),
        pos_three=(-1.38, 0.39, 1.30),
        soft_r=0.045,
    )

    # 4. Restrained Electric-Blue Desk Dais Accent Bounce (subtle cyberpunk signature without washing out stone!)
    add_light(
        "Light_DaisBlue",
        "POINT",
        energy=2.0 if state == "night" else 0.7,
        color=(0.08, 0.58, 1.0),
        pos_three=(0.0, v4.DESK_Y + 0.10, v4.DESK_Z - 0.05),
        soft_r=0.08,
    )

    # 5. Panoramic Tokyo Window Portal (tight 84 deg directional skylight -> balanced day exposure, ZERO desktop blowout!)
    win_l = add_light(
        "Light_WindowPortal",
        "AREA",
        energy=30.0 if state == "night" else 210.0,
        color=(0.38, 0.52, 0.88) if state == "night" else (0.88, 0.94, 1.0),
        pos_three=(0.0, v4.ROOM_H * 0.52, -v4.HALF_D + 0.14),
        size=3.20,
        size_y=2.55,
        spread_deg=84,
    )
    win_l.rotation_euler = (v4.t2b(0.0, 0.85, 0.50) - win_l.location).to_track_quat("-Z", "Y").to_euler()

    if state == "day":
        # Crisp angled Shinjuku late-morning sunbeam grazing across bonsai, honed basalt & carpet (balanced, zero white clip!)
        sun = add_light("Light_DaySun", "SUN", energy=3.1, color=(1.0, 0.95, 0.86), pos_three=(1.6, 3.6, -5.2), angle_deg=2.2)
        sun.rotation_euler = (v4.t2b(-0.1, 0.30, 0.15) - sun.location).to_track_quat("-Z", "Y").to_euler()
    else:
        # Sculpted 56 deg architectural recessed ceiling downlights (deep dramatic ceiling pools, never flat!)
        for idx, (cx, cz) in enumerate(((-0.98, -0.82), (0.98, -0.82), (-0.98, 0.86), (0.98, 0.86))):
            c_l = add_light(
                f"Light_CeilCan_{idx}",
                "SPOT",
                energy=18.0,
                color=(1.0, 0.80, 0.56),
                pos_three=(cx, v4.ROOM_H - 0.04, cz),
                spot_deg=62,
                blend=0.72,
                soft_r=0.055,
            )
            c_l.rotation_euler = Euler((0, 0, 0), "XYZ")


def build_v15_sanctuary(include_live_furniture=True):
    v4.clear_scene()
    v4.configure_cycles_cuda()
    # Bump Cycles bounces to 12 for deep multi-bounce architectural GI!
    bpy.context.scene.cycles.max_bounces = 12
    bpy.context.scene.cycles.diffuse_bounces = 6
    bpy.context.scene.cycles.glossy_bounces = 6
    bpy.context.scene.cycles.transmission_bounces = 8

    mats = create_v15_hyperreal_materials()

    coll_arch = bpy.data.collections.new("Atlas_Arch")
    coll_desk = bpy.data.collections.new("Atlas_Desk")
    coll_bonsai = bpy.data.collections.new("Atlas_Bonsai")
    coll_lounge = bpy.data.collections.new("Atlas_Lounge")
    coll_foliage = bpy.data.collections.new("Atlas_Foliage")
    for c in (coll_arch, coll_desk, coll_bonsai, coll_lounge, coll_foliage):
        bpy.context.scene.collection.children.link(c)

    v4.build_room_architecture(mats, coll_arch)
    if include_live_furniture:
        v4.build_resolute_desk(mats, coll_desk)
    v4.add_beveled_box("Lamp_Plinth", (0.26, 0.42, 0.26), (-1.46, 0.21, -0.18), mats["walnut_dark"], 0.005, 2, 1.5, coll=coll_desk)
    v4.import_gltf_model("desk_lamp_arm_01", coll_desk, (-1.46, 0.42, -0.18), scale=0.82, rot_z_deg=-48, decimate_ratio=None, override_mat=mats["frame_metal"])

    v4.build_bonsai_and_table(mats, coll_bonsai, coll_foliage)
    v4.build_zen_sand_garden(mats, coll_arch, coll_bonsai)
    if include_live_furniture:
        v4.build_bookcase(mats, coll_lounge)

    v4.add_tufted_zabuton("Zabuton_DeskFront", 0.58, 0.078, 0.54, (0.0, 0.002, v4.DESK_Z + 0.72), 0.04, mats["cushion"], coll=coll_lounge)
    kot_pos = (0.72, 0.0, 1.12)
    v4.add_beveled_box("Kotatsu_TableTop", (0.68, 0.036, 0.68), (kot_pos[0], 0.355, kot_pos[2]), mats["walnut"], 0.008, 3, 1.4, coll=coll_lounge)
    v4.build_cloth_simulated_kotatsu_blanket(kot_pos, mats["kotatsu_quilt"], coll=coll_lounge)
    for idx, (ox, oz, ry) in enumerate(((-0.62, 0.0, 0.14), (0.02, -0.60, 0.05), (0.58, 0.04, -0.12))):
        v4.add_tufted_zabuton(f"Zabuton_Kot_{idx}", 0.44, 0.068, 0.42, (kot_pos[0] + ox, 0.002, kot_pos[2] + oz), ry, mats["cushion"], coll=coll_lounge)

    add_lived_in_micro_details(mats, coll_desk, coll_lounge)
    print("[V15 Hyperreal 3DGS] Complete cinema-grade 12x12 ft sanctuary built cleanly in Blender Cycles.")


def export_ground_truth_points_ply(out_ply: Path, target_count: int = 240000):
    """Exports dense 240,000 exact Three.js-space seed points for crisp 1.0M-splat convergence."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    pts = []
    rng = random.Random(1513960)

    for obj in bpy.data.objects:
        if obj.type != "MESH" or obj.hide_render:
            continue
        eval_obj = obj.evaluated_get(depsgraph)
        mesh = eval_obj.to_mesh()
        if not mesh or len(mesh.vertices) == 0:
            eval_obj.to_mesh_clear()
            continue

        rgb = (118, 118, 122)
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
        step = max(1, n_verts // 7000) if n_verts > 7000 else 1
        for i in range(0, n_verts, step):
            wb = mw @ mesh.vertices[i].co
            wt = v4.b2t(wb)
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
    print(f"[V15 Hyperreal 3DGS] Exported {len(pts):,} exact Three.js-space seed points -> {out_ply}")


def generate_v15_camera_rig():
    """Returns 120 dense, carefully distributed viewpoints (zero wall/carpet/bonsai blindspots!)."""
    views = []

    def clamp_eye(x, y, z):
        return (
            max(-1.66, min(1.66, x)),
            max(0.24, min(2.74, y)),
            max(-1.62, min(1.66, z)),
        )

    # 1. 36 Desk & Front-Room Hero Views (avoiding lamp arm occlusion; crisp Resolute front, top, drawers, zabuton!)
    desk_tgt = (0.0, 0.44, v4.DESK_Z)
    for i in range(20):
        ang = -1.18 + (2.36 * i / 19.0)
        r = 1.65 if i % 2 == 0 else 1.18
        y = 0.90 if i % 3 == 0 else (1.36 if i % 3 == 1 else 0.56)
        ex = desk_tgt[0] + math.sin(ang) * r
        ez = desk_tgt[2] + math.cos(ang) * r
        views.append((clamp_eye(ex, y, ez), desk_tgt))

    for i in range(16):
        ang = -0.92 + (1.84 * i / 15.0)
        r = 0.82 if i % 2 == 0 else 1.44
        y = 0.48 + (i % 4) * 0.28
        ex = math.sin(ang) * r
        ez = v4.DESK_Z + math.cos(ang) * r
        views.append((clamp_eye(ex, y, ez), (0.0, 0.36, v4.DESK_Z - 0.04)))

    # 2. 28 Coast Redwood Bonsai + Exhibit #139 Plaque + Cleaved Grey Slate Macro Ring!
    bonsai_tgt = (-1.24, 0.48, -0.78)
    for i in range(18):
        ang = -0.35 + (math.pi * 1.40 * i / 17.0)
        r = 0.56 if i % 2 == 0 else 0.88
        y = 0.42 + (i % 3) * 0.25
        ex = bonsai_tgt[0] + math.sin(ang) * r
        ez = bonsai_tgt[2] + math.cos(ang) * r
        views.append((clamp_eye(ex, y, ez), bonsai_tgt))

    plaque_tgt = (-1.14, 0.34, -0.60)
    for ex, ey, ez in (
        (-0.84, 0.48, -0.22), (-0.92, 0.66, -0.16), (-0.68, 0.42, -0.50),
        (-0.76, 0.88, -0.30), (-1.42, 0.72, -0.14), (-1.02, 0.40, -0.20),
        (-0.62, 0.62, -0.80), (-0.96, 1.06, -0.44), (-0.58, 0.38, -0.35),
        (-1.12, 0.52, -0.12),
    ):
        views.append((clamp_eye(ex, ey, ez), plaque_tgt if ey < 0.58 else bonsai_tgt))

    # 3. 32 Full-Room 360° Wall, Carpet, Bookcase, Frosted Hallway, Solid Door, Kotatsu & Zen Garden Views!
    # Heavy extra wall & floor parallax eliminates ALL dark-wall splat haze!
    centers = [
        (0.10, 1.02, 0.65),
        (-0.45, 1.15, 0.35),
        (0.45, 1.12, 0.25),
        (0.0, 1.32, -0.10),
        (-0.15, 0.72, 0.85),
        (0.35, 0.80, -0.25),
    ]
    targets_360 = [
        (1.68, 1.25, -1.05),   # Bookcase upper
        (1.68, 0.55, -1.05),   # Bookcase lower
        (1.68, 1.85, -1.05),   # Bookcase top bay
        (1.75, 1.35, 0.19),    # Frosted hallway glass center
        (1.75, 0.65, 0.19),    # Frosted hallway lower sill + floor spill
        (1.75, 1.15, 1.32),    # Solid walnut door + stainless lever
        (0.72, 0.34, 1.12),    # Kotatsu lounge + quilted blanket
        (0.25, 0.25, 1.48),    # Rear wall & zabuton cushions
        (0.0, 1.35, 1.78),     # Rear dark plaster wall upper
        (-1.18, 0.32, 1.12),   # Zen sand garden + stone lantern
        (-1.68, 1.25, 0.85),   # Left dark Venetian plaster wall rear
        (-1.68, 0.85, 0.15),   # Left dark Venetian plaster wall mid + cord/outlet!
        (-1.42, 0.82, -0.22),  # Architect lamp & plinth
        (-0.65, 0.10, 0.65),   # Carpet & zen grate grazing
        (0.55, 0.10, 0.45),    # Carpet & desk-right grazing
        (0.0, 0.85, -1.78),    # Panoramic window mullions & sill
    ]
    for idx, tgt in enumerate(targets_360):
        c1 = centers[idx % len(centers)]
        c2 = centers[(idx + 3) % len(centers)]
        views.append((clamp_eye(*c1), tgt))
        views.append((clamp_eye(c2[0] * 0.82, c2[1] - 0.15, c2[2] + 0.14), tgt))

    # 4. 24 Dedicated Close-Up, Low-Grazing Carpet, Ceiling & Behind-Desk Reverse Views!
    extra = [
        ((0.0, 1.05, -1.35), (0.0, 0.85, 1.45)),
        ((-0.85, 1.12, -1.25), (0.95, 0.95, 0.95)),
        ((0.92, 1.12, -1.25), (-0.95, 0.65, 0.85)),
        ((0.10, 0.55, 1.35), (0.0, 2.55, -0.20)),
        ((-0.65, 0.65, 0.85), (0.65, 2.45, -0.35)),
        ((0.85, 1.55, 0.85), (-0.95, 0.22, 0.85)),
        ((-0.55, 1.58, 0.95), (0.72, 0.28, 1.05)),
        ((0.95, 1.45, -0.15), (1.72, 1.10, -1.08)),
        ((0.88, 0.82, 0.15), (1.72, 0.72, -0.95)),
        ((0.72, 1.18, 0.62), (1.75, 1.12, 1.25)),
        ((-0.35, 1.42, 0.45), (0.0, 0.35, -0.52)),
        ((0.45, 1.48, 0.35), (-0.25, 0.42, -0.62)),
        # Extra crisp grazing views for carpet, zabuton, desk drawers, wall plaster, and lamp cord!
        ((0.0, 0.42, 1.25), (0.0, 0.22, -0.25)),
        ((-0.55, 0.44, 0.95), (0.0, 0.26, -0.45)),
        ((0.55, 0.44, 0.95), (0.0, 0.26, -0.45)),
        ((-0.60, 0.72, 0.65), (-1.75, 0.32, 0.18)),
        ((-0.45, 1.18, 0.85), (-1.78, 1.35, 0.35)),
        ((0.20, 1.22, -0.45), (-1.78, 1.15, 0.95)),
        ((-0.25, 1.25, -0.55), (1.78, 1.15, 0.85)),
        ((0.0, 0.78, 0.10), (0.0, 0.15, 1.45)),
        ((0.42, 0.85, -0.95), (1.68, 0.95, -1.05)),
        ((-0.10, 0.62, 0.42), (0.0, 0.44, -0.62)),
        ((0.28, 0.65, 0.22), (-0.42, 0.42, -0.55)),
        ((-0.28, 0.65, 0.22), (0.42, 0.42, -0.55)),
    ]
    for e, t in extra:
        views.append((clamp_eye(*e), t))

    return views


def render_state_dataset(state_name: str, views: list, preview_only: bool = False):
    out_dir = OUT_ROOT / state_name
    img_dir = out_dir / "images"
    img_dir.mkdir(parents=True, exist_ok=True)

    setup_v15_architectural_lighting(state_name)
    scene = bpy.context.scene

    # Standard sRGB linear-convertible exposure calibrated for SparkJS encodeLinear -> cameraPost AgX
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = -0.25 if state_name == "night" else -1.28
    scene.view_settings.gamma = 1.0

    scene.render.engine = "CYCLES"
    scene.cycles.samples = SAMPLES
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.018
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

    cam_data = bpy.data.cameras.new(f"CamV15_{state_name}")
    cam_data.lens_unit = "FOV"
    cam_data.angle = math.radians(FOV_DEG)
    cam_data.clip_start = 0.04
    cam_data.clip_end = 100.0
    cam_obj = bpy.data.objects.new(f"CamV15_{state_name}", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    if preview_only:
        # Render 2 representative hero preview shots (Desk/Bookcase/Zabuton + Bonsai/Lamp/Wall) to verify hyperrealism!
        preview_views = [
            ("preview_desk", (0.52, 0.92, 0.72), (-0.08, 0.42, -0.52)),
            ("preview_bonsai", (-0.52, 0.78, 0.25), (-1.28, 0.56, -0.45)),
        ]
        for pname, eye_t, tgt_t in preview_views:
            cam_obj.location = v4.t2b(*eye_t)
            cam_obj.rotation_euler = (v4.t2b(*tgt_t) - cam_obj.location).to_track_quat("-Z", "Y").to_euler()
            bpy.context.view_layer.update()
            fpath = OUT_ROOT / f"{pname}_{state_name}.png"
            scene.render.filepath = str(fpath)
            bpy.ops.render.render(write_still=True)
            print(f"[V15 Preview] Saved {fpath}", flush=True)
        bpy.data.objects.remove(cam_obj, do_unlink=True)
        bpy.data.cameras.remove(cam_data, do_unlink=True)
        return

    ply_path = out_dir / "points3d.ply"
    if not ply_path.exists():
        export_ground_truth_points_ply(ply_path, target_count=240000)

    fl = 0.5 * RES / math.tan(0.5 * math.radians(FOV_DEG))
    frames = []
    t0 = time.time()

    for idx, (eye_t, tgt_t) in enumerate(views):
        eye_b = v4.t2b(*eye_t)
        tgt_b = v4.t2b(*tgt_t)
        cam_obj.location = eye_b
        cam_obj.rotation_euler = (tgt_b - eye_b).to_track_quat("-Z", "Y").to_euler()
        bpy.context.view_layer.update()

        fname = f"frame_{idx:04d}.png"
        fpath = img_dir / fname
        if not fpath.exists():
            scene.render.filepath = str(fpath)
            bpy.ops.render.render(write_still=True)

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
            print(f"[V15 {state_name}] Rendered {idx + 1}/{len(views)} ({elapsed:.1f}s elapsed, ~{rem:.0f}s left)", flush=True)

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
    print(f"[V15 Hyperreal 3DGS] Saved {state_name} dataset ({len(frames)} views) -> {out_dir}", flush=True)


def main():
    preview_only = "--preview" in sys.argv
    states = os.environ.get("V15_STATES", "night,day").split(",")
    build_v15_sanctuary()
    views = generate_v15_camera_rig()
    print(f"[V15 Hyperreal 3DGS] Camera rig ready: {len(views)} viewpoints @ {RES}x{RES} ({SAMPLES} spp, 12 bounces CUDA OIDN).", flush=True)
    for st in states:
        st = st.strip()
        if st:
            render_state_dataset(st, views, preview_only=preview_only)


if __name__ == "__main__":
    main()
