import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Layout study of the Weems & Plath Atlantis 200500 and 200700 dials.
// Draw the stationary print once in millimetres. The hands, shadows,
// crystal and weather controls are independent of this artwork.
const plateRadius = 51.4;
const resolution = 1024;
const turn = Math.PI * 2;
const serif = 'bold 100px "Bodoni MT", "Bodoni 72", "Times New Roman", serif';
const small = 'bold 100px "Times New Roman", serif';
const sans = 'bold 100px Arial, sans-serif';
const script = 'italic 100px "Edwardian Script ITC", "Snell Roundhand", "Apple Chancery", "Times New Roman", serif';

function ivory(ctx) {
  // Low-contrast variation in the stock, fixed to the paper grain.
  const stock = document.createElement('canvas');
  stock.width = stock.height = 256;
  const tile = stock.getContext('2d');
  const image = tile.createImageData(stock.width, stock.height);
  const pixels = image.data;
  let seed = 200500;
  for (let i = 0; i < pixels.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const tooth = (seed >>> 29) - ((seed >>> 24) & 7);
    pixels[i] = 243 + tooth;
    pixels[i + 1] = 241 + tooth;
    pixels[i + 2] = 232 + tooth;
    pixels[i + 3] = 255;
  }
  tile.putImageData(image, 0, 0);
  ctx.fillStyle = ctx.createPattern(stock, 'repeat');
  ctx.fillRect(0, 0, resolution, resolution);
}

function printFace(paint) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = resolution;
  const ctx = canvas.getContext('2d', { alpha: false });
  ivory(ctx);
  const scale = resolution / (2 * plateRadius);
  ctx.setTransform(scale, 0, 0, scale, resolution / 2, resolution / 2);
  ctx.strokeStyle = ctx.fillStyle = '#211e1a';
  paint(ctx);
  const edge = ctx.createRadialGradient(0, 0, 44, 0, 0, plateRadius);
  edge.addColorStop(0, 'rgba(62,40,10,0)');
  edge.addColorStop(0.6, 'rgba(62,40,10,.045)');
  edge.addColorStop(1, 'rgba(42,31,12,.24)');
  ctx.fillStyle = edge;
  ctx.fillRect(-plateRadius, -plateRadius, plateRadius * 2, plateRadius * 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return { texture };
}

// Centre the ink bounds rather than the font box. This also keeps the
// figures clear of the tracks when a phone substitutes its local serif.
function type(ctx, text, x, y, width, height, font) {
  ctx.font = font;
  const m = ctx.measureText(text);
  const w = m.actualBoundingBoxRight + m.actualBoundingBoxLeft;
  const h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(width / w, height / h);
  ctx.fillText(text, m.actualBoundingBoxLeft - w / 2, m.actualBoundingBoxAscent - h / 2);
  ctx.restore();
}

function signature(ctx) {
  type(ctx, 'Sanctuary', 0, -16.5, 17.8, 3.8, serif);
  type(ctx, 'T O K Y O', 0, -12.8, 9, 1.25, sans);
}

function track(ctx, radius, width, start = 0, end = turn) {
  ctx.beginPath();
  ctx.lineWidth = width;
  ctx.arc(0, 0, radius, start - turn / 4, end - turn / 4);
  ctx.stroke();
}

function index(ctx, angle, inner, outer, width) {
  const x = Math.sin(angle), y = -Math.cos(angle);
  ctx.beginPath();
  ctx.moveTo(x * inner, y * inner);
  ctx.lineTo(x * outer, y * outer);
  ctx.lineWidth = width;
  ctx.stroke();
}

function clock(ctx) {
  signature(ctx);
  type(ctx, 'QUARTZ', 0, 16.5, 10.6, 1.85, sans);
  track(ctx, 46.6, 0.32);
  track(ctx, 43.3, 0.26);
  const widths = [10.2, 3.9, 5.6, 5.5, 6, 5.6, 5.6, 5.5, 5.6, 5.6, 10.8, 9.2];
  for (let i = 0; i < 60; i++) {
    const angle = (turn * i) / 60;
    index(ctx, angle, 43.3, 46.6, i % 5 === 0 ? 1.22 : 0.26);
    if (i % 5) continue;
    const hour = i / 5;
    const x = Math.sin(angle), y = -Math.cos(angle);
    const r = hour >= 10 ? 35.6 : 37;
    type(ctx, String(hour || 12), r * x, r * y, widths[hour], 7.45, serif);
    type(ctx, hour ? String(hour + 12) : '00', 26.1 * x, 26.1 * y, 3.7, 2.4, small);
  }
}

export function createClockDialCanvas() {
  return printFace(clock);
}

// One quarter turn per inch of mercury. Millibars and hectopascals share
// the outer scale. All graduations and the live pointer use this transfer.
const hPaPerInch = 33.86389;
export function pressureAngle(hPa) {
  return (THREE.MathUtils.clamp(hPa, 940, 1060) - 1000) * turn / (4 * hPaPerInch);
}

function radialType(ctx, angle, r, text, width, height, font) {
  ctx.save();
  ctx.rotate(angle);
  type(ctx, text, 0, -r, width, height, font);
  ctx.restore();
}

function millibars(ctx) {
  const start = pressureAngle(940), end = pressureAngle(1060);
  track(ctx, 46.5, 0.28, start, end);
  track(ctx, 43.9, 0.22, start, end);
  for (let p = 940; p <= 1060; p++) {
    const angle = pressureAngle(p);
    const major = p % 10 === 0;
    index(ctx, angle, 43.9, 46.5, major ? 0.9 : p % 5 ? 0.18 : 0.4);
    if (major) radialType(ctx, angle, 41.9, String(p), p >= 1000 ? 5.5 : 4.2, 1.95, small);
  }
  radialType(ctx, end, 40.2, 'mb', 3, 1.1, small);
}

function inches(ctx) {
  const angleFor = tenths => pressureAngle(tenths * hPaPerInch / 10);
  const start = angleFor(278), end = angleFor(312);
  track(ctx, 39.3, 0.22, start, end);
  track(ctx, 36.7, 0.22, start, end);
  for (let t = 278; t <= 312; t++) {
    const angle = angleFor(t);
    const major = t % 10 === 0;
    index(ctx, angle, 36.7, 39.3, major ? 0.96 : t % 5 ? 0.22 : 0.42);
    if (major) radialType(ctx, angle, 33.5, String(t / 10), 5.5, 4, serif);
    else radialType(ctx, angle, 34.9, String(t % 10), 1.3, 1.95, small);
  }
  radialType(ctx, end, 32.6, 'inches', 7.2, 1.4, small);
}

function barometer(ctx) {
  signature(ctx);
  millibars(ctx);
  inches(ctx);
  radialType(ctx, -1.27, 27, 'Rain', 13, 5.4, script);
  radialType(ctx, 0, 27, 'Change', 18.8, 5.6, script);
  radialType(ctx, 1.27, 27, 'Fair', 13, 5.4, script);
}

export function createBarometerDialCanvas() {
  return printFace(barometer);
}
