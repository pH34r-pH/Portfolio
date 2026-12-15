import { leader, tiers } from './domotoStudy.js';

// Project the actual redwood study onto the first leaf. Short, uneven
// hatching at the shoot clusters leaves the branch structure legible.
function drawTree(ctx) {
  let seed = 94;
  const jitter = () => ((seed = Math.imul(seed, 48271) >>> 0) / 4294967296 - .5);
  ctx.save();
  ctx.translate(73, 52);
  ctx.scale(.32, .312);
  for (const side of [-1, -.6, -.22, .2, 1]) {
    ctx.beginPath();
    for (const [x, y, , width] of leader) ctx.lineTo(x + side * width + jitter() * 9, y + jitter() * 10);
    ctx.lineWidth = side === 1 ? 6 : 3;
    ctx.stroke();
  }
  for (const [y, width, limb, ...pads] of tiers) {
    ctx.beginPath();
    ctx.moveTo(leader.find((p) => p[1] <= y)[0], y);
    for (const [x, h] of limb) ctx.lineTo(x + jitter() * 11, h + jitter() * 7);
    ctx.lineWidth = width * .75;
    ctx.stroke();
    ctx.lineWidth = 3.4;
    for (const [x, h, , r, height] of pads) {
      ctx.beginPath();
      for (let i = -1; i <= 1; i += .09) {
        const a = x + r * i;
        const b = h + height * jitter() + i * i * 9;
        ctx.moveTo(a, b);
        ctx.lineTo(a + jitter() * 23, b - height * (1.2 + jitter()));
        ctx.lineTo(a + 7, b + jitter() * 10);
      }
      ctx.stroke();
    }
  }
  ctx.restore();
}

// Draw the notes as single strokes so the same pencil hand appears on
// phones without handwriting fonts. The canvas uses 3 pixels per mm.
export function pruningSketch(ctx) {
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(35,44,51,.71)';
  drawTree(ctx);
  ctx.lineWidth = 1.65;
  const stroke = path => ctx.stroke(new Path2D(path));
  stroke('M125 386 Q161 371 195 381 M213 381 Q249 375 275 385 C267 397 123 396 126 387 ' +
    'M131 391 Q139 401 138 406 C152 414 251 415 266 404 L272 389 M138 411 Q200 418 258 411');
  // Date and a leader to the lower branch marked "keep".
  stroke('M318 76 Q331 61 328 71 L325 84 M339 69 L332 84 M347 73 C358 60 364 73 344 84 L357 82 ' +
    'M369 68 L362 77 Q374 72 373 78 Q371 87 361 82');
  stroke('M160 325 Q119 354 93 353 M103 346 L91 354 L104 356 ' +
    'M71 356 L65 373 M68 367 L77 361 M70 366 Q79 376 87 364 C86 355 73 378 95 369 ' +
    'C110 353 83 377 103 370 M109 361 L101 382 M107 366 C120 351 118 373 105 371');
  ctx.strokeStyle = 'rgba(161,47,32,.83)';
  // A correction in vermilion, with a small detail study of the fork.
  stroke('M268 173 C247 194 209 181 224 161 S291 153 266 175 M258 177 Q299 161 320 136 ' +
    'M322 118 L325 115 L321 132 M315 124 L332 121 M335 113 L329 131 Q344 112 339 129 ' +
    'M347 121 L344 129 M349 115 l1 -1 M355 119 L352 129 Q365 112 362 127 L369 125');
  ctx.strokeStyle = 'rgba(47,45,40,.72)';
  stroke('M362 305 Q360 265 336 245 L314 233 M369 303 L360 265 Q356 255 375 224 L378 211 ' +
    'M318 229 Q346 238 352 248 L358 236 L370 212 M328 256 L313 256 M345 249 L330 260');
  ctx.strokeStyle = 'rgba(161,47,32,.85)';
  stroke('M327 247 L347 228 M327 243 L334 248 M378 248 Q400 255 393 278 M388 270 L393 280 L400 274');
  ctx.restore();
}
