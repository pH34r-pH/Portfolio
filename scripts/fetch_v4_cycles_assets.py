#!/usr/bin/env python3
"""
Fetches CC0 Public Domain V4 Photorealism Assets:
  1. Full-res 4K CC0 Nishi-Shinjuku Day & Night high-rise window photography
     (matching Tokyo corporate skyline & street level below!)
  2. Real Poly Haven CC0 3D photogrammetry/sculpted .blend models + textures
     into a local scratch cache for Blender 4.2 Cycles scene assembly & baking:
       - desk_lamp_arm_01 (articulated executive architect desk lamp)
       - coast_rocks_01 (real photogrammetry volcanic zen garden rocks)
       - fir_sapling (real pine twigs/needles & bark for sculpted bonsai)
       - throw_pillows_01 (real cloth-folded cushions)
       - book_encyclopedia_set_01 (real curved-spine hardcover books)
       - ceramic_pot (real glazed ceramic vessel)
  3. Three.js r186 GLTFLoader.js vendored cleanly alongside three.module.js.
"""

import json
import os
import urllib.parse
import urllib.request
from pathlib import Path
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_V4_DIR = REPO_ROOT / "site" / "experimental" / "assets" / "v4"
MODEL_CACHE = Path(r"C:\Users\tyler\.t3\tools\v4_polyhaven_models")
VENDOR_THREE = REPO_ROOT / "site" / "assets" / "vendor" / "three@0.186.1"

UA = {"User-Agent": "PortfolioV4CyclesBuilder/1.0"}


def fetch_bytes(url: str) -> bytes:
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as resp:
        return resp.read()


def download_file(url: str, dest: Path):
    if dest.exists() and dest.stat().st_size > 1024:
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    data = fetch_bytes(url)
    dest.write_bytes(data)
    print(f"  [DL] {dest.name} ({len(data) / 1024:.1f} KB)")


def vendor_gltf_loader():
    files = [
        ("loaders/GLTFLoader.js", "GLTFLoader.js"),
        ("utils/BufferGeometryUtils.js", "BufferGeometryUtils.js"),
        ("utils/SkeletonUtils.js", "SkeletonUtils.js"),
    ]
    for remote_rel, local_name in files:
        dest = VENDOR_THREE / local_name
        url = f"https://cdn.jsdelivr.net/npm/three@0.186.1/examples/jsm/{remote_rel}"
        src = fetch_bytes(url).decode("utf-8")
        src = src.replace("from 'three';", "from './three.module.js';")
        src = src.replace('from "three";', "from './three.module.js';")
        src = src.replace("../utils/BufferGeometryUtils.js", "./BufferGeometryUtils.js")
        src = src.replace("../utils/SkeletonUtils.js", "./SkeletonUtils.js")
        dest.write_text(src, encoding="utf-8")
        print(f"[OK] Vendored {local_name} ({len(src) / 1024:.1f} KB)")


def download_shinjuku_plates():
    OUT_V4_DIR.mkdir(parents=True, exist_ok=True)
    plates = [
        (
            "File:Skyscrapers in Nishi-Shinjuku - Shinjuku i-land Tower, Shinjuku Mitsui Building, Shinjuku Sumitomo Building - view from Hyatt Regency Tokyo Building (2016-05-16 by panayota @Pixabay 2190027).jpg",
            "shinjuku_day.webp",
        ),
        (
            "File:Skyscrapers in Nishi-Shinjuku at night - Shinjuku Mitsui Building, Shinjuku Sumitomo Building - view from Hyatt Regency Tokyo Building (2016-05-18 by panayota @Pixabay 2190035).jpg",
            "shinjuku_night.webp",
        ),
    ]
    for title, out_name in plates:
        out_path = OUT_V4_DIR / out_name
        if out_path.exists() and out_path.stat().st_size > 100_000:
            print(f"[OK] {out_name} already exists ({out_path.stat().st_size / 1024:.0f} KB)")
            continue
        api = (
            "https://commons.wikimedia.org/w/api.php?action=query&titles="
            + urllib.parse.quote(title)
            + "&prop=imageinfo&iiprop=url&iiurlwidth=3840&format=json"
        )
        data = json.loads(fetch_bytes(api))
        page = next(iter(data["query"]["pages"].values()))
        img_url = page["imageinfo"][0].get("thumburl") or page["imageinfo"][0]["url"]
        tmp_jpg = MODEL_CACHE / (out_name + ".jpg")
        download_file(img_url, tmp_jpg)
        im = Image.open(tmp_jpg).convert("RGB")
        # Resize cleanly to crisp 3200px width (ultra-sharp 4K-class plate on S26 Ultra & desktop!)
        if im.width > 3200:
            nh = int(im.height * 3200 / im.width)
            im = im.resize((3200, nh), Image.Resampling.LANCZOS)
        im.save(out_path, "WEBP", quality=92, method=4)
        print(f"[OK] Saved {out_name}: {im.size[0]}x{im.size[1]} ({out_path.stat().st_size / 1024:.0f} KB)")


def download_polyhaven_models():
    models = [
        "desk_lamp_arm_01",
        "coast_rocks_01",
        "fir_sapling",
        "throw_pillows_01",
        "book_encyclopedia_set_01",
        "ceramic_pot",
    ]
    for name in models:
        m_dir = MODEL_CACHE / name
        m_dir.mkdir(parents=True, exist_ok=True)
        info = json.loads(fetch_bytes(f"https://api.polyhaven.com/files/{name}"))
        # Download 1k gltf + its included bin & textures (fastest & cleanest for Blender import!)
        gltf_entry = info.get("gltf", {}).get("1k", {}).get("gltf")
        if not gltf_entry:
            print(f"[WARN] No gltf 1k for {name}")
            continue
        main_url = gltf_entry["url"]
        main_dest = m_dir / f"{name}_1k.gltf"
        download_file(main_url, main_dest)
        for rel_path, inc in gltf_entry.get("include", {}).items():
            inc_dest = m_dir / rel_path
            download_file(inc["url"], inc_dest)
        print(f"[OK] Cached CC0 model: {name}")


if __name__ == "__main__":
    vendor_gltf_loader()
    download_shinjuku_plates()
    download_polyhaven_models()
    print("ALL V4 ASSETS READY.")
