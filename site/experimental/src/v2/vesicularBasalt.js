import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { BASALT_X, BASALT_Y, BASALT_Z, basaltRadius } from './weirProfiles.js';

const W = 512, H = 256;
const clamp = THREE.MathUtils.clamp;

// Volcanic gas pockets intersect the worn shell at different depths. Stamp
// them in arc-length coordinates so they stay round near the stone ends.
// Red encodes depth, green cavity occlusion, blue unpolished matrix grain,
// alpha fractured rims and occasional pale mineral flecks.
function pocket(data, rand, radius) {
  const lat = Math.asin((rand() * 2 - 1) * .985);
  const cx = W * rand(), cy = H * (.5 + lat / Math.PI);
  const stretch = Math.cos(lat);
  const rx = radius / stretch, ry = radius * (rand() * .64 + .56);
  const depth = .46 + .54 * rand();
  const skew = rand() * .64 - .32;
  const m = Math.ceil(1.55 * rx);
  const n = Math.ceil(1.24 * ry);
  for (let y = Math.floor(cy) - n; y <= cy + n; y++) {
    if (y < 0 || y >= H) continue;
    const v = (y + .5 - cy) / ry;
    for (let x = Math.floor(cx) - m; x <= cx + m; x++) {
      const u = (x + .5 - cx) / rx + skew * v;
      const r = Math.sqrt(u*u + v*v);
      if (r > 1.22) continue;
      const i = 4 * (y * W + ((x + W) % W));
      const d = 1 - r + (data[i+2]/255 - .5) * .29;
      const cut = clamp(d * radius, 0, 1);
      const wall = Math.max(0, 1 - Math.abs(d * radius * .8));
      const h = Math.sqrt(clamp(1 - (1-d)**2, 0, 1)) * depth;
      data[i] = Math.max(data[i], h * Math.min(255, radius * 36));
      data[i+1] = Math.max(data[i+1], 255 * (cut * .52 + h * .48));
      data[i+3] = Math.max(data[i+3], 161 * wall * depth);
    }
  }
}

function vesicles() {
  let seed = 82508141;
  const rand = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pixels = new Uint8Array(W * H * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i+2] = (rand() + rand()) * 127;
    pixels[i+3] = rand() > .993 ? 129 + rand() * 125 : 0;
  }
  for (let i = 0; i < 2150; i++) {
    const size = i < 104 ? 3.3 + 5.1*rand()**2 : .61 + 2.67*rand()**3;
    pocket(pixels, rand, size);
  }
  const tex = new THREE.DataTexture(pixels, W, H);
  tex.name = 'Basalt | vesicle profile';
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.wrapS = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function depthAt(data, u, v) {
  const x = W * u - .5 + W;
  const y = clamp(H * v - .5, 0, H - 1.001);
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const a = (x0 % W + W * y0) * 4, b = ((x0 + 1) % W + W * y0) * 4;
  const f = x - x0, g = y - y0;
  return ((data[a]*(1-f) + data[b]*f) * (1-g) +
    (data[a+4*W]*(1-f) + data[b+4*W]*f) * g) / 255;
}

// UV splits require separate vertices, but the normals should be continuous.
function polishSeam({attributes: {normal}, parameters: {widthSegments: n, heightSegments: m}}) {
  const v = new THREE.Vector3(), sum = new THREE.Vector3();
  for (let y = 0; y <= m; y++) {
    const a = (n + 1) * y;
    const step = y === 0 || y === m ? 1 : n;
    sum.set(0, 0, 0);
    for (let i = a; i <= a + n; i += step) sum.add(v.fromBufferAttribute(normal, i));
    sum.normalize();
    for (let i = a; i <= a + n; i += step) normal.setXYZ(i, sum.x, sum.y, sum.z);
  }
}

export function carveBasalt() {
  const texture = vesicles();
  const shape = new THREE.SphereGeometry(1, 112, 72);
  // Move the projection poles off the broad crown. Leave the lowest point
  // where it contacts the gravel, even if a cavity falls near the foot.
  shape.rotateZ(-Math.PI * .5);
  const { position: p, uv } = shape.attributes;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i), v = p.getY(i), w = p.getZ(i);
    const pocket = depthAt(texture.image.data, uv.getX(i), uv.getY(i));
    const erosion = .055 * Math.max(0, pocket - .14) * Math.min(1, (1 + v) * 9);
    const r = basaltRadius(u, w) - erosion;
    p.setXYZ(i, BASALT_X * u * r, BASALT_Y * v * r, BASALT_Z * w * r);
  }
  shape.computeVertexNormals();
  polishSeam(shape);
  shape.computeBoundingBox();
  shape.computeBoundingSphere();
  return { shape, texture };
}
