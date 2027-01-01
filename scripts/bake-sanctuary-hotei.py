"""Make the Sanctuary carving from Tyler Jackson's Laughing Buddha Statue, CC BY 4.0.

Usage: python scripts/bake-sanctuary-hotei.py path/to/b11667.glb
Requires numpy, scipy, trimesh, fast-simplification and embreex. See design/sanctuary-hardware.md.
"""
import gzip
import hashlib
from pathlib import Path
import struct
import sys

import numpy as np
from embreex.mesh_construction import TriangleMesh
from embreex.rtcore_scene import EmbreeScene
from scipy.spatial import cKDTree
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
    mesh.apply_translation(-mesh.bounds.mean(axis=0))
    mesh.vertices[:, 1] -= mesh.bounds[0, 1]
    mesh.vertices[:, 1] = np.maximum(0, mesh.vertices[:, 1] - 1.25)
    mesh.update_faces(mesh.nondegenerate_faces(height=.002))
    mesh.remove_unreferenced_vertices()
    mesh.apply_scale(198 / mesh.extents[1])
    return mesh


def aperture(mesh):
    # Trace the *full* scan, including fine undercuts that disappear in the
    # mobile mesh. A cosine-distributed disk samples one hemisphere per
    # vertex. Batches bound temporary memory independently of mesh size.
    scene = EmbreeScene()
    TriangleMesh(scene, np.asarray(mesh.vertices, 'f'), np.asarray(mesh.faces, 'i'))
    count = 512
    i = np.arange(count)
    radius = np.sqrt((i + .5) / count)
    theta = np.pi * (3 - np.sqrt(5)) * i
    disk = np.stack([radius * np.cos(theta), radius * np.sin(theta),
                     np.sqrt(1 - radius**2)]).astype('f')
    visible = np.empty(len(mesh.vertices))
    for start in range(0, len(visible), 1024):
        rows = slice(start, start + 1024)
        n = np.asarray(mesh.vertex_normals[rows], 'f')
        seed = np.eye(3, dtype='f')[np.abs(n).argmin(axis=1)]
        tangent = np.cross(n, seed)
        tangent /= np.maximum(1.e-6, np.linalg.norm(tangent, axis=1, keepdims=True))
        axes = np.stack([tangent, np.cross(n, tangent), n], axis=2)
        rays = np.ascontiguousarray((axes @ disk).transpose(0, 2, 1))
        pos = np.asarray(mesh.vertices[rows], 'f') + .045 * n
        hit = scene.run(pos.repeat(count, axis=0), rays.reshape(-1, 3), query='DISTANCE')
        # Only local form belongs in the bake. Let room lighting and the
        # moving key account for distant occluders.
        visible[rows] = (1 - np.exp(-hit.reshape(-1, count) / 32)).mean(axis=1)
    return .24 + .76 * visible


def reduce_scan(scan):
    mesh = scan.simplify_quadric_decimation(face_count=126000)
    mesh.vertices[:, 1] = np.maximum(0, mesh.vertices[:, 1])
    mesh.update_faces(mesh.nondegenerate_faces(height=.002))
    mesh.remove_unreferenced_vertices()
    # Retained vertices keep their samples. Interpolate only the points
    # relocated by the quadric simplifier, favouring the same side of a lip.
    distance, index = cKDTree(scan.vertices).query(mesh.vertices, k=4)
    normals = scan.vertex_normals[index]
    alignment = np.einsum('ijk,ik->ij', normals, mesh.vertex_normals)
    weights = np.maximum(.01, alignment)**2 / (distance**2 + 1.e-6)
    opening = np.average(aperture(scan)[index], axis=1, weights=weights)
    mesh.vertices[:, 1] -= mesh.bounds[0, 1]
    mesh.apply_scale(198 / mesh.extents[1])
    opening *= .52 + .48 * np.minimum(mesh.vertices[:, 1] / 4, 1)
    return mesh, opening


def pack(mesh, opening):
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
    ao = np.rint(opening[order] * 255).astype('u1')
    assert len(v) < 65536
    return b''.join([struct.pack('<4sII', b'HOT1', len(v), len(index)),
                     v.tobytes(), np.diff(index, prepend=0).astype('<u2').tobytes(), ao.tobytes()])


if __name__ == '__main__':
    figure, access = reduce_scan(carve(Path(sys.argv[1])))
    OUT.write_bytes(gzip.compress(pack(figure, access), mtime=0))
    print(len(figure.faces), 'faces', figure.extents, 'mm', OUT.stat().st_size, 'bytes')
