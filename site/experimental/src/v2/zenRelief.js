import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { WIDTH, DEPTH, STEP, clearance } from './zenSand.js';

const AX = (WIDTH - 1) / 2, AZ = (DEPTH - 1) / 2;
const HEIGHT = .000025;

// Small angular fractures follow tilted beds in the stone. The same seam
// changes the silhouette and traps darker grains in the recess.
function bedding(x, y, z) {
  const bend = .004 * Math.sin(42 * x + 22 * y + 9 * z) + .002 * Math.cos(130 * z - 77 * y);
  return Math.sin((.72 * x + .57 * z - .54 * y + bend) * 43);
}

export function seatStone(rock, y, offset) {
  rock.position.y = y;
  const { geometry, material } = rock;
  const p = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  const colors = new THREE.BufferAttribute(new Float32Array(p.count * 3), 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const layer = bedding(x, y, z + offset);
    const crevice = Math.exp(-120 * (layer - .26) ** 2);
    const quartz = Math.exp(-80 * (layer + .45) ** 2);
    const facet = Math.abs(Math.sin(61 * x - 36 * z + 8 * y) + .65 * Math.cos(53 * z + 40 * y));
    const grit = Math.sin(1122 * x + 494 * y) * Math.cos(651 * z - 346 * x);
    // Dampen sub-grid displacement where the latitude rings converge.
    // Keep colour variation without turning the apex into a starburst.
    const weight = THREE.MathUtils.smoothstep(x * x + z * z, 0, .0036);
    const scale = 1.03 - facet * .051 - .027 * crevice + .017 * grit * weight;
    p.setXYZ(i, x * scale, y * scale, z * scale);
    // Planar weathering on a single granite tile. The scan's five-by-five
    // grid contains grout lines, and spherical UVs pinch at the summit.
    uv.setXY(i, (.287 + (x + y * .18) * .41) / 2.2, (.68 - (z + y * .21) * .4) / 2.2);
    const shade = (.98 + .33 * grit * weight - .56 * crevice + .84 * quartz - .21 * facet)
      * THREE.MathUtils.smoothstep(y + rock.position.y, -.019, .038);
    colors.setXYZ(i, shade * (1 + .09 * layer), shade, shade * (.99 - .07 * layer));
  }
  geometry.setAttribute('color', colors);
  geometry.computeVertexNormals();
  smoothSummit(geometry.attributes.normal, p);
  material.vertexColors = true;
  // The granite scan already carries a dark tint (mean linear Y = .017).
  material.color.setRGB(2.48, 2.63, 2.8);
  material.normalScale.set(1.9, 1.9);
}

function smoothSummit(normals, positions) {
  // Each wedge of a UV sphere has a separate vertex at its apex. Blend
  // toward their common normal over the inner 24 mm of the crown.
  const mean = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < positions.count; i++) {
    const r2 = positions.getX(i) ** 2 + positions.getZ(i) ** 2;
    if (r2 < .00017 && positions.getY(i) > 0) mean.add(n.fromBufferAttribute(normals, i));
  }
  mean.normalize();
  for (let i = 0; i < positions.count; i++) {
    const r2 = positions.getX(i) ** 2 + positions.getZ(i) ** 2;
    if (r2 >= .000576 || positions.getY(i) < 0) continue;
    const weight = 1 - THREE.MathUtils.smoothstep(r2, 0, .000576);
    n.fromBufferAttribute(normals, i).lerp(mean, weight).normalize();
    normals.setXYZ(i, n.x, n.y, n.z);
  }
}

function texture(bytes, width, height) {
  const map = new THREE.DataTexture(bytes, width, height);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

// The original photographic tile has baked-in shadows of the *old* furrows
// in all three maps. Use unmarked speckled granite under the live relief.
function crushedGranite() {
  let seed = 69252;
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const size = 256;
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let n = 0; n < 20700; n++) {
    const x = random() * size, y = random() * size;
    const r = 1.2 + 2.7 * random() ** 3;
    const value = 233 - 56 * random() - 135 * random() ** 6;
    const warm = random() * 16 - 4;
    for (let j = Math.floor(y - r); j < y + r; j++) {
      for (let i = Math.floor(x - r); i < x + r; i++) {
        const u = (i - x) / r, v = (j - y) / r;
        const h = 1 - u * u - 1.54 * v * v - .73 * u * v;
        const k = ((i + size) % size + size * ((j + size) % size)) * 4;
        if (h * r * 62 <= pixels[k + 3]) continue;
        const grey = value * (.72 + .36 * h) + random() * 15;
        pixels[k] = grey + warm;
        pixels[k + 1] = grey;
        pixels[k + 2] = grey - .92 * warm;
        pixels[k + 3] = h * r * 62;
      }
    }
  }
  for (let k = 0; k < pixels.length; k += 4) {
    if (!pixels[k + 3]) pixels[k] = pixels[k + 1] = pixels[k + 2] = 134;
    // Keep a fraction of the exposed crown in the otherwise unused byte.
    pixels[k + 3] = Math.min(230, Math.max(0, pixels[k + 3] - 52) * 1.46);
  }
  const map = texture(new Uint8Array(pixels.buffer), size, size);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapT = map.wrapS = THREE.RepeatWrapping;
  map.repeat.set(4.65, 5.91);
  map.anisotropy = 4;
  return map;
}

function contacts(positions) {
  const ambient = new Float32Array(positions.count);
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), z = -positions.getY(i);
    const distance = Math.max(0, clearance(x, z));
    const rim = Math.max(0, Math.min(.456 - Math.abs(x), .586 - Math.abs(z)));
    const rock = .51 * Math.exp(-distance / .044) + .38 * Math.exp(-distance / .011);
    ambient[i] = (1 - rock) * (1 - .46 * Math.exp(-rim / .009));
  }
  return ambient;
}

// Positions run top to bottom, whereas v increases up the plane.
// Keep the small-scale normals in tangent space, including mineral facets.
function slope(bytes, samples, i, j) {
  const k = j * WIDTH + i;
  const dx = samples[k - (i > 0)] - samples[k + (i < WIDTH - 1)];
  const dz = samples[k + WIDTH * (j < DEPTH - 1)] - samples[k - WIDTH * (j > 0)];
  const hash = Math.imul(k ^ (k >>> 5), 1664525893);
  const nx = dx * HEIGHT / (2 * STEP) + ((hash & 255) - 128) * .0013;
  const ny = dz * HEIGHT / (2 * STEP) + (((hash >>> 16) & 255) - 128) * .0013;
  const scale = 127 / Math.sqrt(nx * nx + ny * ny + 1);
  const index = ((DEPTH - 1 - j) * WIDTH + i) * 4;
  bytes[index] = 128 + scale * nx;
  bytes[index + 1] = 128 + scale * ny;
  bytes[index + 2] = 128 + scale;
  bytes[index + 3] = 255;
}

function sculpt(field, geometry, normals, ambient) {
  const { samples, dirty } = field;
  if (!dirty) return;
  const start = Math.max(0, dirty.near - 1);
  const end = Math.min(DEPTH - 1, dirty.far + 1);
  const { position, color } = geometry.attributes;
  for (let j = start; j <= end; j++) {
    for (let i = Math.max(0, dirty.lo - 1); i <= Math.min(WIDTH - 1, dirty.hi + 1); i++) {
      slope(normals.image.data, samples, i, j);
      // One vertex per four texels. Keep the geometric plane normals flat,
      // so the normal map does not count the same slope twice.
      if ((i | j) & 1) continue;
      const idx = ((AX + 1) * j + i) / 2;
      const height = samples[j * WIDTH + i] - 128;
      const shade = ambient[idx] * (1 + Math.min(0, height) * .0046);
      position.setZ(idx, height * HEIGHT);
      color.setXYZ(idx, shade, shade, shade);
    }
  }
  const row = (AX + 1) * 3;
  for (const attribute of [position, color]) {
    attribute.addUpdateRange(row * Math.floor(start / 2), row * (1 + Math.floor(end / 2) - Math.floor(start / 2)));
    attribute.needsUpdate = true;
  }
  normals.needsUpdate = true;
  field.dirty = null;
}

export function createSandRelief(sandBed, field) {
  const geometry = new THREE.PlaneGeometry(AX * STEP * 2, AZ * STEP * 2, AX, AZ);
  const normals = texture(new Uint8Array(WIDTH * DEPTH * 4), WIDTH, DEPTH);
  const position = geometry.attributes.position;
  const ambient = contacts(position);
  const colors = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
  geometry.setAttribute('color', colors.setUsage(THREE.DynamicDrawUsage));
  position.setUsage(THREE.DynamicDrawUsage);
  sandBed.geometry.dispose();
  sandBed.geometry = geometry;
  const material = sandBed.material;
  material.map = crushedGranite();
  material.roughnessMap = null;
  material.normalMap = normals;
  material.normalScale.set(1, 1);
  material.color.setHex(0xf6f4ed);
  material.vertexColors = true;
  material.needsUpdate = true;
  return () => sculpt(field, geometry, normals, ambient);
}
