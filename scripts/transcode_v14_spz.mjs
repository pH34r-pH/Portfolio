/**
 * V14 3DGS PLY -> Compressed SPZ Transcoder & Exact Coordinate-Frame Verifier.
 *
 * Inspects Brush v0.3.0 exported `.ply` Gaussian Splat bounding boxes against exact Three.js
 * room coordinates (X in [-1.83, +1.83], Y in [0, +2.95], Z in [-1.83, +1.83]), normalizes
 * orientation if OpenCV Y-down/Z-forward flip occurred, clips out-of-room floaters, and encodes
 * compact high-precision `.spz` files via SparkJS v2.4.0's official Rust/WASM `transcodeSpz`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { transcodeSpz, SplatFileType } from 'file:///C:/Users/tyler/.t3/tools/spark-pkg/package/dist/spark.module.js';

const IN_DIR = 'C:/Users/tyler/.t3/scratch/v14_3dgs/exports';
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
  let props = [];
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
  let p05y = [];

  // Strip out-of-room splats, giant low-opacity "haze veil" floaters, and empty-air corridor floaters
  // before SPZ encoding so camera viewpoints stay 100% crystal-clear with zero grey veil!
  const keptIndices = [];
  let strippedRoom = 0;
  let strippedGiant = 0;
  let strippedAir = 0;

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
    if (i % 20 === 0) p05y.push(y);

    if (x < -1.96 || x > 2.35 || y < -0.06 || y > 3.04 || z < -1.92 || z > 1.96) {
      strippedRoom++;
      continue;
    }

    const s0 = Math.exp(dv.getFloat32(base + offsets.scale_0, true));
    const s1 = Math.exp(dv.getFloat32(base + offsets.scale_1, true));
    const s2 = Math.exp(dv.getFloat32(base + offsets.scale_2, true));
    const maxSc = Math.max(s0, s1, s2);
    const opRaw = dv.getFloat32(base + offsets.opacity, true);
    const op = 1.0 / (1.0 + Math.exp(-Math.max(-20, Math.min(20, opRaw))));

    if (op < 0.018) continue;
    if (maxSc > 0.38 || (maxSc > 0.22 && op < 0.30)) {
      strippedGiant++;
      continue;
    }
    // Empty walking/viewing airspace in center of 12x12 ft room (above Y=0.68 desk clearance, inside all walls/bonsai/bookcase)
    if (x > -0.82 && x < 1.12 && y > 0.68 && y < 2.52 && z > -1.35 && z < 1.42) {
      strippedAir++;
      continue;
    }

    keptIndices.push(i);
  }
  p05y.sort((a, b) => a - b);
  const q05y = p05y[Math.floor(p05y.length * 0.05)] ?? 0;
  const q95y = p05y[Math.floor(p05y.length * 0.95)] ?? 0;
  const mean = sum.map((v) => +(v / Math.max(1, count)).toFixed(3));

  // Build cleaned binary PLY buffer containing only kept splats
  const newHeader = Buffer.from(
    headerText.replace(`element vertex ${count}`, `element vertex ${keptIndices.length}`) + 'end_header\n',
    'ascii'
  );
  const cleaned = Buffer.allocUnsafe(newHeader.length + keptIndices.length * stride);
  newHeader.copy(cleaned, 0);
  for (let k = 0; k < keptIndices.length; k++) {
    const srcOff = headerBytes + keptIndices[k] * stride;
    buf.copy(cleaned, newHeader.length + k * stride, srcOff, srcOff + stride);
  }

  return {
    count,
    kept: keptIndices.length,
    strippedRoom,
    strippedGiant,
    strippedAir,
    stride,
    min,
    max,
    mean,
    q05y: +q05y.toFixed(3),
    q95y: +q95y.toFixed(3),
    bytes: cleaned,
  };
}

async function convertOne(name) {
  const inPath = path.join(IN_DIR, `${name}.ply`);
  if (!fs.existsSync(inPath)) {
    throw new Error(`Missing PLY export: ${inPath}`);
  }
  const info = inspectPlyBounds(inPath);
  console.log(`\n[${name}] Loaded ${info.count.toLocaleString()} splats -> kept ${info.kept.toLocaleString()} clean splats (stripped outOfRoom=${info.strippedRoom.toLocaleString()}, giantHaze=${info.strippedGiant.toLocaleString()}, airCorridor=${info.strippedAir.toLocaleString()})`);
  console.log(`  Raw bounds: X=[${info.min[0].toFixed(2)}, ${info.max[0].toFixed(2)}], Y=[${info.min[1].toFixed(2)}, ${info.max[1].toFixed(2)}], Z=[${info.min[2].toFixed(2)}, ${info.max[2].toFixed(2)}]`);
  console.log(`  Y 5%..95% quantiles: [${info.q05y}, ${info.q95y}] | mean=${JSON.stringify(info.mean)}`);

  // Detect if Brush exported OpenCV Y-down/Z-forward vs Three.js Y-up/Z-backward
  // Exact Three.js room bounds: X in [-1.83, +1.83], Y in [0.0, +2.95], Z in [-1.83, +1.83]
  let quaternion = [0, 0, 0, 1];
  if (info.q95y < 0.25 && info.q05y < -1.2) {
    console.log('  -> Detected OpenCV Y-down / Z-forward frame; applying 180deg X rotation [1, 0, 0, 0] to exact Three.js Y-up!');
    quaternion = [1, 0, 0, 0];
  } else if (info.q95y > 1.2 && info.q05y > -0.35) {
    console.log('  -> Confirmed exact Three.js Y-up world space (identity quaternion [0, 0, 0, 1])!');
  } else {
    console.warn('  -> WARNING: Unexpected Y distribution! Check transforms.json vs Brush output carefully!');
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
    // Clip any floating artifacts outside the 12x12 ft sanctuary walls + frosted hallway alcove
    clipXyz: {
      min: [-1.96, -0.06, -1.92],
      max: [2.35, 3.04, 1.96],
    },
    maxSh: 3,
    fractionalBits: 12,
    opacityThreshold: 0.016,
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
      console.log(`[${name}] Not found yet, skipping.`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
