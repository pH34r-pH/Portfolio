# Sanctuary surface detail experiment

Open the camera menu in Sanctuary and choose **Inspect soil**, or press **8**.
Pinch or use the wheel to inspect the root flare. Use **Desk** or **V** to
return. The regular desk and walk views submit no soil points.

## Camera and throughput

| Query | Behavior |
| --- | --- |
| No query | Regular adaptive rendering. Live Tokyo captures at most 30 exposures per second. Use F to cycle feeds. |
| `?target=120` or `?target=144` | Start Unfiltered. Adjust the existing sampling and resolution policy around an 8.33 or 6.94 ms frame budget. Preserve device memory limits. |
| `?render=4k&target=120` | Start Unfiltered. Keep the raster fixed up to 8,294,400 pixels. Detail can still adapt. |

The raster is bounded by the browser's viewport, device pixel ratio and
maximum texture extent. A smaller screen will keep its actual size. The 4K
option overrides the ordinary pixel budget and can be expensive on memory.
The refresh target cannot force a device or browser to present frames faster.
The HUD counts submitted exposures and gives the size of the scene target.
It cannot detect every missed presentation.

## Scope of the prototype

The design takes inspiration from [Mote](https://github.com/3merillon/mote).
The pot uses a surface quadtree. The other office assets retain their existing
representations. The ten sampling intervals in millimetres are 51.2, 25.6,
12.8, 6.4, 3.2, 1.6, 0.8, 0.4, 0.2 and 0.1. Each tile holds 16 by 16
stratified samples. The root covers 819.2 mm. The finest tile spans 1.6 mm.
The spacing describes synthesized detail near the lens centre. The reference
bed uses 0.8 mm cells and the surface geometry is procedural.

1. The selector tests tiles against the camera and pot outline. Projected
   pitch and distance from the optical axis set the order of refinement.
   Ancestors remain available until all visible siblings are ready.
2. WebGPU computes upper zero crossings of buried ellipsoids clipped by
   half-spaces, evaluated over the registered soil and aggregate. Heights,
   normals and colour stay fixed in pot coordinates. This specialized
   surface solver cannot represent multiple crossings along a column.
   The branches, leaves and roots retain independent geometry.
3. The existing WebGL2 renderer draws the surface from level 5 onwards
   as one indexed point batch, with depth testing and a dithered Gaussian
   fringe. The ordinary mesh fills the coarse region and stays visible
   during refinement. Sun and lamp shadows can change without regenerating
   the surface.
4. The GPU APIs use separate buffers. New batches cross through an
   asynchronous mapped buffer. A stationary camera reuses the WebGL
   vertex data. Losing WebGPU, or running without a hardware adapter,
   leaves the textured WebGL mesh active.

## Memory and verification

Phone and desktop limits are 768 and 1,792 tiles. Each sample uses eight
floats, one scalar spacing and one 32-bit index. The WebGL payloads occupy
7.5 MiB and 17.5 MiB respectively, with corresponding CPU arrays. WebGPU
holds a 4 MiB bed and two 1 MiB work buffers plus job descriptors. These
figures exclude driver allocation, scene assets, staging copies and targets.

Run these from the repository root. Set `CHROME_PATH` to a hardware-enabled
Chrome executable if needed. The replay intercepts fixture URLs in Playwright.

```sh
node scripts/test-sanctuary-field-tiles.mjs
node scripts/test-sanctuary-soil-field.mjs --require-gpu
node scripts/test-sanctuary-botany.mjs
node scripts/qa-sanctuary-field.mjs --require-gpu
node scripts/qa-sanctuary-field.mjs --phone --require-gpu
node scripts/qa-sanctuary-field.mjs --phone --fallback
node scripts/qa-sanctuary-field.mjs --phone --uhd --target=120 --require-gpu
```

Results and JPEGs go under `target/soil-*`. Desktop uses a 1440 by 900
viewport. The adaptive phone profile uses 412 by 892 CSS pixels at DPR
2.625. The UHD portrait test uses 432 by 768 at DPR 5 and checks both
the scene target and the drawing buffer. Both profiles execute on the
host GPU. Neither emulates phone thermals, driver behaviour or bandwidth.

After warmup, the harness drains outstanding GL work with a one-pixel
read, counts new exposures over 72 callbacks (24 at UHD), then includes
the final drain in elapsed time. Callback percentiles alone can hide a
backlog. For a matched comparison, the harness also disables just the
field material in the zoomed view (optional `--compare` at UHD). Compare
the two timings only when their raster and quality match. These are
short throughput samples and exclude the initial load and shader warmup.

## Local verification

These short runs used headless Chrome 159 on Windows with ANGLE D3D11
and AMD Radeon integrated graphics. The first two profiles used the usual
sampling policy in Unfiltered mode. The 4K profile asked for 120 fps and
kept its raster fixed. All three reached the minimum 34% detail setting.
This setting controls selected scene effects independently of the soil
tile spacing.

| Profile | Desk fps | Soil fps | Zoomed soil fps | Zoom with field hidden |
| --- | ---: | ---: | ---: | ---: |
| 1440 x 900 desktop | 23.5 | 14.8 | 16.5 | 17.2 |
| Adaptive portrait | 44.5 | 31.8 | 34.4 | 35.4 |
| 2160 x 3840 portrait | 7.1 | 3.2 | 3.2 | Unmeasured |

Adaptive portrait used 679 x 1471 for the desk and 543 x 1177 for soil.
Its first complete tile selection took 2.9 seconds from selecting Inspect
soil. Desktop took 7.1 seconds. During this interval the mesh and coarser
tiles provide coverage. The first complete selection at 4K took 28.5
seconds. These measurements include the lens transition and can vary
considerably with browser load.

The zoomed portrait view submitted 400 finest tiles. The desktop view
submitted 1,020. Occlusion, stochastic coverage and optical falloff reduce
the number of samples that reach the image. In both views, changing the
hour from 13 to 21 left the generation counter unchanged. A separate
portrait replay with WebGPU hidden exercised zoom, relighting and return
to the desk using just the mesh.

Removing the point draw saved about one millisecond per zoomed frame
in adaptive portrait. The other work still took roughly 28 ms, above
the full 8.33 ms target. This measurement isolates the extra draw at
steady state. It does not measure generation or prove that replacing
a mesh with a field makes the whole scene faster.

The next performance test should separate the cost of rendering the
visible canopy, the occluded room, the shared lighting passes and the
camera at the same locked resolution. Moving generation and drawing to
one GPU API would remove the staging step when the view changes. That
change alone cannot close the steady-state gap.
