"""Blender 4.2: bake indirect diffuse transport for four independently dimmable light groups.
Run from repository root with blender -b -t 8 --factory-startup -P scripts/bake_sanctuary_light.py
Optional arguments after `--`:
  --size 128                 receiver island resolution (the runtime accepts 80 or 128)
  --calibrated-reflectance   use REFLECTANCE.bake from roomGeometrySpec.js instead of the
                             legacy art-tuned albedos (darkens the bounce; review exposure)
Static blockers come from site/experimental/src/v2/roomGeometrySpec.js (bakeInputs()), so
the Cycles boxes match the rendered furniture and the JavaScript visibility/probe bakes.
"""
import json
import math
import subprocess
import sys
from pathlib import Path

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_v4_cycles_room import configure_cycles_cuda, t2b

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
SIZE = int(ARGS[ARGS.index('--size') + 1]) if '--size' in ARGS else 80
CALIBRATED = '--calibrated-reflectance' in ARGS
COUNT = 5
ROOT = Path(__file__).resolve().parents[1]
SPEC = ROOT / 'site/experimental/src/v2/roomGeometrySpec.js'


def bake_inputs():
    """Evaluate roomGeometrySpec.bakeInputs() with Node. The spec has no imports."""
    code = 'import(process.argv[1]).then(m => process.stdout.write(JSON.stringify(m.bakeInputs())))'
    out = subprocess.run(['node', '-e', code, SPEC.as_uri()], check=True, capture_output=True, text=True)
    return json.loads(out.stdout)


INPUTS = bake_inputs()
OUTPUT = Path(__file__).resolve().parents[1] / 'site/experimental/assets/v4/indirect.rgba'
bpy.ops.wm.read_factory_settings(use_empty=True)
configure_cycles_cuda()
scene = bpy.context.scene
scene.cycles.samples = 256
scene.cycles.use_adaptive_sampling = False
scene.cycles.seed = 1937
scene.world = bpy.data.worlds.new('Black')
scene.world.color = (0, 0, 0)
image = bpy.data.images.new('Indirect', width=SIZE, height=COUNT * SIZE, float_buffer=True)
image.colorspace_settings.name = 'Non-Color'


def surface(name, color):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    nodes.get('Principled BSDF').inputs['Base Color'].default_value = (*color, 1)
    target = nodes.new('ShaderNodeTexImage')
    target.image = image
    nodes.active = target
    return mat


LEGACY = {
    'plaster': (.56, .50, .43), 'walnut': (.19, .09, .045), 'carpet': (.22, .19, .16),
    'slate': (.115, .13, .136), 'foliage': (.05, .107, .03), 'quilt': (.22, .19, .16),
    'sand': (.22, .19, .16), 'steel': (.19, .09, .045), 'granite': (.115, .13, .136),
}
ALBEDO = INPUTS['reflectance'] if CALIBRATED else LEGACY
MATERIALS = {}


def finish(name):
    if name not in MATERIALS:
        MATERIALS[name] = surface(name.title(), tuple(ALBEDO.get(name, LEGACY['plaster'])))
    return MATERIALS[name]


plaster = finish('plaster')
oak = finish('walnut')
fabric = finish('carpet')
slate = finish('slate')


def box(at, size, mat=oak, yaw=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=t2b(*at))
    obj = bpy.context.object
    obj.scale = size[0], size[2], size[1]
    # Three's yaw about +y is a rotation about Blender's +z (t2b maps -z to +y).
    obj.rotation_euler = (0, 0, yaw)
    obj.data.materials.append(mat)


# Only stable room geometry occludes the bake. Moving drawers and toys cast live shadows.
for z, span in ((-1.125, 1.41), (1.315, 1.03)):
    box((1.87, 1.475, z), (.08, 2.95, span), plaster)
for x in (-1.79, -1.16, 1.16, 1.79):
    box((x, 1.47, -1.8), (.046, 2.95, .065))
for blocker in INPUTS['blockers']:
    box(blocker['centre'], blocker['size'], finish(blocker['rho']), blocker['yaw'])

# Consistent world-space UVs, inward normals. Atlas rows: floor, left, rear, ceiling, worktop.
vertices, faces, uvs, materials = [], [], [], []


def plane(origin, du, dv, mat, reverse=False):
    corners = [(0, 0), (1, 0), (1, 1), (0, 1)]
    if reverse:
        corners.reverse()
    faces.append(tuple(range(len(vertices), len(vertices) + 4)))
    for u, v in corners:
        vertices.append(t2b(*(p + u * a + v * b for p, a, b in zip(origin, du, dv))))
        uvs.append((u, (len(materials) + v) / COUNT))
    materials.append(mat)


dx, dy, dz = (3.66, 0, 0), (0, 2.95, 0), (0, 0, 3.66)
plane((-1.83, 0, -1.83), dx, dz, fabric, True)
plane((-1.83, 0, -1.83), dz, dy, plaster, True)
plane((-1.83, 0, 1.83), dx, dy, plaster, True)
plane((-1.83, 2.95, -1.83), dx, dz, plaster)
plane((-.775, .42, -.99), (1.55, 0, 0), (0, 0, .82), slate, True)
mesh = bpy.data.meshes.new('Receivers')
mesh.from_pydata(vertices, [], faces)
layer = mesh.uv_layers.new()
for i, uv in enumerate(uvs):
    layer.data[i].uv = uv
for i, material in enumerate(materials):
    mesh.materials.append(material)
    mesh.polygons[i].material_index = i
receiver = bpy.data.objects.new('Receivers', mesh)
scene.collection.objects.link(receiver)


def light(kind, at, aim, watts, size):
    data = bpy.data.lights.new(kind, kind)
    obj = bpy.data.objects.new(kind, data)
    scene.collection.objects.link(obj)
    obj.location = t2b(*at)
    obj.rotation_euler = (t2b(*aim) - obj.location).to_track_quat('-Z', 'Y').to_euler()
    if kind == 'SUN':
        data.angle = .04
    elif kind == 'AREA':
        data.shape = 'RECTANGLE'
        data.size, data.size_y = size
    else:
        data.shadow_soft_size = size
        if kind == 'SPOT':
            data.spot_size = math.pi * .88
            data.spot_blend = .72
    return data, watts


groups = [
    [light('SUN', (1.96, 3.42, -5.02), (-.15, .35, -.35), 5.6, 0)],
    [light('AREA', (0, 1.47, -1.86), (0, 1.47, 0), 150, (3.58, 2.71))],
    [light('SPOT', (-1.24, 1.18, -.18), (.05, .36, -.58), 36, .105)],
    [light('AREA', (1.89, 1.48, .19), (0, 1.48, .19), 38, (1.17, 2.7)),
     light('POINT', (-1.38, .46, 1.30), (0, 0, 0), 7, .085)],
]
bpy.ops.object.select_all(action='DESELECT')
receiver.select_set(True)
bpy.context.view_layer.objects.active = receiver
atlas = np.empty((COUNT, SIZE, SIZE, 4), dtype=np.uint8)
pixels = np.empty(COUNT * SIZE * SIZE * 4, dtype=np.float32)
for index in range(4):
    for group_id, group in enumerate(groups):
        for emitter, power in group:
            emitter.energy = power if group_id == index else 0
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'INDIRECT'}, use_clear=True, margin=0)
    image.pixels.foreach_get(pixels)
    value = pixels.reshape(COUNT, SIZE, SIZE, 4)[..., :3] @ np.array([.2126, .7152, .0722])
    # Small separable reconstruction filter. Never mix adjacent receiver islands.
    for axis in (1, 2):
        value = .5 * value + .25 * (np.take(value, np.maximum(np.arange(SIZE)-1, 0), axis=axis)
                                   + np.take(value, np.minimum(np.arange(SIZE)+1, SIZE-1), axis=axis))
    print('Transport', index, 'mean per receiver', value.mean(axis=(1, 2)), 'max', value.max(), flush=True)
    if not np.isfinite(value).all() or value.max() < .001:
        raise RuntimeError('Invalid bake')
    atlas[..., index] = np.rint(np.sqrt(np.clip(value * .5, 0, 1)) * 255)
OUTPUT.write_bytes(atlas.tobytes())
