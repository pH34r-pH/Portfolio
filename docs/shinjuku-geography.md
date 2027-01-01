# Shinjuku skyline geometry

Sanctuary uses a compact building extract adapted from [MLIT Project PLATEAU, Shinjuku City, 2023 edition](https://www.geospatial.jp/ckan/dataset/plateau-13104-shinjuku-ku-2023). The source is the [CityGML v4 open archive](https://assets.cms.plateau.reearth.io/assets/b5/dd5300-732c-4585-b4c6-d90415832a11/13104_shinjuku-ku_pref_2023_citygml_2_op.zip). See [MLIT’s terms of use](https://www.mlit.go.jp/plateau/site-policy/). Sanctuary’s conversion selects, simplifies, rounds and reprojects the source geometry for rendering. MLIT did not make these edits.

## Coordinates and limits

[`shinjukuBlocks.js`](../site/experimental/src/v2/shinjukuBlocks.js) contains 756 buildings and 4,802 footprint vertices, ordered by the distance from the origin to each original roof outline’s centroid. Each row contains a roof elevation followed by alternating east and north coordinates in metres. Rings run counterclockwise with the closing edge implicit.

- The horizontal origin is 35.69255° N, 139.69110° E. The conversion uses the local GRS80 scales for longitude and latitude at that point. A separate camera offset determines the actual viewpoint.
- Each roof elevation is relative to a shared ground plane 36 m above the source vertical datum. Local ground elevations vary across the district. The vertical coordinate therefore includes the effect of terrain on the roofline.
- The extract covers the visible district out to about two kilometres. It prioritises façades around the camera, retains shorter structures close by, omits the building containing the origin and progressively filters small or distant buildings. It does not include every address.
- For detailed buildings, the converter projects the upper roof surfaces onto the ground to isolate the tower from its podium. Otherwise it uses the source roof outline and building solid. Each building has a single simplified outer ring and roof height. This approximation omits courtyards, setbacks and rooftop equipment.
- Vertices are rounded to 0.1 m within 600 m of the origin and to 1 m farther away. The render uses this local extract without geospatial network requests.

## From the window to the skyline

The office and the city share metres. The fitted eye is 3.39 m west and 42.49 m north of the local origin, 102 m above the common street plane. The optical axis points 36.2144° south of east. The reference image has a 1,444.52 pixel focal length and horizon at row 705 on the 2,048 × 1,536 grid. This gives a horizontal field of about 70.7°. The fit uses visible corners and the Docomo spire. It is a reconstruction of the photographed perspective, with an estimated height and no claim to identify the original room or floor.

The geometry batch uses the survey for the surrounding district and individually fitted surfaces for prominent silhouettes within the photograph. One perspective divide per fragment registers the daylight and night images. The moving eye looks past the nearer towers, bridge and canopy. Thin strips revealed at the edges borrow adjacent image detail. The roofs, sidewalks, courts, parked vehicles and trees beneath the photograph are approximations informed by the aerial view. The street animation uses fixed paths with fades at their endpoints. Beyond the surveyed area, four illustrative rows of buildings between 2.07 and 11.8 km fade into the atmosphere.

The renderer retains the existing 5 cm near plane and extends the far plane to 7.2 km. A common depth buffer occludes street actors behind buildings. The furthest skyline rows are evaluated along the ray and need no additional depth range. The reflection probe reuses the same building mesh and shaders. Phones, devices reporting under 6 GB of memory and data-saving connections select the 2K plate. Other devices with sufficient texture capacity select the 4K plate. The photo, survey and aerial data all ship locally.

Street shadows use a 512 × 512 height field built once from the footprints. The weather combines distance extinction, moving cloud shadows, local fog, rain bands and a simplified wind field. Rain changes arrive at distant blocks before the office. The strike position drives both the flash and thunder delay. The night windows, exhaust, illumination, traffic, cloud motion and distant weather are simulated. The weather preset can be set by the existing local weather control.

## Checking the view

Run the following from the repository root with the Node dependencies and Playwright Chromium installed.

```sh
node --test scripts/test-shinjuku-projection.mjs scripts/test-shinjuku-air.mjs scripts/test-sanctuary-traffic.mjs scripts/test-sanctuary-weather.mjs
node scripts/qa_sanctuary.mjs ux-screenshots/shinjuku/desktop --fixed --skyline --desktop
node scripts/qa_sanctuary.mjs ux-screenshots/shinjuku/portrait --fixed --skyline
node scripts/qa_sanctuary.mjs ux-screenshots/shinjuku/weather --fixed --weather
```

The desktop test compares image patches across a 2.94 m sidestep at a 45° vertical field of view. At 1,440 × 900 expect approximately 17 pixels of motion on Sumitomo, 13 on Mitsui and 2 on the Docomo spire. The portrait test emulates a phone viewport on the host GPU. Frame samples are taken after shader compilation.

## Rebuilding and checking the extract

Run these commands from the repository root. The [converter](../scripts/build_shinjuku_geography.py) includes its own dependency versions. It reads only the selected building members of the source ZIP using HTTP range requests.

```sh
uv run --script scripts/build_shinjuku_geography.py --check
uv run --script scripts/build_shinjuku_geography.py
```

The first command compares the output with the checked-in module. The second writes the module. For offline verification, pass `--archive path/to/13104_shinjuku-ku_pref_2023_citygml_2_op.zip` with `--check`. Both paths check the SHA-256 digest of the twelve uncompressed CityGML members in mesh order and validate each ring after rounding. An upstream revision requires an explicit review of the source, its digest and the camera fit.

## Desktop daylight photograph

The [4,096 × 3,072 daylight plate](../site/experimental/assets/v4/shinjuku_detail.webp) uses [panayota’s May 2016 photograph from the Hyatt Regency Tokyo](https://commons.wikimedia.org/wiki/File%3ASkyscrapers_in_Nishi-Shinjuku_-_Shinjuku_i-land_Tower%2C_Shinjuku_Mitsui_Building%2C_Shinjuku_Sumitomo_Building_-_view_from_Hyatt_Regency_Tokyo_Building_%282016-05-16_by_panayota_%40Pixabay_2190027%29.jpg) (Pixabay 2190027, [CC0](https://creativecommons.org/publicdomain/zero/1.0/)). The photograph predates the building survey, so some rooflines and newer development differ.

The [builder](../scripts/build-shinjuku-plates.mjs) preserves the full photographic frame. It blends in the three avenues and bus bay from the [cleaned 2,048 × 1,536 plate](../site/experimental/assets/v4/shinjuku_day.webp) with a 40-pixel feather. This keeps photographed traffic out of the animated lanes while retaining the source detail on the towers. These small patches inherit the lower resolution and retouching of the cleaned image.

After installing the repository’s Node dependencies, run `node scripts/build-shinjuku-plates.mjs` to rebuild the WebP or append `--check` for a byte comparison. The script reads the original JPEG from `ux-screenshots/shinjuku/day.jpg` when available, otherwise it downloads the photo from Wikimedia Commons. It verifies both inputs by SHA-256 before processing them with Sharp. The runtime uses only local assets.

## Landmark office interiors

The Mitsui and Sumitomo towers use the photograph to locate their glazing. Behind it, [the offline builder](../scripts/build-shinjuku-offices.mjs) traces 64 rays per interior texel through original models of offices and meeting rooms. The furniture and occupancy are illustrative. Mitsui uses five curtain-wall panes per suite and two directions around the corner. Sumitomo uses pairs of recessed windows. Looking up reveals ceiling lights, while views down into the same rooms show desks, dividers and flooring.

Eight layouts across 16 viewing directions produce [128 small views](../site/experimental/assets/v4/shinjuku-offices.bin). Each view stays attached to a suite as the camera moves. The bake stores separate responses to daylight, indirect lamplight and visible light sources. Time, weather, glass reflections and occupancy remain live. This approximates the view from across the street, with no independent motion parallax inside a suite.

The runtime packs these three channels into the existing 512 × 512 district texture. Its red channel retains the roof elevations used by fog and shadows. Both renderers filter each tile through the third mip and then blend toward the floor’s mean radiance. The analytic lamps also work while the optional asset loads or if decompression is unavailable.

Run `node scripts/build-shinjuku-offices.mjs` to rebuild without network access. Use `--preview` for local contact sheets in `target/shinjuku-offices/` or `--check` to compare the decoded bytes. Run `node scripts/test-shinjuku-offices.mjs` to verify roof data, fallback lighting, tile boundaries and brightness at distance.

## Ground imagery

The [ground texture](../site/experimental/assets/v4/shinjuku_ground.webp) adapts [Tokyo 23 Wards orthophotography, GeoTIFF 2020 edition](https://www.geospatial.jp/ckan/dataset/plateau-tokyo23ku-geotiff-2020). Kokusai Kogyo Co., Ltd. produced the dataset from 2018 aerial photography. MLIT Project PLATEAU distributes it under [MLIT’s site policy, section 3](https://www.mlit.go.jp/plateau/site-policy/), which permits reuse under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Sanctuary cropped, resampled and compressed the imagery. The source includes roofs and shadows from the date of capture.

The [builder](../scripts/build-shinjuku-ground.mjs) uses the JGD2011 geographic tie point and pixel scales embedded in tile `533945.tif`. Its north-up crop spans −799.995183 to +799.952443 m east and −800.211920 to +800.214808 m north of the building origin. For a texture with the origin at bottom left, use `u = (east + 799.995183) / 1599.947626` and `v = (north + 800.211920) / 1600.426728`. For top-left image coordinates use `1 − v`.

Run `node scripts/build-shinjuku-ground.mjs` after installing the repository’s Node dependencies. It downloads only the required member of the [source ZIP](https://gsic-opendata.s3.ap-northeast-1.amazonaws.com/national-gov/mlit/city-bureau/3d-city-model/2020/plateau-tokyo23ku/ortho/13100_tokyo23-ku_2020_ortho_2_op.zip) by HTTP range request (903 MB transferred, 1.26 GB of temporary storage). Pass `--tiff path/to/533945.tif` to use a local copy. Both modes verify the decompressed GeoTIFF by SHA-256. Add `--check` to compare the encoded WebP with the checked-in file.
