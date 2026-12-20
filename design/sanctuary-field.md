# Sanctuary rendering at different scales

Choose **Inspect soil** in the camera menu, or press **8**. Pinch or roll
the wheel to zoom. The camera menu reports the raster, frame rate and
finest resident interval while WebGPU is active. **Desk** or **V** leaves
the close-up. On WebGPU-capable browsers the view selects Unfiltered for
the inspection, then restores the prior feed unless the visitor changed it.
Selecting a camera effect or looking past the pot brings back the WebGL2
scene.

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
| Office | WebGL2 continues to render the connected room, drawers, interactive simulations, glass and camera effects. |
| Shinjuku | Projected pane and floor spacing fade lighting detail toward each feature's average. Distant rows can skip individual window samples. Beacon area changes with footprint while preserving integrated light. The reflection probe uses its own raster. |

The selector refines past a level when its spacing exceeds 1.55 pixels at
the focal depth. It keeps that refinement down to 1.24 pixels to avoid
oscillation. The highest priority goes to unresolved regions near the optical
axis. A budget limit may prevent reaching the requested level. The HUD
reports the finest submitted tile, including tiles that may be occluded by
moss or roots. The values describe synthesized detail. They do not measure
the accuracy of a physical scan.

## Native inspection

Inspired by [Mote](https://github.com/3merillon/mote), this experiment
caches field samples in object space and changes resolution locally. It
uses a specialized upper surface calculation over the soil bed. Roots and
leaves can overlap that surface and remain separate meshes.

1. Transform the four corner rays into pot coordinates. A convex volume
   inside the pot must intercept every ray before the native path can
   replace the room. The full renderer stays available for wider shots.
2. Generate missing pages on the same WebGPU device used for drawing.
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

## Verification

Use `?target=120` or `?target=144` to request adaptive high refresh.
Use `?render=4k&target=120` to hold the raster fixed up to 8,294,400
pixels while allowing detail to vary. The viewport, pixel ratio and device
limits bound the raster. Normal Live Tokyo output targets 30 exposures per
second. Unfiltered mode is used for these throughput tests.

Run these from the repository root. The replay serves local fixtures through
Playwright routing. Set `CHROME_PATH` to select a hardware-enabled Chrome.

```sh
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

The replay stores screenshots and JSON in `target/inspection-*`. It warms
each pose, drains the active queue, counts submitted exposures and includes
a final drain in elapsed time. It targets 72 submissions per view or 24 at
UHD. The headless browser can limit observed rates on faster views.
These are short throughput tests on Chrome 159, Windows and AMD Radeon
integrated graphics. Phone emulation exercises touch, layout, camera
selection and render sizes. It does not model a mobile GPU or thermal limits.

## Local measurements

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
A useful next refinement would skip patches hidden by the tree before
spending the budget on a smaller interval.

A stationary change from 13:00 to 21:00 reused the field in all three
runs. The desktop replay also checked the street at night, reentry
from Live Tokyo and restoration of that feed. A separate portrait
replay with WebGPU hidden exercised the mesh fallback.

At fixed 4K the WebGL2 desk and full-tree views measured 7.6 and 5.7 fps.
The 120 fps goal allows only 8.33 ms per frame. Even native inspection
took about 84 ms per frame at that resolution. Reaching the goal requires
further work on both renderers and measurements on a real mobile GPU.
