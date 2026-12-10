"""Fetch & Prepare Real CC0 Photogrammetry PBR Material Sets & 4K Sky/City Panoramas for V3.

All downloaded assets are CC0 (Public Domain) from Poly Haven (https://polyhaven.com/license).
Converts 2K scanned albedo/normal/roughness maps and 2K–4K sky/city panoramas into
color-calibrated WebP textures under site/experimental/assets/textures_v3/.
"""

from __future__ import annotations

import io
import json
import math
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

OUT_DIR = Path(__file__).resolve().parents[1] / "site" / "experimental" / "assets" / "textures_v3"
UA = {"User-Agent": "Portfolio-V3-Photoreal-Asset-Pipeline/1.0"}


def fetch_json(url: str) -> dict:
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=25) as r:
        return json.loads(r.read())


def fetch_image(url: str) -> Image.Image:
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=45) as r:
        data = r.read()
    return Image.open(io.BytesIO(data))


def pick_url(files_json: dict, map_keys: list[str], res_pref: list[str] = ["4k", "2k", "1k"]) -> str | None:
    for mk in map_keys:
        if mk not in files_json:
            continue
        node = files_json[mk]
        for res in res_pref:
            if res not in node:
                continue
            fmt_node = node[res]
            for ext in ("jpg", "png"):
                if ext in fmt_node and "url" in fmt_node[ext]:
                    return fmt_node[ext]["url"]
    return None


def save_webp(img: Image.Image, name: str, quality: int = 88) -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    img.save(OUT_DIR / name, format="WEBP", quality=quality, method=5)
    sz = (OUT_DIR / name).stat().st_size / 1024.0
    print(f"  saved {name:34s} ({img.size[0]}x{img.size[1]}, {sz:6.1f} KB)")


def process_material(
    slug: str,
    prefix: str,
    size: int = 1024,
    tint: tuple[float, float, float] | None = None,
    contrast: float = 1.0,
    brightness: float = 1.0,
    sat: float = 1.0,
) -> None:
    print(f"Fetching CC0 material: {slug} -> {prefix}_*")
    files = fetch_json(f"https://api.polyhaven.com/files/{slug}")

    diff_url = pick_url(files, ["Diffuse", "diffuse", "albedo", "Color"])
    nor_url = pick_url(files, ["nor_gl", "Normal"])
    rough_url = pick_url(files, ["Rough", "roughness", "arm"])

    if diff_url:
        img = fetch_image(diff_url).convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
        if sat != 1.0:
            img = ImageEnhance.Color(img).enhance(sat)
        if contrast != 1.0:
            img = ImageEnhance.Contrast(img).enhance(contrast)
        if brightness != 1.0:
            img = ImageEnhance.Brightness(img).enhance(brightness)
        if tint is not None:
            arr = np.asarray(img, dtype=np.float32)
            arr[:, :, 0] *= tint[0]
            arr[:, :, 1] *= tint[1]
            arr[:, :, 2] *= tint[2]
            img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGB")
        save_webp(img, f"{prefix}_albedo.webp", 92)

    if nor_url:
        img = fetch_image(nor_url).convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
        save_webp(img, f"{prefix}_normal.webp", 92)

    if rough_url:
        img = fetch_image(rough_url)
        # If ARM packed (AO=R, Rough=G, Metal=B), extract G channel cleanly
        if img.mode in ("RGB", "RGBA") and "arm" in rough_url.lower():
            img = img.split()[1]
        else:
            img = img.convert("L")
        img = img.resize((size, size), Image.Resampling.LANCZOS)
        save_webp(img, f"{prefix}_roughness.webp", 88)


def fetch_hdri_panorama(slug: str, out_name: str, width: int = 2048) -> None:
    print(f"Fetching CC0 panorama: {slug} -> {out_name}")
    files = fetch_json(f"https://api.polyhaven.com/files/{slug}")
    # Poly Haven provides a tonemapped JPG equirectangular backplate alongside EXR/HDR!
    url = None
    if "tonemapped" in files and "url" in files["tonemapped"]:
        url = files["tonemapped"]["url"]
    elif "hdri" in files:
        for res in ("4k", "2k", "1k"):
            if res in files["hdri"] and "jpg" in files["hdri"][res]:
                url = files["hdri"][res]["jpg"]["url"]
                break
    if not url:
        # Fallback: inspect top-level keys for any jpg preview/backplate
        for v in files.values():
            if isinstance(v, dict) and "url" in v and str(v["url"]).endswith(".jpg"):
                url = v["url"]
                break
    if not url:
        print(f"  WARN: no tonemapped jpg found for {slug}; keys={list(files.keys())}")
        return
    img = fetch_image(url).convert("RGB")
    height = width // 2
    img = img.resize((width, height), Image.Resampling.LANCZOS)
    save_webp(img, out_name, 88)


def bake_raked_photographic_sand() -> None:
    """Fuse real CC0 scanned coast_sand_01 with sculpted karesansui zen rake grooves!"""
    print("Fusing real scanned sand with karesansui raked zen garden grooves...")
    files = fetch_json("https://api.polyhaven.com/files/coast_sand_01")
    diff_url = pick_url(files, ["Diffuse"])
    size = 2048
    sand_img = fetch_image(diff_url).convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
    sand_img = ImageEnhance.Color(sand_img).enhance(0.28)
    sand_img = ImageEnhance.Brightness(sand_img).enhance(1.22)
    base_rgb = np.asarray(sand_img, dtype=np.float32)

    u = np.linspace(0, 1, size, endpoint=False, dtype=np.float32)
    x, y = np.meshgrid(u, u)
    wave_y = y + 0.022 * np.sin(x * 2 * math.pi * 2.0)
    par = np.sin(wave_y * 2 * math.pi * 32.0) * 0.5 + 0.5
    r1 = np.hypot((x - 0.34) * 1.15, (y - 0.36))
    r2 = np.hypot((x - 0.66) * 1.15, (y - 0.56))
    ring1 = np.sin(r1 * 2 * math.pi * 24.0) * 0.5 + 0.5
    ring2 = np.sin(r2 * 2 * math.pi * 24.0) * 0.5 + 0.5
    m1 = np.clip((0.23 - r1) / 0.06, 0.0, 1.0)
    m2 = np.clip((0.19 - r2) / 0.06, 0.0, 1.0)
    rake = np.power(np.clip(par * (1.0 - np.maximum(m1, m2)) + ring1 * m1 * (1.0 - m2) + ring2 * m2, 0.0, 1.0), 0.8)

    ao = 0.78 + 0.24 * rake
    albedo = np.clip(base_rgb * ao[:, :, None], 0, 255).astype(np.uint8)
    save_webp(Image.fromarray(albedo, mode="RGB"), "sand_albedo.webp", 90)

    # Height to soft natural normal
    lum = np.mean(base_rgb, axis=-1) / 255.0
    h = rake * 0.72 + lum * 0.28
    gx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 2.4
    gy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 2.4
    nx, ny, nz = -gx, -gy, np.ones_like(h)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    n_rgb = np.clip(np.stack([nx * inv * 0.5 + 0.5, ny * inv * 0.5 + 0.5, nz * inv * 0.5 + 0.5], axis=-1) * 255.0, 0, 255).astype(np.uint8)
    save_webp(Image.fromarray(n_rgb, mode="RGB"), "sand_normal.webp", 90)


def bake_bonsai_needle_cluster(size: int = 512) -> None:
    """High-resolution alpha-cutout Japanese Black Pine needle spray texture (ZERO blocky cones!)."""
    print("Baking alpha-cutout Japanese Black Pine needle cluster card...")
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    rng = np.random.default_rng(7711)

    cx, cy = size // 2, int(size * 0.78)
    # Fine woody shoot stem at base of cluster
    draw.line([(cx, size - 16), (cx, cy - 20)], fill=(58, 42, 30, 255), width=8)
    # 220 crisp radiating organic pine needles arranged in natural Japanese Black Pine fan rosettes!
    rosettes = [
        (cx, cy - 28, 175, 85),
        (cx - 72, cy - 88, 145, 55),
        (cx + 74, cy - 84, 145, 55),
        (cx - 18, cy - 150, 140, 55),
        (cx + 26, cy - 142, 130, 50),
    ]
    for rx, ry, radius, count in rosettes:
        for _ in range(count):
            ang = rng.uniform(-math.pi * 0.96, -math.pi * 0.04) + rng.uniform(-0.18, 0.18)
            length = radius * rng.uniform(0.55, 1.05)
            x1 = rx + math.cos(ang) * length
            y1 = ry + math.sin(ang) * length * 0.85
            # Natural botanical pine gradient: deep shadowed base -> olive-emerald needle tip
            tip_bright = rng.uniform(0.82, 1.25)
            r = int(np.clip(28 * tip_bright, 14, 72))
            g = int(np.clip(64 * tip_bright, 36, 128))
            b = int(np.clip(30 * tip_bright, 16, 68))
            w = int(rng.choice([3, 4, 5]))
            draw.line([(rx, ry), (x1, y1)], fill=(r, g, b, 255), width=w)
            # Subtle sunlit needle tip catch
            x_mid = rx + (x1 - rx) * 0.72
            y_mid = ry + (y1 - ry) * 0.72
            draw.line([(x_mid, y_mid), (x1, y1)], fill=(min(255, r + 20), min(255, g + 34), min(255, b + 14), 255), width=max(2, w - 1))

    img = img.filter(ImageFilter.SMOOTH_MORE)
    save_webp(img, "bonsai_needles.webp", 92)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    # 1. V11 TRUE 4K/2K CC0 scanned photogrammetry PBR materials (no-compromise close-up inspection!)
    process_material("black_walnut_veneer_01", "walnut", size=4096, brightness=0.82, contrast=1.08)
    process_material("granite_tile_02", "granite", size=4096, tint=(0.42, 0.44, 0.48), contrast=1.18, sat=0.35)
    process_material("wool_boucle", "carpet", size=4096, tint=(0.16, 0.17, 0.20), contrast=1.22, sat=0.25)
    process_material("rough_linen", "hemp", size=2048, tint=(0.82, 0.64, 0.46), contrast=1.24, sat=1.18)
    process_material("poly_wool_herringbone", "cushion", size=2048, tint=(0.24, 0.28, 0.38), contrast=1.12, sat=0.65)
    process_material("pine_bark", "bark", size=2048, brightness=0.85, contrast=1.12)
    process_material("grey_plaster_02", "wall", size=2048, tint=(0.24, 0.26, 0.30), contrast=1.08, sat=0.30)
    process_material("asphalt_04", "asphalt", size=2048, brightness=0.72, contrast=1.15, sat=0.45)

    # 2. Real CC0 scanned sand fused with sculpted zen raking + alpha-cutout bonsai pine needles
    bake_raked_photographic_sand()
    bake_bonsai_needle_cluster(512)

    # 3. Real 4K/2K CC0 photographed downtown night metropolis & sky panoramas!
    fetch_hdri_panorama("shanghai_bund", "pano_city_night.webp", width=4096)
    fetch_hdri_panorama("belfast_sunset_puresky", "pano_dusk.webp", width=2048)
    fetch_hdri_panorama("aristea_wreck_puresky", "pano_day_clear.webp", width=2048)
    fetch_hdri_panorama("kloofendal_overcast_puresky", "pano_day_overcast.webp", width=2048)

    files = sorted(OUT_DIR.glob("*.webp"))
    total_mb = sum(f.stat().st_size for f in files) / (1024 * 1024)
    print(f"\nDONE! Prepared {len(files)} real CC0 photographic textures & panoramas ({total_mb:.2f} MB total).")


if __name__ == "__main__":
    main()
