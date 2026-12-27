# Sanctuary camera and room study

Open the camera menu in **Experimental** and tap **Feed**, or press **F**. Switching feeds preserves your viewpoint, drawer, weather and focus. **C** changes the camera hardware and lens separately.

- **Professional** is the default. It keeps the optical response with a shorter shutter, milder processing, full chroma and up to 1920 × 1080 at render cadence.
- **Live Tokyo** runs at up to 1280 × 720 and 30 exposures per second. The scene, input and interface continue at the device's rendering cadence. The status overlay on a wide display shows the actual transmitted dimensions and measured cadence. The clock follows the scene and identifies local or manual time.
- **Unfiltered** uses the current scene resolution without simulated lens, sensor or transmission effects. WebGPU skips temporal history here. Contact shading, automatic exposure and the display tone curve remain active.

The caps rotate in portrait. Framing follows the viewport and the feed never upscales the sensor to reach a cap. A 1440 × 900 scene gives 1152 × 720 in Live Tokyo. A 645 × 1398 portrait sensor gives 590 × 1280. The existing render budget still governs the sensor. Interface text remains at display resolution.

## Image formation

The HDR resolve reprojects history through the previous view, rejects depth changes and clamps surviving light values to the range of current neighbours. Camera cuts, long gaps, lighting jumps and resizes clear history. During a pan the camera integrates up to six depth-tested offsets along the projected path for a nominal 1/60 s exposure in Live Tokyo and 1/110 s in Professional.

On WebGPU, the camera also follows moving drawer boards and the visible handkerchief mesh. It draws their current triangles into the existing history buffer using the last model transform and, for a changing fold, the previous positions of the fabric vertices. A stationary camera leaves the rest of the image alone. Each drawer and the cloth have separate depth ranges. All four previous samples must agree on the visible surface before blending. Newly revealed surfaces, changes of print, shiny drawer fittings and partially covered edges use the current exposure.

The history budget is 4,194,304 pixels on desktop, 2,097,152 on mobile and 1,048,576 on phones reporting at most 4 GB of memory. Above that budget the camera keeps spatial filtering. Run `node scripts/test-native-temporal.mjs --gpu` to check moving pixels, occlusion and print changes at 1× and 4× sampling.

Metering reuses the existing 16 × 16 asynchronous readback to estimate white balance from midtones, exclude highly saturated samples and slowly adapt. Under WebGPU, inspecting something in near darkness, such as the bonsai at night, holds the exposure up to 0.7 stops longer. Daylight also gets a local exposure that lifts shaded parts of the room and fades out with the sun. Focus changes the actual field of view. Pointer picking, projected labels and garden tools share the last displayed lens and pose. Mild lateral colour separation, corner softness, gain-dependent noise, highlight clipping and local contrast operate before transmission.

Live Tokyo separates luma and half-width, half-height chroma on the GPU. A motion-dependent residual filter approximates compression. No real video is sent or encoded during play. The only H.264 encoder is in the optional, offline comparison below.

## Environment

The window uses a cached mirror of simplified room geometry, with a 512-pixel long side on desktop and 300 pixels on mobile. The two panes separate at oblique angles. Wet glass offsets the view using the camera projection. The reflected scene includes the fixed furniture and tripod. Moving props and fine room detail may differ from the direct view.

Panel joinery, a fitted weir cover, exposed stone edges, slatted pedestal and driver hardware give close objects a physical profile. Fixed parts share batches. New roofs, a covered arcade, pavement and layered tree crowns extend the surveyed district. Local fixtures and planting are estimates. At night, lights vary across floors and suites, with partial screening by blinds. The city remains a single geometry batch at 10,680 triangles.

## Reproduce the checks

Use Node 22 with the repository dependencies and Playwright Chromium installed. The QA runner intercepts local files. It does not require a server.

```sh
node scripts/test-camera-feed.mjs
node scripts/test-sanctuary-camera.mjs
node scripts/test-sanctuary-casework.mjs
node scripts/test-sanctuary-window.mjs
node scripts/test-shinjuku-details.mjs
node scripts/qa_sanctuary.mjs target/feed --feed --desktop --fixed
node scripts/qa_sanctuary.mjs target/phone --feed --dense --fixed
node scripts/qa_sanctuary.mjs target/sky --skyline --desktop --fixed
node scripts/qa_sanctuary.mjs target/weather --weather --fixed
node scripts/qa_sanctuary.mjs target/garden --garden --fixed
node scripts/qa_sanctuary.mjs target/walk --fixed
node scripts/qa_sanctuary.mjs target/pans --pan --fixed
```

The pan check measures the worst frame during each abrupt change of viewpoint separately from the following 30-frame sweep. Room finishes can compile in parallel with drawer materials. The tree keeps its relightable splat until the near-field shaders are ready. In one local 1280 × 720 run on a GTX 1070, all nine steady sweeps reached 60 FPS with a 17 ms 95th percentile frame interval. The slowest first view still took 700 ms. Phone layout tests use browser emulation on that GPU, so these figures cannot predict mobile hardware performance.

For the viewing study, use FFmpeg with libx264 and save [the original film](https://upload.wikimedia.org/wikipedia/commons/8/82/Tokyo-Metropolitan-Government-Office-South-Observation-Room-video---2022-09-25_001.webm) as `target/reference.webm`. Then run

```sh
node scripts/qa_sanctuary.mjs target/study --camera-study --fixed
node scripts/sanctuary-comparison.mjs target/study target/reference.webm
```

Open `target/study/comparison.html` in a browser that plays H.264. It works offline. The two exterior takes are paired with real clips in randomized left/right order. Both sides use four silent seconds, 1280 × 720, 30 fps, 4:2:0 and a 1.5 Mbps H.264 target. The simulation advances twice per exposure at 60 Hz. The camera study parks the toys and hides aircraft in the captured build only. The office and rain takes are separate inspection clips.

The real source is [Tokyo Metropolitan Government Office South Observation Room, September 25, 2022](https://commons.wikimedia.org/wiki/File%3ATokyo-Metropolitan-Government-Office-South-Observation-Room-video---2022-09-25_001.webm) by RuinDig/Yuki Uchida under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Excerpts begin at 1.1 and 74 seconds. They have been trimmed, muted, resized, frame-rate converted and re-encoded. The generated files stay outside the website.

The reference uses a different vantage point, lens, lighting and camera operator. This is a visual comparison of high-rise views, with no matched interior control. Two choices by one viewer cannot establish indistinguishability. For a stronger test, collect independent first impressions from several viewers across more locations and conditions, including an actual office interior. Keep first choices separate from retries. No responses are uploaded or stored by the page.
