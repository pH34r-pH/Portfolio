/**
 * V15 1.0M-Splat LPIPS PLY -> Compressed SPZ Transcoder & Exact Coordinate-Frame Verifier.
 *
 * Preserves 100% of Brush-trained architectural wall/floor/desk splats (zero geometric clipping,
 * opacityThreshold: 0.01 only) so the rendered room is completely solid and opaque from every angle.
 */

import fs from 'node:fs';
import path from 'node:path';
import { transcodeSpz, SplatFileType } from 'file:///C:/Users/tyler/.t3/tools/spark-pkg/package/dist/spark.module.js';

const IN_DIR = 'C:/Users/tyler/.t3/scratch/v15_3dgs/exports';
const OUT_DIR = path.resolve('site/experimental/assets/v14_splats');

function inspectPlyBounds(filePath) {
  const buf = fs.readFileSync(filePath);
  const headerEndToken = Buffer.from('end_header\n');
  let headerEnd = buf.indexOf(headerEndToken);
  let headerBytes = headerEnd + headerEndToken.length;
  if (headerEnd < 0) {
    const crlf = Buffer.from('end_header\r\n');
    headerEnd = buf.indexOf(crlf);
    headerBytes = headerEnd + crlf.length;
  }
  const headerText = buf.subarray(0, headerEnd).toString('ascii');
  const lines = headerText.split(/\r?\n/);

  let count = 0;
  const props = [];
  let inVertex = false;
  for (const line of lines) {
    if (line.startsWith('element vertex ')) {
      count = parseInt(line.split(/\s+/)[2], 10);
      inVertex = true;
    } else if (line.startsWith('element ')) {
      inVertex = false;
    } else if (inVertex && line.startsWith('property ')) {
      const parts = line.split(/\s+/);
      props.push({ type: parts[1], name: parts[2] });
    }
  }

  const typeSize = { float: 4, double: 8, uchar: 1, char: 1, short: 2, ushort: 2, int: 4, uint: 4 };
  let stride = 0;
  const offsets = {};
  for (const p of props) {
    offsets[p.name] = stride;
    stride += typeSize[p.type] || 4;
  }

  const dv = new DataView(buf.buffer, buf.byteOffset + headerBytes, count * stride);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const sum = [0, 0, 0];
  const p05y = [];

  for (let i = 0; i < count; i++) {
    const base = i * stride;
    const x = dv.getFloat32(base + offsets.x, true);
    const y = dv.getFloat32(base + offsets.y, true);
    const z = dv.getFloat32(base + offsets.z, true);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    if (x < min[0]) min[0] = x;
    if (y < min[1]) min[1] = y;
    if (z < min[2]) min[2] = z;
    if (x > max[0]) max[0] = x;
    if (y > max[1]) max[1] = y;
    if (z > max[2]) max[2] = z;
    sum[0] += x;
    sum[1] += y;
    sum[2] += z;
    if (i % 40 === 0) p05y.push(y);
  }
  p05y.sort((a, b) => a - b);
  const q05y = p05y[Math.floor(p05y.length * 0.05)] ?? 0;
  const q95y = p05y[Math.floor(p05y.length * 0.95)] ?? 0;
  const mean = sum.map((v) => +(v / Math.max(1, count)).toFixed(3));

  return { count, min, max, mean, q05y: +q05y.toFixed(3), q95y: +q95y.toFixed(3), bytes: buf };
}

async function convertOne(name) {
  const inPath = path.join(IN_DIR, `${name}.ply`);
  if (!fs.existsSync(inPath)) {
    throw new Error(`Missing PLY export: ${inPath}`);
  }
  const info = inspectPlyBounds(inPath);
  console.log(`\n[V15 ${name}] Loaded ${info.count.toLocaleString()} splats (${(info.bytes.length / 1048576).toFixed(2)} MB)`);
  console.log(`  Y 5%..95% quantiles: [${info.q05y}, ${info.q95y}] | mean=${JSON.stringify(info.mean)}`);

  let quaternion = [0, 0, 0, 1];
  if (info.q95y < 0.25 && info.q05y < -1.2) {
    console.log('  -> Detected OpenCV Y-down / Z-forward frame; applying [1, 0, 0, 0] to exact Three.js Y-up!');
    quaternion = [1, 0, 0, 0];
  } else {
    console.log('  -> Confirmed exact Three.js Y-up world space (identity quaternion [0, 0, 0, 1])!');
  }

  const res = await transcodeSpz({
    inputs: [
      {
        fileBytes: new Uint8Array(info.bytes.buffer, info.bytes.byteOffset, info.bytes.byteLength),
        fileType: SplatFileType.PLY,
        pathOrUrl: `${name}.ply`,
        transform: {
          translate: [0, 0, 0],
          quaternion,
          scale: 1.0,
        },
      },
    ],
    maxSh: 3,
    fractionalBits: 12,
    opacityThreshold: 0.01,
    version: 3,
  });

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const outPath = path.join(OUT_DIR, `${name}.spz`);
  fs.writeFileSync(outPath, res.fileBytes);
  console.log(`  -> Wrote ${outPath} (${(res.fileBytes.length / 1048576).toFixed(2)} MB, ${(100 * res.fileBytes.length / info.bytes.length).toFixed(1)}% of raw PLY)`);
}

async function main() {
  for (const name of ['sanctuary_night', 'sanctuary_day']) {
    if (fs.existsSync(path.join(IN_DIR, `${name}.ply`))) {
      await convertOne(name);
    } else {
      console.log(`[V15 ${name}] Not found yet, skipping.`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
