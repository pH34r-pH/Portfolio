# Sanctuary Ultimate

[The Domoto study](sanctuary-domoto.md) replaces the earlier grove.

See [the close-up experiments](sanctuary-close-ups.md) for the subsequent weir contact changes, directional visibility bake and controlled splat trial. The measurements below describe the original Ultimate build.

Ultimate builds on [V18](sanctuary-v18.md). Select a drawer with 1 through 4 and press **Inspect**. The camera menu adds **Inspect bonsai** (5) and **Inspect weir** (6). Pinch or use the wheel to get closer. The weir lens follows the stone from inlet to drain. It holds its position during a direct drag so panning cannot push the picked point under your finger. Use the lower slider for full travel. **Drawers** or **Desk** returns to the cabinet.

## Close inspection

- The redwood keeps the existing grove layout. Branches curve and taper, with each sprig and its supporting wood moved together. Bark collars, roots, loose needles, grit, slate edges, moss rosettes and sporophytes provide small-scale depth. Light responds to the actual sun, cloud cover, desk lamp and ring. A view-dependent pass compacts the visible plants, then chooses solid or folded geometry at each projected size.
- The linen uses a regenerated, 153,750-byte release sequence, a raised hem, local fold shading and directional thread detail. All 41 saved poses passed the test for intersecting nonadjacent triangles. Live manipulation and interpolated states can still produce self-contact errors.
- The magnetic surface transmits disturbances between neighbouring spikes. It keeps one continuous state as the mesh changes between 25,920, 46,080 and 87,120 triangles. The crystal uses Fresnel weighting, surface highlights, wavelength-dependent caustics, absorption and up to six rays with nine internal bounces. This remains an approximation of the gemstone optics.
- The incense has grain, irregular edges, a textured burn front and ash. The plume rises roughly 13.5 cm in the first second in calm air. Downward gestures separate the column into thinner wisps that continue to rise. A fresh core grows from the ember. The particle shader accounts for the warm ember, lamp, direct sunlight and camera ring. Changing the plume sample count preserves integrated opacity in the test. The weir reflects the window and tracks changing sunlight. Its refracted bed retains the pebble height field in the existing texture. The wet stone has a broken mineral vein, a submerged foot seated on the gravel and a gloss change at the waterline.
- The renderer tracks the cost of recent frames. After two eligible intervals below 38 FPS it trims close sampling. Four below 28 FPS can also reduce the number of pixels. With sustained headroom, detail recovers before resolution. The HDR render targets start at native resolution up to 2,097,152 pixels for the mobile path or 4,194,304 for desktop. The controls remain at display resolution.

## Where work is saved

The library no longer fetches unused asphalt, panoramas or facade maps. Selected fallback and side-wall textures load on first GPU use. The solid botanical proxies remain available while the corresponding visible capture decodes and sorts. The alternate garden exposure loads only when the visible garden needs it. Drawers share their walnut capture. Each panel is tested against the frustum, including during inspection. The renderer keeps previously used resources resident for return visits.

When the window leaves the frustum the visible scene drops the exterior draw. Traffic advances along its paths with no matrix rebuild for hidden lanes. Aircraft still move and emit sound. The small reflection probe can see the city even while the camera faces into the room. The resting linen reflection is reused until the eye, fabric, moisture, finish, lighting, texture or geometry changes.

## Measurement

Compared the V18 release branch with Ultimate in local Chromium on a Windows AMD Radeon integrated GPU using ANGLE D3D11, the mobile rendering path, 430 by 932 CSS pixels and a scale of 1.5. Both runs kept the same 645 by 1398 render dimensions and used a 62-degree vertical field of view for the walking poses. Each row is one timed sample of 60 consecutive frame intervals after settling. The captures happen outside the timed section. Variability is substantial, especially on the integrated GPU. The table records one paired run. A longer run may produce different frame rates.

| View | V18 FPS | Ultimate FPS | V18 p95 ms | Ultimate p95 ms |
|---|---:|---:|---:|---:|
| Desk | 44.4 | 52.2 | 50 | 33 |
| Linen | 36.4 | 45.6 | 50 | 33 |
| Ferrofluid | 37.1 | 43.9 | 50 | 50 |
| Moissanite | 33.3 | 37.5 | 67 | 67 |
| Incense | 44.4 | 55.4 | 33 | 33 |
| Grove | 41.4 | 50.7 | 50 | 33 |
| Needles | 31.0 | 40.0 | 67 | 50 |
| Moss | 28.1 | 39.1 | 83 | 50 |
| Sand garden | 31.9 | 60.0 | 83 | 17 |

The initial portrait route requested 136 unique files totaling 33,950,342 bytes in V18 and 112 totaling 29,759,362 in Ultimate. These are local file lengths before transport compression or HTTP caching. The app still needs the desk materials, walnut splats, lighting and skyline for reflections. The portrait test verified that the garden splat was still unfetched after inspecting all four drawers. A wider or rotated camera may need it sooner.

During earlier development passes, the same dense crystal view measured 30 to 38 FPS and the linen view ranged from 33 to 46 FPS. Some earlier views were slower than V18. The final comparison above pairs the last two consecutive runs with matched fields of view. Resolution was held constant, but adaptive detail fell as low as 0.34 in the extended close-up sequence. These tests cannot isolate the effect of each change.

On the separate desktop pass the close-up kept the complete crystal clear of the controls at 1440 by 900. At 0.78 internal scale the 60-frame stationary sample ran at 31 FPS, with no redundant shadow redraws. The four-drawer gameplay pass reported maximum frame intervals of 67, 100 and 67 ms on the three timed drawer exchanges. First-use asset preparation and shader compilation can still interrupt motion.

## Reproduce

Run from the repository root with Node, the project's Playwright dependencies and a WebGL-capable Chromium. Set CHROME_PATH when using a separate Chromium installation. Set SANCTUARY_SITE to a different exported site directory for the reference run.

```sh
node scripts/bake_handkerchief.mjs --check
node scripts/test-handkerchief.mjs
node scripts/test-sanctuary-textiles.mjs
node scripts/test-sanctuary-botany.mjs
node scripts/test-desk-optics.mjs
node scripts/test-sanctuary-fluids.mjs
node scripts/test-sanctuary-camera.mjs
node scripts/test-sanctuary-weather.mjs
node scripts/test-sanctuary-navigation.mjs
node scripts/qa_sanctuary.mjs target/macro --macro --dense --fixed
node scripts/qa_sanctuary.mjs target/adaptive --macro --dense
node scripts/qa_sanctuary.mjs target/play
node scripts/qa_sanctuary.mjs target/desktop --desktop
node scripts/qa_sanctuary.mjs target/sky --weather
```

The harness uses local files and real frame callbacks. The fixed option disables pixel resizing in the intercepted test copy. It leaves adaptive simulation detail enabled. The site contains no test hooks. The walkthrough covers picking, touch and keyboard control, the cuts, instrument and stationery interactions, stopping and resuming each simulation, room collisions, the four corners and garden lighting transitions. The camera tests include reflection invalidation, changes to the sampling budget during gestures and high-density display bounds. No physical phone or long thermal soak was tested.
