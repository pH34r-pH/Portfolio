"""Offline High-Resolution PBR Texture Suite Baker for /experimental/ (V2 High-Rise Sanctuary).

Synthesizes seamlessly tileable 1K–2K physically based texture maps (albedo, normal, roughness,
emissive) saved as high-quality compressed WebP files under site/experimental/assets/textures/.
"""

from __future__ import annotations

import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT_DIR = Path(__file__).resolve().parents[1] / "site" / "experimental" / "assets" / "textures"


def tileable_noise(size: int, freq: int, rng: np.random.Generator) -> np.ndarray:
    """Bilinearly upsampled periodic value noise for guaranteed seamless tiling."""
    grid = rng.random((freq, freq), dtype=np.float32)
    y = np.linspace(0, freq, size, endpoint=False, dtype=np.float32)
    x = np.linspace(0, freq, size, endpoint=False, dtype=np.float32)
    yi = np.floor(y).astype(np.int32)
    xi = np.floor(x).astype(np.int32)
    yf = y - yi
    xf = x - xi
    # Quintic smoothstep
    uy = yf * yf * yf * (yf * (yf * 6.0 - 15.0) + 10.0)
    ux = xf * xf * xf * (xf * (xf * 6.0 - 15.0) + 10.0)
    y0 = yi % freq
    y1 = (yi + 1) % freq
    x0 = xi % freq
    x1 = (xi + 1) % freq

    v00 = grid[np.ix_(y0, x0)]
    v10 = grid[np.ix_(y0, x1)]
    v01 = grid[np.ix_(y1, x0)]
    v11 = grid[np.ix_(y1, x1)]
    top = v00 * (1.0 - ux[None, :]) + v10 * ux[None, :]
    bot = v01 * (1.0 - ux[None, :]) + v11 * ux[None, :]
    return top * (1.0 - uy[:, None]) + bot * uy[:, None]


def tileable_fbm(size: int, base_freq: int, octaves: int, seed: int, persistence: float = 0.52) -> np.ndarray:
    rng = np.random.default_rng(seed)
    acc = np.zeros((size, size), dtype=np.float32)
    amp = 1.0
    total = 0.0
    freq = base_freq
    for _ in range(octaves):
        f = min(freq, size // 2)
        acc += tileable_noise(size, max(2, f), rng) * amp
        total += amp
        amp *= persistence
        freq *= 2
    return acc / max(total, 1e-6)


def height_to_normal(h: np.ndarray, strength: float = 2.5) -> np.ndarray:
    """Periodic Sobel heightmap -> tangent-space RGB normal map [0..255]."""
    gx = (
        np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)
        + 0.5 * (np.roll(np.roll(h, -1, axis=0), -1, axis=1) - np.roll(np.roll(h, -1, axis=0), 1, axis=1))
        + 0.5 * (np.roll(np.roll(h, 1, axis=0), -1, axis=1) - np.roll(np.roll(h, 1, axis=0), 1, axis=1))
    ) * 0.5 * strength
    gy = (
        np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)
        + 0.5 * (np.roll(np.roll(h, -1, axis=0), -1, axis=1) - np.roll(np.roll(h, 1, axis=0), -1, axis=1))
        + 0.5 * (np.roll(np.roll(h, -1, axis=0), 1, axis=1) - np.roll(np.roll(h, 1, axis=0), 1, axis=1))
    ) * 0.5 * strength
    nx = -gx
    ny = -gy
    nz = np.ones_like(h)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    rgb = np.stack([(nx * inv * 0.5 + 0.5), (ny * inv * 0.5 + 0.5), (nz * inv * 0.5 + 0.5)], axis=-1)
    return np.clip(rgb * 255.0, 0, 255).astype(np.uint8)


def save_webp(arr: np.ndarray, name: str, quality: int = 88) -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    if arr.ndim == 2:
        img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="L")
    else:
        img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGB")
    img.save(OUT_DIR / name, format="WEBP", quality=quality, method=5)


def load_font(candidates: list[str], size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    fonts_dir = Path("C:/Windows/Fonts")
    for fname in candidates:
        p = fonts_dir / fname
        if p.exists():
            try:
                return ImageFont.truetype(str(p), size)
            except OSError:
                continue
    return ImageFont.load_default()


def bake_carpet(size: int = 1024) -> None:
    """Black subtle-texture medium-low-pile corporate carpet."""
    u = np.linspace(0, 1, size, endpoint=False, dtype=np.float32)
    x, y = np.meshgrid(u, u)
    # Fine commercial loop-pile ribbing + micro tuft knots
    tuft_x = np.sin(x * 2 * math.pi * 192.0) * 0.5 + 0.5
    tuft_y = np.sin(y * 2 * math.pi * 240.0 + np.floor(x * 192.0) * 0.7) * 0.5 + 0.5
    tuft = tuft_x * 0.55 + tuft_y * 0.45
    heather = tileable_fbm(size, 64, 4, seed=101, persistence=0.6)
    pile_sweep = tileable_fbm(size, 6, 3, seed=102, persistence=0.5)
    fine_fiber = tileable_fbm(size, 256, 2, seed=103, persistence=0.6)

    # Rich architectural charcoal-black carpet (subtle low-contrast luxury feel)
    base = 0.048 + 0.036 * heather + 0.024 * pile_sweep + 0.016 * tuft + 0.012 * fine_fiber
    albedo = np.stack([base * 0.96, base * 0.98, base * 1.05], axis=-1) * 255.0
    height = tuft * 0.42 + fine_fiber * 0.38 + heather * 0.20
    normal = height_to_normal(height, strength=4.2)
    rough = np.clip((0.86 - 0.10 * pile_sweep + 0.08 * (1.0 - tuft)) * 255.0, 175, 252)

    save_webp(albedo, "carpet_albedo.webp", 88)
    save_webp(normal, "carpet_normal.webp", 90)
    save_webp(rough, "carpet_roughness.webp", 84)


def bake_granite(size: int = 1024) -> None:
    """Honed dark volcanic granite/basalt with crystalline feldspar/biotite flecks."""
    macro = tileable_fbm(size, 8, 5, seed=201, persistence=0.55)
    veins = tileable_fbm(size, 20, 4, seed=202, persistence=0.58)
    crystals = tileable_fbm(size, 128, 3, seed=203, persistence=0.65)
    rng = np.random.default_rng(204)
    flecks = rng.random((size, size), dtype=np.float32)
    quartz = (flecks > 0.965).astype(np.float32) * 0.14
    mica = (flecks > 0.985).astype(np.float32) * 0.22
    pits = (flecks < 0.035).astype(np.float32)

    # Honed dark charcoal granite (#181a1f to #333740)
    v = 0.085 + 0.085 * macro + 0.050 * veins + 0.045 * crystals + quartz * 0.45 + mica * 0.55 - pits * 0.035
    albedo = np.stack([v * 0.96, v * 0.98, v * 1.03], axis=-1) * 255.0
    height = macro * 0.25 + veins * 0.25 + crystals * 0.35 - pits * 0.28 + mica * 0.12
    normal = height_to_normal(height, strength=3.0)
    rough = np.clip((0.36 + 0.24 * (1.0 - macro) + pits * 0.28 - mica * 0.22) * 255.0, 45, 215)

    save_webp(albedo, "granite_albedo.webp", 90)
    save_webp(normal, "granite_normal.webp", 90)
    save_webp(rough, "granite_roughness.webp", 86)


def bake_wood(size: int = 1024) -> None:
    """Rich dark stained American walnut with authentic grain rings & open pores."""
    u = np.linspace(0, 1, size, endpoint=False, dtype=np.float32)
    x, y = np.meshgrid(u, u)
    warp1 = tileable_fbm(size, 4, 4, seed=301, persistence=0.55)
    warp2 = tileable_fbm(size, 16, 3, seed=302, persistence=0.5)
    rings = np.sin((x * 16.0 + warp1 * 3.8 + np.sin(y * 2 * math.pi * 2.0) * 0.35) * 2 * math.pi)
    rings = (rings * 0.5 + 0.5) ** 1.35
    fine_grain = tileable_fbm(size, 64, 3, seed=303, persistence=0.6)
    # Elongated vertical open wood pores
    pores_raw = tileable_fbm(size, 128, 2, seed=304)
    pores = np.clip((0.32 - pores_raw) * 5.0, 0.0, 1.0) * (0.4 + 0.6 * (1.0 - rings))

    # Dark stained executive walnut
    r = 0.11 + 0.125 * rings + 0.045 * warp2 + 0.025 * fine_grain - 0.055 * pores
    g = 0.068 + 0.082 * rings + 0.028 * warp2 + 0.016 * fine_grain - 0.038 * pores
    b = 0.042 + 0.048 * rings + 0.018 * warp2 + 0.010 * fine_grain - 0.024 * pores
    albedo = np.stack([r, g, b], axis=-1) * 255.0
    height = rings * 0.35 + fine_grain * 0.30 - pores * 0.55
    normal = height_to_normal(height, strength=3.2)
    rough = np.clip((0.32 + 0.22 * (1.0 - rings) + 0.32 * pores) * 255.0, 50, 235)

    save_webp(albedo, "wood_albedo.webp", 90)
    save_webp(normal, "wood_normal.webp", 90)
    save_webp(rough, "wood_roughness.webp", 86)


def bake_resolute_panel() -> None:
    """Architectural carved Resolute-style raised molding & medallion panel for front of desk."""
    w, h = 1024, 512
    img_h = Image.new("L", (w, h), 118)
    draw = ImageDraw.Draw(img_h)

    # Outer recessed molding frame
    for pad, val in [(18, 170), (32, 205), (44, 145), (56, 95), (72, 130)]:
        draw.rectangle([pad, pad, w - pad, h - pad], outline=val, width=8)
    # Three Resolute-inspired vertical architectural bays (left panel, central shield medallion, right panel)
    bays = [(86, 78, 315, h - 78), (355, 68, 669, h - 68), (709, 78, w - 86, h - 78)]
    for x0, y0, x1, y1 in bays:
        draw.rectangle([x0, y0, x1, y1], fill=138, outline=72, width=7)
        draw.rectangle([x0 + 16, y0 + 16, x1 - 16, y1 - 16], fill=162, outline=212, width=5)
        draw.rectangle([x0 + 30, y0 + 30, x1 - 30, y1 - 30], fill=148, outline=105, width=4)

    # Central carved geometric heraldic medallion (modern architectural homage to the Resolute crest)
    cx, cy = w // 2, h // 2
    draw.ellipse([cx - 96, cy - 96, cx + 96, cy + 96], fill=176, outline=70, width=8)
    draw.ellipse([cx - 76, cy - 76, cx + 76, cy + 76], fill=198, outline=235, width=5)
    # Subtle geometric radial flutes inside medallion
    for k in range(12):
        ang = k * math.pi / 6.0
        draw.line(
            [cx + int(math.cos(ang) * 28), cy + int(math.sin(ang) * 28),
             cx + int(math.cos(ang) * 68), cy + int(math.sin(ang) * 68)],
            fill=130, width=5,
        )
    draw.polygon([(cx, cy - 34), (cx + 26, cy), (cx, cy + 34), (cx - 26, cy)], fill=232, outline=95)
    # Flanking decorative rosette studs
    for rx in (200, w - 200):
        draw.ellipse([rx - 28, cy - 28, rx + 28, cy + 28], fill=192, outline=80, width=5)
        draw.ellipse([rx - 14, cy - 14, rx + 14, cy + 14], fill=228, outline=120, width=3)

    img_h = img_h.filter(ImageFilter.GaussianBlur(radius=2.2))
    h_arr = np.asarray(img_h, dtype=np.float32) / 255.0

    # Combine with subtle granite mineral grain
    granite_micro = tileable_fbm(1024, 96, 3, seed=405)[:h, :w]
    h_final = h_arr * 0.88 + granite_micro * 0.12
    normal = height_to_normal(h_final, strength=7.5)

    # Cavity AO darkening inside carved grooves + subtle bronze/charcoal bevel sheen
    ao = np.clip(0.58 + 0.48 * h_arr, 0.35, 1.08)
    base_v = (0.085 + 0.055 * granite_micro) * ao
    albedo = np.stack([base_v * 0.98, base_v * 0.99, base_v * 1.03], axis=-1) * 255.0
    rough = np.clip((0.52 - 0.18 * (h_arr - 0.45) + 0.10 * granite_micro) * 255.0, 55, 220)

    save_webp(albedo, "resolute_panel_albedo.webp", 90)
    save_webp(normal, "resolute_panel_normal.webp", 92)
    save_webp(rough, "resolute_panel_roughness.webp", 86)


def bake_hemp(size: int = 1024) -> None:
    """Authentic variegated natural brown hemp weave with warp/weft yarns & organic slubs."""
    u = np.linspace(0, 1, size, endpoint=False, dtype=np.float32)
    x, y = np.meshgrid(u, u)
    threads = 112.0
    tx = x * threads
    ty = y * threads
    ix = np.floor(tx).astype(np.int32)
    iy = np.floor(ty).astype(np.int32)
    fx = tx - ix
    fy = ty - iy

    # Over-under plain weave height
    checker = ((ix + iy) & 1).astype(np.float32)
    warp_arch = np.sin(fy * math.pi) * (0.45 + 0.55 * np.sin(fx * math.pi))
    weft_arch = np.sin(fx * math.pi) * (0.45 + 0.55 * np.sin(fy * math.pi))
    yarn_h = checker * warp_arch + (1.0 - checker) * weft_arch
    # Fine diagonal ply twist along each yarn
    twist = 0.08 * np.sin((fx * 4.0 + fy * 10.0) * math.pi) * checker + 0.08 * np.sin((fy * 4.0 + fx * 10.0) * math.pi) * (1.0 - checker)

    # Organic per-thread slubbing & botanical brown/flax variegation
    rng = np.random.default_rng(501)
    warp_var = rng.random(int(threads), dtype=np.float32)[ix % int(threads)]
    weft_var = rng.random(int(threads), dtype=np.float32)[iy % int(threads)]
    thread_var = checker * warp_var + (1.0 - checker) * weft_var
    macro_var = tileable_fbm(size, 6, 4, seed=502, persistence=0.55)
    micro_fuzz = tileable_fbm(size, 180, 2, seed=503)

    # Natural variegated hemp palette (deep umber -> raw brown hemp -> warm oat flax)
    t_col = np.clip(0.35 * thread_var + 0.45 * macro_var + 0.25 * yarn_h, 0.0, 1.0)
    r = 0.16 + 0.34 * t_col + 0.04 * micro_fuzz
    g = 0.11 + 0.25 * t_col + 0.03 * micro_fuzz
    b = 0.068 + 0.155 * t_col + 0.02 * micro_fuzz
    # Cavity darkening between crossed yarns
    cavity = 0.55 + 0.45 * np.clip(yarn_h * 1.15, 0.0, 1.0)
    albedo = np.stack([r * cavity, g * cavity, b * cavity], axis=-1) * 255.0

    height = yarn_h * 0.72 + twist + micro_fuzz * 0.16 + thread_var * 0.10
    normal = height_to_normal(height, strength=4.8)
    rough = np.clip((0.92 - 0.14 * yarn_h + 0.06 * micro_fuzz) * 255.0, 180, 252)

    save_webp(albedo, "hemp_albedo.webp", 90)
    save_webp(normal, "hemp_normal.webp", 90)
    save_webp(rough, "hemp_roughness.webp", 86)


def bake_raked_sand(size: int = 1024) -> None:
    """Zen garden Shirakawa crushed-granite sand with finely raked wave grooves."""
    u = np.linspace(0, 1, size, endpoint=False, dtype=np.float32)
    x, y = np.meshgrid(u, u)
    # Gentle Japanese karesansui sinusoidal wave raking + concentric ripples around two rock coordinates
    wave_y = y + 0.024 * np.sin(x * 2 * math.pi * 2.0)
    parallel_rake = np.sin(wave_y * 2 * math.pi * 34.0) * 0.5 + 0.5
    # Concentric ring blending around the two garden rock positions (normalized garden UV)
    r1 = np.hypot((x - 0.32) * 1.15, (y - 0.42))
    r2 = np.hypot((x - 0.68) * 1.15, (y - 0.62))
    ring1 = np.sin(r1 * 2 * math.pi * 26.0) * 0.5 + 0.5
    ring2 = np.sin(r2 * 2 * math.pi * 26.0) * 0.5 + 0.5
    m1 = np.clip((0.24 - r1) / 0.07, 0.0, 1.0)
    m2 = np.clip((0.20 - r2) / 0.07, 0.0, 1.0)
    rake = parallel_rake * (1.0 - np.maximum(m1, m2)) + ring1 * m1 * (1.0 - m2) + ring2 * m2
    # Sharpen triangular tooth rake profile
    rake = np.power(np.clip(rake, 0.0, 1.0), 0.75)

    # Fine crushed granite sand grains (salt-and-pepper Shirakawa-suna)
    rng = np.random.default_rng(601)
    grain = rng.normal(0.0, 1.0, (size, size)).astype(np.float32)
    pebble = tileable_fbm(size, 180, 2, seed=602)
    dark_speck = (grain < -1.45).astype(np.float32) * 0.18
    light_speck = (grain > 1.45).astype(np.float32) * 0.10

    ao = 0.72 + 0.28 * rake
    v = np.clip((0.58 + 0.09 * pebble + light_speck - dark_speck) * ao, 0.15, 0.90)
    albedo = np.stack([v * 1.01, v * 0.99, v * 0.95], axis=-1) * 255.0
    height = rake * 0.78 + pebble * 0.16 + np.clip(grain * 0.04, -0.08, 0.08)
    normal = height_to_normal(height, strength=6.0)
    rough = np.clip((0.88 + 0.08 * (1.0 - rake)) * 255.0, 195, 250)

    save_webp(albedo, "sand_albedo.webp", 90)
    save_webp(normal, "sand_normal.webp", 92)
    save_webp(rough, "sand_roughness.webp", 84)


def bake_books_atlas() -> None:
    """2048x1024 high-resolution atlas of 24 real, individually styled book spines."""
    w, h = 2048, 1024
    albedo_img = Image.new("RGB", (w, h), (18, 18, 22))
    height_img = Image.new("L", (w, h), 120)
    rough_img = Image.new("L", (w, h), 195)

    books = [
        ("NEUROMANCER", "W. GIBSON", (22, 28, 42), (96, 198, 255), True),
        ("IN PRAISE OF SHADOWS", "TANIZAKI", (38, 32, 26), (222, 196, 148), False),
        ("THE BOOK OF FIVE RINGS", "MUSASHI", (58, 20, 20), (228, 195, 128), True),
        ("GODEL, ESCHER, BACH", "HOFSTADTER", (28, 52, 46), (235, 222, 185), False),
        ("INFORMATION THEORY", "D. MACKAY", (24, 38, 66), (220, 232, 245), False),
        ("SNOW CRASH", "STEPHENSON", (30, 24, 36), (242, 178, 72), True),
        ("DESIGNING DATA-INTENSIVE APPS", "KLEPPMANN", (42, 26, 22), (240, 228, 210), False),
        ("A PATTERN LANGUAGE", "ALEXANDER", (44, 48, 36), (232, 220, 182), False),
        ("SEEING LIKE A STATE", "J. C. SCOTT", (52, 44, 34), (238, 228, 202), False),
        ("DEEP LEARNING", "GOODFELLOW", (20, 32, 54), (185, 215, 248), True),
        ("PERMUTATION CITY", "GREG EGAN", (26, 26, 34), (130, 195, 245), False),
        ("WABI-SABI", "L. KOREN", (64, 58, 48), (242, 236, 224), False),
        ("THINKING IN SYSTEMS", "D. MEADOWS", (32, 54, 56), (226, 236, 222), False),
        ("VISUAL DISPLAY OF QUANT. INFO", "E. TUFTE", (215, 210, 198), (34, 34, 38), False),
        ("DESIGN OF EVERYDAY THINGS", "D. NORMAN", (46, 30, 26), (235, 218, 195), False),
        ("LINEAR ALGEBRA DONE RIGHT", "S. AXLER", (28, 42, 74), (230, 222, 175), True),
        ("DIFFERENTIAL GEOMETRY", "DO CARMO", (54, 38, 28), (235, 210, 162), True),
        ("SICP", "ABELSON & SUSSMAN", (48, 28, 44), (228, 210, 178), True),
        ("ART OF SCIENCE & ENG.", "R. HAMMING", (36, 40, 46), (225, 228, 234), False),
        ("SCALE", "G. WEST", (24, 34, 38), (232, 186, 108), False),
        ("BLINDSIGHT", "PETER WATTS", (18, 20, 26), (218, 92, 78), False),
        ("ACCELERANDO", "C. STROSS", (26, 36, 48), (112, 205, 235), False),
        ("STATISTICAL LEARNING", "HASTIE ET AL.", (34, 46, 36), (235, 226, 196), True),
        ("TIMELESS WAY OF BUILDING", "ALEXANDER", (56, 46, 36), (234, 222, 190), False),
    ]

    cols = 12
    rows = 2
    cell_w = w // cols
    cell_h = h // rows
    title_font = load_font(["georgia.ttf", "BASKVILL.TTF", "arialbd.ttf"], 25)
    author_font = load_font(["bahnschrift.ttf", "arial.ttf"], 18)

    d_alb = ImageDraw.Draw(albedo_img)
    d_h = ImageDraw.Draw(height_img)
    d_r = ImageDraw.Draw(rough_img)

    for idx, (title, author, bg, fg, foil) in enumerate(books):
        col = idx % cols
        row = idx // cols
        x0 = col * cell_w
        y0 = row * cell_h
        # Draw spine onto vertical strip then paste
        d_alb.rectangle([x0 + 4, y0 + 6, x0 + cell_w - 4, y0 + cell_h - 6], fill=bg)
        # Subtle spine curvature shading & head/tail bands
        d_h.rectangle([x0 + 4, y0 + 6, x0 + cell_w - 4, y0 + cell_h - 6], fill=165)
        d_h.rectangle([x0 + 4, y0 + 6, x0 + 14, y0 + cell_h - 6], fill=95)
        d_h.rectangle([x0 + cell_w - 14, y0 + 6, x0 + cell_w - 4, y0 + cell_h - 6], fill=95)
        # Decorative raised horizontal spine ribs & gilt bands
        for ry in (y0 + 38, y0 + 52, y0 + cell_h - 68, y0 + cell_h - 54):
            d_alb.rectangle([x0 + 10, ry, x0 + cell_w - 10, ry + 5], fill=fg if foil else (bg[0] + 24, bg[1] + 24, bg[2] + 24))
            d_h.rectangle([x0 + 10, ry, x0 + cell_w - 10, ry + 6], fill=225)
            d_r.rectangle([x0 + 10, ry, x0 + cell_w - 10, ry + 6], fill=70 if foil else 160)

        # Render vertical title text rotated 90 deg clockwise so it reads cleanly down the spine!
        strip = Image.new("RGBA", (cell_h - 130, cell_w - 16), (0, 0, 0, 0))
        sd = ImageDraw.Draw(strip)
        sd.text((16, 22), title, fill=(*fg, 255), font=title_font)
        sd.text((16, 62), author, fill=(*fg, 200), font=author_font)
        rot = strip.rotate(-90, expand=True)
        albedo_img.paste(rot, (x0 + 8, y0 + 68), rot)

        if foil:
            # Embossed foil lettering lowers roughness for realistic metallic catchlight!
            alpha = rot.split()[3]
            foil_mask = Image.new("L", rot.size, 65)
            rough_img.paste(foil_mask, (x0 + 8, y0 + 68), alpha)

    # Add fine linen bookcloth texture across the whole atlas
    cloth = tileable_fbm(1024, 160, 2, seed=701)
    cloth_2k = np.concatenate([cloth, cloth], axis=1)
    alb_arr = np.asarray(albedo_img, dtype=np.float32) * (0.90 + 0.18 * cloth_2k[:, :, None])
    h_arr = np.asarray(height_img, dtype=np.float32) / 255.0 * 0.85 + cloth_2k * 0.15
    normal = height_to_normal(h_arr, strength=3.4)
    r_arr = np.asarray(rough_img, dtype=np.float32)

    save_webp(alb_arr, "books_albedo.webp", 90)
    save_webp(normal, "books_normal.webp", 88)
    save_webp(r_arr, "books_roughness.webp", 84)


def bake_frosted_glass(size: int = 512) -> None:
    """Acid-etched satin architectural frosted glass normal + roughness."""
    micro = tileable_fbm(size, 96, 3, seed=801, persistence=0.65)
    soft = tileable_fbm(size, 12, 3, seed=802)
    h = micro * 0.72 + soft * 0.28
    normal = height_to_normal(h, strength=1.8)
    rough = np.clip((0.58 + 0.14 * micro) * 255.0, 120, 215)
    save_webp(normal, "frosted_normal.webp", 88)
    save_webp(rough, "frosted_roughness.webp", 84)


def bake_city_facades(size: int = 1024) -> None:
    """Bake 4 distinct architectural skyscraper & street-block PBR facade sets + wet street asphalt."""
    rng = np.random.default_rng(901)

    # --- 1. SMOKED GLASS CURTAIN-WALL SKYSCRAPER ---
    cols, rows = 16, 32
    albedo = np.zeros((size, size, 3), dtype=np.float32)
    emissive = np.zeros((size, size, 3), dtype=np.float32)
    height = np.full((size, size), 0.75, dtype=np.float32)
    rough = np.full((size, size), 0.14, dtype=np.float32)

    cw = size // cols
    rh = size // rows
    for r in range(rows):
        floor_on = rng.random() > 0.36
        floor_hue = rng.random()
        for c in range(cols):
            y0, y1 = r * rh, (r + 1) * rh
            x0, x1 = c * cw, (c + 1) * cw
            # Mullion frame & structural spandrel beam
            albedo[y0:y1, x0:x1] = (28, 34, 44)
            rough[y0:y1, x0:x1] = 0.42
            height[y0:y1, x0:x1] = 0.92
            # Recessed tinted glass pane
            py0, py1 = y0 + 4, y1 - 8
            px0, px1 = x0 + 3, x1 - 3
            glass_var = rng.uniform(0.85, 1.18)
            albedo[py0:py1, px0:px1] = (24 * glass_var, 38 * glass_var, 56 * glass_var)
            rough[py0:py1, px0:px1] = 0.08
            height[py0:py1, px0:px1] = 0.25

            # Lit interior office room with ceiling light gradient + blinds variation
            if floor_on and rng.random() > 0.32:
                intensity = rng.uniform(0.45, 1.05)
                if floor_hue < 0.58:
                    col_e = np.array([255.0, 198.0, 128.0]) * intensity
                elif floor_hue < 0.88:
                    col_e = np.array([210.0, 228.0, 255.0]) * intensity
                else:
                    col_e = np.array([75.0, 190.0, 255.0]) * intensity
                # Interior vertical ceiling-to-desk luminance gradient (makes rooms feel 3D!)
                gy = np.linspace(1.15, 0.38, py1 - py0, dtype=np.float32)[:, None, None]
                blinds = rng.uniform(0.0, 0.45)
                blind_cut = int((py1 - py0) * blinds)
                room = np.ones((py1 - py0, px1 - px0, 3), dtype=np.float32) * col_e[None, None, :] * gy
                if blind_cut > 1:
                    room[:blind_cut] *= 0.28
                emissive[py0:py1, px0:px1] = room

    save_webp(albedo, "city_glass_albedo.webp", 88)
    save_webp(height_to_normal(height, 3.0), "city_glass_normal.webp", 88)
    save_webp(rough * 255.0, "city_glass_roughness.webp", 84)
    save_webp(emissive, "city_glass_emissive.webp", 88)

    # --- 2. ART DECO CARVED LIMESTONE & BRONZE ---
    stone_tex = tileable_fbm(size, 24, 4, seed=902)
    albedo2 = np.stack([
        (0.42 + 0.14 * stone_tex) * 255.0,
        (0.39 + 0.13 * stone_tex) * 255.0,
        (0.34 + 0.11 * stone_tex) * 255.0,
    ], axis=-1)
    emissive2 = np.zeros((size, size, 3), dtype=np.float32)
    height2 = 0.78 + 0.12 * stone_tex
    cols2, rows2 = 12, 24
    cw2, rh2 = size // cols2, size // rows2
    for r in range(rows2):
        fl_on = rng.random() > 0.42
        for c in range(cols2):
            y0, y1 = r * rh2, (r + 1) * rh2
            x0, x1 = c * cw2, (c + 1) * cw2
            # Fluted stone vertical piers
            height2[y0:y1, x0:x0 + 10] = 0.96
            height2[y0:y1, x1 - 10:x1] = 0.96
            py0, py1 = y0 + 6, y1 - 8
            px0, px1 = x0 + 14, x1 - 14
            albedo2[py0:py1, px0:px1] = (24, 28, 34)
            height2[py0:py1, px0:px1] = 0.18
            if fl_on and rng.random() > 0.38:
                warm = rng.uniform(0.55, 1.05)
                gy = np.linspace(1.1, 0.42, py1 - py0, dtype=np.float32)[:, None, None]
                emissive2[py0:py1, px0:px1] = np.array([255.0, 188.0, 112.0])[None, None, :] * warm * gy

    save_webp(albedo2, "city_deco_albedo.webp", 88)
    save_webp(height_to_normal(height2, 3.6), "city_deco_normal.webp", 88)
    save_webp(emissive2, "city_deco_emissive.webp", 88)

    # --- 3. BRUTALIST RIBBED CONCRETE + CYBERPUNK RIBBON GLAZING ---
    conc = tileable_fbm(size, 18, 4, seed=903)
    albedo3 = np.stack([
        (0.20 + 0.10 * conc) * 255.0,
        (0.21 + 0.10 * conc) * 255.0,
        (0.23 + 0.11 * conc) * 255.0,
    ], axis=-1)
    emissive3 = np.zeros((size, size, 3), dtype=np.float32)
    height3 = 0.80 + 0.10 * conc
    rows3 = 20
    rh3 = size // rows3
    for r in range(rows3):
        y0, y1 = r * rh3, (r + 1) * rh3
        # Horizontal dark ribbon window slot
        wy0, wy1 = y0 + 16, y1 - 12
        albedo3[wy0:wy1, :] = (16, 20, 28)
        height3[wy0:wy1, :] = 0.22
        # Vertical dark structural ribs
        for x in range(0, size, 64):
            albedo3[wy0:wy1, x:x + 10] = (54, 58, 64)
            height3[wy0:wy1, x:x + 10] = 0.95
        if rng.random() > 0.45:
            is_cyber = rng.random() > 0.78
            tint = np.array([45.0, 185.0, 255.0]) if is_cyber else np.array([245.0, 195.0, 130.0])
            for seg in range(0, size, 64):
                if rng.random() > 0.35:
                    emissive3[wy0 + 2:wy1 - 2, seg + 12:min(size, seg + 62)] = tint * rng.uniform(0.45, 0.95)

    save_webp(albedo3, "city_brutalist_albedo.webp", 88)
    save_webp(height_to_normal(height3, 3.8), "city_brutalist_normal.webp", 88)
    save_webp(emissive3, "city_brutalist_emissive.webp", 88)

    # --- 4. URBAN BRICK MID-RISE + WARM STOREFRONT WINDOWS ---
    brick_n = tileable_fbm(size, 48, 3, seed=904)
    albedo4 = np.stack([
        (0.26 + 0.11 * brick_n) * 255.0,
        (0.14 + 0.06 * brick_n) * 255.0,
        (0.11 + 0.05 * brick_n) * 255.0,
    ], axis=-1)
    emissive4 = np.zeros((size, size, 3), dtype=np.float32)
    height4 = 0.72 + 0.14 * brick_n
    cols4, rows4 = 10, 14
    cw4, rh4 = size // cols4, size // rows4
    for r in range(rows4):
        for c in range(cols4):
            y0, y1 = r * rh4, (r + 1) * rh4
            x0, x1 = c * cw4, (c + 1) * cw4
            py0, py1 = y0 + 12, y1 - 14
            px0, px1 = x0 + 18, x1 - 18
            albedo4[py0:py1, px0:px1] = (20, 22, 26)
            height4[py0:py1, px0:px1] = 0.20
            if rng.random() > 0.44 or r >= rows4 - 2:
                # Warm cozy street-level storefronts at bottom rows
                boost = 1.15 if r >= rows4 - 2 else rng.uniform(0.45, 0.90)
                emissive4[py0:py1, px0:px1] = np.array([255.0, 178.0, 96.0]) * boost

    save_webp(albedo4, "city_brick_albedo.webp", 88)
    save_webp(height_to_normal(height4, 3.5), "city_brick_normal.webp", 88)
    save_webp(emissive4, "city_brick_emissive.webp", 88)

    # --- 5. DOWNTOWN WET-CAPABLE STREET ASPHALT + CROSSWALKS ---
    asph = tileable_fbm(size, 96, 4, seed=905)
    puddle = tileable_fbm(size, 6, 3, seed=906)
    v = (0.065 + 0.055 * asph) * 255.0
    asph_alb = np.stack([v, v * 1.01, v * 1.04], axis=-1)
    # Crisp weathered white/amber street lane markings & crosswalks
    asph_alb[:, size // 2 - 4:size // 2 + 4] = np.clip(asph_alb[:, size // 2 - 4:size // 2 + 4] + np.array([155, 125, 40]), 0, 255)
    for dash in range(0, size, 128):
        asph_alb[dash:dash + 54, size // 4 - 3:size // 4 + 3] = 175
        asph_alb[dash:dash + 54, 3 * size // 4 - 3:3 * size // 4 + 3] = 175
    # Crosswalk bars near bottom of tile
    for cx in range(48, size - 48, 56):
        asph_alb[size - 120:size - 32, cx:cx + 28] = np.clip(asph_alb[size - 120:size - 32, cx:cx + 28] + 145, 0, 240)
    asph_rough = np.clip((0.80 - 0.52 * np.clip((puddle - 0.42) * 3.0, 0.0, 1.0) + 0.10 * asph) * 255.0, 32, 238)

    save_webp(asph_alb, "street_asphalt_albedo.webp", 88)
    save_webp(height_to_normal(asph, 2.8), "street_asphalt_normal.webp", 88)
    save_webp(asph_rough, "street_asphalt_roughness.webp", 84)


def bake_bark_and_cushion(size: int = 512) -> None:
    """Aged Japanese black pine bonsai bark + woven charcoal-indigo zabuton cushion fabric."""
    # Bark
    u = np.linspace(0, 1, size, endpoint=False, dtype=np.float32)
    x, y = np.meshgrid(u, u)
    warp = tileable_fbm(size, 8, 4, seed=1001)
    fissures = np.sin((x * 14.0 + warp * 2.4) * 2 * math.pi) * 0.5 + 0.5
    plates = tileable_fbm(size, 24, 3, seed=1002)
    h_bark = fissures * 0.62 + plates * 0.38
    bark_alb = np.stack([
        (0.11 + 0.13 * h_bark) * 255.0,
        (0.085 + 0.095 * h_bark) * 255.0,
        (0.068 + 0.072 * h_bark) * 255.0,
    ], axis=-1)
    save_webp(bark_alb, "bark_albedo.webp", 86)
    save_webp(height_to_normal(h_bark, 5.2), "bark_normal.webp", 88)

    # Woven dark charcoal-indigo zabuton / kotatsu-buton cotton
    wx = np.sin(x * 2 * math.pi * 128.0) * 0.5 + 0.5
    wy = np.sin(y * 2 * math.pi * 128.0) * 0.5 + 0.5
    slub = tileable_fbm(size, 16, 3, seed=1003)
    weave = wx * 0.5 + wy * 0.5
    c_alb = np.stack([
        (0.055 + 0.035 * slub + 0.018 * weave) * 255.0,
        (0.065 + 0.042 * slub + 0.020 * weave) * 255.0,
        (0.095 + 0.058 * slub + 0.028 * weave) * 255.0,
    ], axis=-1)
    save_webp(c_alb, "cushion_albedo.webp", 86)
    save_webp(height_to_normal(weave * 0.65 + slub * 0.35, 3.2), "cushion_normal.webp", 86)
    save_webp(np.clip((0.88 - 0.12 * weave) * 255.0, 180, 248), "cushion_roughness.webp", 82)


def main() -> None:
    print(f"Baking high-resolution PBR texture suite into {OUT_DIR} ...")
    bake_carpet(1024)
    bake_granite(1024)
    bake_wood(1024)
    bake_resolute_panel()
    bake_hemp(1024)
    bake_raked_sand(1024)
    bake_books_atlas()
    bake_frosted_glass(512)
    bake_city_facades(1024)
    bake_bark_and_cushion(512)

    files = sorted(OUT_DIR.glob("*.webp"))
    total_kb = sum(f.stat().st_size for f in files) / 1024.0
    print(f"Done! Baked {len(files)} WebP PBR maps ({total_kb:.1f} KB total).")


if __name__ == "__main__":
    main()
