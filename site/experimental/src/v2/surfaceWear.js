import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

function randomSource(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// Trace two broken menisci around the 26 mm foot and a displaced older
// ring. A little grit dragged by the cup leaves brighter hairline arcs.
function teaTraces(stamp, random) {
  for (const [x, z, phase] of [
    [-0.64, -0.12, 0.25],
    [-0.604, -0.085, 1.14],
  ]) {
    for (let i = 0; i < 252; i++) {
      const a = phase + i * 0.023;
      const c = Math.cos(a),
        t = Math.sin(a);
      const r = 0.0265 + 0.0009 * random();
      const contact = Math.sin(3 * a + phase) ** 2;
      stamp(x + r * c, z + r * t, -37 * contact);
      if (contact > 0.42) stamp(x + (r + 0.0013) * c, z + (r + 0.0013) * t, 19 * random());
    }
  }
}

// Finger pads leave discontinuous bands around a smoother central
// transfer. Vary the drag direction across the pencil and instruments.
function transfer(stamp, random, x, z, angle) {
  const c = Math.cos(angle),
    t = Math.sin(angle);
  for (let i = 1; i <= 9; i++) {
    const r = 0.0011 * i;
    const a0 = random() * 0.7;
    for (let j = 0; j < 9 * i; j++) {
      const a = a0 + (j * 0.61) / i;
      const dx = Math.cos(a) * r * 0.84 + 0.13 * r;
      const dz = Math.sin(a) * r * 1.2;
      const pressure = (0.65 + 0.35 * Math.cos(a + 0.8)) * (1 - (i / 10) ** 2);
      stamp(x + c * dx - t * dz, z + t * dx + c * dz, -38 * pressure * random());
    }
  }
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
  teaTraces(stamp, random);
  for (const [x, z, angle] of [
    [0.55, 0.096, -0.7],
    [0.566, 0.102, -0.63],
    [-0.47, -0.206, 0.41],
    [0.45, -0.22, -0.35],
    [0.32, 0.39, -0.81],
    [-0.51, 0.385, 0.5],
  ])
    transfer(stamp, random, x, z, angle);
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
  // Interrupted polished bands on the lips of the turned bezels.
  for (const y of [87, 111, 352, 405]) {
    const x = random() * 158;
    const worn = ctx.createRadialGradient(x, y, 1, x, y, 28);
    worn.addColorStop(0, 'rgba(76,76,76,.33)');
    worn.addColorStop(1, 'rgba(76,76,76,0)');
    ctx.fillStyle = worn;
    ctx.fillRect(x - 28, y - 28, 56, 56);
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
