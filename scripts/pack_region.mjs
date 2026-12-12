// node scripts/pack_region.mjs <Spark module> <Brush PLY> <garden_day|garden_night|redwood> [scratch-output.spz [SH degree] [opacity cutoff]]
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

const [sparkPath, model, region, scratch, degree, cutoff] = process.argv.slice(2);
const maxSh = degree == null ? 2 : Number(degree);
const opacityThreshold = cutoff == null ? .025 : Number(cutoff);
if (![0, 1, 2].includes(maxSh) || !(opacityThreshold >= 0 && opacityThreshold < 1))
  throw new Error('Invalid SH degree or opacity threshold');
if (!['garden_day', 'garden_night', 'redwood'].includes(region)) throw new Error('Unknown capture');
const { transcodeSpz, SplatFileType } = await import(pathToFileURL(sparkPath));
const bytes = fs.readFileSync(model);
if (region.startsWith('garden')) gradeGarden(bytes, region.endsWith('night'));
const result = await transcodeSpz({
  inputs: [
    {
      fileBytes: new Uint8Array(bytes),
      fileType: SplatFileType.PLY,
      pathOrUrl: model,
      transform: { translate: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: 1 },
    },
  ],
  version: 3,
  maxSh,
  fractionalBits: 15,
  opacityThreshold,
});
const data = gunzipSync(result.fileBytes);
const count = data.readUInt32LE(8);
if (!count || (!scratch && count > (region === 'redwood' ? 55000 : 70000))) {
  throw new Error('Unexpected splat count');
}
const base = new URL('../site/experimental/assets/v17_splats/', import.meta.url);
if (scratch) {
  if (!scratch.endsWith('.spz')) throw new Error('Specify a new .spz file for the trial');
  fs.writeFileSync(scratch, result.fileBytes, { flag: 'wx' });
} else {
  fs.mkdirSync(base, { recursive: true });
  fs.writeFileSync(new URL(region + '.spz', base), result.fileBytes);
}
console.log(region, count, 'splats', result.fileBytes.length, 'bytes');

// Cycles captures isolated on transparency lack room occlusion and adapt
// exposure separately. Restore the low-frequency shade in the DC band.
// Preserve all directional SH, covariance, position and opacity data.
function gradeGarden(buffer, night) {
  const end = buffer.indexOf('end_header\n');
  if (end < 0) throw new Error('Missing PLY header');
  const header = buffer.toString('ascii', 0, end);
  const fields = [...header.matchAll(/^property float (\w+)$/gm)].map((m) => m[1]);
  const stride = fields.length * 4;
  const base = end + 'end_header\n'.length;
  const size = Number(header.match(/element vertex (\d+)/)?.[1]);
  if (!header.includes('format binary_little_endian') || base + size * stride !== buffer.length)
    throw new Error('Expected a little-endian Brush float PLY');
  const offsets = ['x', 'y', 'z', 'f_dc_0', 'f_dc_1', 'f_dc_2'].map((key) => fields.indexOf(key) * 4);
  if (Math.min(...offsets) < 0) throw new Error('Missing position or color');
  for (let i = base; i < buffer.length; i += stride) {
    const [x, y, z, r, g, b] = offsets.map((k) => buffer.readFloatLE(i + k));
    const gain = gardenLight(x, y, z, night);
    for (const [channel, dc] of [r, g, b].entries()) {
      const black = -0.5 / 0.28209479177387814;
      buffer.writeFloatLE(black + (dc - black) * gain[channel], i + offsets[channel + 3]);
    }
  }
}

function gardenLight(x, y, z, night) {
  // Footprints in build_v4_cycles_room.py, measured in world metres.
  const d = Math.hypot(x + 1.38, z - 1.3);
  const core = d < 0.051 && y > 0.337 && y < 0.435;
  if (core) return night ? [1.27, 1.03, 0.69] : [1.16, 1.02, 0.83];
  const reach = Math.exp((-d * d) / 0.19);
  const distance = Math.min(
    d - 0.112,
    Math.hypot(x + 1.32, z - 0.84) - 0.132,
    Math.hypot(x + 1.02, z - 1.12) - 0.104
  );
  const contact = Math.exp(-Math.max(distance, 0) * 20 - Math.max(y - 0.01, 0) * 50);
  const wall = Math.min(x + 1.83, 1.83 - z);
  const exposure = (1 - 0.37 * contact) * (1 - 0.27 * Math.exp(-Math.max(0, wall) * 5));
  const fill = night
    ? [0.52 + 0.48 * reach, 0.55 + 0.3 * reach, 0.61 + 0.09 * reach]
    : [0.94 + 0.075 * reach, 0.94 + 0.042 * reach, 0.96];
  return fill.map((k) => k * exposure);
}
