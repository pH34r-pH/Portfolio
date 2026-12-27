// Build the optional desktop daylight plate. See docs/shinjuku-geography.md.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const photoURL = 'https://upload.wikimedia.org/wikipedia/commons/9/9a/Skyscrapers_in_Nishi-Shinjuku_-_Shinjuku_i-land_Tower%2C_Shinjuku_Mitsui_Building%2C_Shinjuku_Sumitomo_Building_-_view_from_Hyatt_Regency_Tokyo_Building_%282016-05-16_by_panayota_%40Pixabay_2190027%29.jpg';
const photoHash = '9b02acbbd4e7d17fbc0060ccf643e0f50108cb2939454557fa1414aeba0544b9';
const roadsHash = 'a38795c862150a762c2f106a385b87a154a5fae51dd2ed481cb43a9ca3468658';
const cache = new URL('../ux-screenshots/shinjuku/day.jpg', import.meta.url);
const assets = new URL('../site/experimental/assets/v4/', import.meta.url);
const output = new URL('shinjuku_detail.webp', assets);
const width = 4096, height = 3072;

async function original() {
  try {
    return await readFile(cache);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const response = await fetch(photoURL, {
    headers: { 'User-Agent': 'ShinjukuPlateBuilder/1.0 (https://github.com/pH34r-pH/Portfolio)' },
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw new Error(`Wikimedia returned HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

async function decode(bytes, hash) {
  if (createHash('sha256').update(bytes).digest('hex') !== hash) {
    throw new Error(`Unexpected source image. Check its registration before updating SHA-256 ${hash}.`);
  }
  // Preserve the original UV bounds used by both the night plate and traffic paths.
  return sharp(bytes).resize(width, height, { fit: 'fill' })
    .removeAlpha().toColourspace('srgb').raw().toBuffer();
}

// Each lane is a capsule in image space with a solid interior and 40 px feather.
// Coordinates use the same top-left origin as the cleaned daylight photograph.
function lane(u0, v0, u1, v1, radius) {
  const dx = (u1 - u0) * width, dy = (v1 - v0) * height;
  const lengthSquared = dx * dx + dy * dy;
  return (x, y) => {
    x -= u0 * width;
    y -= v0 * height;
    const t = Math.max(0, Math.min(1, (x * dx + y * dy) / lengthSquared));
    return Math.sqrt((x - dx * t) ** 2 + (y - dy * t) ** 2) - radius;
  };
}

function restoreRoads(photo, roads) {
  const left = lane(0.175, 0.665, 0.134, 0.757, 90);
  const right = lane(0.997, 0.765, 0.906, 1, 213);
  const centre = lane(0.575, 0.778, 0.393, 0.901, 106);
  const busBay = lane(0.440, 0.935, 0.503, 0.968, 92);
  for (let y = Math.floor(height * 0.61); y < height; y++) {
    for (let x = 0; x < width; x++) {
      const distance = Math.min(left(x, y), right(x, y), centre(x, y), busBay(x, y));
      if (distance >= 40) continue;
      const t = Math.max(0, distance / 40);
      const alpha = 1 - t * t * (3 - 2 * t);
      const offset = (y * width + x) * 3;
      for (let i = offset; i < offset + 3; i++) {
        photo[i] = Math.round(photo[i] + alpha * (roads[i] - photo[i]));
      }
    }
  }
}

const photo = await decode(await original(), photoHash);
const roads = await decode(await readFile(new URL('shinjuku_day.webp', assets)), roadsHash);
restoreRoads(photo, roads);

const plate = await sharp(photo, { raw: { width, height, channels: 3 } })
  .webp({ quality: 91, effort: 5, smartSubsample: true }).toBuffer();
if (process.argv.includes('--check')) {
  if (!plate.equals(await readFile(output))) throw new Error('Daylight plate is out of date');
} else {
  await writeFile(output, plate);
}
console.log(`shinjuku_detail.webp  ${width} x ${height}  ${plate.length} bytes`);
