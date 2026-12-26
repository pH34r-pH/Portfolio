import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Two shared, linear tiles for small fittings. Keep the finish on the
// object when it turns, with a stable average once the detail is subpixel.
function tile(size, sample) {
  const bytes = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      bytes.set(sample(x, y), 4 * (x + y * size));
    }
  }
  const map = new THREE.DataTexture(bytes, size, size);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.userData.mipmappedFinish = true;
  map.needsUpdate = true;
  return map;
}

// Soft pebbling in injection-moulded grips, castings and sprayed finishes.
// Only the width of the reflection varies. The dye beneath stays uniform.
function stipple(x, y) {
  let n = Math.imul(x + y * 128, 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return [0, 192 + (n >>> 26), 0, 255];
}
export const coating = tile(128, stipple);
coating.repeat.set(2, 2);

export function grip() {
  return new THREE.MeshStandardMaterial({
    color: 0x191a1c,
    roughness: 0.89,
    roughnessMap: coating,
  });
}

// Eight yarns per tile. Alternating bundles pass over and under one
// another. Keep the weave in a normal map so its glint follows the light.
function yarn(x, y) {
  const u = (x * Math.PI) / 8;
  const v = (y * Math.PI) / 8;
  const crown = Math.cos(u) * Math.cos(v);
  const a = Math.sin(2 * u) * (1 + crown) * 0.4;
  const b = Math.sin(2 * v) * (1 - crown) * 0.4;
  const z = 127 / Math.hypot(a, b, 1);
  return [128 + z * a, 128 + z * b, 128 + z, 255];
}
export const weave = tile(64, yarn);
weave.anisotropy = 2;
