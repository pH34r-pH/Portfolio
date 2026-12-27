# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["usd-core==26.11", "meshoptimizer==0.2.30a0", "numpy==2.5.5", "pillow==13.0.0"]
# ///
"""uv run scripts/bake-sanctuary-teapot.py

Adapted from NVIDIA's dishware_teaPot_taiwaneseCeramic_a01, CC BY 4.0.
https://huggingface.co/datasets/nvidia/simready-assets/tree/main/dishware_teaPot_taiwaneseCeramic_a01
https://creativecommons.org/licenses/by/4.0/
Triangulate the actual rendered meshes, preserve face UVs and custom normals,
reduce triangle counts per part and repack the three shared maps for web use.
No simulation payloads, collision proxies, USD reader or network calls in the app.
"""
from ctypes import POINTER, c_float, c_size_t, c_ubyte
import gzip
import hashlib
from pathlib import Path
import struct
from urllib.request import urlopen

import meshoptimizer as meshopt
from meshoptimizer.simplifier import lib
import numpy as np
from PIL import Image
from pxr import Sdf, Usd, UsdGeom


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "target/simready-inspect/teapot"
OUTPUT = ROOT / "site/experimental/assets/teapot"
REVISION = "c87614185fef57102b9c9dc1d44b5fa7a2a5d844"
URL = (f"https://huggingface.co/datasets/nvidia/simready-assets/resolve/{REVISION}/"
       "dishware_teaPot_taiwaneseCeramic_a01/simready_usd/")
TEXTURE = "Textures/t_teaPot_taiwanese_ceramic_a01_"
FILES = {
    "payloads/geometries.usd": "7f13a89585de5f29a7f72cde5fde315e2ade4d4744d168514c74698d3393e337",
    "payloads/base.usda": "f6fe8081136efeb632fa68db7511667ba8d813d07e5b438d95ae530ecb34bbcc",
    TEXTURE + "alb.png": "ebcab765249c469aac904a6829ca8b369146a6552a28d1947bfabc9101f97c68",
    TEXTURE + "nor.png": "1abaf18fa5835e7dc7c211b09670c741883222bbada1ffb545f1201e52e67b52",
    TEXTURE + "orm.png": "32e013f5104486da75b245aa45d174f5a22de4f5c19ed0fae8c3542a13dd1e73",
}


def source(name):
    path = SOURCE / Path(name).name
    if not path.is_file():
        with urlopen(URL + name, timeout=120) as response:
            data = response.read()
    else:
        data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != FILES[name]:
        raise ValueError(f"Source mismatch for {name}")
    if not path.is_file():
        path.write_bytes(data)
    return str(path)


def triangles(mesh):
    counts = np.asarray(mesh.GetFaceVertexCountsAttr().Get())
    if not np.isin(counts, (3, 4)).all() or mesh.GetOrientationAttr().Get() != "rightHanded":
        raise ValueError("Expected right-handed triangles and quads")
    start = np.cumsum(counts) - counts
    return np.vstack((start[:, None] + [0, 1, 2], start[counts == 4, None] + [0, 2, 3]))


def corners(mesh, offset):
    # Only translations are authored on these three rigid pieces in base.usda.
    # Convert Z up to Y up, retaining physical metres and winding.
    points = np.asarray(mesh.GetPointsAttr().Get()) + np.asarray(offset, dtype="f")
    normal = np.asarray(mesh.GetNormalsAttr().Get())
    uv = np.asarray(UsdGeom.PrimvarsAPI(mesh).GetPrimvar("st").ComputeFlattened())
    indices = np.asarray(mesh.GetFaceVertexIndicesAttr().Get())
    basis = [1, 1, -1]
    attrs = np.column_stack((points[indices][:, [0, 2, 1]] * basis, normal[:, [0, 2, 1]] * basis, uv))
    return np.unique(attrs.astype("f"), axis=0, return_inverse=True)


# meshoptimizer 0.2.30a0 ships this wrapper without an ABI declaration.
# Extend the typed simplify signature with attribute and vertex-lock inputs.
if lib.meshopt_simplifyWithAttributes.argtypes is None:
    simple = lib.meshopt_simplify.argtypes
    extra = [POINTER(c_float), c_size_t, POINTER(c_float), c_size_t, POINTER(c_ubyte)]
    lib.meshopt_simplifyWithAttributes.argtypes = simple[:6] + extra + simple[6:]
    lib.meshopt_simplifyWithAttributes.restype = c_size_t


def reduce_part(mesh, offset, budget):
    attrs, ids = corners(mesh, offset)
    indices = ids.reshape(-1)[triangles(mesh)].ravel().astype("uint32")
    reduced = np.empty_like(indices)
    # Meshoptimizer treats UV splits as seams. Weight the visible normals
    # as well, to keep the rolled lip and plaited handle under moving light.
    count = meshopt.simplify_with_attributes(
        reduced, indices, attrs[:, :3].copy(), attrs[:, 3:].copy(),
        np.array([.004, .004, .004, .08, .08], dtype="f"),
        target_index_count=budget * 3, target_error=.005)
    ordered = np.empty(count, dtype="uint32")
    meshopt.optimize_vertex_cache(ordered, reduced[:count], vertex_count=len(attrs))
    packed = np.empty_like(attrs)
    used = meshopt.optimize_vertex_fetch(packed, ordered, attrs)
    print(f"{mesh.GetPrim().GetName()}: {len(indices)//3} -> {count//3} triangles, {used} vertices")
    return packed[:used], ordered


def pack():
    stage = Usd.Stage.Open(source("payloads/geometries.usd"))
    base = Sdf.Layer.FindOrOpen(source("payloads/base.usda"))
    vertices, indices = [], []
    for part, budget in [("handle", 6800), ("body", 11000), ("cap", 3200)]:
        name = f"{part}_01_mesh_00"
        mesh = UsdGeom.Mesh.Get(stage, f"/Geometries/{name}/{name}")
        offset = base.GetAttributeAtPath(f"/RootNode/Geometry/{part}_01_obj_00.xformOp:translate").default
        points, faces = reduce_part(mesh, offset, budget)
        indices.append(faces + sum(map(len, vertices)))
        vertices.append(points)
    v, i = np.vstack(vertices), np.concatenate(indices)
    v[:, 1] -= v[:, 1].min()
    if len(v) >= 65536 or v[:, :3].max() > .32 or v[:, 6:].min() < 0 or v[:, 6:].max() > 1:
        raise ValueError("Teapot exceeds quantization range")
    # Delta-code each component stream separately for gzip. Keep the source
    # normals across UV seams rather than recomputing them from the reduced mesh.
    header = struct.pack("<4sII", b"TEA1", len(v), len(i))
    scaled = v * [100000, 100000, 100000, 32767, 32767, 32767, 65535, 65535]
    raw = np.concatenate((scaled.round().T.ravel(), i)).astype("<u2")
    raw[1:] -= raw[:-1].copy()
    data = gzip.compress(header + raw.tobytes(), compresslevel=9, mtime=0)
    (OUTPUT / "pot.bin").write_bytes(data)
    print(f"Foot and bounds: {v[:, :3].min(0)} to {v[:, :3].max(0)}")


def textures():
    with Image.open(source(TEXTURE + "alb.png")) as base:
        base.resize((2048, 2048), Image.Resampling.LANCZOS).save(OUTPUT / "paint.webp", quality=92, method=6)
    with Image.open(source(TEXTURE + "nor.png")) as normal:
        # Apply the authored OmniPBR flip_tangent_v, and renormalise after
        # shrinking. Lossless coding avoids YUV bleed between normal axes.
        n = np.asarray(normal.resize((1024, 1024)), dtype="f") - 127.5
        n[:, :, 1] *= -1
        n *= 127.5 / np.maximum(1, np.linalg.norm(n, axis=2, keepdims=True))
        n = np.clip(np.round((n + 127.5) / 4) * 4, 0, 255).astype("uint8")
        Image.fromarray(n).save(OUTPUT / "normal.webp", lossless=True, method=6)
    with Image.open(source(TEXTURE + "orm.png")) as orm:
        # The blue channel isolates the narrow gold fillets. Keep its edges
        # independent from the green roughness and red ambient visibility.
        a = np.asarray(orm.resize((1024, 1024)), dtype="f")
        a = np.minimum(np.round(a / [4, 2, 4]) * [4, 2, 4], 255).astype("uint8")
        Image.fromarray(a).save(OUTPUT / "orm.webp", lossless=True, method=6)


if __name__ == "__main__":
    SOURCE.mkdir(parents=True, exist_ok=True)
    OUTPUT.mkdir(parents=True, exist_ok=True)
    pack()
    textures()
