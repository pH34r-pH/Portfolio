import { catalog } from './bookCatalog.js';
import { bindingColors } from './bookPrint.js';

function edition(record, seed) {
  const [title, author, style, tone, w, h] = record;
  const cloth = style === 'cloth' || style === 'classic';
  const soft = style === 'paper' || w < 22;
  const d = Math.round(h * (0.625 + (seed % 9) * 0.012));
  // Each spine gets its own depth and setback. The top and bottom of a
  // leaning book rest on a taller neighbour and the shelf respectively.
  const lip = 8 + ((seed * 11) % 14) + (seed % 8 === 3 ? 17 : 0);
  return { title, author, style, w, h, d, seed, cloth, soft, lip, ...bindingColors(tone) };
}

function stand(group, from, to, lean, split = 0, inclination = 0.168) {
  const items = catalog[group].map((record, i) => edition(record, (1 + group * 103 + i * 23) % 379));
  const spare = to - from - items.reduce((sum, b) => sum + b.w, 0);
  const tilt = lean > 0 ? Math.min(inclination, Math.max(0, spare - 1.55 * items.length) / items[lean].h) : 0;
  let next = from;
  for (const [i, book] of items.entries()) {
    const { w, h, seed } = book;
    const angle = i === lean ? tilt : 0;
    const span = w * Math.cos(angle) + h * Math.sin(angle);
    book.x = next + span * 0.5;
    book.y = (h * Math.cos(angle) + w * Math.sin(angle)) * 0.5;
    book.angle = angle;
    next += span + (i === lean - 1 ? 0.08 : 0.48 + 0.17 * (seed % 8));
  }
  // Leave a few gaps of different widths, keeping the ends of the
  // long runs against the uprights and the central accents clear.
  const gap = Math.max(0, to - next - 2);
  for (const [i, book] of items.entries()) {
    if (i >= split) book.x += gap * (group === 1 || group === 3 ? 0.4 : 0.97);
  }
  return items;
}

function stack() {
  let y = 0;
  return catalog[4].map((record, i) => {
    const b = edition(record, 41 + i);
    b.angle = Math.PI / 2;
    b.d = 186 - i * 3;
    b.lip = 20 + i * 3;
    b.x = 252 + i * 6;
    b.y = y + b.w / 2;
    y += b.w;
    return b;
  });
}

export function shelfLayout() {
  return [
    stand(0, -520, 519, 14, 15, 0.205),
    [...stand(1, -520, -126, 4), ...stand(2, 123, 518, 7)],
    [...stand(3, -519, 98, 5), ...stack(), ...stand(5, 407, 521, 0)],
    stand(6, -520, 520, 12, 13, 0.255),
    stand(7, -519, 518, 5, 6, 0.304),
    stand(8, -519, 518, 22, 18, 0.11),
  ];
}

// Only jackets exposed next to gaps or leaning books need full artwork.
// Pack a strip into the unused space alongside each shelf's main print.
function jackets(books, width, height) {
  const rows = height > 600 ? 2 : 1;
  const band = Math.floor(height / rows);
  const h = Math.min(344, band - 8);
  const column = Math.ceil(h * 0.73) + 8;
  let count = 0;
  for (const [i, b] of books.entries()) {
    const a = books[i - 1];
    if (!a) continue;
    const gap = b.x - b.w / 2 - (a.x + a.w / 2);
    if (gap <= 25) continue;
    for (const [book, direction] of [
      [a, 1],
      [b, -1],
    ]) {
      if (book.angle > 1 || book.jacket) continue;
      const left = width + 4 + Math.floor(count / rows) * column;
      const top = 4 + (count % rows) * band;
      const right = left + Math.ceil((h * book.d) / book.h);
      book.jacket = { direction, left, right, top, bottom: top + h };
      count++;
    }
  }
  return width + column * Math.ceil(count / rows);
}

// Pack spines in physical proportions, padded on every edge against
// anisotropic filtering. Allocate fewer texels outside eye level.
export function atlasSize(books, row) {
  const ratio = row === 0 || row === 5 ? 1.6 : 2.65;
  let next = 4,
    height = 0;
  for (const b of books) {
    b.jacket = null;
    b.left = next;
    b.right = next + Math.ceil(ratio * b.w);
    b.bottom = 4 + Math.ceil(ratio * b.h);
    next = b.right + 8;
    height = Math.max(height, b.bottom + 4);
  }
  const width = next - 4;
  return { width: jackets(books, width, height), height };
}
