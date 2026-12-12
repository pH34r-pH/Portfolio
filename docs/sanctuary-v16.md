# Sanctuary V16

The interactive desk is under `site/experimental`. The browser loads the local Three.js and Spark builds pinned in the import map. Runtime assets are checked into the site. Blender, Brush and Python are only used for offline work.

## Rigid drawer experiment

The visible carved face, depth-writing backer, brass pull, cut samples and invisible touch box share a drawer-local origin in `cabinet.js`. The camera clearance hull follows the tray transform in `roomNavigation.js`. Raycasts target the box and the samples. The walnut fronts reuse one decoded Spark source with independent world transforms. A recessed wooden panel remains available if the splat fails to load.

| Asset | On-disk bytes | Gaussians |
| --- | ---: | ---: |
| Day room across three files | 18,104,048 | 682,614 |
| Night room across three files | 17,923,948 | 683,714 |
| Walnut front shared by four drawers | 241,237 | 11,120 per instance |
| Recorded linen release | 153,750 | n/a |

These are payload sizes. The renderer still processes four instances, and GPU buffers, sorting and the stationary camera cache need additional memory. Baked detail is helpful for the fluted panel. A plain box is usually cheaper as geometry. Keep hard silhouettes, moving hardware, wet or reflective surfaces and deformable items live. The baked walnut can change tint and intensity but retains its original occlusion.

The room currently uses the V15 training result with the old desktop and shelves removed in SPZ space. Both room variants include a separately culled tree and side regions. All three files of the active lighting state load together, so culling saves drawing work. The second state loads on approach to twilight. At the desk, stable lighting and camera transforms allow reuse of one premultiplied half-float splat image with a cabinet depth buffer. Moving drawers, exploration, relighting and camera movement restore direct rendering. A cache costs approximately 12 bytes per render pixel. At the desk, the city, water, light-responsive props and active demonstration remain live.

Walk mode and room presets stow the active demonstration, close all four drawers, cover the weir and fade its audio. The stow motion can reverse partway through. Water, cloth, optics, incense and stationery updates pause while the user is away. The clock, weather and exterior traffic keep running. Returning with Desk restores the previous selection and resumes the simulation. The drawer skins stay visible on the closed cabinet.

## Reproduce the assets

Run commands from the repository root with Node 22 and the project dependencies installed. Use external working directories for capture data. The existing Cycles asset importer expects the V4 model cache configured in `scripts/build_v4_cycles_room.py`.

For the drawer, set the environment variable `DRAWER_CAPTURE` to a fresh directory. Supply the executable paths for Blender 4.2, Brush and the unminified Spark 2.4 module. Keep the trained PLY outside the site.

```text
blender --background --factory-startup --python-exit-code 1 --python scripts/render_drawer.py
brush_app <capture> --total-steps 4500 --growth-stop-iter 3300 --refine-every 70 --max-splats 21000 --sh-degree 2 --export-every 4500 --export-name drawer.ply --export-path <export>
node scripts/pack_drawer.mjs <spark.module.js> <export>/drawer.ply
```

For the current room, put the two original `sanctuary_*.spz` files from commit `d258753` into a separate directory. Run `python scripts/split_sanctuary.py <directory>` with NumPy. This preserves each retained Gaussian's attributes. Rebuilding from a previously split output would discard regions. The guard volumes in `splatRoomLoader.js` and the split must change together.

For the next room capture, the camera generator uses the application's clearance function and rejects blocked viewpoints. It emits 336 training views and 32 held-out views along four inspection routes. The renderer excludes the live desk and bookcase. The proof command renders two low-sample daytime test frames. Omitting `--proof` creates separate training and validation folders for both lighting states. Train only on the training folders. A new model still needs held-out visual review and profiling before replacing the shipped SPZ files.

```text
node scripts/sanctuary-views.mjs <poses.json>
blender --background --factory-startup --python-exit-code 1 --python scripts/render_sanctuary.py -- <poses.json> <capture> --proof
```

Run `node scripts/bake_handkerchief.mjs` to rebuild the 41-frame release. Scrubbing restores the recorded vertex positions. Catching transfers the current pose and velocities to the interactive solver. The cloth uses a 25 by 25 simulation grid with a subdivided display surface.

## Verification

```text
node scripts/bake_handkerchief.mjs --check
node scripts/test-handkerchief.mjs
node scripts/test-desk-optics.mjs
node scripts/test-sanctuary-fluids.mjs
node scripts/test-sanctuary-navigation.mjs
node scripts/sanctuary-views.mjs
node scripts/qa_sanctuary.mjs <screenshot-directory>
```

The last command uses Playwright Chromium with local request interception. Set `CHROME_PATH` to use a specific Windows Chromium executable. The test injects state access only into its intercepted copy of the entry module. The stationary sample excludes screenshots. Check camera motion, drawer travel, twilight, the open gem tray and sustained exploration separately on the target handset. A headless portrait viewport measures the host GPU.

## Fidelity limits

The three-band gem shader uses representative refractive indices, dispersion and fitted absorption. The magnetic surface has 92 potential peak sites. The weir combines a shallow-water grid with carried droplet volumes. The incense plume uses advected particles. These are interactive approximations. Recheck close views and moving reflections when changing the lighting or geometry.
