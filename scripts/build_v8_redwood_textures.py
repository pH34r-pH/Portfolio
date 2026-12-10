"""
V8 Pacific Bonsai Museum-Grade Coast Redwood (Sequoia sempervirens) Botanical PBR Texture Generator.

Generates high-resolution 1024x1024 photorealistic PBR texture sets for close-up walk-up inspection:
1. `redwood_frond_albedo.webp` + `redwood_frond_normal.webp`:
   Authentic flat two-ranked feathery Sequoia sempervirens sprays (slender reddish-brown woody twig
   branching into delicate opposite flat pointed needles, deep forest-emerald base -> fresh bright
   lime-emerald growing tips, individual needle midribs, crisp alpha cutout!).
2. `redwood_bark_albedo.webp` + `redwood_bark_normal.webp` + `redwood_bark_roughness.webp`:
   Deeply furrowed fibrous cinnamon-red/mahogany-brown Sequoia bark with stringy vertical ridges.
3. `kyoto_moss_albedo.webp` + `kyoto_moss_normal.webp` + `kyoto_moss_roughness.webp`:
   Rich velvety Kyoto cushion moss (Leucobryum glaucum) tuft clusters & organic dark humus valleys.
4. `grey_slate_albedo.webp` + `grey_slate_normal.webp` + `grey_slate_roughness.webp`:
   Natural cleaved charcoal-grey slate with stratified laminar ridges and subtle mineral veining.
"""

import math
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

REPO = Path(r"C:\Users\tyler\source\Portfolio")
V4_DIR = REPO / "site" / "experimental" / "assets" / "v4"


def height_to_normal(height_map: np.ndarray, strength: float = 3.5) -> Image.Image:
    """Computes clean tangent-space OpenGL normal map from a tileable/clamped float heightfield."""
    gx = np.roll(height_map, -1, axis=1) - np.roll(height_map, 1, axis=1)
    gy = np.roll(height_map, -1, axis=0) - np.roll(height_map, 1, axis=0)
    nx = -gx * strength
    ny = -gy * strength
    nz = np.ones_like(height_map)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    rgb = np.stack([(nx * inv) * 0.5 + 0.5, (ny * inv) * 0.5 + 0.5, (nz * inv) * 0.5 + 0.5], axis=2)
    return Image.fromarray((np.clip(rgb, 0.0, 1.0) * 255).astype(np.uint8))


def tileable_fbm(size: int, octaves=6, base_freq=4, seed=42, aniso_x=1.0, aniso_y=1.0) -> np.ndarray:
    """Fast periodic tileable multi-octave FBM noise via FFT spectral synthesis."""
    rng = np.random.default_rng(seed)
    phase = rng.uniform(0, 2 * np.pi, (size, size))
    fy = np.fft.fftfreq(size)[:, None] * size * aniso_y
    fx = np.fft.fftfreq(size)[None, :] * size * aniso_x
    r = np.sqrt(fx * fx + fy * fy)
    spec = np.zeros((size, size), dtype=np.complex64)
    mask = (r >= base_freq * 0.5) & (r <= base_freq * (2 ** octaves))
    amp = np.zeros_like(r)
    amp[mask] = 1.0 / np.power(np.maximum(r[mask], 1.0), 1.35)
    spec = amp * np.exp(1j * phase)
    out = np.real(np.fft.ifft2(spec)).astype(np.float32)
    out = (out - out.min()) / max(out.max() - out.min(), 1e-6)
    return out


def build_redwood_frond_textures():
    """Renders a crisp 1024x1024 Sequoia sempervirens feathery two-ranked flat needle spray!"""
    S = 1024
    col_img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    h_img = Image.new("L", (S, S), 0)
    cd = ImageDraw.Draw(col_img)
    hd = ImageDraw.Draw(h_img)
    rng = np.random.default_rng(2026)

    def draw_needle(x0, y0, ang, length, width, tip_freshness):
        ca, sa = math.cos(ang), math.sin(ang)
        px, py = -sa, ca
        # Flat linear pointed Sequoia needle polygon (tapered base, straight blades, sharp tip!)
        x1 = x0 + ca * length * 0.16
        y1 = y0 + sa * length * 0.16
        x2 = x0 + ca * length * 0.78
        y2 = y0 + sa * length * 0.78
        xt = x0 + ca * length
        yt = y0 + sa * length
        poly = [
            (x0 - px * width * 0.25, y0 - py * width * 0.25),
            (x1 - px * width * 0.52, y1 - py * width * 0.52),
            (x2 - px * width * 0.44, y2 - py * width * 0.44),
            (xt, yt),
            (x2 + px * width * 0.44, y2 + py * width * 0.44),
            (x1 + px * width * 0.52, y1 + py * width * 0.52),
            (x0 + px * width * 0.25, y0 + py * width * 0.25),
        ]
        # Authentic Sequoia sempervirens color: rich Pacific dark-emerald base -> luminous spring-green tips
        jitter = rng.uniform(-0.07, 0.07)
        t = np.clip(tip_freshness + jitter, 0.0, 1.0)
        r = int(np.clip((34 + t * 54) * rng.uniform(0.90, 1.08), 16, 130))
        g = int(np.clip((68 + t * 66) * rng.uniform(0.90, 1.08), 38, 170))
        b = int(np.clip((30 + t * 24) * rng.uniform(0.90, 1.08), 16, 85))
        cd.polygon(poly, fill=(r, g, b, 255))
        # Subtle bright central midrib vein running along each flat needle!
        cd.line([(x0 + ca * 2, y0 + sa * 2), (xt - ca * 4, yt - sa * 4)], fill=(min(255, r + 26), min(255, g + 34), min(255, b + 16), 255), width=max(1, int(width * 0.18)))
        # Heightfield for crisp needle relief normal map
        hd.polygon(poly, fill=int(135 + t * 55))
        hd.line([(x0, y0), (xt, yt)], fill=235, width=max(1, int(width * 0.24)))

    def draw_shoot(bx, by, base_ang, shoot_len, needle_len, needle_w, freshness_bias=0.0):
        steps = int(shoot_len / 9.5)
        pts = []
        ang = base_ang
        cx, cy = bx, by
        for i in range(steps + 1):
            t = i / max(1, steps)
            pts.append((cx, cy, ang, t))
            ang += rng.uniform(-0.025, 0.025)
            cx += math.cos(ang) * (shoot_len / max(1, steps))
            cy += math.sin(ang) * (shoot_len / max(1, steps))

        # Draw two-ranked opposite feathery needles FIRST, then woody stem over base
        for i in range(1, len(pts)):
            px, py, pang, t = pts[i]
            # Needles taper gracefully toward the base and tip of every redwood shoot!
            envelope = math.sin(np.clip(t, 0.05, 0.96) * math.pi) ** 0.45
            nl = needle_len * (0.38 + 0.68 * envelope) * rng.uniform(0.86, 1.12)
            nw = needle_w * (0.72 + 0.35 * envelope)
            tip_f = np.clip(t * 0.72 + freshness_bias, 0.0, 1.0)
            for side in (-1, 1):
                splay = side * (0.78 - t * 0.28 + rng.uniform(-0.09, 0.09))
                draw_needle(px, py, pang + splay, nl, nw, tip_f)
        # Terminal tiny apical tip needles
        ex, ey, eang, _ = pts[-1]
        for splay in (-0.28, 0.0, 0.28):
            draw_needle(ex, ey, eang + splay, needle_len * 0.42, needle_w * 0.72, min(1.0, 0.88 + freshness_bias))

        # Slender reddish-brown woody Sequoia shoot stem
        stem_pts = [(p[0], p[1]) for p in pts]
        for i in range(len(stem_pts) - 1):
            t = i / max(1, len(stem_pts) - 1)
            sw = max(2, int((1.0 - t * 0.65) * 6.5))
            scol = (int(94 - t * 22), int(62 + t * 26), int(38 - t * 6), 255)
            cd.line([stem_pts[i], stem_pts[i + 1]], fill=scol, width=sw)
            hd.line([stem_pts[i], stem_pts[i + 1]], fill=220, width=sw)

    # Compose a rich asymmetric multi-shoot redwood spray anchored near bottom-center (512, 955) -> fanning upward!
    # Main woody rachis curving gently from (512, 960) to (512, 120)
    sub_shoots = [
        # Lower lateral feathery fronds
        (512, 830, -math.pi * 0.78, 360, 62, 11.5, 0.00),
        (512, 810, -math.pi * 0.22, 370, 62, 11.5, 0.02),
        # Lower-mid secondary sub-shoots
        (420, 740, -math.pi * 0.64, 240, 54, 10.5, 0.12),
        (610, 725, -math.pi * 0.36, 250, 54, 10.5, 0.12),
        # Mid lateral fronds
        (510, 635, -math.pi * 0.72, 355, 58, 11.0, 0.15),
        (514, 620, -math.pi * 0.28, 360, 58, 11.0, 0.18),
        # Mid-upper sub-shoots
        (415, 515, -math.pi * 0.59, 225, 48, 9.8, 0.25),
        (612, 505, -math.pi * 0.41, 225, 48, 9.8, 0.25),
        # Upper flanking fronds
        (508, 430, -math.pi * 0.68, 280, 50, 10.0, 0.30),
        (516, 420, -math.pi * 0.32, 285, 50, 10.0, 0.30),
        # Fine crown shoots
        (510, 290, -math.pi * 0.62, 190, 42, 9.0, 0.42),
        (514, 285, -math.pi * 0.38, 195, 42, 9.0, 0.42),
        # Central dominant leader frond
        (512, 930, -math.pi * 0.50, 810, 60, 11.2, 0.12),
    ]
    for args in sub_shoots:
        draw_shoot(*args)

    # Strong woody main petiole stem at base
    cd.line([(512, 995), (512, 520)], fill=(86, 48, 32, 255), width=11)
    cd.line([(512, 520), (512, 180)], fill=(76, 56, 36, 255), width=6)

    # Downsample slight AA? Keep crisp 1024x1024 RGBA!
    h_arr = np.asarray(h_img.filter(ImageFilter.GaussianBlur(radius=1.0)), dtype=np.float32) / 255.0
    n_img = height_to_normal(h_arr, strength=5.0)

    col_path = V4_DIR / "redwood_frond_albedo.webp"
    norm_path = V4_DIR / "redwood_frond_normal.webp"
    col_img.save(col_path, "WEBP", lossless=False, quality=94, method=4)
    n_img.save(norm_path, "WEBP", quality=92, method=4)
    print(f"[Botanical] Saved {col_path.name} ({col_path.stat().st_size/1024:.0f} KB) & {norm_path.name}")


def build_redwood_bark_textures():
    """V10 2048x2048 ultra-deeply fissured Pacific Bonsai Museum aged Coast Redwood bark.
    Carves deep shadowed longitudinal canyons, peeling stringy cinnamon-mahogany inner fibers,
    weathered silver-taupe outer plates, and subtle creeping lichen/moss traces in crevices!"""
    S = 2048
    # Multi-scale anisotropic vertical Sequoia fibers + deep ravines + peeling bark flakes
    canyon    = tileable_fbm(S, octaves=5, base_freq=4,  seed=101, aniso_x=0.18, aniso_y=1.0)
    macro_fib = tileable_fbm(S, octaves=6, base_freq=9,  seed=157, aniso_x=0.16, aniso_y=1.0)
    fine_fib  = tileable_fbm(S, octaves=6, base_freq=28, seed=202, aniso_x=0.12, aniso_y=1.0)
    cross_crk = tileable_fbm(S, octaves=5, base_freq=18, seed=303, aniso_x=1.55, aniso_y=0.48)
    weather   = tileable_fbm(S, octaves=5, base_freq=7,  seed=314, aniso_x=0.45, aniso_y=0.90)
    lichen    = tileable_fbm(S, octaves=4, base_freq=16, seed=519, aniso_x=0.85, aniso_y=0.85)

    # Sharp sculpted longitudinal bark ridges separated by deep narrow charred crevices!
    raw_ridge = np.clip(canyon * 0.48 + macro_fib * 0.34 + fine_fib * 0.18, 0.0, 1.0)
    # Emphasize dramatic V-shaped deep splits (power curve + sharp crevice carving)
    furrow = np.power(raw_ridge, 1.55)
    # Cross-fracture horizontal bark flake steps
    furrow = np.clip(furrow - 0.19 * np.power(cross_crk, 2.0) + 0.08 * fine_fib, 0.0, 1.0)

    # Authentic aged Sequoia bonsai spectrum with genuine cavity occlusion baked into deep splits:
    c_crev   = np.array([0.022, 0.018, 0.016], dtype=np.float32)  # Deep dark fissure cavity
    c_cinn   = np.array([0.275, 0.145, 0.092], dtype=np.float32)  # Warm fibrous cinnamon-redwood inner ridge
    c_weath  = np.array([0.245, 0.220, 0.196], dtype=np.float32)  # Weathered taupe-grey bark plates
    c_silver = np.array([0.355, 0.335, 0.308], dtype=np.float32)  # Sun-bleached silver-grey outer stringy ridge
    c_lichen = np.array([0.115, 0.155, 0.088], dtype=np.float32)  # Subtle damp moss/lichen fleck in shaded splits

    t1 = np.clip(furrow * 2.1, 0.0, 1.0)[:, :, None]
    t2 = np.clip((furrow - 0.50) / 0.50, 0.0, 1.0)[:, :, None]
    w_mask = np.clip((weather - 0.34) / 0.44, 0.0, 1.0)[:, :, None]
    l_mask = (np.clip((lichen - 0.68) / 0.22, 0.0, 1.0) * np.clip(1.0 - furrow * 1.4, 0.0, 1.0))[:, :, None]

    mid_col = c_cinn * (1.0 - w_mask * 0.58) + c_weath * (w_mask * 0.58)
    albedo = c_crev * (1.0 - t1) + mid_col * t1
    albedo = albedo * (1.0 - t2 * 0.68) + c_silver * (t2 * 0.68)
    albedo = albedo * (1.0 - l_mask * 0.45) + c_lichen * (l_mask * 0.45)

    # Micro-fiber striation contrast + cavity AO darkening inside splits
    ao = np.clip(0.32 + 0.78 * np.power(furrow, 0.65), 0.24, 1.0)[:, :, None]
    albedo *= ao * (0.82 + 0.32 * fine_fib[:, :, None])

    # Deep matte fissures (0.99) vs slightly worn fibrous outer ridges (0.78)
    rough = np.clip(0.99 - np.power(furrow, 1.4) * 0.20 + cross_crk * 0.04, 0.78, 0.995)
    Image.fromarray((np.clip(albedo, 0, 1) * 255).astype(np.uint8)).save(V4_DIR / "redwood_bark_albedo.webp", "WEBP", quality=92)
    height_to_normal(furrow, strength=14.0).save(V4_DIR / "redwood_bark_normal.webp", "WEBP", quality=92)
    Image.fromarray((rough * 255).astype(np.uint8)).save(V4_DIR / "redwood_bark_roughness.webp", "WEBP", quality=90)
    print("[Botanical] Saved V10 2K ultra-deep fissured redwood_bark PBR set.")


def _load_font(candidates, size):
    for p in candidates:
        fp = Path(p)
        if fp.exists():
            try:
                return ImageFont.truetype(str(fp), size)
            except Exception:
                pass
    return ImageFont.load_default()


def build_bonsai_museum_plaque_textures():
    """V9 1024x512 Pacific Bonsai Museum Exhibit #139 ('Domoto' Coast Redwood) etched bronze-anodized gallery nameplate!"""
    W, H = 1024, 512
    # Deep brushed charcoal-bronze anodized aluminum gallery plate
    rng = np.random.default_rng(1390)
    # Horizontal fine brushed metal grain
    grain_x = rng.normal(0.0, 1.0, (H, 1)) * 0.55 + rng.normal(0.0, 1.0, (H, W)) * 0.45
    grain_blur = np.asarray(
        Image.fromarray(np.clip(grain_x * 22 + 128, 0, 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(1)),
        dtype=np.float32,
    ) / 255.0
    # Subtle warm gunmetal-bronze gradient across plate
    yy, xx = np.mgrid[0:H, 0:W]
    grad = 0.88 + 0.18 * (1.0 - yy / H) + 0.06 * np.sin(xx / W * math.pi)
    base = np.zeros((H, W, 3), dtype=np.float32)
    base[:, :, 0] = (0.095 + 0.022 * grain_blur) * grad
    base[:, :, 1] = (0.090 + 0.020 * grain_blur) * grad
    base[:, :, 2] = (0.084 + 0.018 * grain_blur) * grad

    img = Image.fromarray((np.clip(base, 0, 1) * 255).astype(np.uint8), mode="RGB")
    draw = ImageDraw.Draw(img)

    # Roughness & etched height masks (etched brass/ivory lettering is brighter & slightly smoother/raised!)
    h_img = Image.new("L", (W, H), 120)
    r_img = Image.new("L", (W, H), 108)  # ~0.42 brushed anodized roughness
    hd = ImageDraw.Draw(h_img)
    rd = ImageDraw.Draw(r_img)

    serif_bold = [
        r"C:\Windows\Fonts\georgiab.ttf",
        r"C:\Windows\Fonts\timesbd.ttf",
        r"C:\Windows\Fonts\cambriab.ttf",
    ]
    serif_italic = [
        r"C:\Windows\Fonts\georgiai.ttf",
        r"C:\Windows\Fonts\timesi.ttf",
    ]
    sans_bold = [
        r"C:\Windows\Fonts\segoeuib.ttf",
        r"C:\Windows\Fonts\arialbd.ttf",
    ]
    sans_reg = [
        r"C:\Windows\Fonts\segoeui.ttf",
        r"C:\Windows\Fonts\arial.ttf",
    ]

    f_num   = _load_font(sans_bold, 50)
    f_title = _load_font(serif_bold, 44)
    f_latin = _load_font(serif_italic, 23)
    f_meta  = _load_font(sans_bold, 22)
    f_body  = _load_font(sans_reg, 21)
    f_foot  = _load_font(sans_reg, 19)

    c_brass = (224, 198, 148)
    c_ivory = (238, 232, 216)
    c_muted = (176, 168, 152)
    c_rule  = (166, 140, 98)

    # Double hairline gallery border
    draw.rectangle([22, 22, W - 23, H - 23], outline=c_rule, width=3)
    draw.rectangle([32, 32, W - 33, H - 33], outline=(112, 96, 70), width=1)
    hd.rectangle([22, 22, W - 23, H - 23], outline=185, width=3)
    rd.rectangle([22, 22, W - 23, H - 23], outline=64, width=3)

    # Top-left catalog number box ("139", directly honoring Pacific Bonsai Museum Exhibit #139!)
    draw.rectangle([54, 56, 178, 134], outline=c_brass, width=2)
    draw.text((116, 95), "139", font=f_num, fill=c_brass, anchor="mm")
    hd.text((116, 95), "139", font=f_num, fill=215, anchor="mm")
    rd.text((116, 95), "139", font=f_num, fill=58, anchor="mm")

    # Main specimen title & botanical binomial
    draw.text((206, 62), "COAST REDWOOD  ·  DOMOTO", font=f_title, fill=c_ivory)
    hd.text((206, 62), "COAST REDWOOD  ·  DOMOTO", font=f_title, fill=220)
    rd.text((206, 62), "COAST REDWOOD  ·  DOMOTO", font=f_title, fill=62)

    draw.text((208, 118), "Sequoia sempervirens   —   Yose-ue Forest on Cleaved Grey Slate", font=f_latin, fill=c_brass)
    hd.text((208, 118), "Sequoia sempervirens   —   Yose-ue Forest on Cleaved Grey Slate", font=f_latin, fill=190)

    # Divider rule
    draw.line([(54, 166), (W - 54, 166)], fill=c_rule, width=2)
    hd.line([(54, 166), (W - 54, 166)], fill=180, width=2)

    # Curatorial metadata grid (true historical facts from Pacific Bonsai Museum #139 plaque!)
    rows = [
        ("ORIGINAL ARTIST:", "Toichi Domoto (Hayward, California)"),
        ("IN TRAINING SINCE:", "1960 (3-Year-Old Seedling)   ·   INITIAL STYLING: 1967"),
        ("MUSEUM REFERENCE:", "Pacific Bonsai Museum, Federal Way, WA (Exhibit #139)"),
    ]
    y_cur = 192
    for label, val in rows:
        draw.text((58, y_cur), label, font=f_meta, fill=c_brass)
        draw.text((314, y_cur), val, font=f_body, fill=c_ivory)
        hd.text((58, y_cur), label, font=f_meta, fill=185)
        hd.text((314, y_cur), val, font=f_body, fill=185)
        y_cur += 44

    # Subtle bottom rule & curatorial narrative
    draw.line([(54, 336), (W - 54, 336)], fill=(118, 102, 74), width=1)
    caption_lines = [
        "California nursery pioneer Toichi Domoto trained this Coast Redwood from a young",
        "1960 seedling into a living cathedral grove. Perched upon cleaved grey slate and",
        "Kyoto cushion moss, its furrowed bark and feathered needles echo ancient coastal fog.",
    ]
    cy = 358
    for line in caption_lines:
        draw.text((58, cy), line, font=f_foot, fill=c_muted)
        hd.text((58, cy), line, font=f_foot, fill=165)
        cy += 34

    albedo_path = V4_DIR / "bonsai_plaque_albedo.webp"
    norm_path = V4_DIR / "bonsai_plaque_normal.webp"
    rough_path = V4_DIR / "bonsai_plaque_roughness.webp"
    img.save(albedo_path, "WEBP", quality=94)
    h_arr = np.asarray(h_img.filter(ImageFilter.GaussianBlur(radius=0.8)), dtype=np.float32) / 255.0
    height_to_normal(h_arr, strength=3.6).save(norm_path, "WEBP", quality=92)
    r_img.save(rough_path, "WEBP", quality=90)
    print(f"[Botanical] Saved 1024x512 {albedo_path.name} ({albedo_path.stat().st_size/1024:.0f} KB) + normal/roughness!")


def build_kyoto_moss_textures():
    """1024x1024 velvety Kyoto cushion moss (Leucobryum) PBR set with organic tuft clusters & dark soil humus."""
    S = 1024
    tuft = tileable_fbm(S, octaves=5, base_freq=7, seed=404)
    micro = tileable_fbm(S, octaves=6, base_freq=32, seed=505)
    spores = tileable_fbm(S, octaves=4, base_freq=14, seed=606)

    h = np.clip(tuft * 0.65 + micro * 0.35, 0.0, 1.0)
    c_soil  = np.array([0.055, 0.052, 0.036], dtype=np.float32)
    c_deep  = np.array([0.095, 0.175, 0.068], dtype=np.float32)
    c_lush  = np.array([0.195, 0.315, 0.110], dtype=np.float32)
    c_gold  = np.array([0.320, 0.385, 0.145], dtype=np.float32)

    t1 = np.clip((h - 0.18) / 0.32, 0.0, 1.0)[:, :, None]
    t2 = np.clip((h - 0.45) / 0.38, 0.0, 1.0)[:, :, None]
    t3 = np.clip((spores - 0.65) / 0.35, 0.0, 1.0)[:, :, None] * t2
    albedo = c_soil * (1.0 - t1) + c_deep * t1
    albedo = albedo * (1.0 - t2) + c_lush * t2
    albedo = albedo * (1.0 - t3 * 0.55) + c_gold * (t3 * 0.55)

    rough = np.clip(0.98 - micro * 0.08, 0.86, 0.99)
    Image.fromarray((np.clip(albedo, 0, 1) * 255).astype(np.uint8)).save(V4_DIR / "kyoto_moss_albedo.webp", "WEBP", quality=92)
    height_to_normal(h, strength=6.5).save(V4_DIR / "kyoto_moss_normal.webp", "WEBP", quality=92)
    Image.fromarray((rough * 255).astype(np.uint8)).save(V4_DIR / "kyoto_moss_roughness.webp", "WEBP", quality=90)
    print("[Botanical] Saved 1K kyoto_moss PBR set.")


def build_grey_slate_textures():
    """V10 2048x2048 ULTRA-ROUGH jagged cleaved natural grey slate PBR set:
    deep fractured shale steps, rough chipped mineral craters, jagged micro-cleavage scars,
    high matte mineral roughness (0.84-0.98) and razor-deep rock normal relief!"""
    S = 2048
    strata = tileable_fbm(S, octaves=6, base_freq=4,  seed=707, aniso_x=0.45, aniso_y=1.0)
    chips  = tileable_fbm(S, octaves=6, base_freq=14, seed=741, aniso_x=0.80, aniso_y=1.15)
    grit   = tileable_fbm(S, octaves=6, base_freq=48, seed=808, aniso_x=1.0,  aniso_y=1.0)
    cracks = tileable_fbm(S, octaves=5, base_freq=10, seed=909, aniso_x=1.2,  aniso_y=0.65)

    # Sharp fractured terraced shale shelves (real split sedimentary rock steps, NOT smooth!)
    step_shale = np.floor(strata * 7.0) / 7.0
    sharp_edge = np.abs(strata * 7.0 - np.floor(strata * 7.0) - 0.5) * 2.0
    crack_carve = np.exp(-np.power((cracks - 0.50) * 34.0, 2.0))
    # Combine terraced fracture steps + chipped rock pockets + coarse mineral grit
    height = np.clip(
        step_shale * 0.42
        + strata * 0.24
        + np.power(chips, 1.35) * 0.22
        + grit * 0.16
        - crack_carve * 0.28,
        0.0,
        1.0,
    )

    # Rugged natural blue-charcoal cleft slate palette with dark fractured crevices & mineral rust/quartz flecks
    c_crev  = np.array([0.075, 0.082, 0.094], dtype=np.float32)
    c_mid   = np.array([0.215, 0.232, 0.258], dtype=np.float32)
    c_edge  = np.array([0.360, 0.382, 0.410], dtype=np.float32)
    c_vein  = np.array([0.500, 0.520, 0.545], dtype=np.float32)

    albedo = c_crev * (1.0 - height[:, :, None]) + c_mid * height[:, :, None]
    # Brighter chipped rock edges along sharp cleavage steps
    albedo = albedo * (1.0 - (1.0 - sharp_edge[:, :, None]) * 0.22) + c_edge * ((1.0 - sharp_edge[:, :, None]) * 0.22)
    # Darken fracture cracks & add coarse grit speckling
    albedo *= (1.0 - crack_carve[:, :, None] * 0.55) * (0.84 + 0.30 * grit[:, :, None])
    vein = np.exp(-np.power((tileable_fbm(S, octaves=4, base_freq=6, seed=919) - 0.52) * 38.0, 2.0)) * 0.16
    albedo = np.clip(albedo + c_vein * vein[:, :, None], 0.0, 1.0)

    # MUCH higher natural matte rock roughness (0.83 - 0.99, zero silky sheen!)
    rough = np.clip(0.95 - (1.0 - sharp_edge) * 0.09 + grit * 0.08 + crack_carve * 0.05, 0.82, 0.995)

    Image.fromarray((albedo * 255).astype(np.uint8)).save(V4_DIR / "grey_slate_albedo.webp", "WEBP", quality=92)
    height_to_normal(height, strength=14.5).save(V4_DIR / "grey_slate_normal.webp", "WEBP", quality=92)
    Image.fromarray((rough * 255).astype(np.uint8)).save(V4_DIR / "grey_slate_roughness.webp", "WEBP", quality=90)
    print("[Botanical] Saved V10 2K ultra-rough fractured grey_slate PBR set.")


def main():
    V4_DIR.mkdir(parents=True, exist_ok=True)
    build_redwood_frond_textures()
    build_redwood_bark_textures()
    build_kyoto_moss_textures()
    build_grey_slate_textures()
    build_bonsai_museum_plaque_textures()


if __name__ == "__main__":
    main()
