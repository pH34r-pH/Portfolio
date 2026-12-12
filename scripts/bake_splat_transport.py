"""Transfer surface properties and trace light visibility onto the final SPZ.

blender -b --factory-startup --python-exit-code 1 -P scripts/bake_splat_transport.py -- <master> <spz> <output>
Uses the same Three.js world coordinates as the live scene, without a camera.
"""
import argparse
import gzip
import json
import math
from pathlib import Path
import struct
import sys

import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from redwood_master import read_batch, SURFACE


def centers(path):
    # Decode *after* pruning and packing. Neither the PLY order nor its count
    # necessarily survives the transcoder. Only the positions are needed.
    with gzip.open(path, 'rb') as f:
        magic, version, count, _, bits, _, _ = struct.unpack('<4sIIBBBB', f.read(16))
        if magic != b'NGSP' or version != 3 or count == 0 or bits > 23:
            raise ValueError('Expected SPZ v3 in the application coordinate system')
        a = np.frombuffer(f.read(9 * count), np.uint8).reshape(count, 3, 3).astype(np.int32)
    xyz = a[:, :, 0] + (a[:, :, 1] << 8) + (a[:, :, 2] << 16)
    xyz[xyz >= 0x800000] -= 0x1000000
    return np.ascontiguousarray(xyz / (1 << bits), dtype='<f4')


def optical_codes(kind, uv, rgb, indices):
    # RGS1 stores the diffuse transmission fraction in units of 1/60.
    # The shoot wood shares a draw with the needles, as do fern stems
    # with pinnae. Keep their shadowing opaque in the packed model.
    _, _, rough, transmit = SURFACE[kind]
    code = round(rough * 15) | (round(transmit * 60) << 4)
    result = np.full(len(indices), code, np.uint8)
    if kind in ("needles", "fern"):
        blade = uv[:, 1] >= 0 if kind == "needles" else uv[:, 0] > .5
        living = rgb[:, 1] > rgb[:, 0]
        tissue = (blade & living)[indices].any(axis=1)
        result[~tissue] = round(.76 * 15)
    if kind == "bark":
        # Outer grey cork scatters more broadly than recently split fibre.
        worn = (rgb[:, 2] / np.maximum(rgb[:, 0], 1.e-6))[indices].mean(axis=1)
        result[:] = np.rint(12 + 3 * np.clip(worn, 0, 1)).astype(np.uint8)
    return result


def geometry(folder):
    xyz, faces, materials, values = [], [], [], []
    offset = 0
    for entry in json.loads((folder / 'manifest.json').read_text()):
        pos, rgb, uv, indices = read_batch(folder, entry)
        indices = indices.reshape(-1, 3)
        xyz.append(pos)
        faces.append(indices + offset)
        offset += len(pos)
        materials.append(optical_codes(entry['kind'], uv, rgb, indices))
        # Encode a diffuse luminance prior in addition to fitted RGB and SH.
        luma = rgb @ np.array([.2126, .7152, .0722], np.float32)
        values.append(np.sqrt(luma[indices].mean(axis=1).clip(0, 1)) * 255)
    tree = BVHTree.FromPolygons(np.concatenate(xyz).tolist(), np.concatenate(faces).tolist(),
                                all_triangles=True)
    return tree, np.concatenate(materials), np.rint(np.concatenate(values)).astype(np.uint8)


def oct_normal(n):
    x, y, z = n / max(1e-9, abs(n.x) + abs(n.y) + abs(n.z))
    if z < 0:
        x, y = math.copysign(1 - abs(y), x), math.copysign(1 - abs(x), y)
    return round(127.5 * (1 + x)), round(127.5 * (1 + y))


def sunlight(hour):
    az = (hour - 11) * .207
    el = (hour - 5.5) * math.pi / 14.5
    return Vector((4.86 * math.sin(az) + .15, .83 + 2.24 * math.sin(el), -4.67)).normalized()


def disc(direction, radius):
    u = direction.orthogonal().normalized() * radius
    v = direction.cross(u)
    return tuple((direction + delta).normalized() for delta in (u, -u, v, -v))


def sky_samples():
    for i in range(10):
        y = (i + .5) / 10
        angle = 2.399963 * i
        r = math.sqrt(1 - y * y)
        yield Vector((r * math.cos(angle), y, r * math.sin(angle)))


def trace(points, tree, materials, luma):
    sky = list(sky_samples())
    beams = [disc(sunlight(h), .007) for h in (6.5, 9, 11, 13, 17.5)]
    lamp = Vector((-1.24, 1.18, -.18))
    data = np.empty((len(points), 8), np.uint8)
    # Transfer the material and geometric normal at the closest point on
    # the actual surface. Gaussian covariance alone has no outward sign.
    def visible(direction, limit):
        hit = tree.ray_cast(p + direction * .00048, direction, limit)[2]
        if hit is None:
            return 1.
        return (int(materials[hit]) >> 4) / 60

    for i, xyz in enumerate(points):
        p, n, face, _ = tree.find_nearest(Vector(xyz))
        if p is None or n.length < .5:
            raise ValueError(f'No usable surface at Gaussian {i}')
        x, y = oct_normal(n)
        reach = sum(visible(d, .6) for d in sky)
        local = lamp - p
        distance = local.length
        sources = beams + [disc(local.normalized(), .048 / distance)]
        exposure = [round(3.75 * sum(visible(d, 1.2 if j < 5 else distance) for d in rays))
                    for j, rays in enumerate(sources)]
        data[i] = (x, y, materials[face], round(reach * 255 / len(sky)),
                   exposure[0] | exposure[1] << 4, exposure[2] | exposure[3] << 4,
                   exposure[4] | exposure[5] << 4, luma[face])
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ('master', 'spz', 'out'):
        parser.add_argument(key, type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
    points = centers(args.spz)
    tree, materials, values = geometry(args.master.resolve())
    data = trace(points, tree, materials, values)
    if np.mean((data[:, 4] & 15) != (data[:, 6] & 15)) < .08:
        raise ValueError('No directional response in fitted model')
    # Four landmarks let the client reject unrelated or re-ordered files.
    probes = points[[0, len(points)//3, 2*len(points)//3, -1]]
    header = struct.pack('<4sI', b'RGS1', len(points)) + probes.tobytes()
    args.out.write_bytes(header + data.tobytes())
    print('Transport', len(points), 'Gaussians, bytes', args.out.stat().st_size,
          'mean skylight', round(float(data[:, 3].mean()) / 255, 3), flush=True)


if __name__ == '__main__':
    main()
