# Sanctuary V18

V18 builds on [the V17 room](sanctuary-v17.md). Start at the desk, tap a drawer and select **Inspect**. Drag the object, the river stone or the slider in the lower readout. The readout reaches the ends of the weir even when the camera crops the physical channel. The clock changes the hour. The barometer cycles through the six weather presets. **Walk** stows the active object and covers the channel. **Desk** restores the saved state.

## Photographic targets and review

The references below informed the rendering decisions. The app still uses the existing local Shinjuku photographs. None of the new reference images are distributed with the site.

- [Studio Kuhara Yagi's Flavor Life office](https://s-k-y.jp/works/kfl/index.html) and the [Asanuma Nagoya office](https://www.pref.nara.lg.jp/site/naranoki/magazine/use/nara_interview_goodcycle_pro.html) show bright window light falling off across timber, with deep contacts under furniture. Check the cabinet, instrument feet and cushion under clear and overcast skies.
- The [daytime view from Mori Tower](https://linshibi.com/?p=1270) and [Tokyo City View at twilight](https://tcv.roppongihills.com/jp/) informed the separation between the sky and the city. Twilight keeps a band of warm light at the horizon while the buildings cool and office lights appear.
- In [rain from the Tokyo Metropolitan Government observatory](https://ameblo.jp/genba1215/entry-12517868755.html) and [the view through low cloud](https://ameblo.jp/dramalover/entry-12903744257.html), the nearest rows of windows remain visible while more distant towers disappear. Compare the clear and fog views from the same camera position.
- [Rainy Shinjuku at night](https://ganref.jp/m/satoshisan/portfolios/photo_detail/4258198) shows reflections broken up by glass droplets. The test view focuses on the towers. The reference photographer also uses defocus creatively.

The first pass revealed a false blue reflection from the obsolete desk light, a cropped handkerchief, uniformly bright smoke and a noisy veil crossing whole towers. Removing the light, centering the folded parcel, reducing smoke optical density and moving the fog into depth layers corrected those problems.

The next pass exposed a bright cutout below the distant spire, overlarge flakes, a refraction change when switching to the gem, and an obscured slider at phone width. The revised coverage mask, variable particle size, shared gravel bed, camera framing and range control address those cases. A steep downward check exposed a stretched street. The street now uses an angular projection with an inverse for traffic and a physical facade setback below the sill.

During the desktop check, the upper facets of the gemstone extended above the frame. The widescreen camera now aims higher and pulls back. The desktop test projects every vertex of the crystal to screen coordinates and checks clearance above and below. The portrait framing remains independent.

## Rendering budget

- Blender Cycles bakes diffuse indirect light on a proxy room at 256 samples, with up to six diffuse bounces. Five 80 by 80 receiver islands store floor, left wall, rear wall, ceiling and desk. The 128,000-byte RGBA file holds square-root encoded luminance for sun, sky, lamp and interior lights. Runtime color and power change independently. The sun's direct shadows can move across the room. The indirect sun pattern uses one reference direction.
- The existing Cycles panorama and the custom optics use the same orientation. A 256 by 192 HDR probe samples the live exterior for the slab, wet film and specimens. A separate 224-square mobile or 320-square desktop reflection target renders the active object with shared geometry. It omits smoke, ash and subpixel inlays, and stops when the desk is stowed. The returned gem rays use the environment in this pass to avoid sampling the forward camera from behind.
- The lens meters 16 by 16 scene-linear samples asynchronously. The camera accumulates subpixel samples only when steady, rejecting incompatible depth and color history. Motion and resizing reset that history. The two half-float buffers are bounded to 32 MiB on mobile and 64 MiB on desktop.
- The exterior combines a registered photo pair, several effective distances, animated window lighting, traffic and weather. It approximates depth across the room's walkable range. Walking outside the building or seeing the backs of the towers would require further geometry or captures.
- The renderer reuses the sun and lamp shadow maps when the casters are stationary. Moving drawers, deformed linen, turning pages, pencil or stone movement and a changing sun invalidate them. Magnetic and incense scenes retain live shadows.
- Every 450 ms, the renderer measures frame rate. Four consecutive slow intervals below 28 FPS can reduce the internal 3D resolution. The renderer waits during loading, gestures and drawer swaps. A lower bound of 0.72 device pixels per CSS pixel and 640,000 total pixels protects detail, capped at the original resolution. After 24 intervals above 54 FPS it steps back toward native resolution. The HTML controls stay at display resolution throughout.
- The stone scan uses the existing three V4 maps, about 4.32 MB encoded when cold. It replaces the repeating tile on the worktop. The scan, 3D geometry and shading cost more than the indirect atlas. Browser cache and decoded texture memory are separate costs.

## Reproduce

Run from the repository root. The baked asset is checked in. Only the first command needs Blender 4.2 and the V4 build script. For the browser passes, install the repository's Playwright dependencies and set CHROME_PATH to a WebGL-capable Chromium executable if needed. The harness intercepts local files, pins the solar clock for reference frames and leaves animation frame timing live.

```sh
blender -b --factory-startup --python-exit-code 1 --python scripts/bake_sanctuary_light.py
node scripts/test-sanctuary-weather.mjs
node scripts/test-sanctuary-camera.mjs
node scripts/test-handkerchief.mjs
node scripts/test-desk-optics.mjs
node scripts/test-sanctuary-fluids.mjs
node scripts/test-sanctuary-navigation.mjs
node scripts/qa_sanctuary.mjs target/v18-weather --weather
node scripts/qa_sanctuary.mjs target/v18-play
node scripts/qa_sanctuary.mjs target/v18-walk --pan
node scripts/qa_sanctuary.mjs target/v18-desktop --desktop
```

## Gameplay review

The mobile path was tested in Chromium on Windows with ANGLE D3D11 and an AMD Radeon integrated GPU. The test phone viewport was 430 by 932 CSS pixels at scale 1. The portrait recording used a separate 432 by 936 viewport at scale 1.25. Media capture adds cost. The silent recording preserves its measured presentation timestamps.

During the drawer review, the first switch in Inspect initially left the empty worktop in frame. The camera now pulls back to follow the swap. Profiling the same rainy portrait sequence without a recorder identified a physical material compiling during that pullback. Precompiling the visible variants and hidden subjects before the exchange reduced the longest measured frame from 383 ms to 117 ms in that test. Frame-time spikes remain possible on first use.

In the last portrait run, all three measured drawer changes had a 95th percentile frame interval of 33 ms. The longest intervals were 83 ms for ferrofluid, 117 ms for the gemstone and 67 ms for incense. The drawer sequence, cloth, all three cuts, clock, barometer, pencil, paper and slider were exercised in the browser. Entering Walk collapsed the drawers and paused the water, cloth and incense for each demo. Returning to the desk restored the selection. The navigation test covers the four corners, collision clearances and continuous aircraft routes.

A 1440 by 900 desktop check measured the rotating crystal for 60 frames after settling. Keeping the shadow maps alone skipped all 60 redraws and produced 20 FPS at native resolution. The adaptive pass ran at 31 FPS with a 0.78 scale on the same GPU. Fine stone grain was softer. These are short measurements, and the governor is independent of the quality tier chosen by the device.

The Walk comparison uses the V17 route, with 30 real frame intervals after warmup at each of nine positions. The median of the per-position rates was 34.0 FPS in V17 and 40.9 FPS in the V18 pass with off-camera splat culling. The slowest V18 route was corner 2 at 31.6 FPS and its 95th percentile interval was 83 ms. These short runs vary with machine load. They do not predict sustained phone performance.

| Walk view | V18 FPS | 95th percentile interval in ms |
|---|---:|---:|
| Corner 1 | 36.0 | 67 |
| Corner 2 | 31.6 | 83 |
| Corner 3 | 42.9 | 33 |
| Corner 4 | 42.9 | 33 |
| Redwood | 43.9 | 50 |
| Garden | 38.3 | 50 |
| Lounge | 40.9 | 50 |
| Door | 60.0 | 17 |
| Bookshelf | 33.3 | 67 |

The remaining qualification work is a sustained thermal test on physical phones and an independent comparison with live camera footage. The current review checks the rendering against photographs and exercises the real app. It does not establish that viewers will mistake a simulation for a remote camera.
