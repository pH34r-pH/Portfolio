"""
Offline Cloth Physics Simulator & Luma-Packed (3W x H) Geometry Video Encoder.

Simulates a 64x64 (4,096 verts, 7,938 tris) architectural silk cloth using
multi-substep XPBD/Verlet constraints (structural, shear, bending, gravity,
air drag, monolith collision, and a choreographed torsional twist + reveal).

Packs world-space (X, Y, Z) normalized coordinates side-by-side into a single
3W x H grayscale (Y-only) luma video so standard 4:2:0 hardware decoders give
full spatial resolution to all three 3D axes with zero chroma subsampling.
"""

import json
import math
import os
import subprocess
import sys
import numpy as np

W, H = 64, 64
NUM_FRAMES = 90
FPS = 30
SUBSTEPS = 6
DT = (1.0 / FPS) / SUBSTEPS
SOLVER_ITERS = 6

CLOTH_WIDTH = 2.6
CLOTH_DEPTH = 2.6


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def build_constraints(w: int, h: int, rest_pos: np.ndarray):
    """Build vectorized constraint arrays (i, j, rest_len, stiffness)."""
    pairs = []

    def add_grid_links(du: int, dv: int, stiffness: float):
        ys = np.arange(0, h - abs(dv))
        xs = np.arange(max(0, -du), w - max(0, du))
        gx, gy = np.meshgrid(xs, ys)
        i = (gy * w + gx).ravel()
        j = ((gy + dv) * w + (gx + du)).ravel()
        diff = rest_pos[j] - rest_pos[i]
        rlen = np.linalg.norm(diff, axis=1)
        pairs.append((i, j, rlen, np.full_like(rlen, stiffness)))

    # Structural (horizontal & vertical)
    add_grid_links(1, 0, 0.92)
    add_grid_links(0, 1, 0.92)
    # Shear (diagonals)
    add_grid_links(1, 1, 0.55)
    add_grid_links(-1, 1, 0.55)
    # Bending (2-ring skip links)
    add_grid_links(2, 0, 0.28)
    add_grid_links(0, 2, 0.28)
    return pairs


def simulate_cloth() -> np.ndarray:
    """Run offline cloth sim and return frames of shape (NUM_FRAMES, H, W, 3)."""
    u = np.linspace(-0.5, 0.5, W, dtype=np.float32)
    v = np.linspace(-0.5, 0.5, H, dtype=np.float32)
    uu, vv = np.meshgrid(u, v)

    # Initial flat cloth hovering above the obsidian sanctuary plinth
    pos = np.zeros((H, W, 3), dtype=np.float32)
    pos[..., 0] = uu * CLOTH_WIDTH
    pos[..., 1] = 1.35 + 0.04 * np.cos(uu * math.pi) * np.cos(vv * math.pi)
    pos[..., 2] = vv * CLOTH_DEPTH

    rest_flat = pos.reshape(-1, 3).copy()
    constraints = build_constraints(W, H, rest_flat)

    # Inverse mass: pin four subtle architectural anchor points dynamically
    inv_mass = np.ones((H, W), dtype=np.float32)

    p = pos.reshape(-1, 3).copy()
    p_prev = p.copy()

    # Pre-warm 40 substeps so frame 0 starts in a natural draped equilibrium
    def step_sim(phase: float, warm: bool = False):
        nonlocal p, p_prev
        vel = (p - p_prev) * 0.992
        p_prev = p.copy()

        # Choreographed forces:
        # 0.00 - 0.28: Gentle zen breathing drape over the plinth monolith
        # 0.28 - 0.70: Magical torsional vortex twist & lift
        # 0.70 - 1.00: Sweeping canopy peel-back to reveal the core
        twist_w = smoothstep(0.18, 0.58, phase) * (1.0 - 0.55 * smoothstep(0.72, 0.98, phase))
        reveal_w = smoothstep(0.55, 0.96, phase)

        # Gravity + gentle upward breeze
        acc = np.zeros_like(p)
        acc[:, 1] = -3.8

        # Radial coordinates
        rx = p[:, 0]
        rz = p[:, 2]
        r = np.sqrt(rx * rx + rz * rz) + 1e-4

        # Subtle traveling zen breeze ripples throughout
        wave = np.sin(rx * 2.6 - phase * 10.5) * np.cos(rz * 2.1 + phase * 7.0)
        acc[:, 1] += 0.65 * wave

        if not warm:
            # Torsional vortex swirl (zen magic twist)
            swirl_strength = 9.5 * twist_w
            tx = -rz / r
            tz = rx / r
            radial_mask = np.clip(r / 1.1, 0.15, 1.0)
            acc[:, 0] += tx * swirl_strength * radial_mask
            acc[:, 2] += tz * swirl_strength * radial_mask
            # Gentle lift + radial pinch during twist
            acc[:, 1] += (4.4 * twist_w) * np.exp(-r * 0.8)
            acc[:, 0] -= (rx / r) * (2.6 * twist_w) * np.clip(r - 0.25, 0.0, 1.2)
            acc[:, 2] -= (rz / r) * (2.6 * twist_w) * np.clip(r - 0.25, 0.0, 1.2)

            # Sweep/part back into an arched floating silk ribbon behind the core
            if reveal_w > 0.0:
                u_norm = rest_flat[:, 0] / (CLOTH_WIDTH * 0.5)
                v_norm = rest_flat[:, 2] / (CLOTH_DEPTH * 0.5)
                # Target sculpted canopy behind the plinth (z < 0)
                target_x = u_norm * 1.45
                target_y = 1.25 + 0.42 * np.cos(u_norm * 1.35) - 0.30 * v_norm + 0.14 * np.sin(u_norm * 4.0 + phase * 6.0)
                target_z = -0.82 - 0.42 * (v_norm + 1.0) * 0.5 - 0.18 * (u_norm ** 2)
                target = np.stack([target_x, target_y, target_z], axis=1)
                acc += (target - p) * (16.0 * reveal_w)

        p = p + vel + acc * (DT * DT)

        # Dynamic corner/edge tethering (so the cloth feels held by invisible zen tension)
        corner_idx = [0, W - 1, (H - 1) * W, H * W - 1]
        back_edge = np.arange(0, W)
        # During initial drape, softly tether back corners and center-back
        if warm or phase < 0.75:
            tether_w = 0.22 * (1.0 - reveal_w)
            p[back_edge, 1] += (1.38 - p[back_edge, 1]) * (0.04 * tether_w)
            p[back_edge, 2] += (-CLOTH_DEPTH * 0.48 - p[back_edge, 2]) * (0.04 * tether_w)

        # Solve distance & bending constraints (Gauss-Seidel-style group passes)
        for _ in range(SOLVER_ITERS):
            for idx_i, idx_j, rlen, stiff in constraints:
                delta = p[idx_j] - p[idx_i]
                dist = np.linalg.norm(delta, axis=1) + 1e-6
                corr = ((dist - rlen) / dist)[:, None] * delta * (0.5 * stiff[:, None])
                np.add.at(p, idx_i, corr)
                np.add.at(p, idx_j, -corr)

            # Smooth collision with central obsidian monolith sphere (center (0, 0.72, 0), radius 0.46)
            mc = np.array([0.0, 0.72, 0.0], dtype=np.float32)
            md = p - mc
            mdist = np.linalg.norm(md, axis=1)
            hit = mdist < 0.48
            if np.any(hit):
                p[hit] = mc + md[hit] * (0.48 / (mdist[hit, None] + 1e-6))

            # Plinth floor collision (y >= 0.16)
            floor_hit = p[:, 1] < 0.16
            if np.any(floor_hit):
                p[floor_hit, 1] = 0.16

        # Mild spatial Laplacian smoothing for clean high-frequency stability
        grid = p.reshape(H, W, 3)
        smooth = grid.copy()
        smooth[1:-1, 1:-1] = (
            0.94 * grid[1:-1, 1:-1]
            + 0.015 * (grid[:-2, 1:-1] + grid[2:, 1:-1] + grid[1:-1, :-2] + grid[1:-1, 2:])
        )
        p = smooth.reshape(-1, 3)

    for _ in range(50):
        step_sim(0.0, warm=True)

    frames = np.zeros((NUM_FRAMES, H, W, 3), dtype=np.float32)
    for f in range(NUM_FRAMES):
        phase = f / float(NUM_FRAMES - 1)
        for _ in range(SUBSTEPS):
            step_sim(phase, warm=False)
        frames[f] = p.reshape(H, W, 3)

    return frames


def encode_luma_geometry_video(frames: np.ndarray, out_mp4: str, out_json: str):
    """
    Pack (X, Y, Z) side-by-side into a 3W x H grayscale luma frame and encode
    via ffmpeg H.264 with short GOP for fast web decoding + scrubbing.
    """
    bmin = frames.min(axis=(0, 1, 2))
    bmax = frames.max(axis=(0, 1, 2))
    # Small safety margin
    pad = (bmax - bmin) * 0.02
    bmin = bmin - pad
    bmax = bmax + pad
    brange = np.maximum(bmax - bmin, 1e-5)

    norm = np.clip((frames - bmin) / brange, 0.0, 1.0)
    # 3W x H luma layout: [ X | Y | Z ]
    luma_frames = np.zeros((NUM_FRAMES, H, W * 3), dtype=np.uint8)
    luma_frames[:, :, 0:W] = np.round(norm[..., 0] * 255.0).astype(np.uint8)
    luma_frames[:, :, W:2 * W] = np.round(norm[..., 1] * 255.0).astype(np.uint8)
    luma_frames[:, :, 2 * W:3 * W] = np.round(norm[..., 2] * 255.0).astype(np.uint8)

    os.makedirs(os.path.dirname(out_mp4), exist_ok=True)
    raw_path = out_mp4 + ".raw"
    luma_frames.tofile(raw_path)

    # Encode with full-range 8-bit grayscale inside yuv420p (U=V=128)
    # preserving exact 0..255 range without TV-range (16..235) compression.
    cmd = [
        "ffmpeg", "-y",
        "-f", "rawvideo",
        "-pix_fmt", "gray",
        "-s", f"{W * 3}x{H}",
        "-r", str(FPS),
        "-i", raw_path,
        "-vf", "scale=in_range=full:out_range=full,format=yuv420p",
        "-c:v", "libx264",
        "-profile:v", "high",
        "-crf", "6",
        "-preset", "veryslow",
        "-g", "5",
        "-bf", "0",
        "-color_range", "pc",
        "-movflags", "+faststart",
        out_mp4,
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    os.remove(raw_path)

    # Decode back via ffmpeg preserving full range to measure exact reconstruction RMSE!
    dec_cmd = [
        "ffmpeg", "-i", out_mp4,
        "-vf", "scale=in_range=full:out_range=full",
        "-f", "rawvideo",
        "-pix_fmt", "gray",
        "-",
    ]
    dec = subprocess.run(dec_cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    dec_luma = np.frombuffer(dec.stdout, dtype=np.uint8).reshape(NUM_FRAMES, H, W * 3)

    rec_norm = np.stack([
        dec_luma[:, :, 0:W],
        dec_luma[:, :, W:2 * W],
        dec_luma[:, :, 2 * W:3 * W],
    ], axis=-1).astype(np.float32) / 255.0
    rec_pos = rec_norm * brange + bmin
    err = np.linalg.norm(rec_pos - frames, axis=-1)
    rmse_mm = float(np.sqrt(np.mean(err ** 2)) * 1000.0)
    max_err_mm = float(np.max(err) * 1000.0)

    mp4_bytes = os.path.getsize(out_mp4)
    raw_fp32_bytes = frames.nbytes
    ratio = raw_fp32_bytes / float(mp4_bytes)

    meta = {
        "width": W,
        "height": H,
        "videoWidth": W * 3,
        "videoHeight": H,
        "frames": NUM_FRAMES,
        "fps": FPS,
        "vertices": W * H,
        "triangles": (W - 1) * (H - 1) * 2,
        "packing": "luma_3WxH_XYZ",
        "boundsMin": [round(float(x), 5) for x in bmin],
        "boundsMax": [round(float(x), 5) for x in bmax],
        "rawFp32Bytes": raw_fp32_bytes,
        "compressedBytes": mp4_bytes,
        "compressionRatio": round(ratio, 1),
        "rmseMm": round(rmse_mm, 2),
        "maxErrMm": round(max_err_mm, 2),
    }
    with open(out_json, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)

    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    print("Simulating 64x64 cloth choreography...")
    frames = simulate_cloth()
    print("Encoding 3W x H luma-packed Geometry Video...")
    encode_luma_geometry_video(
        frames,
        os.path.join("assets", "cloth_geom.mp4"),
        os.path.join("assets", "cloth_geom.json"),
    )
