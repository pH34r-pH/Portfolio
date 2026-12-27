import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// A single millimetre-scale bed in physical coordinates. The actual floor
// and the direct refracted lookup on mobile sample this same mip chain.
const width = 1060,
  depth = 170;
let bed;

function mineral(data, random, x, z, size) {
  const radius = (0.39 + 0.51 * random()) * size;
  const angle = Math.PI * random(),
    c = Math.cos(angle),
    s = Math.sin(angle);
  const value = 35 + 34 * random() + 36 * random() ** 5;
  const warm = (random() - 0.34) * 15;
  const taper = 0.56 * (random() - 0.5);
  const band = 26 * random() ** 3,
    seam = random() - 0.5;
  for (let j = -size; j <= size; j++) {
    if (z + j < 0 || z + j >= depth) continue;
    for (let i = -size; i <= size; i++) {
      if (x + i < 0 || x + i >= width) continue;
      const u = (i * c + j * s) / size,
        v = (j * c - i * s) / radius;
      const rim = u * u + v * v;
      const height = 1 - rim * (1.12 + 0.44 * u * v + taper * v) + 0.36 * u * u * v * v;
      if (height <= 0) continue;
      const k = 4 * ((z + j) * width + x + i);
      if (data[k + 3] >= height * size * 15) continue;
      const shade = 0.34 + 0.68 * Math.sqrt(height) + (0.25 * j - 0.1 * i) / size;
      const vein = Math.max(0, 1 - 8 * Math.abs(v + 0.22 * u * u + seam));
      const grey = shade * (value + band * vein) + 15 * (random() - 0.5);
      data[k] = grey + warm;
      data[k + 1] = grey + 1;
      data[k + 2] = grey + 1 - warm * 0.76;
      data[k + 3] = Math.round(height * size * 15);
    }
  }
}

export function weirBed() {
  if (bed) return bed;
  const data = new Uint8ClampedArray(width * depth * 4);
  let seed = 291823;
  function random() {
    seed = (Math.imul(seed, 16807) + 13) >>> 0;
    return seed / 4294967296;
  }
  for (let k = 0; k < data.length; k += 4) {
    data[k] = data[k + 1] = data[k + 2] = 20 + random() * 25;
  }
  for (let i = 0; i < 2250; i++) {
    const x = Math.floor(random() * width),
      z = Math.floor(random() * depth);
    mineral(data, random, x, z, 2 + Math.floor(15 * random() ** 2));
  }
  // Preserve relief in alpha. The opaque floor ignores it, while the
  // refracted view uses it to follow the actual top of each pebble.
  bed = new THREE.DataTexture(new Uint8Array(data.buffer), width, depth);
  bed.colorSpace = THREE.SRGBColorSpace;
  bed.generateMipmaps = true;
  bed.minFilter = THREE.LinearMipmapLinearFilter;
  bed.magFilter = THREE.LinearFilter;
  bed.anisotropy = 4;
  bed.needsUpdate = true;
  return bed;
}
