// Node 22. Uses the repository's Sharp dependency. See docs/shinjuku-geography.md.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { parseArgs } from 'node:util';
import { createInflateRaw } from 'node:zlib';
import sharp from 'sharp';

const archive = 'https://gsic-opendata.s3.ap-northeast-1.amazonaws.com/national-gov/mlit/city-bureau/3d-city-model/2020/plateau-tokyo23ku/ortho/13100_tokyo23-ku_2020_ortho_2_op.zip';
// Raw DEFLATE payload for images/533945.tif in the 2020 Tokyo 23 Wards archive.
// Pin the bytes to avoid fetching all 5.64 GB or silently accepting a new survey.
const range = '2400039671-3303337286';
const digest = '5c99a86d9349a9ce30f5f69e14290cece73a13f5e78bc20fd1a22cc1ac342c6c';
const output = new URL('../site/experimental/assets/v4/shinjuku_ground.webp', import.meta.url);

async function download(file) {
  const response = await fetch(archive, {
    headers: { Range: `bytes=${range}` },
    signal: AbortSignal.timeout(30 * 60 * 1000),
  });
  if (response.status !== 206 || response.headers.get('content-range') !== `bytes ${range}/5640580709`) {
    await response.body?.cancel();
    throw new Error(`Unexpected PLATEAU ZIP response (HTTP ${response.status}). Check the source edition.`);
  }
  await pipeline(response.body, createInflateRaw(), createWriteStream(file, { flags: 'wx' }));
}

function crop() {
  // ModelTiepointTag and ModelPixelScaleTag in this tile use JGD2011 degrees.
  // Convert to the same local metres as build_shinjuku_geography.py.
  const dx = 0.0000049962028758224386, dy = 0.00000499630270801731;
  const cx = (139.69110 - 139.62499999985027) / dx;
  const cy = (35.74999999970037 - 35.69255) / dy;
  const rx = 800 / (dx * 90512.3566504), ry = 800 / (dy * 110953.3115777);
  const left = Math.round(cx - rx), top = Math.round(cy - ry);
  return { left, top, width: Math.round(cx + rx) - left, height: Math.round(cy + ry) - top };
}

async function build(file, check) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  if (hash.digest('hex') !== digest) throw new Error('Unexpected 533945.tif digest');

  // Release the temporary TIFF before removal on Windows.
  sharp.cache(false);
  const image = await sharp(file, { limitInputPixels: 25019 * 16679 })
    .extract(crop()).resize(2048, 2048, { fit: 'fill' })
    .webp({ quality: 84, effort: 5 }).toBuffer();
  if (check) {
    if (!image.equals(await readFile(output))) throw new Error('Ground texture is out of date');
  } else {
    await writeFile(output, image);
  }
  console.log(`shinjuku_ground.webp  2048 x 2048  ${image.length} bytes`);
}

const { values } = parseArgs({ options: { tiff: { type: 'string' }, check: { type: 'boolean' } } });
if (values.tiff) {
  await build(values.tiff, values.check);
} else {
  const dir = await mkdtemp(join(tmpdir(), 'shinjuku-'));
  const file = join(dir, '533945.tif');
  try {
    await download(file);
    await build(file, values.check);
  } finally {
    await rm(file, { force: true });
    await rmdir(dir);
  }
}
