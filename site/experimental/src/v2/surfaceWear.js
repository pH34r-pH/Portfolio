import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

function randomSource(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// Paint in scan coordinates. Sparse one-channel data and mip filtering keep
// fine scratches from turning into sparkling white lines as the camera moves.
export function makeSlabWear() {
  const w = 2048,
    h = 1024,
    scale = w / 1.68;
  const data = new Uint8Array(w * h).fill(128);
  function stamp(x, z, delta) {
    const u = Math.round(w / 2 + x * scale);
    const v = Math.round(h / 2 - z * scale);
    if (u < 0 || v < 0 || u >= w || v >= h) return;
    const i = v * w + u;
    data[i] = Math.min(255, Math.max(0, data[i] + delta));
  }
  const random = randomSource(271);
  for (let i = 0; i < 380; i++) {
    const x = random() * 1.56 - 0.78,
      z = random() * 0.82 - 0.41;
    const angle = random() * Math.PI;
    const count = 4 + Math.floor(52 * random() ** 3);
    const strength = 22 + 60 * random();
    for (let j = 0; j < count; j++) {
      const d = j / scale;
      stamp(x + d * Math.cos(angle), z + d * Math.sin(angle), strength * Math.sin((Math.PI * j) / count));
    }
  }
  // A partly wiped ring by the cup and small transferred patches near
  // the instruments, pencil and front edge. They only affect the finish.
  for (let i = 0; i < 190; i++) {
    const a = i * 0.028;
    const r = 0.027 + 0.0006 * random();
    stamp(-0.604 + r * Math.cos(a), -0.085 + r * Math.sin(a), -45 * Math.sin(a * 3) ** 2);
  }
  for (const [x, z] of [
    [0.55, 0.096],
    [0.566, 0.102],
    [-0.47, -0.206],
    [0.45, -0.22],
    [0.32, 0.39],
    [-0.51, 0.385],
  ]) {
    for (let i = 0; i < 650; i++) {
      const a = random() * 2 * Math.PI,
        r = random();
      stamp(x + 0.008 * r * Math.cos(a), z + 0.012 * r * Math.sin(a), -26 * (1 - r * r));
    }
  }
  const texture = new THREE.DataTexture(data, w, h, THREE.RedFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// Cylindrical UVs follow the tool marks around the rim and drawer pulls.
// The worn patches change the width of the highlight, never its colour.
export function brushedFinish() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const random = randomSource(74);
  for (let y = 0; y < canvas.height; y++) {
    const level = Math.round(194 + 56 * random() + 5 * Math.sin(y * 0.31));
    ctx.fillStyle = `rgb(${level},${level},${level})`;
    ctx.fillRect(0, y, canvas.width, 1);
  }
  ctx.strokeStyle = 'rgba(60,60,60,.49)';
  ctx.lineWidth = 1.45;
  for (const [x, y, angle] of [
    [88, 278, 0.64],
    [177, 216, -0.38],
    [135, 149, 0.47],
  ]) {
    for (let i = 1; i < 19; i++) {
      ctx.beginPath();
      ctx.ellipse(x + i * 0.6, y + i * 0.15, i * 2.8, i * 2.1, angle, random() * 2, 5.5 + random());
      ctx.stroke();
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.anisotropy = 4;
  return map;
}
