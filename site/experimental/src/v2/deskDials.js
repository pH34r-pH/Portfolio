import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

const center = 256,
  radius = 232;
const weatherInk = {
  STORM: '#ff8a72',
  RAIN: '#67baff',
  FOG: '#b8c7d8',
  CLOUD: '#c9d3e2',
  CLEAR: '#ffd17b',
  SNOW: '#d3efff',
};

function dial() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const ctx = canvas.getContext('2d');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.translate(center, center);
  return { ctx, texture };
}

function face(ctx, base, track) {
  const grad = ctx.createRadialGradient(-40, -50, 10, 0, 0, radius);
  grad.addColorStop(0, base);
  grad.addColorStop(0.78, '#0d1017');
  grad.addColorStop(1, '#06070b');
  ctx.fillStyle = grad;
  ctx.fillRect(-center, -center, 512, 512);
  ctx.strokeStyle = track;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, radius - 14, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.arc(0, 0, radius - 52, 0, Math.PI * 2);
  ctx.stroke();
}

function stroke(ctx, angle, inner, outer, width, colour) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(Math.sin(angle) * inner, -Math.cos(angle) * inner);
  ctx.lineTo(Math.sin(angle) * outer, -Math.cos(angle) * outer);
  ctx.stroke();
}

function shadow(ctx, angle, inner, outer, width) {
  ctx.save();
  ctx.translate(5, 7);
  ctx.lineCap = 'round';
  stroke(ctx, angle, inner, outer, width, 'rgba(0, 0, 0, .52)');
  ctx.restore();
}

function bezel(ctx, texture) {
  const rim = ctx.createRadialGradient(0, 0, radius - 28, 0, 0, radius);
  rim.addColorStop(0, 'rgba(0, 0, 0, 0)');
  rim.addColorStop(1, 'rgba(0, 0, 0, .65)');
  ctx.fillStyle = rim;
  ctx.fillRect(-center, -center, 512, 512);
  texture.needsUpdate = true;
}

export function createClockDialCanvas() {
  const { ctx, texture } = dial();
  function redraw(hourFloat, dayFactor, held) {
    face(ctx, '#1a202b', held ? '#2aa8ff' : '#185787');
    for (let i = 0; i < 60; i++) {
      const hour = i % 5 === 0;
      const cardinal = i % 15 === 0;
      const ink = cardinal ? '#38b6ff' : hour ? '#dce6f4' : '#68717e';
      stroke(
        ctx,
        (i * Math.PI) / 30,
        cardinal ? 176 : hour ? 190 : 208,
        214,
        cardinal ? 8 : hour ? 5 : 2,
        ink
      );
    }
    ctx.font = '500 36px Georgia, serif';
    ctx.fillStyle = '#e9f2fc';
    ctx.fillText('12', 0, -142);
    ctx.fillText('3', 146, 0);
    ctx.fillText('9', -146, 0);
    ctx.fillStyle = dayFactor > 0.5 ? '#f5b85c' : '#2ea8ff';
    ctx.beginPath();
    ctx.arc(0, 85, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillStyle = '#a3b6c7';
    ctx.fillText('CHRONO · 24H', 0, -68);
    const norm = ((hourFloat % 24) + 24) % 24;
    const hh = String(Math.floor(norm)).padStart(2, '0');
    const mm = String(Math.floor((norm % 1) * 60)).padStart(2, '0');
    ctx.font = '600 35px Consolas, monospace';
    ctx.fillStyle = '#cbe7ff';
    ctx.fillText(`${hh}:${mm}`, 0, 136);
    shadow(ctx, (norm * Math.PI) / 6, -20, 116, 14);
    shadow(ctx, norm * Math.PI * 2, -26, 164, 9);
    bezel(ctx, texture);
  }
  return { texture, redraw };
}

// The needle, shadow and scale share the same calibration. A live pressure
// need not imply a particular weather preset, so give it its own readout.
export function pressureAngle(hPa) {
  return Math.PI * 1.56 * (THREE.MathUtils.clamp((hPa - 970) / 70, 0, 1) - 0.5);
}

export function createBarometerDialCanvas() {
  const { ctx, texture } = dial();
  function redraw(hPa, weather, held) {
    face(ctx, '#282629', held ? '#ffd798' : '#916c40');
    ctx.font = '600 22px Consolas, monospace';
    ctx.fillStyle = '#f3d8ae';
    for (let tick = 970; tick <= 1040; tick++) {
      const angle = pressureAngle(tick);
      const major = tick % 10 === 0;
      stroke(
        ctx,
        angle,
        major ? 184 : tick % 5 ? 204 : 196,
        214,
        major ? 5 : 2,
        major ? '#e2c086' : '#ac9774'
      );
      if (major) ctx.fillText(String(tick), Math.sin(angle) * 143, -Math.cos(angle) * 143);
    }
    ctx.font = '600 17px system-ui, sans-serif';
    ctx.fillStyle = '#c5a777';
    ctx.fillText('BAROMETER', 0, -70);
    ctx.fillText('hPa', 0, -46);
    ctx.font = '700 34px Consolas, monospace';
    ctx.fillStyle = '#f2d9a8';
    ctx.fillText(String(Math.round(hPa)), 0, 122);
    ctx.font = '700 22px Consolas, monospace';
    ctx.fillStyle = weatherInk[weather] || '#ffffff';
    ctx.fillText(weather, 0, 156);
    shadow(ctx, pressureAngle(hPa), -38, 166, 9);
    bezel(ctx, texture);
  }
  return { texture, redraw };
}
