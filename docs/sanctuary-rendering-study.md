# Sanctuary rendering study

## How to reproduce the close-ups

Use the repository's Node 22 environment with the project dependencies installed.
The local QA harness loads the site through Playwright routes and records its
adapter, render dimensions, sample count and frame timings alongside each image.

```sh
node scripts/qa-sanctuary-room-gpu.mjs --reference --hotei
node scripts/qa-sanctuary-room-gpu.mjs --reconstruction=auto
node scripts/qa-sanctuary-room-gpu.mjs --phone
node scripts/qa-sanctuary-room-gpu.mjs --baseline --hotei
node scripts/qa-sanctuary-room-gpu.mjs --study
```

The first run writes lossless desk, carving, ring light and side views to
`target/room-native-desktop-uhd-reference-hotei/`. It checks for a true
3840 × 2160 WebGPU scene, four coverage samples per pixel and Unfiltered output.
The interactive equivalent is `?renderer=webgpu&render=4k&msaa=4` in a 4K
desktop viewport. The pixel budget is a ceiling. It does not enlarge a
smaller viewport or bypass the Live and Professional sensor limits.

System memory helps the workstation hold source geometry, the acceleration
structure, ray batches and lossless images. The [carving bake](../design/sanctuary-hardware.md)
puts the resulting occlusion on the vertices that ship to the browser.
Multisampled color and depth instead consume memory on the active graphics
adapter. Four samples improve edge coverage, while a full shading evaluation
still runs once per covered pixel per primitive. Keep the extra allocation
opt-in. Phone emulation uses the host GPU.

## What the seven references changed

All implementations use Sanctuary's existing renderer and scene data.
No new package or hosted shader loads on a visit.

| Reference | Decision and observable result |
| --- | --- |
| [pmndrs MipmapBlurPass](https://github.com/pmndrs/postprocessing/blob/main/src/passes/MipmapBlurPass.js) | Filter linear HDR light at reduced resolution and combine it in the existing sensor pass. The native path uses a single quarter-width, quarter-height texture. Unfiltered skips the work. |
| [LYGIA blur filters](https://github.com/patriciogonzalezvivo/lygia/blob/main/filter/gaussianBlur.glsl) | Use paired linear samples. Our separable tent has weights (1,3,5,7,7,5,3,1)/32 on each axis. The horizontal lens wing uses (1,4,6,4,1)/16. Both preserve a constant field. The kernels are written here independently. No LYGIA source is distributed. |
| [00GameDevs smoke effects](https://github.com/00vchannel/00GameDevs-VFX-Library/tree/main/effects/smoke) | Use a bounded one-shot effect for extinguishing the lantern. At most 48 parcels vent between the pillars before clearing the cap. Relighting stops new emission and the trail dissipates. |
| [WebGL Fluid Simulation](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation/blob/master/script.js#L814-L866) | Use the curl of the velocity field to restore small rolls lost during mixing. The sparse 3D grid handles the incense in both renderers. The free surface of the basin retains its volume solver. |
| [EZ-Tree levels of detail](https://github.com/dgreenheck/ez-tree#levels-of-detail-lods) | Keep one plant structure across levels of detail. Redwood shoots and moss use the same bends for the main view, inspection and shadows. Solid needle selection responds to projected size. |
| [Rapier character controller](https://rapier.rs/docs/user_guides/javascript/character_controller/) | Sweep the camera through the clearance boxes and slide along contacted faces. The static furniture only needs a small set of box intersections. |
| [camera-controls](https://github.com/yomotsu/camera-controls/blob/dev/src/CameraControls.ts#L3266-L3299) | Recover the live eye and heading on leaving Walk. Integrate joystick smoothing over elapsed time to limit frame-rate differences. |

## Regression checks

- `node scripts/test-native-temporal.mjs --gpu` moves a one-pixel filament across eight positions. It checks the light integral, centre, single peak, anamorphic response and a uniform bright wall. It also checks depth and temporal reconstruction with one and four coverage samples.
- `node scripts/test-sanctuary-camera-optics.mjs --gpu` exercises the fallback lens and the bypass for Unfiltered.
- `node scripts/test-sanctuary-hotei.mjs` checks the geometry budget, stand clearances and polish.
- `node scripts/test-sanctuary-botany.mjs` and `node scripts/test-sanctuary-navigation.mjs` exercise plant detail, collision and return paths.
- `node scripts/test-incense-buoyancy.mjs`, `node scripts/test-sanctuary-fluids.mjs` and `node scripts/test-source-balance.mjs` check curl, rising smoke, the puff centroid, water conservation and wick cooling.
