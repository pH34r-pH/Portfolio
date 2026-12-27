# Sanctuary photographic benchmark

This local study checks whether the redwood bark has the scale and direction of detail seen in the museum portrait, and whether the same view of the soil or clock survives a camera turn. Its fixed camera gain also exposes changes in lighting that automatic exposure can hide.

## Run

Use the repository's Playwright, Chromium and Sharp setup on a WebGPU machine. From the repository root, download the [original photograph](https://commons.wikimedia.org/wiki/File:Coast_Redwood_2015-06_103.jpg) once. These PowerShell commands keep the photo and reports under `target`.

```powershell
New-Item -ItemType Directory -Force target/photo-study
curl.exe -fLsS https://upload.wikimedia.org/wikipedia/commons/5/53/Coast_Redwood_2015-06_103.jpg -o target/photo-study/Coast_Redwood_2015-06_103.jpg
node scripts/sanctuary-photo-benchmark.mjs
node scripts/sanctuary-photo-benchmark.mjs --phone
```

To use an existing copy, pass `--photo=path/to/original.jpg`. The script checks its SHA-256 before opening the browser. All subsequent requests stay local. Open `target/photo-study/desktop/index.html` or `target/photo-study/phone/index.html`. Use `--out=target/photo-study/before` and a second directory for a comparison run. Keep the GPU, browser and viewport the same. Each directory contains the original captures, matched crops, adapter details and `metrics.json` with pose matrices and measurements.

[Coast Redwood 2015-06 103](https://commons.wikimedia.org/wiki/File:Coast_Redwood_2015-06_103.jpg), Chris Light, June 2015, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The report crops the source and converts the crop to PNG under the same license. Keep this credit and license with any distributed crop. Neither the original nor the crops ship with the office.

## Read the comparisons

- **Trunk.** The [model registration](sanctuary-domoto.md) places the lower trunk near (429, 900) in the 852-pixel study with its 8-pixel margin. This maps to (1075, 2278) in the original. The camera frames 110 mm vertically through the modeled trunk. The report downsamples the rendered crop to the photo's nominal scale, about 0.26 mm per pixel in model units. The outlined 64 × 192 patch avoids background edges. The camera perspective and exact location of each bark plate differ.
- **Grain.** The mean gray value gives exposure context. Each contrast value is the average absolute gray difference divided by mean gray. Fine combines both axes at one pixel. Across and along sample eight pixels horizontally and vertically. A large excess across the grain can indicate overemphasized grooves. The museum light, JPEG compression, optics and processing also affect these numbers. Use them as clues alongside the crops. There is no single realism score.
- **Light.** The camera stays fixed while the room changes from 13:00 to 17:00 and back, with clear weather. Inspect how the same ridges catch the light and how much the restored frame differs. The isolated page pins unfiltered camera gain to 1. Local tone mapping remains active.
- **Motion.** Each orbit takes 32 simulation steps at 60 Hz. The real soil inspection view turns 20° and the desk clock turns 28°. Compare outbound and inbound frames at the same angle, then the start and return frames. The table reports mean absolute RGB channel change on a 0–255 scale and the fraction of channels that move by more than eight levels. Large changes on the wider turn are expected. Small residuals can arise from moving foliage, a changing skyline or temporal accumulation.
- **Validation.** The run checks the rendering path, rejects pose drift over 0.00001 in any camera or projection matrix element for matched views, and catches stale frames on deliberate turns or relighting. Desktop uses 1280 × 720. Phone emulation uses 430 × 932 with touch and a 1.5 device scale. Captures use CSS pixels. Fixed stepping and quality lock isolate image quality. Use a separate real-time run to judge frame rate and a physical handset for mobile performance.
