import { readFileSync } from 'node:fs';
import { Matrix4, Vector3 } from 'three';
import { buildGroveGeometry } from '../site/experimental/src/v2/botanicalDetail.js';

export async function grove() {
  const previous = globalThis.fetch;
  globalThis.fetch = async (src) => new Response(readFileSync(new URL(src)));
  try {
    return await buildGroveGeometry({ granite: { map: null, normalMap: null }, bark: {} }, {});
  } finally {
    globalThis.fetch = previous;
  }
}

// Same branch curl, roll and moss growth as canopyLight.js. Keep the
// original plant order, before the camera partitions it by size.
function deform(p, attr, i, j) {
  if (attr.aTuftHue) {
    const hue = attr.aTuftHue.getX(i);
    p.x *= 0.84 + 0.29 * hue;
    p.z *= 0.84 + 0.29 * hue;
    p.x += 0.12 * p.y * p.y * (hue - 0.5);
    return;
  }
  const seed = attr.aSprigSeed.getX(i);
  const curl = Math.sin(seed * 131.7 + p.z * 5.3 + p.x * 2.1) * Math.max(0, attr.aBlade.getY(j));
  p.x += 0.01 * curl;
  p.y += 0.027 * curl;
  p.z -= 0.009 * curl;
  const ax = Math.sin(seed * 62.8318);
  const ay = Math.cos(seed * 43.173);
  const z = Math.min(1.2, Math.max(0, p.z));
  const offset = Math.sin(seed * 91.412 + p.z * 7.5 + p.x * 9);
  const x = p.x + z * z * ax * 0.14 + 0.011 * z * offset;
  const y = p.y + z * z * ay * 0.12 - 0.06 * ax * Math.abs(p.x);
  const angle = z * ay * 0.34;
  p.x = Math.cos(angle) * x - Math.sin(angle) * y;
  p.y = Math.sin(angle) * x + Math.cos(angle) * y;
}

export function geometry(mesh) {
  const matrix = new Matrix4();
  const p = new Vector3();
  const attr = mesh.geometry.attributes;
  const count = mesh.isInstancedMesh ? mesh.count : 1;
  const stride = attr.position.count;
  const xyz = new Float32Array(count * stride * 3);
  for (let i = 0; i < count; ++i) {
    if (mesh.isInstancedMesh) mesh.getMatrixAt(i, matrix);
    for (let j = 0; j < stride; ++j) {
      p.fromBufferAttribute(attr.position, j);
      if (mesh.isInstancedMesh) deform(p, attr, i, j);
      p.applyMatrix4(matrix).toArray(xyz, 3 * (i * stride + j));
    }
  }
  return {
    attr,
    xyz,
    screen: new Float32Array(xyz.length),
    index: mesh.geometry.index.array,
    count,
    stride,
  };
}
