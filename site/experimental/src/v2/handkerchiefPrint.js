// Draw into one reusable material-space map. It only changes on selection.
// Cloth fibres, raised seams, wetting and self-occlusion remain in the shader.
export const PRINTS = ['Plain', 'Waves', 'Maple', 'Plaid'];

export const printedDye = /* glsl */ `
  uniform sampler2D uHandPrint;
  uniform bool uPrinted;
  vec3 printedDye(vec3 ground, vec2 st) {
    if (!uPrinted) return ground;
    // Small variations along the yarn soften the registration of the dye.
    vec2 slub = sin(st.yx * 356. + sin(st.yx * 57.) * 3.);
    vec3 pigment = texture2D(uHandPrint, st + .00048 * slub).rgb;
    return mix(pigment * 2.6, ground, .017);
  }
`;

function fill(ctx, colour) {
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, 1024, 1024);
}

function border(ctx, inset, width, colour) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.strokeRect(inset, inset, 1024 - 2 * inset, 1024 - 2 * inset);
}

function waves(ctx, ground) {
  // Overlapping seigaiha fans, printed from the back row forward.
  for (let row = 0; row < 21; row++) {
    const y = row * 56;
    for (let x = (row % 2) * 80 - 160; x < 1160; x += 160) {
      ctx.beginPath();
      ctx.arc(x, y, 96, Math.PI, 2 * Math.PI);
      ctx.fillStyle = ground;
      ctx.fill();
      for (let radius = 16; radius <= 88; radius += 18) {
        ctx.beginPath();
        ctx.arc(x, y, radius, Math.PI, 2 * Math.PI);
        ctx.lineWidth = radius === 88 ? 8 : 6;
        ctx.strokeStyle = radius === 16 ? '#d7a45f' : '#e4e6d6';
        ctx.stroke();
      }
    }
  }
}

function mapleLeaf(ctx, x, y, size, angle, ink) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(size, size);
  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;
  ctx.lineWidth = .03;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(.06, .38, -.17, .67);
  ctx.stroke();
  ctx.strokeStyle = '#f4bd68';
  ctx.lineWidth = .017;
  for (const side of [-3, -2, -1, 0, 1, 2, 3]) {
    ctx.save();
    ctx.rotate(side * .64);
    const length = 1 - .054 * side ** 2;
    ctx.scale(length, length);
    ctx.beginPath();
    ctx.moveTo(0, .04);
    for (const sign of [1, -1]) {
      const edge = [[.22, -.48], [.15, -.46], [.19, -.67], [.12, -.63], [.13, -.8], [.07, -.75]];
      if (sign < 0) edge.reverse();
      for (const [u, v] of edge) ctx.lineTo(sign * u, v);
      if (sign > 0) ctx.lineTo(0, -1);
    }
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -.74);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function maple(ctx) {
  const inks = ['#9f3026', '#dc7334', '#b34422', '#ce9635'];
  // Windfall, with a few overlapping leaves and smaller strays in the gaps.
  const leaves = [
    [154, 164, 114, -.92], [238, 251, 75, .68], [462, 135, 96, .27], [695, 138, 58, 1.6],
    [881, 250, 129, .35], [145, 464, 86, -1.8], [354, 425, 81, .44], [508, 530, 113, 2.1],
    [715, 388, 107, -.24], [831, 503, 69, -1.5], [223, 729, 140, -.12], [166, 886, 85, 2.8],
    [459, 819, 102, -.52], [602, 686, 71, .98], [807, 797, 154, -.89], [886, 702, 56, 1.7],
  ];
  leaves.forEach(([x, y, size, angle], i) => mapleLeaf(ctx, x, y, size, angle, inks[i % 4]));
}

function plaid(ctx) {
  // Interleave broad and narrow stripes. At a crossing, each set of
  // yarns carries half of the colour, just like a woven sett.
  const stripes = [
    [0, 62, '#182b41'], [66, 36, '#28544e'], [107, 8, '#dab879'], [150, 12, '#f7e6c8'],
    [167, 3, '#f7e6c8'], [210, 23, '#272d3a'], [238, 6, '#d6b772'],
  ];
  ctx.globalAlpha = .67;
  for (const [start, width, colour] of stripes) {
    ctx.fillStyle = colour;
    for (let x = start; x < 1024; x += 256) {
      ctx.fillRect(x, 0, width, 1024);
      ctx.fillRect(0, x, 1024, width);
    }
  }
  ctx.globalAlpha = 1;
}

const grounds = [
  ['#f4dfc3', '#3c4050', '#36609d', '#b6c1d2'],
  ['#254771', '#1d253a', '#164478', '#405e74'],
  ['#f5e5ca', '#32293a', '#233f65', '#d7d8d8'],
  ['#a13c35', '#553142', '#304b80', '#865c6a'],
];
const borders = ['#345675', '#e8ca92', '#a13b26', '#e4bd6c'];

// Swatches use a cropped section of the same artwork at a legible scale.
export function paintPrint(canvas, id, finish = 0, swatch = false) {
  const ctx = canvas.getContext('2d');
  const ground = grounds[id][finish] || grounds[id][0];
  ctx.save();
  ctx.scale(canvas.width / 1024, canvas.height / 1024);
  if (swatch && id) {
    const span = [0, 366, 288, 384][id];
    ctx.scale(1024 / span, 1024 / span);
    if (id === 2) ctx.translate(-661, -632);
  }
  fill(ctx, ground);
  if (id === 1) waves(ctx, ground);
  if (id === 2) maple(ctx);
  if (id === 3) plaid(ctx);
  if (!swatch || !id) {
    border(ctx, 20, 44, ground);
    border(ctx, 42, swatch ? 68 : 9, borders[id]);
    border(ctx, 57, 3.5, borders[id]);
  }
  ctx.restore();
  return ground;
}
