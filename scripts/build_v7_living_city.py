"""
V7 Living City Plate & Depth-Map Generator (100% Pixel-Locked Day/Night + Car-Free Roads + True Depth Buffer).

1. Preserves the pristine 3200x2400 Nishi-Shinjuku Daytime master photo as the single locked camera vantage
   so Dawn, Day, Dusk, and Night share 100.00% identical skyscrapers, mullions, bridges, and street lanes.
2. Removes static frozen vehicles/buses/pedestrians from the visible street avenues via road-aligned asphalt
   inpainting so animated live 3D vehicle & pedestrian sprites own all motion on the roads!
3. Generates a physically graded, pixel-locked Nighttime Tokyo plate by:
   - Segmenting the overcast daytime sky -> deep Tokyo nocturnal midnight sky with warm urban horizon glow
   - Cooling/darkening concrete & glass skyscraper facades into authentic nocturnal shadow
   - Extracting the ACTUAL skyscraper window panes via morphological local contrast and lighting realistic
     contiguous office-floor bands (3200K warm halogen, 5200K office fluorescent, subtle cyan tech glow)
   - Casting warm amber sodium-vapor streetlight pools along the exact multi-lane Shinjuku avenues & crosswalks
4. Generates a pixel-aligned 1024x768 Depth Map (`city_depth.webp`) encoding distance from foreground towers
   (~50m) -> mid-ground towers (~240m) -> distant Docomo spire (~650m) -> sky (1000m) for exponential
   Beer-Lambert fog, rain mist, and snow density!
"""

import shutil
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

REPO = Path(r"C:\Users\tyler\source\Portfolio")
V4_DIR = REPO / "site" / "experimental" / "assets" / "v4"
BACKUP_DAY = Path(r"C:\Users\tyler\.t3\tools\v7_src_shinjuku_day.webp")


def poly_mask(w, h, norm_pts, blur=0.0):
    img = Image.new("L", (w, h), 0)
    draw = ImageDraw.Draw(img)
    pts = [(x * w, y * h) for x, y in norm_pts]
    draw.polygon(pts, fill=255)
    if blur > 0:
        img = img.filter(ImageFilter.GaussianBlur(radius=blur))
    return np.asarray(img, dtype=np.float32) / 255.0


def remove_static_vehicles(rgb):
    """Cleanly inpaint static bright/dark cars & buses on the 3 visible street avenues into clean asphalt."""
    h, w, _ = rgb.shape
    out = rgb.copy()

    # Exact street-asphalt road polygons in normalized (x, y) coords of shinjuku_day.webp:
    # 1. Right-side descending multi-lane avenue (x ~ 0.82..1.00, y ~ 0.74..1.00)
    # 2. Center-bottom diagonal avenue running past black tower (x ~ 0.37..0.60, y ~ 0.74..0.93)
    # 3. Lower-center parking/turning bay with 2 white buses (x ~ 0.42..0.58, y ~ 0.88..0.99)
    # 4. Left-side distant avenue (x ~ 0.11..0.20, y ~ 0.65..0.77)
    road_polys = [
        [(0.955, 0.765), (1.000, 0.775), (0.980, 1.000), (0.835, 1.000)],
        [(0.375, 0.875), (0.578, 0.742), (0.586, 0.798), (0.395, 0.922)],
        [(0.430, 0.915), (0.560, 0.890), (0.575, 0.985), (0.440, 0.995)],
        [(0.115, 0.745), (0.175, 0.655), (0.200, 0.665), (0.145, 0.765)],
    ]

    # Compute smooth local asphalt color via directional large-radius blur (eliminates small car/bus blobs!)
    pil = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8))
    asphalt_smooth = np.asarray(pil.filter(ImageFilter.GaussianBlur(radius=28)), dtype=np.float32) / 255.0
    asphalt_med = np.asarray(pil.filter(ImageFilter.MedianFilter(size=15)), dtype=np.float32) / 255.0

    # Target neutral wet-slate asphalt tone blended with local road illumination
    lum = rgb[:, :, 0] * 0.299 + rgb[:, :, 1] * 0.587 + rgb[:, :, 2] * 0.114
    sat = np.max(rgb, axis=2) - np.min(rgb, axis=2)

    # Detect vehicles on road: bright white/silver roofs, red/orange buses, or deep black chassis contrasting with asphalt
    med_lum = asphalt_med[:, :, 0] * 0.299 + asphalt_med[:, :, 1] * 0.587 + asphalt_med[:, :, 2] * 0.114
    car_anomaly = (
        (np.abs(lum - med_lum) > 0.085)
        | (lum > 0.52)
        | (sat > 0.11)
        | (lum < 0.18)
    ).astype(np.float32)

    # Slightly dilate vehicle mask so car shadows & edges vanish cleanly into smooth asphalt
    car_mask_img = Image.fromarray((car_anomaly * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(size=9))
    car_mask_img = car_mask_img.filter(ImageFilter.GaussianBlur(radius=4.5))
    car_mask = np.asarray(car_mask_img, dtype=np.float32) / 255.0

    # Fine road asphalt grain so painted-over cars never look plastic/blurry
    rng = np.random.default_rng(707)
    grain = rng.normal(0.0, 0.012, (h, w, 1)).astype(np.float32)
    clean_asphalt = np.clip(asphalt_smooth * 0.72 + np.array([0.27, 0.28, 0.29], dtype=np.float32) * 0.28 + grain, 0.0, 1.0)

    total_road = np.zeros((h, w), dtype=np.float32)
    for poly in road_polys:
        total_road = np.maximum(total_road, poly_mask(w, h, poly, blur=3.0))

    blend = np.clip(total_road * np.clip(car_mask * 1.45, 0.0, 1.0), 0.0, 1.0)[:, :, None]
    out = out * (1.0 - blend) + clean_asphalt * blend
    return out


def build_sky_mask(rgb):
    """Accurate segmentation of the overcast daytime Tokyo sky at the top of shinjuku_day.webp."""
    h, w, _ = rgb.shape
    lum = rgb[:, :, 0] * 0.299 + rgb[:, :, 1] * 0.587 + rgb[:, :, 2] * 0.114
    sat = np.max(rgb, axis=2) - np.min(rgb, axis=2)
    yy = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]

    # Overcast sky is bright (lum > 0.60 in upper sky, 0.68 lower), low saturation (sat < 0.075), and above y = 0.56
    lum_thresh = np.where(yy < 0.41, 0.59, 0.68)
    raw_sky = ((lum > lum_thresh) & (sat < 0.075) & (yy < 0.56)).astype(np.float32)
    # Exclude the bright white foreground skyscraper on the right (x in 0.575..0.815) & left tower (x < 0.125)
    white_tower = poly_mask(w, h, [(0.580, 0.025), (0.640, 0.0), (0.812, 0.0), (0.802, 0.96), (0.575, 0.91)], blur=1.5)
    left_tower = poly_mask(w, h, [(0.0, 0.0), (0.122, 0.0), (0.128, 0.96), (0.0, 0.96)], blur=1.5)
    black_tower = poly_mask(w, h, [(0.246, 0.025), (0.345, 0.008), (0.444, 0.068), (0.440, 0.83), (0.248, 0.78)], blur=1.5)
    raw_sky *= (1.0 - np.maximum(white_tower, np.maximum(left_tower, black_tower)))

    # Keep upper connected sky clean with gentle anti-aliased edge
    sky_img = Image.fromarray((np.clip(raw_sky, 0, 1) * 255).astype(np.uint8))
    sky_img = sky_img.filter(ImageFilter.MinFilter(size=5)).filter(ImageFilter.MaxFilter(size=5))
    sky_img = sky_img.filter(ImageFilter.GaussianBlur(radius=2.2))
    return np.asarray(sky_img, dtype=np.float32) / 255.0


def build_depth_map(rgb, sky_mask):
    """Generate a crisp 1024x768 depth buffer aligned pixel-for-pixel with shinjuku_day.webp.
    0.0 = near (~40m foreground skyscraper), 1.0 = far (1000m open sky)."""
    h, w, _ = rgb.shape
    # Base distant skyline depth (~0.72) grading down toward foreground street
    yy = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    depth = np.clip(0.76 - np.maximum(0.0, yy - 0.52) * 1.15, 0.20, 0.78) * np.ones((h, w), dtype=np.float32)

    # Layer buildings back-to-front (painter's order in distance!)
    layers = [
        # Distant NTT Docomo Yoyogi spire & far Shinjuku towers (~580m -> 0.74)
        (0.74, [(0.52, 0.34), (0.58, 0.34), (0.58, 0.58), (0.52, 0.58)]),
        # Mid-background right office towers (~280m -> 0.48)
        (0.48, [(0.80, 0.38), (1.00, 0.38), (1.00, 0.72), (0.80, 0.72)]),
        # Mid-center office towers between black & white skyscrapers (~320m -> 0.52)
        (0.52, [(0.43, 0.38), (0.58, 0.38), (0.58, 0.68), (0.43, 0.68)]),
        # Mid-left grey background tower & Cocoon tower (~260m -> 0.44)
        (0.44, [(0.12, 0.38), (0.26, 0.17), (0.26, 0.74), (0.12, 0.74)]),
        # Elevated circular pedestrian bridge & street canyon (~115m -> 0.24)
        (0.24, [(0.79, 0.62), (1.00, 0.64), (1.00, 1.00), (0.76, 1.00)]),
        (0.22, [(0.10, 0.68), (0.60, 0.66), (0.65, 1.00), (0.10, 1.00)]),
        # Prominent black X-braced skyscraper (Shinjuku Mitsui, ~110m -> 0.22)
        (0.22, [(0.245, 0.025), (0.345, 0.008), (0.446, 0.068), (0.442, 0.83), (0.348, 0.84), (0.248, 0.76)]),
        # Prominent foreground white gridded skyscraper (~80m -> 0.14)
        (0.14, [(0.580, 0.025), (0.640, 0.0), (0.812, 0.0), (0.800, 0.965), (0.730, 0.975), (0.576, 0.900)]),
        # Foreground-left edge skyscraper & lower circular rotunda roof (~48m -> 0.06)
        (0.06, [(0.0, 0.0), (0.122, 0.0), (0.124, 0.94), (0.0, 0.97)]),
        (0.05, [(0.0, 0.86), (0.275, 0.86), (0.280, 1.00), (0.0, 1.00)]),
    ]
    for dval, pts in layers:
        m = poly_mask(w, h, pts, blur=4.0)
        depth = depth * (1.0 - m) + dval * m

    # Open sky is strictly infinity (1.0)
    depth = depth * (1.0 - sky_mask) + 1.0 * sky_mask

    # Downsample smoothly to 1024x768 for clean GPU bilinear filtering
    d_img = Image.fromarray((np.clip(depth, 0.0, 1.0) * 255).astype(np.uint8))
    d_img = d_img.resize((1024, 768), Image.Resampling.LANCZOS)
    return d_img


def synthesize_locked_night(day_rgb, sky_mask):
    """Derive a 100% pixel-locked Tokyo Nighttime plate directly from the cleaned 4K Daytime master!"""
    h, w, _ = day_rgb.shape
    pil_day = Image.fromarray((np.clip(day_rgb, 0, 1) * 255).astype(np.uint8))

    # 1. Deep nocturnal Tokyo sky gradient (cool indigo zenith -> faint urban amber-blue horizon glow)
    yy = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    sky_top = np.array([0.020, 0.028, 0.052], dtype=np.float32)
    sky_bot = np.array([0.058, 0.068, 0.105], dtype=np.float32)
    t_sky = np.clip(yy / 0.55, 0.0, 1.0)[:, :, None]
    night_sky = sky_top * (1.0 - t_sky) + sky_bot * t_sky

    # 2. Darken & cool daytime architectural facades into realistic nocturnal concrete/steel shadow
    lum = day_rgb[:, :, 0] * 0.299 + day_rgb[:, :, 1] * 0.587 + day_rgb[:, :, 2] * 0.114
    facade_dark = day_rgb * np.array([0.105, 0.122, 0.165], dtype=np.float32)
    # Preserve subtle silhouette contrast on dark glass & concrete mullions
    facade_dark = np.power(np.clip(facade_dark, 0.0, 1.0), 1.12) * 1.15
    # Slight upward ambient city bounce on lower building bases near street level
    street_bounce = np.clip((yy - 0.55) / 0.45, 0.0, 1.0)[:, :, None]
    facade_dark += day_rgb * np.array([0.095, 0.068, 0.042], dtype=np.float32) * street_bounce

    # 3. Extract ACTUAL skyscraper window panes via morphological local contrast!
    # In shinjuku_day.webp, office window panes are crisp dark rectangles recessed inside lighter mullions!
    gray_u8 = (np.clip(lum, 0, 1) * 255).astype(np.uint8)
    gray_pil = Image.fromarray(gray_u8)
    local_bright = np.asarray(gray_pil.filter(ImageFilter.MaxFilter(size=15)), dtype=np.float32) / 255.0
    local_mean = np.asarray(gray_pil.filter(ImageFilter.GaussianBlur(radius=14)), dtype=np.float32) / 255.0

    # Window cavities are locally darker than surrounding spandrel/mullions!
    win_score = np.clip((local_bright - lum - 0.085) * 4.2, 0.0, 1.0)
    win_score *= np.clip((local_mean - lum - 0.025) * 7.5, 0.0, 1.0)
    # Exclude green trees & open sky & street asphalt from window illumination!
    greenness = day_rgb[:, :, 1] - np.maximum(day_rgb[:, :, 0], day_rgb[:, :, 2])
    not_foliage = np.clip(1.0 - (greenness - 0.015) * 28.0, 0.0, 1.0)
    building_zone = (1.0 - sky_mask) * not_foliage * np.clip((0.92 - yy) * 10.0, 0.0, 1.0)
    # Exclude lower circular rotunda roof on bottom-left (x < 0.28, y > 0.85)
    rotunda = poly_mask(w, h, [(0.0, 0.84), (0.285, 0.84), (0.285, 1.0), (0.0, 1.0)], blur=4.0)
    building_zone *= (1.0 - rotunda)
    # Exclude road asphalt strips from office window glow
    road_excl = np.maximum(
        poly_mask(w, h, [(0.82, 0.74), (1.00, 0.74), (1.00, 1.00), (0.80, 1.00)], blur=4.0),
        poly_mask(w, h, [(0.34, 0.74), (0.60, 0.72), (0.60, 1.00), (0.34, 1.00)], blur=4.0),
    )
    building_zone *= (1.0 - road_excl)

    # Also detect horizontal glass strip windows on the dark black X-braced tower (`Shinjuku Mitsui`)
    black_tower_mask = poly_mask(w, h, [(0.248, 0.045), (0.348, 0.032), (0.440, 0.085), (0.436, 0.81), (0.348, 0.82), (0.252, 0.75)], blur=2.0)
    # On the dark glass tower, windows are the BRIGHTER horizontal bands between dark spandrels
    dark_tower_wins = np.clip((lum - local_mean - 0.028) * 6.5, 0.0, 0.78) * black_tower_mask
    win_mask = np.maximum(win_score * building_zone * (1.0 - black_tower_mask * 0.85), dark_tower_wins)

    # Realistic contiguous corporate office floor occupancy pattern (lit horizontal floor bands, NOT random confetti!)
    rng = np.random.default_rng(42099)
    # Coarse grid (horizontal floor bands ~18px tall, office suites ~70px wide)
    gh, gw = max(1, h // 18), max(1, w // 68)
    suite_occ = (rng.random((gh, gw)) < 0.34).astype(np.float32)
    # Make a few entire corporate floors brightly lit late into the Tokyo night
    floor_boost = (rng.random((gh, 1)) < 0.16).astype(np.float32) * 0.85
    suite_occ = np.clip(suite_occ + floor_boost, 0.0, 1.0)
    suite_img = Image.fromarray((suite_occ * 255).astype(np.uint8)).resize((w, h), Image.Resampling.BILINEAR)
    occ_map = np.asarray(suite_img, dtype=np.float32) / 255.0

    # Per-suite realistic Kelvin color temperature (warm 3200K halogen, crisp 5200K white, subtle cool 6500K)
    ct_grid = rng.random((gh, gw)).astype(np.float32)
    ct_map = np.asarray(Image.fromarray((ct_grid * 255).astype(np.uint8)).resize((w, h), Image.Resampling.BILINEAR), dtype=np.float32) / 255.0
    col_warm = np.array([1.00, 0.86, 0.64], dtype=np.float32)
    col_neut = np.array([0.92, 0.96, 1.00], dtype=np.float32)
    col_cool = np.array([0.74, 0.88, 1.00], dtype=np.float32)
    win_tint = np.where(ct_map[:, :, None] < 0.45, col_warm, np.where(ct_map[:, :, None] < 0.85, col_neut, col_cool))

    lit_windows = np.clip(win_mask * occ_map * 1.65, 0.0, 1.0)[:, :, None] * win_tint * 1.15

    # Soft optical glow bloom bleeding gently around illuminated office windows
    lit_u8 = (np.clip(lit_windows, 0, 1) * 255).astype(np.uint8)
    lit_bloom = np.asarray(Image.fromarray(lit_u8).filter(ImageFilter.GaussianBlur(radius=9.0)), dtype=np.float32) / 255.0

    # 4. Continuous warm sodium-amber Tokyo avenue asphalt wash + crisp pinpoint streetlamp bulbs!
    street_wash = Image.new("RGB", (w, h), (0, 0, 0))
    sw = ImageDraw.Draw(street_wash)
    sw.polygon([(0.955 * w, 0.765 * h), (1.000 * w, 0.775 * h), (0.980 * w, 1.000 * h), (0.835 * w, 1.000 * h)], fill=(195, 132, 68))
    sw.polygon([(0.375 * w, 0.875 * h), (0.578 * w, 0.742 * h), (0.586 * w, 0.798 * h), (0.395 * w, 0.922 * h)], fill=(175, 120, 62))
    sw.polygon([(0.800 * w, 0.660 * h), (1.000 * w, 0.680 * h), (1.000 * w, 0.715 * h), (0.800 * w, 0.695 * h)], fill=(180, 140, 86))
    street_glow_soft = np.asarray(street_wash.filter(ImageFilter.GaussianBlur(radius=42.0)), dtype=np.float32) / 255.0

    street_bulbs = Image.new("RGB", (w, h), (0, 0, 0))
    sd = ImageDraw.Draw(street_bulbs)
    for t in np.linspace(0.0, 1.0, 14):
        lx = (0.962 - t * 0.125) * w
        ly = (0.768 + t * 0.228) * h
        sd.ellipse((lx - 4, ly - 4, lx + 4, ly + 4), fill=(255, 224, 165))
        lx2 = (0.996 - t * 0.042) * w
        sd.ellipse((lx2 - 3.5, ly - 3.5, lx2 + 3.5, ly + 3.5), fill=(255, 218, 155))
    for t in np.linspace(0.0, 1.0, 10):
        lx = (0.388 + t * 0.188) * w
        ly = (0.892 - t * 0.135) * h
        sd.ellipse((lx - 4, ly - 4, lx + 4, ly + 4), fill=(255, 220, 158))
    for t in np.linspace(0.0, 1.0, 7):
        lx = (0.55 + t * 0.13) * w
        ly = (0.905 + t * 0.06) * h
        sd.ellipse((lx - 5, ly - 4, lx + 5, ly + 4), fill=(255, 230, 178))
    street_glow_core = np.asarray(street_bulbs.filter(ImageFilter.GaussianBlur(radius=4.5)), dtype=np.float32) / 255.0

    # 5. Subtle red rooftop aviation warning beacons on major skyscrapers
    beacons = Image.new("RGB", (w, h), (0, 0, 0))
    bd = ImageDraw.Draw(beacons)
    for bx, by in ((0.345, 0.022), (0.435, 0.072), (0.558, 0.365), (0.640, 0.014), (0.920, 0.422)):
        bd.ellipse((bx * w - 7, by * h - 7, bx * w + 7, by * h + 7), fill=(255, 42, 28))
    beacon_glow = np.asarray(beacons.filter(ImageFilter.GaussianBlur(radius=6.0)), dtype=np.float32) / 255.0

    # Composite final pixel-locked nocturnal Tokyo plate!
    night = facade_dark * (1.0 - sky_mask[:, :, None]) + night_sky * sky_mask[:, :, None]
    night += lit_windows + lit_bloom * 0.42
    night += street_glow_soft * 0.48 + street_glow_core * 0.55
    night += beacon_glow * 0.85
    return np.clip(night, 0.0, 1.0)


def main():
    day_path = V4_DIR / "shinjuku_day.webp"
    night_path = V4_DIR / "shinjuku_night.webp"
    depth_path = V4_DIR / "city_depth.webp"

    if not BACKUP_DAY.exists():
        BACKUP_DAY.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(day_path, BACKUP_DAY)
        print(f"[Backup] Saved pristine source plate to {BACKUP_DAY}")

    src_img = Image.open(BACKUP_DAY).convert("RGB")
    day_rgb = np.asarray(src_img, dtype=np.float32) / 255.0
    print(f"[City] Loaded master plate {src_img.size}")

    print("[City] Removing static cars & buses from road avenues...")
    clean_day = remove_static_vehicles(day_rgb)

    print("[City] Segmenting sky & generating edge-aligned depth buffer...")
    sky_mask = build_sky_mask(clean_day)
    depth_img = build_depth_map(clean_day, sky_mask)

    print("[City] Synthesizing 100% pixel-locked Tokyo night plate from real skyscraper windows...")
    locked_night = synthesize_locked_night(clean_day, sky_mask)

    Image.fromarray((np.clip(clean_day, 0, 1) * 255).astype(np.uint8)).save(day_path, "WEBP", quality=90, method=4)
    Image.fromarray((np.clip(locked_night, 0, 1) * 255).astype(np.uint8)).save(night_path, "WEBP", quality=90, method=4)
    depth_img.save(depth_path, "WEBP", quality=92, method=4)

    for p in (day_path, night_path, depth_path):
        print(f"[Saved] {p.name}: {p.stat().st_size / (1024 * 1024):.2f} MB")


if __name__ == "__main__":
    main()
