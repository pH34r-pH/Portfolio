"""Bake a 1.68 m honed slate blank and the four mobile material sets.

Run python scripts/bake_honed_slate.py (numpy, scipy, pillow). The periodic
master is evaluated in strips with a one-pixel apron for the height derivatives.
Both slate sizes are integrated from the same 8192² fields, never from a lossy
preview. No illumination, object contacts or interaction marks are baked here.
"""
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates, zoom


ASSETS = Path(__file__).resolve().parents[1] / "site/experimental/assets"
BLANK = 8192
PITCH_UM = 1_680_000 / BLANK
# Desk normalScale and roughness. Also used by finishMips.js.
SLATE = (.026, .41)


@lru_cache(maxsize=None)
def lattice(seed, rows, cols):
    # Oversample the slow fields once so interpolation of the carrier is smooth.
    rng = np.random.default_rng(seed)
    field = rng.standard_normal((rows, cols), dtype=np.float32)
    if max(rows, cols) < 512:
        field = zoom(field, 4, mode="grid-wrap", grid_mode=True)
    return (field - field.mean()) / field.std()


def noise(seed, x, y, cols, rows):
    field = lattice(seed, rows, cols)
    coords = np.broadcast_arrays(y * field.shape[0], x * field.shape[1])
    return map_coordinates(field, coords, order=1, mode="grid-wrap")


def minerals(x, y):
    # Undulating beds cut diagonally. Every cross-axis frequency is integral
    # around the blank so edges join at precisely the same phase and slope.
    fold = (.019 * noise(1, x, y, 4, 5) + .005 * noise(2, x, y, 13, 14)
            + .0012 * noise(3, x, y, 39, 58) + .00032 * noise(4, x, y, 194, 218))
    u = x - .23 * fold
    v = y + .2 * x + fold
    bed = noise(5, u, v, 6, 25)
    ribbon = noise(6, u, v, 31, 120)
    lamina = noise(7, u, v, 176, 770)
    silt = noise(8, x, y, 673, 924)
    grain = noise(9, x, y, 2603, 2780)
    # Discontinuous quartz strings and isolated iron-bearing inclusions.
    # Their edges interrupt the polish, but don't cast a baked shadow.
    trace = noise(10, u, v, 5, 20) + .076 * ribbon + .024 * lamina + .014 * grain
    quartz = np.exp(-np.square(trace * 24)) * np.clip(.48 + bed * .38, 0, 1)
    rust = np.clip(.69 * noise(11, x, y, 85, 76) + .32 * silt + .26 * grain - 1.31, 0, 1)
    void = np.clip(.59 * silt + .78 * grain - 1.19, 0, 1)
    mica = np.clip(.61 * lamina + .37 * grain + .21 * ribbon - .64, 0, 1)
    tone = np.exp(.127 * bed + .103 * ribbon + .154 * lamina + .182 * silt + .15 * grain)
    pigment = tone + 1.91 * quartz + .74 * mica - .52 * void
    # The lap cuts the grain tips down together. Leave long, low ridges
    # several mm apart, plus the deeper scratches trapped at their edges.
    ridges = 39 * noise(12, u, v, 165, 365) + 42 * noise(13, x, y, 177, 134)
    height = (ridges + 24 * bed + 8.2 * ribbon + 4.3 * lamina + 4.8 * silt + 1.4 * grain
              + 12 * quartz + 4.6 * mica - 34 * void)
    width = .948 - .016 * ribbon - .027 * lamina - .087 * mica - .08 * quartz + .11 * void
    return pigment, rust, height, np.clip(width, .71, 1)


def average(field, k):
    h, w = field.shape[:2]
    return field.reshape(h // k, k, w // k, k, *field.shape[2:]).mean(axis=(1, 3))


def filtered_finish(sx, sy, rough, k, profile):
    # E[alpha²] + unresolved slope variance for GGX, with alpha = r².
    # Slopes are measured before normalScale. Preserve their first moment
    # and put the subpixel spread into the highlight, not the colour.
    tilt, base = profile
    u, v = average(sx, k), average(sy, k)
    spread = np.maximum(0, average(sx * sx + sy * sy, k) - u * u - v * v)
    r4 = average(rough ** 4, k) + spread * tilt ** 2 / base ** 4
    axis = np.stack((u, v, np.ones_like(u)), axis=-1)
    axis /= np.sqrt(1 + u * u + v * v)[..., None]
    return .5 + .5 * axis, np.sqrt(np.sqrt(r4))


def write_set(out, name, linear, normal, rough):
    out.mkdir(exist_ok=True, parents=True)
    srgb = np.where(linear <= .0031308, 12.92 * linear, 1.055 * linear ** (1 / 2.4) - .055)
    for suffix, data, quality in (("albedo", srgb, 96), ("normal", normal, 96), ("roughness", rough, 94)):
        pixels = np.rint(np.clip(data, 0, 1) * 255).astype(np.uint8)
        path = out / f"{name}_{suffix}.webp"
        Image.fromarray(pixels).save(path, "WEBP", quality=quality, method=5)
        print(path.relative_to(ASSETS), pixels.shape[0], path.stat().st_size, flush=True)


def bake_slate():
    levels = {}
    for size in (2048, 1024):
        levels[size] = tuple(np.empty((size, size, d), np.float32) for d in (3, 3, 1))
    x = (np.arange(BLANK, dtype=np.float32)[None, :] + .5) / BLANK
    step = 128
    for start in range(0, BLANK, step):
        y = (np.arange(start - 1, start + step + 1, dtype=np.float32)[:, None] + .5) / BLANK
        pigment, rust, height, width = minerals(x, y)
        # OpenGL +Y points up the map. Image row indices increase down.
        centre = height[1:-1]
        sx = (np.roll(centre, 1, axis=1) - np.roll(centre, -1, axis=1)) / (2 * PITCH_UM * SLATE[0])
        sy = (height[2:] - height[:-2]) / (2 * PITCH_UM * SLATE[0])
        for size, (colour, normal, rough) in levels.items():
            k = BLANK // size
            rows = slice(start // k, (start + step) // k)
            flakes = average(pigment[1:-1], k)
            oxide = average(rust[1:-1], k)
            colour[rows] = flakes[..., None] + oxide[..., None] * np.array([1.1, .23, -.26], np.float32)
            normal[rows], rough[rows, :, 0] = filtered_finish(sx, sy, width[1:-1], k, SLATE)
    for size, (colour, normal, rough) in levels.items():
        # Match roomGeometrySpec.js and the existing indirect-light probes.
        colour *= np.array([.020, .023, .028]) / colour.mean((0, 1), dtype=np.float64)
        out = ASSETS / "v4"
        write_set(out if size == 2048 else out / "mobile", "grey_slate", colour, normal, rough[..., 0])


def bake_mobile(name, profile):
    root = ASSETS / "textures_v3"

    def load(suffix):
        with Image.open(root / f"{name}_{suffix}.webp") as image:
            return np.asarray(image.convert("RGB"), np.float32) / 255

    srgb = load("albedo")
    linear = np.where(srgb <= .04045, srgb / 12.92, ((srgb + .055) / 1.055) ** 2.4)
    n = 2 * load("normal") - 1
    z = np.maximum(.25, n[..., 2])
    rough = load("roughness")[..., 1]
    normal, width = filtered_finish(n[..., 0] / z, n[..., 1] / z, rough, 2, profile)
    write_set(root / "mobile", name, average(linear, 2), normal, width)


if __name__ == "__main__":
    bake_slate()
    lattice.cache_clear()
    # Materials shared between objects use a representative finish.
    bake_mobile("walnut", (.22, .46))
    bake_mobile("carpet", (.65, .94))
    bake_mobile("hemp", (.86, 1.0))
