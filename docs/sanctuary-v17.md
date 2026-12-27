# Sanctuary V17

This revision builds on the interaction and drawer design in [V16](sanctuary-v16.md). The public V16 release is the merge at `4cdc40262a4076d0b336774fd9253ece5c0298fe`. This branch changes the room rendering and camera behavior independently of that release.

## What renders at each distance

The floor, walls, ceiling, door, granite stand, lamp, framed print, cushions and kotatsu use solid meshes. Their edges stay registered when viewed nearly parallel to a surface. The desk depth pass includes the new furniture. A generated room light map supplies contact shading. During Walk, the closed cabinet lets the renderer reuse the stationary shadow map. Returning to the desk restores the active simulation and dynamic shadows.

The garden and distant redwood use separate, independently culled captures. Their fallback meshes stay in the scene until Spark has sorted the first loaded subjects. The garden loads one lighting state initially and streams the second as the clock approaches twilight. The tree shares one capture across the day, with approximate tint and intensity changes. The lantern's live light stays in the room when its fallback geometry is hidden.

Within 1.52 m of the grove centre, the renderer requests the existing instance layouts for 2,633 sprigs and 8,481 moss tufts. The near model adds bark, roots and a slate bed. The 220 ms transition starts inside 1.15 m and reverses beyond 1.30 m. This prevents camera sway from retriggering the switch and avoids leaving the tree partly transparent while standing still. If the detailed assembly fails to load, the renderer keeps the distant model.

## Transfer and frame timing

| File | Splats | Bytes |
|---|---:|---:|
| `garden_day.spz` | 62,937 | 1,239,940 |
| `garden_night.spz` | 61,636 | 1,215,083 |
| `redwood.spz` | 36,223 | 762,301 |

The three room files total 3,217,324 bytes. The six previous room files totalled 36,027,996 bytes. A daytime start requests 2,002,241 bytes of room SPZ. These totals exclude the 241,237-byte walnut asset shared by all four drawers, the 418,840 bytes of near-field instance data, texture maps and JavaScript. The figures describe encoded files. Decoded GPU memory, sorting, depth buffers and render targets have separate costs.

A single matched desktop run sampled 30 real frame intervals per camera arc, after warmup and outside screenshot capture. Chromium used the mobile rendering path at 1280 by 720 on an AMD Radeon integrated GPU with ANGLE D3D11. The median of the nine view rates rose from 7.4 to 34.0 FPS. V17 still had a 95th percentile interval of 83 ms in the second corner. These short measurements vary with host load and do not establish phone performance.

| Camera arc | V16 FPS | V17 FPS |
|---|---:|---:|
| Corner 1 | 4.7 | 33.3 |
| Corner 2 | 6.1 | 29.5 |
| Corner 3 | 9.1 | 36.0 |
| Corner 4 | 4.9 | 34.0 |
| Redwood | 5.3 | 34.6 |
| Garden | 7.4 | 29.5 |
| Lounge | 8.7 | 35.3 |
| Door | 9.9 | 46.2 |
| Bookshelf | 23.4 | 26.9 |

## Rebuild the captures

Use Blender 4.2 with the V4 material cache described in [the V16 notes](sanctuary-v16.md), Brush, Node 22 and the unminified Spark 2.4 module. Run the following from the repository root. Replace the angle-bracket placeholders with absolute paths. Use external work directories for the two subjects. Run the garden sequence once with `day` and again with `night` in place of `<light>`.

```text
blender --background --factory-startup --python-exit-code 1 --python scripts/render_regions.py -- <garden> <light> garden
brush_app <garden>/training/<light> --total-steps 6200 --growth-stop-iter 4700 --refine-every 70 --max-splats 70000 --sh-degree 2 --export-every 6200 --export-name garden.ply --export-path <garden>/model-<light>
node scripts/pack_region.mjs <spark.module.js> <garden>/model-<light>/garden.ply garden_<light>

blender --background --factory-startup --python-exit-code 1 --python scripts/render_regions.py -- <tree> day redwood
brush_app <tree>/training/day --total-steps 4250 --growth-stop-iter 3100 --refine-every 70 --max-splats 55000 --sh-degree 2 --export-every 4250 --export-name redwood.ply --export-path <tree>/model-day
node scripts/pack_region.mjs <spark.module.js> <tree>/model-day/redwood.ply redwood
```

The garden uses 64 training views at 928 px and 32 samples for each lighting state. The redwood uses 56 views at 832 px and 20 samples. Each capture reserves three independent camera poses under `held-out`. Train only on the corresponding `training` folder. The redwood export verifies the binary layouts against the live foliage. The packer adjusts ambient shade and paper-lantern warmth in the garden's constant colour term before SPZ encoding. Training can produce different counts and bytes across runs.

## Checks

Use the simulation and navigation checks in the V16 notes. Then run both browser modes with the project dependencies installed. Set `CHROME_PATH` if using a separate Chromium binary.

```text
node scripts/qa_sanctuary.mjs <interaction-output>
node scripts/qa_sanctuary.mjs <walk-output> --pan
```

All requests are intercepted locally. The interaction run covers portrait drawer use, Walk suspension and restoration, inspection distance changes, returning from night to daylight, shelf culling and walking to the corners. The pan run saves each camera view and writes frame times to `results.json`. To reproduce the baseline, point `SANCTUARY_SITE` at the archived V16 `site` directory for the pan run only.

Before a phone release, verify sustained frame pacing, heating, memory use, first entry into the grove and the material transition during slow swipes on a physical handset. Review the garden lantern and rocks from close range. Their baked detail can still soften, and the stationary capture cannot reproduce arbitrary relighting.
