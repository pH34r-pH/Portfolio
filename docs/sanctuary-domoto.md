# The Domoto coast redwood

**Inspect bonsai** or **5** frames the display. Walk around the table to see the back. The crown faces the inspection camera, with the low pendant branch on the viewer's left.

## Identifying the tree

[Pacific Bonsai Museum's 2016 report, page 7](https://pacificbonsaimuseum.org/wp-content/uploads/2017/11/Annual-Report-2016-FINAL-Pacific-Bonsai-Museum_Web.pdf#page=7) identifies accession 139 as a coast redwood (*Sequoia sempervirens*) by Toichi Domoto, in training since 1960. [Chris Light's June 2015 photograph](https://commons.wikimedia.org/wiki/File:Coast_Redwood_2015-06_103.jpg) shows the whole display. The photo is [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). We used it as a visual reference for proportions and landmarks. No photograph is bundled in the scene. [Bonsai Tonight's June 2025 visit](https://bonsaitonight.com/2025/06/15/little-champions-special-exhibit-at-the-pacific-bonsai-museum/) shows a later pruning state.

The model follows the 2015?16 appearance. The trunk taper, attachment heights, direction changes and openings between foliage pads are recorded in `domotoStudy.js`. The banded oval pot, split slate and small fern share that frame. The scene uses a scale chosen to fit the stand. Depth, hidden branches, root structure, individual shoots and the underside of the pot are interpretations. The plaque is an in-room study label.

## Geometry and light

The full export has 1,220,272 vertices and 1,580,040 triangles in 11 batches. The renderer constructs 3,530 sprays and 4,049 moss tufts from a fixed seed. A smaller proxy uses the same branch landmarks while the distant splat sorts. The close model starts loading within 1.52 m when visible. It takes over at 1.15 m and yields to the splat beyond 1.30 m. The blend takes 220 ms.

The browser downloads a 120,697-byte visibility file on approach. Five sun angles and one lamp sample light the foliage. A further 56 views integrate cosine-weighted ambient visibility for the bark, pot, fern, soil and slate. Rebuild the file after changing geometry or plant order. The full inspection meshes stay local to the offline renderer. The phone builds its own meshes and switches to folded blades as detail falls. In the test camera the two levels submitted 1,255,242 and 726,006 plant triangles while retaining all 7,579 instances.

## Distant model

The fit used 54 transparent Cycles renders at 896 ? 896 and 20 samples per pixel. Brush trained 85,000 Gaussians for 4,200 steps. Two additional views at 8? and 21? were kept out of training. At the original 1.075 m orbit parts of the slate extended outside 22 of the 54 training frames. Other angles covered the missing edges. The revised capture script backs the lens up to 1.155 m and the new 48-sample validation renders include the full slab.

The three trial files below are ungraded. The error is mean absolute RGB error on a 0?255 scale, composited on black and white across the union of visible pixels. Smaller values are better. The final room asset applies a separate brightness correction to foliage, bark, pottery and slate after comparing the two representations at a fixed camera. It has 76,887 Gaussians and occupies 1,429,219 bytes. Fine needles remain softer at a distance. The live model handles moving light at inspection distance.

| SH degree | Opacity cutoff | Bytes | Front error | Side error |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 0.160 | 1,123,449 | 14.57 | 15.62 |
| 1 | 0.085 | 1,437,463 | 13.55 | 14.09 |
| 2 | 0.025 | 1,711,219 | 13.22 | 13.53 |

## Rebuild and verify

Use the [V17 tools](sanctuary-v17.md) from the repository root with fresh scratch directories outside the site. Pass `--proof` to the Blender command for just the two validation angles. The final pack command writes the application asset. To compare ungraded pack settings, pass `redwood <trial.spz> 1 0.085` in place of `domoto`.

```sh
node scripts/bake_grove_visibility.mjs
node scripts/export_redwood_master.mjs <master>
blender -b --factory-startup --python-exit-code 1 -P scripts/render_redwood_close.py -- <run> --master <master> --orbit --samples 20
brush_app <run>/close/training/day --total-steps 4200 --growth-stop-iter 3100 --refine-every 70 --max-splats 85000 --sh-degree 2 --match-alpha-weight 0.25 --export-every 4200 --export-name redwood.ply --export-path <run>/model
node scripts/pack_region.mjs <spark.module.js> <run>/model/redwood.ply domoto
node scripts/bake_grove_visibility.mjs --check
node scripts/test-sanctuary-botany.mjs
node scripts/qa_sanctuary.mjs <photos> --tree --fixed
node scripts/qa_sanctuary.mjs <weather> --weather --fixed
node scripts/qa_sanctuary.mjs <walk>
```

The tree comparison temporarily forces the distant representation at the close pose. The ordinary walk run exercises real switching, drawer parking and room clearances. Browser QA uses the mobile rendering path on a desktop GPU. Sustained performance on phone hardware remains unmeasured.

## Local performance check

Chromium used ANGLE on an AMD Radeon integrated GPU. In one fixed 645 ? 1398 mobile-layout run, 60 consecutive frame intervals gave 37.5 FPS on the inspection preset, 34.6 on the needles and 41.9 on the moss. The 95th percentile frame interval was 50 ms for each. The detail controller had reduced geometry detail to 34%. The two closest views had no visible splats. The full portrait desk request set measured 30,261,182 bytes before transport compression.

An adaptive 1280 ? 720 camera sweep measured 40.9 FPS around the tree and 40 FPS in front of the shelf. The first turn into the corner behind the tree dipped to 24 FPS. A separate fixed, high-density landscape test reported 12 FPS at twilight. These short runs include shader and asset warm-up effects. For a repeatable comparison run `--pan` and `--macro --dense --fixed` separately. The high-density setting disables automatic resolution changes.
