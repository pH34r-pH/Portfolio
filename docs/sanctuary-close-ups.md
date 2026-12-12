# Sanctuary close-up experiments

[The Domoto study](sanctuary-domoto.md) replaces the earlier grove. The measurements below describe that earlier build.

## What the camera sees

At the desk the distant tree can be the V17 SPZ. On approach the app starts preparing the grove within 1.52 m if its bounds are visible. It transitions over 220 ms after entering 1.15 m. At full coverage the near geometry completely replaces the tree splat. The two close walkthrough captures reported zero visible splats. Increasing the size of the existing SPZ has no influence there.

The old redwood training set contained 56 square 832 px images, sampled at 20 spp. At half alpha the median foreground width including the base was 432 px. The four original shoot templates, abrupt stem intersections, broad needles and spiky tufts were already visible in the source. The close view in the browser then used another version of that geometry.

## Shared grove

The live grove is now the source of a separate offline test. Before camera selection and simplification, the exporter expands each instance of the detailed geometry, including sprig bend, blade curl and moss growth. Both the light bake and the Blender exporter use the same expanded positions. The reference export has 1,161,707 vertices and 1,363,960 triangles in nine batches. These scratch files do not go to the phone.

Blender imports positions, winding, UVs and linear pigment. It uses a separate daylight rig, measured bark and slate textures, Cycles materials, and a translucent component for the foliage. Lighting and response differ from the app. This checks geometry and reconstruction. Photographic realism needs a separate reference. The tree still needs better branch unions, less regular branching and more variation in the bark and root collars.

The live camera still gets controllable lighting. The 41,241-byte visibility file stores five sun samples and one lamp sample at four bits each. Each of 2,633 shoots receives separate base and tip samples. The 8,481 moss plants receive one each. The bake traces the detailed mesh offline. The browser interpolates those samples, keeps folded and full geometry in registration and requests the file only on approach. Visibility is averaged within those regions. It does not resolve every needle shadow or arbitrary new light positions.

## Capture and fit

Use the tools described in the V17 notes. Run from the repository root with a new scratch directory outside the site. For two source views alone, add `--proof`. Omitting `--master` selects the original V4 source for diagnosis. Use only the training directory for the fit. The independent camera pair stays under held-out.

```sh
node scripts/bake_grove_visibility.mjs --check
node scripts/export_redwood_master.mjs <master>
blender -b --factory-startup --python-exit-code 1 -P scripts/render_redwood_close.py -- <run> --master <master> --samples 32
brush_app <run>/close/training/day --total-steps 4000 --growth-stop-iter 3100 --refine-every 70 --max-splats 210000 --sh-degree 2 --match-alpha-weight 0.25 --export-every 2000 --export-name "tree_{iter}.ply" --export-path <run>/model
node scripts/pack_region.mjs <spark.module.js> <model.ply> redwood <run>/trial.spz
node scripts/qa_redwood_fit.mjs <run>/close/held-out/day <model.ply> <run>/trial.spz <run>/comparison
```

The optional output argument to the packer writes a new scratch SPZ and leaves the published file untouched. Two short arcs provide 36 training views at 860 by 1864. The withheld poses reproduce the constrained walk cameras at the tree and moss, with a 62 degree vertical field of view. This does not cover the back, a full orbit, a change in focus distance or changing lights. Keep this capture out of the production room.

Each pair of PLY and SPZ frames is drawn using Spark with the app's mobile splat settings at the reference resolution. The metric is mean absolute RGB difference on an 8-bit scale. It averages black and white backgrounds and excludes pixels transparent in all three images. This exposes halo and coverage errors. The PLY passes through Spark's own rendering path too, so source-to-PLY measures reconstruction and renderer error together. PLY-to-SPZ isolates the additional change in the same renderer. It is not an FPS or perceptual realism score.

## Trial results

The offline master and its validation renders used the exact same pre-culling buffers. An import check across all nine batches reproduced every original position after reversing the Blender coordinate rotation. Triangle indices, vertex colors and UVs matched. The uncompressed 4,000-step model has 210,000 Gaussians and occupies 31,921,026 bytes. These numbers describe the two inspection arcs only.

| SH degree | Opacity cutoff | Packed splats | Bytes | Source to SPZ, needles | Source to SPZ, moss |
|---:|---:|---:|---:|---:|---:|
| 2 | 0.025 | 202,444 | 3,828,094 | 13.43 | 9.46 |
| 1 | 0.085 | 173,605 | 3,126,489 | 13.67 | 9.69 |
| 1 | 0.120 | 157,163 | 2,837,985 | 13.92 | 10.04 |
| 1 | 0.250 | 112,449 | 2,042,872 | 15.73 | 12.51 |

For the 3.13 MB trial the source-to-PLY differences were 13.89 and 9.59. The PLY-to-SPZ differences were 3.48 and 3.28. These differences are not additive. The SPZ can be slightly closer to the source on an aggregate metric even if a local feature gets worse. Full directional color and the lowest cutoff saved less than a quarter of an intensity level on each of these views compared with the 3.13 MB version. The 2.04 MB version showed visible thinning. In the 2,000-step checkpoint the source-to-PLY differences were already 13.87 and 9.76. More iterations with this source and budget returned little improvement.

To reproduce the 3.13 MB trial, add `1 0.085` after the scratch SPZ path. The first number selects spherical harmonic degree for view-dependent color. The second drops Gaussians below that opacity. Omitting them preserves the usual pack settings. Absolute counts and file sizes can change with a training run.

For a control, the old 55,000-splat model and published 36,223-splat SPZ were also rendered from the two close poses against the original V4 source. The raw-to-packed differences were only 1.88 and 1.89 despite substantial blur in both. The old and new sources have different geometry and lighting. A direct comparison of the two fits cannot isolate the benefit of any single change.

## Next quality gate

Improve the source until the held-out daylight, overcast and interior lamp views hold up on their own. Add angle and distance coverage for the complete walking envelope before making a production asset. Compare the actual SPZ, full master and live mesh on withheld camera paths, including silhouette stability in motion. Try opaque depth proxies for trunks and stone, directional captures for the stable canopy interior, and small real silhouettes for the thinnest moving needles. Compare cost at matched pixel count and temperature on physical phones. Download size does not bound GPU memory, sorting cost or the number of overlapping fragments.

## Weir contact

The previous falling strip was animated independently of the stone and deposited water at fixed coordinates. The outlet now faces the slider's left stop. At each 180 Hz basin step, 24 lanes accelerate under gravity. They meet the rolling, radially displaced profile used to build the stone. The solver removes inward velocity, spreads the sheet over the two flanks and deposits each share of the inlet volume and momentum into an open basin cell. The ripple and bubble centres follow the two groups of landings. A fraction separates as beads that return to the channel or spill onto the desk. The stone also retains a 48 by 48 wetness mask in local coordinates.

The flow is a sequence of streamlines solved against the current stone pose, coupled to the existing shallow water grid. It approximates breakup, fluid travel during a fast drag, thin-film optics and contact forces. The visual sheet has no separate stored volume. The feed accounts for the free beads explicitly. The basin uses its existing elliptical submerged mask. Live reflection and refraction share existing textures. On mobile an extra background capture can be requested while inspecting direct contact.

```sh
node scripts/test-weir-contact.mjs
node scripts/test-sanctuary-fluids.mjs
node scripts/test-sanctuary-botany.mjs
node scripts/qa_sanctuary.mjs <shots> --contact --dense --fixed
node scripts/qa_sanctuary.mjs <macro> --macro --dense --fixed
```

The keyboard test enters the incense drawer to keep the timeline independent of the linen. It checks the direct hit, clearance at 10% travel and resumed flow on returning to the left stop. Portrait Chromium on a desktop GPU is a visual check. A sustained physical-phone test is still required for frame pacing, peak memory and thermal behaviour.
