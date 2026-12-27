# /// script
# requires-python = ">=3.12"
# dependencies = ["remotezip==0.12.3", "shapely==2.1.2", "numpy==2.5.5"]
# ///
"""Extract the Sanctuary skyline. Run with uv run scripts/build_shinjuku_geography.py."""

import argparse
import hashlib
import io
import json
import math
from pathlib import Path
import xml.etree.ElementTree as ET
from zipfile import ZipFile

from remotezip import RemoteZip
from shapely import Point, Polygon, union_all
from shapely.geometry.polygon import orient

SOURCE = "https://www.geospatial.jp/ckan/dataset/plateau-13104-shinjuku-ku-2023"
ARCHIVE = (
    "https://assets.cms.plateau.reearth.io/assets/b5/dd5300-732c-4585-b4c6-d90415832a11/"
    "13104_shinjuku-ku_pref_2023_citygml_2_op.zip"
)
OUTPUT = Path(__file__).resolve().parents[1] / "site/experimental/src/v2/shinjukuBlocks.js"
MESHES = (14, 15, 16, 24, 25, 26, 27, 34, 35, 36, 45, 46)
GML_SHA256 = "e825569ebb768e503d917f480c8aa23aa80762bc75c3f8d2eff41666fcad0ef6"
BLDG = "{http://www.opengis.net/citygml/building/2.0}"
GML = "{http://www.opengis.net/gml}"
DATUM = 36
ORIGIN = (35.69255, 139.69110)
# Local metres per degree on GRS80, evaluated at the origin. The runtime
# never has to subtract two absolute world coordinates in float32.
NORTH, EAST = 110953.3115777, 90512.3566504


def ring(pos):
    values = list(map(float, pos.text.split()))
    points = [((lon - ORIGIN[1]) * EAST, (lat - ORIGIN[0]) * NORTH)
              for lat, lon in zip(values[::3], values[1::3], strict=True)]
    return Polygon(points), max(values[2::3])


def exteriors(element):
    path = f".//{GML}Polygon/{GML}exterior/{GML}LinearRing/{GML}posList"
    for pos in element.iterfind(path):
        yield ring(pos)


def biggest(shape):
    if shape.geom_type == "Polygon":
        return shape
    return max(shape.geoms, key=lambda p: p.area)


def tower(building, footprint):
    # Use roof patches above the podium. Extruding the whole cadastral
    # outline to the summit fills in the gap between the two closest towers.
    surfaces = [item for roof in building.iter(BLDG + "RoofSurface")
                for item in exteriors(roof) if item[0].area > 0.1]
    if not surfaces:
        solid = building.find(BLDG + "lod1Solid")
        return footprint, max(z for _, z in exteriors(solid))
    top = max(z for _, z in surfaces)
    lower = (top + DATUM) / 2
    roofs = [p.buffer(0) for p, z in surfaces if z >= lower]
    outline = union_all(roofs).buffer(.2).buffer(-.2)
    if outline.is_empty or outline.area < .06 * footprint.area:
        return footprint, top
    return biggest(outline), top


def visible_candidate(footprint, height):
    if footprint.area < 35:
        return False
    x, y = footprint.centroid.coords[0]
    distance = math.hypot(x, y)
    if x < -650 or y > 1400 or distance > 2000 or footprint.contains(Point(0, 0)):
        return False
    threshold = 20 + .015 * distance
    if distance < 450:
        threshold = 8 if distance < 250 else 14
    if x < -100 and y > 0:
        threshold += 18
    return height >= threshold


def simplified(polygon, distance):
    # Snap to 10 cm close to the camera and a metre on the distant skyline.
    scale = 10 if distance < 600 else 1
    tolerance = max(.6, distance * .0025)
    reduced = polygon.simplify(tolerance)
    snapped = Polygon([(round(x * scale), round(y * scale)) for x, y in reduced.exterior.coords])
    if not snapped.is_valid:
        snapped = biggest(snapped.buffer(0))
    if snapped.is_empty or snapped.area < 20 * scale**2:
        return []
    points = list(orient(snapped.normalize(), sign=1).exterior.coords)[:-1]
    return [round(v) if scale == 1 else round(v / scale, 1) for pair in points for v in pair]


def extract(building):
    base = building.find(BLDG + "lod0RoofEdge")
    footprint = max((p for p, _ in exteriors(base)), key=lambda p: p.area)
    if not visible_candidate(footprint, float(building.findtext(BLDG + "measuredHeight"))):
        return None
    high, z = tower(building, footprint)
    if z < DATUM + 5:
        return None
    radius = math.hypot(*high.centroid.coords[0])
    points = simplified(high, radius)
    if points:
        return radius, [round(z - DATUM, 1), *points]


def read_tile(data):
    for _, building in ET.iterparse(io.BytesIO(data)):
        if building.tag != BLDG + "Building":
            continue
        row = extract(building)
        building.clear()
        if row:
            yield row


def validate(records):
    # Recheck the rings after rounding. The viewer triangulates the exterior
    # and infers outward wall normals from its winding.
    for _, (height, *points) in records:
        ring_xy = list(zip(points[::2], points[1::2], strict=True))
        shape = Polygon(ring_xy)
        if height <= 0 or not shape.is_valid or not shape.exterior.is_ccw:
            raise ValueError(f"Invalid building extrusion at {ring_xy[0]}")
        if len(set(ring_xy)) != len(ring_xy):
            raise ValueError(f"Repeated vertex at {ring_xy[0]}")


def javascript(records):
    blocks = [json.dumps(block, separators=(",", ":")) for _, block in sorted(records)]
    lines = [
        "// Source: MLIT Project PLATEAU, Shinjuku 2023, CityGML v4.",
        "// " + SOURCE,
        "// Edited for Sanctuary. See docs/shinjuku-geography.md and scripts/build_shinjuku_geography.py.",
        "// [roof above 36 m datum, east, north, ...], metres from 35.69255 N, 139.69110 E.",
        "// Counterclockwise rings, implicit closing edge, near to far.",
        "export const BLOCKS = [",
    ]
    lines.extend("  " + ", ".join(blocks[i:i+3]) + "," for i in range(0, len(blocks), 3))
    return "\n".join(lines) + "\n];\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, help="Existing 13104 CityGML v4 archive for offline use")
    parser.add_argument("--check", action="store_true", help="Verify generated data without writing it")
    args = parser.parse_args()
    records = []
    source = hashlib.sha256()
    with ZipFile(args.archive) if args.archive else RemoteZip(ARCHIVE, timeout=120) as archive:
        for tile in MESHES:
            name = f"udx/bldg/533945{tile}_bldg_6697_op.gml"
            data = archive.read(name)
            source.update(data)
            records.extend(read_tile(data))
    if source.hexdigest() != GML_SHA256:
        raise SystemExit("Unexpected PLATEAU building tile digest. Check the source edition.")
    validate(records)
    module = javascript(records)
    if args.check:
        if OUTPUT.read_text(encoding="utf-8") != module:
            raise SystemExit("The checked-in Shinjuku geometry differs from the rebuilt module.")
    else:
        OUTPUT.write_text(module, encoding="utf-8", newline="\n")
    print(f"{len(records)} buildings, {len(module.encode())} bytes")


if __name__ == "__main__":
    main()
