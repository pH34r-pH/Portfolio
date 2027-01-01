# Sanctuary hardware references

All dimensions below are in millimetres. The scene mixes stock fittings with custom woodwork. These references identify the dimensions carried into the model. They do not establish a particular product installed in the photographed room.

## Counter and weir

The chrome ribbon follows Kohler’s [Loure 14661-4 installation drawing, 1124070-2A-E](https://techcomm.kohler.com/techcomm/pdf/IUG_14661X-4_1124070-2A_E1.pdf). Page 1 gives the 206 overall height, 131 outlet height, 98 reach, 31.75 width, 45° outlet and 52.5 square escutcheon. Pages 2 and 4 show the 45 rubber washer, shank, below-deck steel washer and retaining nut. The 34 through bore falls inside the specified 30–43 range. The [US product photo and specification](https://resources.kohler.com/webassets/kpna/catalog/pdf/en/K-14661-4_spec_US-CA_Kohler_en.pdf) show the same continuous silhouette with different regional dimensions. The model consistently uses the first drawing.

The desk uses the centre spout on a recirculating loop. It omits the pair of mixing handles, pop-up linkage and concealed plumbing. The 10 section thickness and the recessed 26 outlet are estimates from the drawing. The bend radius follows from the end constraints. Fillets, shank length and fastener detail are adaptations for the 48 slab and drawer clearance. The stone cutout, folded rim, gasket, scale and drain grille are custom parts. Stowing the water leaves the bolted assembly in place. The inspection camera follows the stone without moving the fixture.

Run `node scripts/test-weir-joinery.mjs` to check the actual mesh against the drawing and test clearances at the seal, lid, slot, mount and rim. The stream starts at the centre of the outlet and follows the 45° tangent.

## Instrument bases and room finishes

The clock and barometer follow the [Weems & Plath 101B base](https://www.weems-plath.com/Wood-Clock-Base_2.html). The manufacturer describes hardwood with a mahogany finish. The grain pattern, pore depth and particular board cuts are visual estimates. Each saddle and plinth has a separate cut through a solid grain field. Sampling in millimetres keeps the figure continuous across the routed lip, shoulders and ends. The lacquered Hotei stand uses a darker glaze over separate stock.

| Surface | What to inspect close up |
| --- | --- |
| Walnut furniture and incense tray | Scan colour, normals and roughness track the same warped grain. Pores and wear affect the reflection. Look for the cup ring on the kotatsu and ash near the socket. |
| Stone and concrete | Slate flakes, sockets and aggregate change both the slope and width of a highlight. Fine relief fades once its projected footprint becomes too small to resolve. |
| Books and stationery | Foil follows the printed design. Paper edges, the notebook and exposed stock use fibres at the scale of the object. |
| Textiles | The handkerchief print stays fixed to the sheet. Individual strands recede before the broader weave. Check the compressed quilt seams and the centre of the cushions. |
| Small fittings and tools | Filtered stipple, brushed metal, incense fibres and ash wood have separate light responses. The six garden tools share a grain map. |

Glass, gemstones, liquid surfaces, carpet pile, the carved figure and the bonsai retain their dedicated shading. Uniformly increasing texture dimensions would add memory without resolving missing shadows or grain orientation.

### Shadow checks

The sun, desk lamp and ring use separate depth maps. An opaque object normally casts and receives shadows. A flush print, a thin inlay or a lens face backed by a solid receives light using the depth of the supporting part. Transparent panes and volumetric effects must not cast solid silhouettes. The WebGL worktop projector treats cloth transmission separately.

The instrument finish also checks the reflected direction against the barrel, bezel and saddle. A direct shadow alone cannot hide a window in a polished surface. The shelf uses two projections per tier for near contact and back-panel occlusion. The field follows the placed books and shelf ornaments, adding about 1.23 MiB to the shared RGBA texture without adding draws.

Run `node scripts/qa-sanctuary-room-gpu.mjs --shadows` and repeat with `--fallback`. The daylight test meters three covered points on the clock plinth and its exposed end, then captures the leaning book, stacked volumes and vase. The `--instruments` run checks dial operation and both end cuts. Add `--phone` to exercise touch and portrait framing on the host GPU.

## Rosewood Hotei

The 198 mm carving is adapted from [Laughing Buddha Statue](https://sketchfab.com/3d-models/laughing-buddha-statue-b11667c8a9bb4332967f2fcf07ba581a)
by [Tyler Jackson](https://sketchfab.com/tyjajack), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
The artist scanned a resin statuette. The adaptation uses its geometry,
with new material, scale, base and lighting. The original surface photo
and its baked highlights are omitted. The finish follows the deep brown
patina of [carved rosewood Budai figures](https://www.goantiques.com/ntique-chinese-rosewood-245145806).
The material computes the cut through a single wood volume, including
dark growth bands and finer vessels. The directional visibility bake
darkens creases in the robes while the room lights still animate the polish.

To reproduce the asset, download the original [Objaverse GLB](https://huggingface.co/datasets/allenai/objaverse/resolve/main/glbs/000-019/b11667c8a9bb4332967f2fcf07ba581a.glb)
and run `python scripts/bake-sanctuary-hotei.py path/to/b11667.glb`.
The offline tools are NumPy, SciPy, trimesh, fast-simplification and
embreex. The script welds the texture seams, smooths the scan and seats
the base. It traces 512 cosine-weighted directions per vertex on the
dense carving in batches of 1,024. The transfer to the simplified mesh
weights nearby points by both distance and normal agreement so adjacent
folds do not borrow the light from the opposite face. The original scan
has 200,000 triangles. The published mesh has 126,000 triangles and
62,960 vertices, within the existing 16-bit index format. The 776 KiB
gzip payload stores positions, indices and ambient visibility.
The camera menu credits the original artist and links the license.

The custom lacquered display slab measures 198 × 136 × 12. The three
20 diameter ball feet seat 2 into the underside, leaving 18 clear below.
Two soft ellipsoids approximate the foot and torso for reflected rays
in the lacquer. They attenuate the room reflection where the carving
covers the display. The display turns 0.22 radians toward the sitter.
The clock moves 66
to the left to clear the projecting coin when the dial enlarges.
`node scripts/test-sanctuary-hotei.mjs` checks the seat, footprint,
support triangle and camera bounds.

## Library

- The [KLUŚ MICRO-ALU A01888 sheet](https://klusdesign.eu/storage/pimcore/KartyProduktowe/MICRO-ALU-A01888/Product_datasheet_MICRO-ALU_EN.pdf) gives a 15.2 × 6 surface profile, an 11.2 illuminated width and a 1,000 stock length. Each modeled channel runs under the shelf. The snap cover alone emits light. Simplified 2 mm caps leave 4.5 mm clear of the supports at each end.
- The [Häfele 282.11.501 steel support](https://www.hafele.com/us/en/product/metal-shelf-supports-5-mm/P-00862164/) and its [dimension drawing](https://www.hafele.com/INTERSHOP/static/WFS/Haefele-HAC-Site/-/Haefele/en_US/pim/images/default/dimd-00601610.jpg) give a 13 wide, 16.5 high angle in 1.5 stock with a 17.5 seat. The Ø5 × 8 pin sits 6.5 above the seat. Each shelf end clears the angle by another 0.2–0.37. The model simplifies the bend and the crown.
- [Hettich System 32, page 5](https://diy.hettich.com/fileadmin/Media_Center/Catalogue/Ratgeber_Moebeltechnik_de_en_05-2021.pdf#page=5) sets the 37 front setback, Ø5 holes and 32 pitch. Seven intervals across a 300 side leave 39 at the back. The existing room has fixed bay heights, so each bay gets a short local drill pattern with dark discs for unused bores.

## Drawer

The [Sugatsune ES-Z009-96/AB](https://www.sugatsune.com/esor-matt-antique-brass-handle-es-z009-96-ab/) supplies the 96 mounting pitch, 30 projection and M4 thread. The existing 115 turned grip and round feet are custom. Its 27.5–28 face and backer exceed the supplied 25 screw length. A [Häfele 022.35.350 M4 × 35](https://www.hafele.com/us/en/product/modified-truss-head-screw-m4-combination-cross-slot-drive/P-00900149/) enters from behind and reaches 7–7.5 into the foot. The [Ø9.8 head drawing](https://www.hafele.com/INTERSHOP/static/WFS/Haefele-HAC-Site/-/Haefele/en_US/pim/images/default/dimd-00650362.jpg) informs the flange and combination recess. The shank omits individual threads.

## Wall and door

- [Progress Profiles PROSKIRTING LIST 80](https://www.progressprofiles.com/public/documents/catalogue2024/235_EN_ProgressProfiles.pdf) provides an 80 × 10 adhesive-backed aluminium section cut from 2,000 stock. The model uses its top return and lower lip, a dark finish, 1.5 carpet recess and simplified hidden backs.
- [Hager ECBB1101 template T1101](https://www.hagerco.com/Files/Images/Images/TemplateDetails/T-1101-Rev02.pdf) supplies the 114.30 five-knuckle hinge height, Ø15.48 barrel, 3.40 leaf thickness, 47.63 flat run and 1.59 closed gap. The model represents the mortises with recessed leaves and uses equal knuckle spacing. The axis clears the proud jamb.
- [Carlisle Brass GK002](https://www.carlislebrass.com/media/drawings/GK002_INTB.pdf) provides a 118 × 41 × 10 latch plate, 26 × 102 four-hole pattern and 55 projection. The straight lever, spindle bush and gasket retain the office styling.
- [National Guard Products 413DKB](https://www.ngp.com/product-detail/?productId=742) provides a 101.6 × 6.35 fluted saddle cut to fit the opening. The flutes and screw details are simplified. The room retains its 3 side and head reveals and 11 undercut.

The display stand foot pads and slate bedding are custom details matched to the stand in the scene. The geometry checks in `scripts/test-sanctuary-fittings.mjs` cover the principal envelopes and clearances.
