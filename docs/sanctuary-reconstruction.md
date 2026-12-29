# Sanctuary WebGPU reconstruction

This experiment covers #192, #193, #194, #195 and #196. It changes the Professional camera when the WebGPU room shades a smaller image than the sensor. The camera still tops out at 1920 × 1080 or 1080 × 1920. A 4K canvas can present that image, but does not extend the sensor. Camera effects and the DOM controls stay downstream of reconstruction.

## Reproduce a comparison

Use the same device, camera, feed and time for each run. The room QA command uses the Professional feed for reconstruction tests, records the chosen mode, dimensions and frame cadence, and visits the weir and bonsai. Remove `--quick` to exercise all drawers. Add `--phone` for portrait emulation. Omit `--shading` when testing automatic resolution changes.

```sh
node scripts/qa-sanctuary-room-gpu.mjs --quick --shading=0.666667 --reconstruction=spatial
node scripts/qa-sanctuary-room-gpu.mjs --quick --shading=0.666667 --reconstruction=temporal
node scripts/qa-sanctuary-room-gpu.mjs --quick --shading=0.666667 --reconstruction=learned
node scripts/qa-sanctuary-room-gpu.mjs --quick --shading=0.666667 --reconstruction=auto --sparse-gi
```

For direct viewing append `?renderer=webgpu&shading=0.666667&reconstruction=learned` to the experimental room URL. Omit the overrides for automatic selection. The native WebGPU code reports its decisions in `roomGPU.stats.reconstruction`. The bytes field covers the extra reconstruction history only. At 1080p, two alternating RGBA16F images consume 31.6 MiB. Drawer and cloth pose storage, scene targets and the ordinary camera motion pass are separate.

## Rendering path

- The existing resolution controller lowers shading after sustained pressure and raises it after sustained recovery. A fixed shading override pins the ratio. Soil inspection continues to use its full material scale.
- Automatic selection starts with temporal reconstruction when the sensor fits the allocation budget. Several fast half-second windows allow the learned correction on desktop. Two slow windows step down a tier. Phones use at most temporal reconstruction automatically. Memory-constrained or overloaded devices can retain source-sized camera processing. The Live and Unfiltered feeds skip the new reconstruction.
- The room's projection matrix receives four zero-mean sampling offsets. Object picking, mirror transforms and history motion keep the unshifted camera. The shader removes each offset at the sensor, reprojects signed history depth, checks the four neighbouring depths and clamps reused radiance. Cloth and moving drawers replay their previous poses. Changing coverage, cuts, flashes and large illumination changes invalidate history.
- The model predicts a small luminance correction from local contrast and the subpixel position. Eight ReLU units and 72 generated constants run in the same fragment pass as temporal recovery. The correction is bounded by 20% of local contrast and the neighbourhood range. No model download, inference runtime or GPU-to-CPU frame transfer is needed by the room.
- The optional `deskGI=sparse` setting reduces the directional irradiance grid and samples one of four cloth quadrants per patch. Four contributions converge after movement and the settled field stops dispatching. Geometry, ink or lighting changes reset the accumulation. The original full-density field remains the default while fine contact shadows are evaluated. Use `deskGI=reference` to pin it explicitly.

## Build the local dataset and weights

Use Node 22 with the repository dependencies. The Python commands use NumPy and Pillow. The GPU test additionally needs wgpu-py, tested with 0.33.0. Run from the repository root.

```sh
node scripts/qa-sanctuary-room-gpu.mjs --study
python scripts/office_pairs.py
python scripts/train_office.py
python scripts/check_office_wgsl.py --time
```

The light study saves the camera matrices, illumination and WebGPU adapter with the original frames. The pair builder excludes the outer UI rails, decodes sRGB, computes linear Rec.709 luminance and area-averages the same frame at three resolutions. The reference averages 2 × 2 samples, the low inputs 3 × 3 and 4 × 4. This keeps geometry, exposure and moving objects aligned. It models undersampling from an existing image and does not reproduce every alias or HDR highlight from native low-resolution shading.

The split reserves roots and rainy windows before extracting any patches. The desk, dry and wet surfaces, both lantern states and shelf are training views. With the same source files the random seed, sampling and optimizer schedule are fixed. The manifest records the source hashes so a fresh capture with changed weather, animation or assets can be distinguished. Only the exported weights belong in the site. Captures, pairs and evaluation reports stay in `target/`. Pass `--weights target/candidate.js` to the trainer for a trial export. The shader check always reads the weights installed in the site.

## Initial measurements

The first fit used 576,000 training patches and 192,000 held-out samples. On those held-out samples, mean squared luminance error decreased from 0.0002281 with bilinear interpolation to 0.0001729 with the learned correction. This comparison isolates the spatial filter.

The actual shader was also run on held-out crops via Vulkan on a GeForce GTX 1070. Single-sample and 4× MSAA depth both passed. Maximum absolute disagreement with the CPU prediction was below 0.0007. On a synthetic one-pixel-per-frame pan of the roots, error decreased from 0.0002159 with temporal reconstruction alone to 0.0001657 with the learned correction. This test has planar motion and a synthetic depth surface. Real water, disocclusion and smoke still need an interactive comparison.

Two timestamp runs at 1280 × 720 input and 1920 × 1080 output gave median pass costs of 0.60–1.16 ms for temporal and 0.72–1.36 ms with the learned correction. Each run alternated the filters on a repeated crop and measured ten post-warmup history reads per mode. The GPU was shared. These timings exclude the rest of the scene, browser presentation and input handling. They cannot establish phone frame rates.

## Release verification

The second pass keeps the 72 weights. A larger receptive field and extra shifted training samples gave little benefit. The filter now gives the current frame more influence when a source sample is close to the target pixel and prefers validated history between samples. Learned mode increases history slightly on nearly stationary surfaces. Cloth and drawer motion keep their own shorter history. A cut, invalid depth or changing coverage still rejects the previous exposure. Botanical composites keep both layers on the unshifted camera. The brightness correction scales the sampled colour and clamps each channel to its neighbourhood so coloured highlights retain their hue.

Rebuild the pairs before running the shader checks. The builder now saves the four shifted inputs for each held-out view. The stationary test measures the mean of four equally weighted crops over eight exposures after four warmup frames. It compares the shipping shader against the same shader with the phase weight removed. With learned reconstruction, stationary linear luminance MSE went from 0.0001150 to 0.0001118 and mean squared changes between consecutive frames from 0.00000732 to 0.00000219. Temporal alone still has lower frame-to-frame variation (0.00000149) and higher reconstruction error (0.0001462). On the one-pixel pan, the learned shader scored 0.0001585 versus 0.0002073 for temporal. These measurements use synthetic sampling of the real images. A saturated red HDR step also checks that the correction cannot add blue or exceed the source range.

The browser walkthrough used a GeForce GTX 1070, 960 × 600 shading and a 1440 × 900 display. It visited the four toys, all three weir objects, ring lighting, bonsai, night and Unfiltered. Portrait emulation selected the constrained spatial path automatically and a separate run exercised forced temporal reconstruction. These checks cover mode switching and visibility. They do not measure phone hardware or establish visually lossless reconstruction.

For a separate 1920 × 1080 Chrome run, a local timestamp probe bracketed the room's first and last GPU passes over 40 frames after 26 warmup frames per setting. On the same GTX 1070 with 4× coverage, the desk took a median 13.21 and 13.30 ms in two native runs and 9.37 ms with 1280 × 720 shading and learned reconstruction. The weir took 18.71 and 18.12 ms native and 13.57 ms reconstructed. The average elapsed interval including browser pacing and queue completion was 17.58 ms at the reconstructed desk and 18.02 ms at the reconstructed weir. The timestamp span includes the camera but excludes browser composition. These short samples are hardware-specific.

## Physics references

[Physika](https://github.com/voyager-so/physika) is a candidate for offline reference simulations. Its [benchmark](https://github.com/voyager-so/physika/blob/main/docs/benchmarks.md) measures bake time and excludes rendering. The authors compared cloth on an NVIDIA L4 with Blender on eight CPU threads. The GTX 1070 here is below the listed cloth requirements. No Physika installation, playback cache or runtime dependency is needed. A future comparison could use a matched handkerchief drop on supported hardware and measure fall time, resting footprint and sliding distance. An exported animation alone cannot respond to a user's grip midway through the drop.

## Regression checks

In a synthetic flat-cloth GPU probe, sparse and reference lighting both switched from red to blue on the first update. The sparse field produced about 4% less red irradiance at the centre of the worktop after convergence. On the same GPU, batching 40 updates at a time gave about 0.021 ms per sparse update and 0.099 ms per reference update including queue completion. The four sparse updates needed for a settled cloth narrow the advantage. These figures exclude scene traversal and the cost of shading visible surfaces.

```sh
node scripts/test-office-reconstruction.mjs
node scripts/test-native-temporal.mjs --gpu
node scripts/test-native-desk-bounce.mjs --gpu
node scripts/test-sanctuary-camera.mjs
node scripts/test-sanctuary-prewarm-and-budget.mjs
```

The GPU fixtures also have a CPU-only mode when `--gpu` is omitted. Without timestamp support, omit `--time` from the Python shader check to retain the pixel tests.
