# Sanctuary rendering at different scales

Choose **Inspect soil** in the camera menu, or press **8**. Pinch or roll
the wheel to zoom. The camera menu reports the raster, frame rate and
finest resident interval while WebGPU is active. **Desk** or **V** leaves
the close-up. On WebGPU-capable browsers the view selects Unfiltered for
the inspection, then restores the prior feed unless the visitor changed it.
Selecting a camera effect or looking past the pot brings back the room
renderer.

## Why each region has its own range

The cost of halving a surface interval is about four times as many samples
for a fixed area. A 25 micrometre grid over just the 330 by 230 mm rectangle
around the pot would require roughly 121 million samples, or 3.6 GiB at
32 bytes per sample. The phone path instead keeps at most 768 pages,
including parent levels. A page has 16 by 16 cells and a shared boundary
row and column, for 289 samples. Its field storage totals 6.77 MiB on the
phone path and 15.8 MiB for 1,792 pages on desktop. These are field buffers
only. Both renderers also need geometry, image data and render targets.

Selection follows the physical footprint of a pixel on the subject. For
a perspective lens aimed perpendicular to a flat target, the interval in
metres is approximately `2 * distance * tan(verticalFov / 2) / renderHeight`.
Foreshortening and occlusion affect what is actually visible.

| Region | Detail allocation |
| --- | --- |
| Pot | A 12-level addressing scheme spans 51.2 mm to 0.025 mm. Levels 0 through 4 serve only to reject out-of-view regions. The existing bed covers coarse surfaces. Compute can generate levels 5 through 11. |
| Roots | Primary roots and 12 lateral offshoots use arclength along each curve, separate bark, silt and fibre scales and mip-filtered surface relief. |
| Fern and moss | Fern edges and veins, tuft blades, midribs and transmission have independent detail. Projected shoot size and the scene budget control which moss instances receive the denser geometry. |
| Office | WebGPU handles geometric visibility, contact lighting and reconstruction. WebGL2 supplies material samples and lens effects. |
| Shinjuku | Projected pane and floor spacing fade lighting detail toward each feature's average. Distant rows can skip individual window samples. Beacon area changes with footprint while preserving integrated light. The reflection probe uses its own raster. |

The selector refines past a level when its spacing exceeds 1.55 pixels at
the focal depth. It keeps that refinement down to 1.24 pixels to avoid
oscillation. The highest priority goes to unresolved regions near the optical
axis. A budget limit may prevent reaching the requested level. The HUD
reports the finest selected tile, including tiles that may be occluded by
moss or roots. The values describe synthesized detail. They do not measure
the accuracy of a physical scan.

## WebGPU across the room

The default and `?renderer=webgpu` use a hardware WebGPU adapter when
available. Three.js manages transforms, interactions and simulations.
The room submits its own geometry, textures, instance transforms and
material parameters to WebGPU. The native path draws the three shadow
views, opaque HDR scene, refraction, particles and camera in WGSL. It
does not transfer a shaded WebGL canvas. The app still creates a WebGL2
context with renderable half-float textures at startup so it can return
to the fallback after device loss. `?renderer=webgl` explicitly selects
the WebGL2 reference throughout, including the pot.

**Pipelines.** Shaders address materials by index. Passing the 320-byte
record by value spilled registers and cost more than the shading. Each
opaque material compiles to its own pipeline in the background while a
generic one draws the same pixels. Hidden faces are culled by the
rasterizer, solids are sorted front to back and depth is laid down first,
so each visible sample is shaded once.

**Shadows.** Sun, task light and ring each have an independent visibility
map. Cast shadows include animated cloth and magnetic deformation. The
filter for the sun and lamp widens with the distance to the blocker, so a
shadow is sharp at a contact and soft further away. Phones take half the
samples. Foliage and particles keep a fixed filter. Cotton casts an opaque
shadow.

**Soft light.** Skylight, the corridor pane, small fittings and everything
that arrives after a bounce come from `room-bounce.bin`, 18 × 15 × 18
cells of first-order directional light. Paths through the furnished room
record 30 half-hour sun positions, overhead sky, both halves of the
horizon, the city below, the desk lamp, the hallway and the trim. The
exporter includes the average linear colour of the stained hardwood and
rosewood finishes, preserving vertex shading and lacquer absorption.
At runtime a compute pass reads at most nine active layers, including
only the two neighbouring sun positions, when the hour, weather or
lamps change. The WebGL surface atlas retains its four-channel solar
basis. At nine reference points the result is
within three quarters of a stop of a direct trace. The corridor and the
city cast the light they appear to give off in the finished picture. Small
props that move, and the bonsai, are not in the bake.

**Visibility.** On WebGPU, `room-visibility.bin` records which of the eight
nearest probes each sample can see through the furnished room. The GPU
rebuilds the filtered volume when lighting changes, at three samples per
probe interval on mobile and five on desktop. The same file holds colour
and occlusion maps for the desk, instrument bases, shelves and stand. They
resolve contacts down to 1 mm around the instruments and affect indirect
light only. A missing file falls back to ordinary probe interpolation.

**Moving objects.** A second WebGPU pass samples patches on the drawers
and toys, including the printed cloth. It uses the current shadow maps
and ring light to estimate how much light those surfaces reflect onto
nearby objects. The pass skips unchanged samples and clears the effect
when the last object leaves. This is a local approximation to a single
bounce. WebGL keeps the static lighting path.

**Distance.** Both renderers widen the angular filter on buildings with
distance and atmospheric extinction. The camera computes defocus
separately so distant windows can lose fine detail without softening
nearby objects at the same screen position.

**Surfaces.** The scans of the carpet, concrete, slate and walnut are far
darker than any real finish. `SCAN_GAIN` in `roomGeometrySpec.js` brings
each to a plausible reflectance, all of them still charcoal. The WebGL2
path keeps its own balance and does not apply it. After changing a gain, a
large finish or the furniture, regenerate the three lighting assets.

```sh
node scripts/bake-room-bounce.mjs
node scripts/bake-sanctuary-reflections.mjs
node scripts/bake-probe-visibility.mjs
node scripts/bake-room-bounce.mjs --check
node scripts/test-native-probes.mjs
node scripts/test-native-desk-bounce.mjs --gpu
```

**Reflections.** Rough surfaces integrate a broader highlight. Polished
surfaces sample box-projected room probes and models of the window and
corridor. These are approximations, especially for reflections of nearby
moving objects.

**Exposure.** The camera measures the room on the GPU and reads back 256
samples for focus, exposure and white balance. By day a guided filter
lifts broad shaded regions and holds back the window, as a phone merges a
bracket. It fades out with the sun, so the room stays dark at night.

Ordinary WebGPU profiles use four coverage samples per pixel. The
opaque resolve feeds water and glass while the multisampled targets
retain edge coverage for the second pass. A directional filter follows
high-contrast lines, with perceptual weighting to limit highlight bleed.
The fixed 4K profile, phones reporting at most 4 GB of memory and
`?msaa=1` retain the filter alone. The WebGL2 Unfiltered feed has a
similar spatial filter. All of these work without a motion history.

Tap the rosewood Hotei or press 9 to inspect. Drag to orbit, pinch or
scroll to zoom and use Drawers to return. [Hardware references](sanctuary-hardware.md)
list the sculpture credit, scale, measured hardware and adaptations.
The street retains road vehicles and pedestrians. Aerial flybys, their
moving lights and their audio are disabled.

### Earlier hybrid path

Select `?renderer=hybrid` to compare with the previous implementation.
The following visibility cache and framebuffer transfer belong to that path.

**Visibility.** A native WebGPU render pass transforms and rasterizes
opaque meshes from the room, desk, acoustic props, camera, cloth and toy
groups. It uses the same geometry indices, material groups, draw ranges,
world transforms and instances as the interactive scene. Position,
index and transform storage is capped at 12 MiB on the phone path and
24 MiB on desktop. The colour pass remains complete when a mesh exceeds
that budget. Shader-deformed, transmitting and cutout materials, splats
and the procedural city stay in the original material renderer.

When an object moves under a stationary lens, the pass repairs the union
of its old and new screen bounds and redraws intersecting geometry. A
camera change or broad repair triggers a full pass. On a settled view,
a compute pass tests small projected object bounds against rigid blockers.
Every pixel including a guard band must be covered by something nearer.
Only flags are copied back asynchronously. A change in projection,
blocker, candidate or render size invalidates the relevant results. The
shadow pass keeps its casters.

**Lighting and presentation.** WebGL2 shades the room and handles the
specialized materials, reflection probes, refraction, splats and camera
optics. On a stable view, a colour and depth layer retains the fixed
architecture and library. It can also include the desk with its toys
parked. Shadow updates, camera movement and lighting changes invalidate
this layer. It is refreshed at least every 19 uses. The extra RGBA16F and
depth allocation is disabled above 2.1 million shading pixels on the
mobile path and 4.2 million on desktop.

A GPU canvas copy transfers the current shading samples. Unfiltered
transfers log-encoded colour in an 8-bit canvas and WebGPU completes
the AgX display response. This introduces quantization. Live Tokyo and
Professional retain their lens, sensor and transmission processing.
WebGPU reconstructs the output at the chosen display size using geometric
depth to weight neighbouring samples. It applies residual contact
occlusion to Unfiltered and short-range directional contact shadows on
desktop. These shadows have access only to the visible depth layer.
GPU work is limited to two outstanding submissions. Live Tokyo can skip
material work between scheduled exposures while simulations advance.

**Resolution.** The HUD reports both the shading raster and the WebGPU
output. Normal adaptation can lower the former while retaining the latter.
An explicit `?render=4k&target=120&shading=0.5` requests half the linear
material resolution and the full output and visibility resolution. The
supported multiplier is 0.5 through 1. The separate soil lens uses its
own pixel budget. A reconstructed 4K image contains fewer independent
material samples than a fully shaded 4K image.

## Native inspection

Inspired by [Mote](https://github.com/3merillon/mote), this experiment
caches field samples in object space and changes resolution locally. It
uses a specialized upper surface calculation over the soil bed. Roots and
leaves can overlap that surface and remain separate meshes.

1. Transform the four corner rays into pot coordinates. A convex volume
   inside the pot must intercept every ray before the native path can
   replace the room. The full renderer stays available for wider shots.
2. Test each candidate against the current opaque depth before generation.
   Keep uncertain patches and skip those fully hidden by the tree or
   outside the blend area. Compact in stable order and dispatch missing
   pages directly on the GPU. Wind-animated needles are drawn afterward.
   Compute solves the highest exposed surface of clipped grains above a
   0.8 mm reference bed. Neighboring pages of equal resolution share
   lattice positions. One small index pattern connects each patch into
   triangles. The base mesh covers changes of resolution.
3. Draw the pot, soil, woody roots, trunk and foliage into one depth buffer.
   Two light projections use the complete tree for shadows. The colour pass
   reuses the camera's culled wood and foliage. This renderer uses its own
   exposure and lighting approximation, so a transition can still change
   the image. It does not run the office camera filter stack.
4. Submit at most two frames at once. Shading changes reuse resident
   samples without mapping them back to the CPU. Exit releases the macro
   depth target. A 30-second grace period allows a quick return before the
   private device and its buffers are released.
5. An unavailable hardware adapter or device loss keeps the WebGL2 mesh.
   The earlier compute-to-WebGL point renderer is available for diagnosis
   through `?renderer=hybrid`.

## Room reflections and visibility

The native renderer combines the diffuse bounce volume with three local
captures at the toy, inlet and room centre. Each stores distance and
log-encoded HDR colour for day, dusk and night. Filtering runs in linear
light. Sharp rays use the desk and wall boundaries and the measured range
to correct parallax. The same 1.25 MiB atlas holds depth from the lantern
and heater, plus the light returned to the sand by the lantern roof.
The flame controls this return live. Moving the lights away from their
baked centres disables the corresponding visibility lookup.

Rebuild the atlas after changing static geometry, emitter positions or
surface reflectance. The export excludes the moving toys and camera ring.
Keep the binary and the layout in `reflectionLayout.js` together.

```sh
node scripts/bake-sanctuary-reflections.mjs
node scripts/test-sanctuary-reflections.mjs
```

The WebGPU window mirrors the camera across the pane. A cropped projection
covers the visible glass plus a small margin for camera motion. The
reflection uses the room's opaque materials and shadows, its own visible
set of bonsai instances, and a separate pass for glass, water, gems and
smoke. It borrows the main refraction snapshot before the main view uses
it. The single-sample HDR colour and depth targets follow the room's
quality budget. Together they use at most 6 MiB on constrained devices.

The mirror normally captures at 30 Hz, rising to 60 Hz on unconstrained
devices sustaining frame intervals below 12 ms. Between captures the
glass shader uses stored depth to reproject the reflected room for the
current eye. Transparent layers share the depth of the opaque surface
behind them, so their movement can lag by one capture interval. Camera
cuts, uncovered edges and lighting changes can force an early refresh.
Turning away stops captures and discards the previous camera state.
The exterior rain field updates at 20 Hz only on wet, visible glass.

Sun, task and ring shadows reuse depth while the caster geometry,
placements and light matrices stay unchanged. The magnetic surface
forces a refresh because its vertices move inside the shader.

Moving Live and Professional views can reproject static room surfaces.
Camera cuts, changes in depth and transparent or moving coverage reject
history. Unfiltered and oversized views retain spatial antialiasing.

In Live and Professional, the nearer surface controls the outline. A
focused carving blocks a blurred skyline. When the carving falls out of
focus, the lens mixes light on both sides of its contour. The camera
estimates this coverage from the visible depth and colour, so it can
only approximate background detail hidden behind a thin edge. WebGPU
uses eight off-centre samples on phones and up to twenty on desktop.

WebGPU averages the brass tool marks in linear mip levels and filters
the reflected skyline using the change in ray direction across each
pixel. Normal variation also broadens the final specular lobe after the
clearcoat is applied. These material filters remain active in Unfiltered.

## Verification

Use `?target=120` or `?target=144` to request adaptive high refresh.
Use `?render=4k&target=120` to hold the raster fixed up to 8,294,400
pixels while allowing detail to vary. The viewport, pixel ratio and device
limits bound the raster. Normal Live Tokyo output targets 30 exposures per
second. Unfiltered mode is used for these throughput tests.

Run these from the repository root. The replay serves local fixtures through
Playwright routing. Set `CHROME_PATH` to select a hardware-enabled Chrome.

```sh
node scripts/test-sanctuary-gpu-browser.mjs --compare
node scripts/test-native-variants.mjs
node scripts/test-room-bounce.mjs
node scripts/test-sanctuary-hotei.mjs
node scripts/test-sanctuary-native-grove.mjs
node scripts/test-sanctuary-fittings.mjs
node scripts/test-weir-joinery.mjs
node scripts/qa-sanctuary-room-gpu.mjs --default --finishes
node scripts/test-native-mirror.mjs
node scripts/test-native-mirror-list.mjs
node scripts/test-native-mirror-optics.mjs
node scripts/qa-sanctuary-mirror.mjs
node scripts/qa-sanctuary-mirror.mjs --phone
node scripts/test-native-shadows.mjs
node scripts/test-native-textiles.mjs
node scripts/test-native-temporal.mjs --gpu
node scripts/test-native-specular.mjs
node scripts/test-sanctuary-camera-optics.mjs --gpu
node scripts/qa-sanctuary-room-gpu.mjs --study
node scripts/qa-sanctuary-room-gpu.mjs --phone --study
node scripts/sanctuary-reference.mjs target/room-native-desktop-study
node scripts/qa-sanctuary-room-gpu.mjs --phone --finishes
node scripts/qa-sanctuary-room-gpu.mjs --phone --spout --single
node scripts/test-room-radiance.mjs
node scripts/test-room-visibility.mjs --require-gpu
node scripts/test-sanctuary-occlusion.mjs --require-gpu
node scripts/test-sanctuary-occlusion.mjs --require-gpu --uhd
node scripts/qa-sanctuary-room-gpu.mjs --baseline
node scripts/qa-sanctuary-room-gpu.mjs
node scripts/qa-sanctuary-room-gpu.mjs --phone
node scripts/qa-sanctuary-room-gpu.mjs --phone --quick --fallback
node scripts/qa-sanctuary-room-gpu.mjs --phone --quick --uhd --target=120
node scripts/qa-sanctuary-room-gpu.mjs --phone --quick --uhd --target=120 --shading=0.5
node scripts/test-sanctuary-inspection.mjs
node scripts/test-sanctuary-roots.mjs
node scripts/test-sanctuary-moss.mjs
node scripts/test-sanctuary-field-tiles.mjs
node scripts/test-sanctuary-soil-field.mjs --require-gpu
node scripts/test-shinjuku-details.mjs
node scripts/qa-sanctuary-field.mjs --require-gpu --street
node scripts/qa-sanctuary-field.mjs --phone --require-gpu
node scripts/qa-sanctuary-field.mjs --phone --fallback
node scripts/qa-sanctuary-field.mjs --phone --uhd --target=120 --require-gpu
```

The mirror replay isolates the reflection in Playwright. It compares a
side step with both a held image and a fresh render from the new eye.
It also checks capture cadence during a pan and stops and restarts the
mirror by looking away from the window and back.

Use `--wet` for the isolated splash registration and wipe check. The
`--study` path also moves past the window, toggles the ring, measures
the flame on sand and stone, and visits the bonsai and shelf. The
reference script uses these saved camera transforms and light settings.
Its comparison sheet shows static, diffuse path tracing on the left and
the WebGPU image on the right. Compare silhouettes and shadow placement.
The offline tracer omits the city plate, rain, water film, moving props
and specular shading.

Whole-room screenshots and logs go in `target/room-native-*`. The replay
checks WebGPU presentation and the WebGL frame counter at every native
pose. Use `--finishes` for the carving, the inspected weir under three
lighting conditions and all stone choices. Use `--spout` or `--hotei`
to isolate a close-up.

On the Windows test machine, Chrome's default launch selected integrated
Radeon for ANGLE and WebGPU. Chrome reported that the adapter power
preference was ignored. The QA launcher requests the high-performance
GPU at browser launch and probes both APIs. This selected GeForce GTX
1070 for ANGLE and NVIDIA Pascal for WebGPU. The dedicated test machine
can add `--require-nvidia` to the adapter comparison. Set
`SANCTUARY_GPU=default` for Chrome's normal selection. These settings
affect only isolated test processes. Visitors retain their browser's
adapter selection.

The soil replay stores screenshots and JSON in `target/inspection-*`. It warms
each pose, drains the active queue, counts submitted exposures and includes
a final drain in elapsed time. It targets 72 submissions per view or 24 at
UHD. The headless browser can limit observed rates on faster views.
The historical measurements below used Chrome 159, Windows and AMD Radeon
integrated graphics. Phone emulation exercises touch, layout, camera
selection and render sizes. It does not model a mobile GPU or thermal limits.

## Earlier hybrid whole-room replay

The room replay stores images and timing records in `target/room-gpu-*`.
These samples used the same integrated Radeon on Windows, headless
Chrome and local fixtures. Each desktop measurement counted 42 exposures
including queue drain. They are individual runs. The first desk view
can include compilation and asset upload. Moving clouds, frame budget
adjustments and shader warm-up differ between runs, so the table is a
comparison of complete paths, not an isolated measure of one GPU feature.

| Camera at 1440 × 900 | WebGL2 fps | Hybrid fps |
| --- | ---: | ---: |
| Initial desk | 21.8 | 14.2 |
| Handkerchief | 21.2 | 21.4 |
| Ferrofluid | 21.9 | 22.6 |
| Gem | 19.8 | 20.4 |
| Incense | 22.5 | 23.6 |
| Weir | 21.2 | 19.6 |
| Full bonsai | 22.1 | 26.1 |
| Office, day | 12.6 | 27.3 |
| Office, night | 9.6 | 47.6 |
| Garden | 37.0 | 32.0 |
| Street | 47.5 | 53.6 |
| Shelf | 20.0 | 18.7 |
| Turn away from shelf | 33.6 | 28.9 |
| Return to desk | 19.3 | 20.6 |
| Live Tokyo | 15.3 | 21.3 |

Stationary architecture benefits most. The extra depth pass and canvas
transfer remain costs when little of the image can be reused. In the
adaptive phone replay, the raster for shading changed from 679 × 1471 to
543 × 1177 while the output stayed at 679 × 1471. The replay covered
all four drawers, the weir, day and night, the garden, street, shelf
collision, turning back, and the live feed. The night check meters the
carpet and cushion to exclude the illuminated frosted corridor.

| Portrait output at 2160 × 3840 | Full shading fps | 1080 × 1920 shading fps |
| --- | ---: | ---: |
| Desk | 5.2 | 11.8 |
| Office, day | 3.8 | 8.5 |
| Office, night | 4.1 | 11.3 |
| Garden | 6.3 | 11.4 |
| Street | 9.5 | 17.3 |

These shorter, eight-exposure 4K runs requested 120 Hz. The reduced
shading pass also fit the retained lighting and temporal history budgets.
Neither profile reached 120 fps. Phone emulation exercises layout,
touch and raster sizing on a desktop GPU.

The isolated soil comparison rendered 1,141 of 1,341 desktop leaf
patches. The depth test hid 77 and another 123 were outside the blend
region. The 4K zoom rendered 533 of 575 patches. Both resolutions
produced byte-identical screenshots with and without rejection, including
a zoom reversal. The GPU writes its own dispatch and draw counts. Reading
these counts back is limited to explicit test measurements.

## Earlier inspection measurements before visibility rejection

The table compares the previous build at `8064bf8` with native inspection.
Both used the same camera poses, GPU and daylight preset. The earlier
renderer generated tiles with WebGPU and drew them in the WebGL2 office.
The new path also changes lighting, geometry, camera processing and queue
synchronization. This measures the combined change. It cannot isolate
the speedup from adaptive sampling or WebGPU alone.

| Profile | Earlier close-up fps | Native close-up fps | Native zoom fps | Finest spacing before and after zoom | First complete field |
| --- | ---: | ---: | ---: | --- | ---: |
| Desktop, 1440 × 900 | 14.8 | 40.2 | 42.3 | 100 to 50 µm | 1.30 s |
| Adaptive portrait | 31.8 | 55.5 | 55.9 | 50 µm in both | 1.23 s |
| Portrait, 2160 × 3840 | 3.2 | 11.9 | 11.4 | 50 to 25 µm | 4.37 s |

Adaptive portrait used 543 × 1177 in the earlier close-up and 679 × 1471
in the native close-up. Pinching increased the count of 50 µm pages from
108 to 248 while leaving the finest interval unchanged. Load times include
moving the lens from the bonsai view after the room and tree were warm.
At 4K the earlier path
took 28.5 seconds to finish the first field. These are single runs and
can vary with other GPU work.

At the tested 4K portrait zoom the raster projected one pixel onto about
14 µm at the focus distance. Only 20 of the 575 submitted pages reached
25 µm. A further reduction to 12.5 µm would quadruple sample count for
those patches and would need a finer source of visible relief. The
current solver's smallest mineral layer has a 102 µm cell size.
The subsequent visibility pass described above skips hidden patches
before generation.

A stationary change from 13:00 to 21:00 reused the field in all three
runs. The desktop replay also checked the street at night, reentry
from Live Tokyo and restoration of that feed. A separate portrait
replay with WebGPU hidden exercised the mesh fallback.

At fixed 4K the WebGL2 desk and full-tree views measured 7.6 and 5.7 fps.
The 120 fps goal allows only 8.33 ms per frame. Even native inspection
took about 84 ms per frame at that resolution. Reaching the goal requires
further work on both renderers and measurements on a real mobile GPU.
