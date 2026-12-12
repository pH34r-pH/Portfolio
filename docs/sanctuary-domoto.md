# The Domoto coast redwood

**Inspect bonsai** or **5** frames the display. Walk around the table to see the back. The crown faces the inspection camera, with the low pendant branch on the viewer's left.

## Identifying the tree

[Pacific Bonsai Museum's 2016 report, page 7](https://pacificbonsaimuseum.org/wp-content/uploads/2017/11/Annual-Report-2016-FINAL-Pacific-Bonsai-Museum_Web.pdf#page=7) identifies accession 139 as a coast redwood (*Sequoia sempervirens*) by Toichi Domoto, in training since 1960. [Chris Light's June 2015 photograph](https://commons.wikimedia.org/wiki/File:Coast_Redwood_2015-06_103.jpg) shows the whole display. The photo is [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). We used it as a visual reference for proportions and landmarks. No photograph is bundled in the scene. [Bonsai Tonight's June 2025 visit](https://bonsaitonight.com/2025/06/15/little-champions-special-exhibit-at-the-pacific-bonsai-museum/) shows a later pruning state.

The model follows the 2015 to 2016 appearance. The trunk taper, attachment heights, direction changes and openings between foliage pads are recorded in `domotoStudy.js`. The banded oval pot, split slate and small fern share that frame. The scene uses a scale chosen to fit the stand. Depth, hidden branches, root structure, individual shoots and the underside of the pot are interpretations. The plaque is an in-room study label.

## Close inspection

The low pendant bough in the museum portrait descends from a broad shoulder. For the shape of the shoulder, see also [Washington State University on branch collars and bark ridges](https://extension.wsu.edu/pnw-gardeners-handbook/chapter-23-pruning-woody-landscape-plants/). In `redwoodWood.js` each of the 31 main boughs takes the place of a patch of trunk. Its first ring shares the rim of that opening. The raised lip above the fork and the longer curve underneath carry the trunk ridges into the branch. Smaller twigs still use overlapping geometry.

Bark follows the length and changing radius of each limb. The coarse grooves, short fissures and fine fibres use different scales. The foot uses three projections in world space so the bark can turn over the splayed roots. The browser and Cycles share the mesh and vertex colours. Each renderer adds its own fine surface relief.

The pot has one height field for the moss, fern, soil and exposed roots. Seven root runs and a fork rise through a bank of dark earth, then disappear below it. Partly buried crumbs, fallen needles and darker, smoother hollows interrupt the surface. The five fern fronds include a new curl and an older cascade with staggered, folded leaflets. These details stay within the existing soil and fern batches.

## Geometry and light

The full export has 1,274,630 vertices and 1,681,565 triangles in 11 batches. A fixed seed drives 3,530 sprays with 89,350 needles and 4,049 moss tufts. The inspection camera looks across the bole toward plaster at a yaw of 0.84 radians. A small solid proxy fills in while the distant tree sorts. The inspection geometry starts loading within 1.52 m in view. It takes over inside 1.15 m and yields to the splat beyond 1.30 m, with a 220 ms blend. Walk restores its own lens when leaving inspection.

The 182,205-byte visibility file includes five solar directions plus the desk lamp for the foliage and a 56-direction ambient integral for bark, pot, fern, soil and slate. Rebuild it after changing geometry or plant order. The browser builds its own close meshes and can switch to folded blades as the frame budget tightens. The two test levels submit 1,255,772 and 720,962 plant triangles while retaining all 7,579 instances.

The near view uses independent sun and lamp depth maps of the unculled tree. Each has a blocker-distance channel to widen soft shadows away from contact on rigid surfaces. On the mobile path the maps are 768 × 1024 and 576 × 768, about 3.52 MiB together before driver overhead. The sun map follows direction changes. The fixed desk lamp map is reusable. View changes and small tip movements leave the cached silhouettes in place. Context restoration rebuilds both. Sky visibility modulates ambient illumination separately from direct light.

The office adds a 16 × 13 × 16 diffuse lighting grid. Its four first-order coefficients per light group use 53,248 bytes. Each cell was sampled along 1,024 directions through a simplified room. Window light, sunlight, lamp and interior bounce respond to the clock and weather. Mobile desk shadows use analytic silhouettes for the controls, cup, notepad and pencil.

## Relightable Gaussian experiment

The tree uses a mesh-assisted adaptation of [Relightable 3D Gaussians](https://nju-3dv.github.io/projects/Relightable3DGaussian/). Brush fits appearance to 54 transparent Cycles views at 896 × 896 and 26 samples per pixel, with three rings at a distance of 1.155 m. It trained 89,000 Gaussians for 3,200 steps. The room uses 79,526 Gaussians after pruning and degree-one spherical harmonics compression. The SPZ is 1,458,780 bytes.

We have the source surfaces, so we transfer properties from the closest triangle in the exported model. This avoids an additional inverse rendering training stage. It also means the result inherits any inaccurate source materials and some lighting from the original fit. Large splats spanning more than one needle can receive an ambiguous normal.

The 636,264-byte lighting file is generated **after packing**. The 56-byte header contains the RGS1 marker, count and four XYZ landmarks for checking the packed order. Each Gaussian uses two RGBA8 texels.

| Field | Bytes | Meaning |
| --- | ---: | --- |
| Octahedral normal | 2 | Direction of the source face |
| Material | 1 | Two four-bit values for roughness and thin transmission |
| Sky | 1 | Upper-hemisphere visibility sampled in ten directions |
| Visibility | 3 | Four rays per disk at five sun positions and the fixed lamp |
| Diffuse luminance | 1 | Prior for correcting baked brightness |

Spark applies the lighting in its generator. The shader interpolates precomputed visibility for the moving sun, then evaluates the sky, lamp, ring, transmission and view-dependent highlights. A missing or mismatched file leaves the fitted colour path active. The lamp and sun follow the room setup. Moving the lamp to a new position requires rebaking its visibility. No dynamic occlusion from objects outside the master is encoded in this file.

## Quality checks

The 6° front view and 21° side view were held out of training. Mean absolute RGB error is on a 0 to 255 scale, composited on black and white across the union of occupied pixels. The neutral pack isolates compression. The application pack has an additional material grade to match the room, so its difference from the isolated Cycles reference includes that intentional change. These comparisons are before dynamic lighting.

| Against Cycles | Front | Side |
| --- | ---: | ---: |
| Training export | 13.01 | 13.67 |
| Neutral SPZ | 13.37 | 14.13 |
| Room-graded SPZ | 20.03 | 22.24 |

A GPU check holds camera, sky, intensity and exposure fixed on the side view. Changing only the sun direction and its visibility sample made 3,989 of 125,142 opaque pixels brighter and 34,089 darker by more than five green-channel levels on the test machine. The regression check requires a measurable change in both directions. The inspection mesh is still noticeably sharper than the splat at needle scale.

## Rebuild and verify

Use the [V17 tools](sanctuary-v17.md) from the repository root with fresh scratch directories outside the site. The final pack command writes the application asset. Pass `--proof` to the orbit render for only the validation views. The separate desk portrait uses the current tree and production desktop geometry with a proxy room, stand, label and cup. It omits the interactive simulations and is excluded from training.

```sh
node scripts/bake_office_probes.mjs
node scripts/bake_grove_visibility.mjs
node scripts/export_redwood_master.mjs <master>
blender -b --factory-startup --python-exit-code 1 -P scripts/render_redwood_desk.py -- <master> <portrait>
blender -b --factory-startup --python-exit-code 1 -P scripts/render_redwood_close.py -- <run> --master <master> --orbit --samples 26
blender -b --factory-startup --python-exit-code 1 -P scripts/render_redwood_close.py -- <specimen> --master <master> --specimen --samples 26
brush_app <run>/close/training/day --total-steps 3200 --growth-stop-iter 2400 --refine-every 70 --max-splats 89000 --sh-degree 2 --match-alpha-weight 0.25 --export-every 3200 --export-name redwood.ply --export-path <run>/model
node scripts/pack_region.mjs <spark.module.js> <run>/model/redwood.ply domoto
blender -b --factory-startup --python-exit-code 1 -P scripts/bake_splat_transport.py -- <master> site/experimental/assets/v17_splats/domoto.spz site/experimental/assets/v17_splats/domoto-light.bin
node scripts/pack_region.mjs <spark.module.js> <run>/model/redwood.ply redwood <run>/neutral.spz 1 0.085
node scripts/qa_redwood_fit.mjs <run>/close/held-out/day <run>/model/redwood.ply <run>/neutral.spz <neutral-check>
node scripts/qa_redwood_fit.mjs <run>/close/held-out/day <run>/model/redwood.ply site/experimental/assets/v17_splats/domoto.spz <room-check> site/experimental/assets/v17_splats/domoto-light.bin
node scripts/bake_office_probes.mjs --check
node scripts/bake_grove_visibility.mjs --check
node scripts/test-sanctuary-botany.mjs
node scripts/test-sanctuary-wood.mjs
node scripts/test-sanctuary-office.mjs
node scripts/test-tree-shadow.mjs
node scripts/test-sanctuary-transport.mjs
node scripts/qa_sanctuary.mjs <photos> --tree --fixed
node scripts/qa_sanctuary.mjs <fallback> --tree --fixed --flat
node scripts/qa_sanctuary.mjs <weather> --weather --fixed
node scripts/qa_sanctuary.mjs <detail> --macro --dense --fixed
node scripts/qa_sanctuary.mjs <macro-views> --specimen --fixed
node scripts/qa_sanctuary.mjs <walk>
```

The wood test welds coincident vertices across texture seams and checks the oriented edges, open boundaries, texture orientation and ground contact. The browser specimen run records the inspection preset and closest walk zoom, then magnifies the fork, root flare and soil beyond normal controls to expose defects. The separate Cycles specimen run renders four detail views outside the training set.

The tree comparison temporarily forces the distant representation at the inspection pose. The flat comparison deliberately supplies an invalid lighting header. The ordinary walk run exercises switching, drawer parking and room clearances. Browser QA uses the mobile rendering path on a desktop GPU. Sustained performance on physical phones remains unmeasured.

## Local performance check

Chromium used the mobile rendering path at a fixed 645 × 1398 resolution, with 60 consecutive frames sampled per pose. On a GeForce GTX 1070 with spare capacity, the inspection preset, walk past the pot, needles and moss each averaged 60 FPS at full detail. The longest frame in each sample was 17 ms. The separate 840 × 840 specimen run recorded the same result across three 60-frame samples per close-up. The visible desk request set measured 31.01 MB before HTTP compression and grew to 32.14 MB by tree inspection.

An earlier run on a second GTX 1070 sharing resources with another compute job averaged 31 to 42 FPS at the four portrait tree poses, with adaptive geometry at 34%. A repeat lost the WebGL context while capturing the magnified root view. The primary adapter was at 100% utilization with about 7.1 GiB of its 8 GiB in use after the test exited. The stalls and context loss did not recur on the less loaded adapter. These short samples exclude warm-up and do not measure sustained performance on a phone.
