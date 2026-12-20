"""Make the Sanctuary carving from Tyler Jackson's Laughing Buddha Statue, CC BY 4.0.

Usage: python scripts/bake-sanctuary-hotei.py path/to/b11667.glb
Requires numpy, scipy, trimesh and fast-simplification. See design/sanctuary-hardware.md.
"""
import gzip
import hashlib
from pathlib import Path
import struct
import sys

import numpy as np
from scipy.ndimage import maximum_filter
import trimesh

SOURCE = '75b3f4b43779dd0ab30d520f2dc4c4839849583a9032ef5fe6a94de5f556ce77'
OUT = Path(__file__).resolve().parents[1] / 'site/experimental/assets/hotei.bin'


def carve(path):
    if hashlib.sha256(path.read_bytes()).hexdigest() != SOURCE:
        raise ValueError('Expected the Objaverse b11667c8a9bb4332967f2fcf07ba581a GLB')
    mesh = trimesh.load_scene(path).to_mesh()
    mesh.merge_vertices(merge_tex=True, merge_norm=True)
    mesh.apply_translation(-mesh.bounds.mean(axis=0))
    mesh.apply_scale(198 / mesh.extents[1])
    # Smooth the scan noise without erasing the beading, eyes or fingers.
    trimesh.smoothing.filter_taubin(mesh, lamb=.43, nu=.47, iterations=4)
    mesh = mesh.simplify_quadric_decimation(face_count=92000)
    mesh.apply_translation(-mesh.bounds.mean(axis=0))
    mesh.vertices[:, 1] -= mesh.bounds[0, 1]
    mesh.vertices[:, 1] = np.maximum(0, mesh.vertices[:, 1] - 1.25)
    mesh.update_faces(mesh.nondegenerate_faces(height=.002))
    mesh.remove_unreferenced_vertices()
    mesh.apply_scale(198 / mesh.extents[1])
    return mesh


def aperture(mesh):
    # Project many directions through the high-density surface. Estimate
    # cosine-weighted accessibility of the grain in the robe's crevices.
    pos = mesh.vertices - mesh.bounds.mean(axis=0)
    normals = mesh.vertex_normals
    total = np.zeros(len(pos))
    visible = np.zeros(len(pos))
    size, count = 256, 128
    for i in range(count):
        h = 2 * (i + .5) / count - 1
        theta = 2.399963 * i
        axis = np.array([np.sin(theta), 0., np.cos(theta)])
        ray = np.sqrt(1 - h * h) * axis + np.array([0, h, 0])
        right = np.array([axis[2], 0, -axis[0]])
        u, v, d = (pos @ np.array([right, np.cross(right, ray), ray]).T).T
        x, y = np.rint([u, v]).astype(int).clip(-128, 127) + 128
        z = np.full((size, size), -np.inf)
        np.maximum.at(z, (x, y), d)
        depth = maximum_filter(z, size=3)[x, y] - d
        energy = np.maximum(0, normals @ ray)
        visible += energy * np.clip(1 - (depth - 1.8) * .55, 0, 1)
        total += energy
    opening = visible / np.maximum(.01, total)
    return (.24 + .76 * opening) * (.52 + .48 * np.minimum(mesh.vertices[:, 1] / 4, 1))


def pack(mesh):
    # Store 0.01 mm coordinates and accessibility. Order indices by first
    # occurrence and delta-code them before compression. No source photos.
    xyz = np.rint((mesh.triangles_center - mesh.bounds[0]) * 4).astype(int)
    morton = sum(((xyz[:, a] >> bit) & 1) << (bit * 3 + a)
                 for a in range(3) for bit in range(10))
    raw = mesh.faces[morton.argsort()].ravel()
    _, first, inverse = np.unique(raw, return_index=True, return_inverse=True)
    order = first.argsort()
    index = order.argsort()[inverse]
    v = np.rint(mesh.vertices[order] * 100).astype('<i2')
    ao = np.rint(aperture(mesh)[order] * 255).astype('u1')
    assert len(v) < 65536
    return b''.join([struct.pack('<4sII', b'HOT1', len(v), len(index)),
                     v.tobytes(), np.diff(index, prepend=0).astype('<u2').tobytes(), ao.tobytes()])


if __name__ == '__main__':
    figure = carve(Path(sys.argv[1]))
    OUT.write_bytes(gzip.compress(pack(figure), mtime=0))
    print(len(figure.faces), 'faces', figure.extents, 'mm', OUT.stat().st_size, 'bytes')
