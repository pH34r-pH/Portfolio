// Original cover designs. Each press treatment has its own type hierarchy,
// illustration and end mark. Draw in the reader's coordinates with the head
// of the book on the left, then turn the print onto the physical spine.
const serif = 'Georgia,"Times New Roman",serif';
const sans = 'Arial,Helvetica,sans-serif';
const display = 'Impact,"Arial Black",Arial,sans-serif';
const mono = 'Consolas,"Courier New",monospace';
const ivory = '#f2ead3',
  ink = '#191e22',
  gold = '#f4cb7a',
  red = '#ad3429';

const colors = {
  wine: '#5d2132',
  burgundy: '#73262b',
  rust: '#ad4c2c',
  red: '#bc342a',
  orange: '#d47331',
  indigo: '#252f54',
  blue: '#265679',
  ocean: '#25515b',
  forest: '#263f35',
  leaf: '#596b45',
  black: '#1d1f21',
  ink: '#1e2a35',
  ice: '#c1d4cd',
  bone: '#ddd4bd',
  cream: '#efe2c2',
  white: '#e1dfd6',
  sand: '#c7b395',
  wheat: '#b99659',
  ash: '#a2a49e',
  ivory,
  lemon: '#e1b93c',
};

export function bindingColors(tone) {
  const pale = ['ice', 'bone', 'cream', 'white', 'sand', 'wheat', 'ash', 'ivory', 'lemon', 'orange'].includes(
    tone
  );
  return {
    dye: colors[tone],
    type: pale ? ink : ivory,
    trim: pale
      ? red
      : { indigo: '#76c4d8', blue: '#ecc866', wine: '#d69d6e', black: '#e1693d' }[tone] || '#deb573',
  };
}

// The cover is opaque. Store the die in the spare alpha channel of the
// same atlas as the artwork, so minification filters both in register.
// Half alpha leaves enough precision for the canvas's premultiplied RGB.
function stamp(ctx, draw) {
  draw();
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.globalAlpha = 0.5;
  draw();
  ctx.restore();
}

function press(ctx, book) {
  const { title, author, type, seed } = book;
  // All text has a measured safe area, including the long academic titles.
  function text(label, x, y, width, size, ...face) {
    const [family = sans, weight = 600, color = type] = face;
    const scale = Math.pow((10 * book.w) / book.h, 0.72);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, 1);
    ctx.font = weight + ' ' + size + 'px ' + family;
    ctx.fillStyle = color;
    ctx.fillText(label, 0, 0, width / scale);
    ctx.restore();
  }
  function rect(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }
  function disc(x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fill();
  }
  function mark(x, size, color = type) {
    const k = seed % 5;
    if (k === 0) {
      // Cut the crescent out of the die too, leaving bare stock inside.
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, 50, size, 0, 2 * Math.PI);
      ctx.moveTo(x + 0.96 * size, 50 - 0.1 * size);
      ctx.arc(x + 0.34 * size, 50 - 0.1 * size, 0.62 * size, 0, 2 * Math.PI);
      ctx.fill('evenodd');
    } else if (k === 1) {
      for (let n = 0; n < 5; n++) rect(x - size + n * 0.44 * size, 34 + n, size * 0.22, 28 - n, color);
    } else if (k === 2) {
      text(author[0], x - size, 50, size * 2, size * 2.25, serif, 700, color);
      rect(x - size * 1.1, 69, size * 2.2, 1.4, color);
    } else {
      for (let n = 0; n < 3; n++) disc(x + n * size * 0.35, 37 + n * 13, size * 0.37, color);
    }
  }
  return { ...book, ctx, text, rect, disc, mark, title, author, caps: title.toUpperCase() };
}

// Each spine occupies 1000 x 100 design units. The title face size is
// further limited by the trim of the actual edition.
const designs = {
  cloth({ ctx, rect, text, caps, author, dye, mark }) {
    const color = dye === colors.wheat ? '#5b2d20' : gold;
    function lettering() {
      rect(90, 12, 750, 1.4, color);
      rect(90, 87, 750, 1.4, color);
      text(caps, 113, 38, 692, 34, serif, 600, color);
      text(author, 115, 70, 660, 21, serif, 400, color);
      mark(919, 17, color);
      for (const x of [48, 57, 865]) rect(x, 0, 1.8, 100, color);
    }
    if (dye === colors.wheat) lettering();
    else stamp(ctx, lettering);
  },
  classic({ ctx, rect, text, title, author, trim, mark }) {
    rect(0, 0, 24, 100, trim);
    text(author, 66, 29, 660, 26, serif, 'italic');
    text(title, 63, 65, 811, 48, serif, 700);
    stamp(ctx, () => {
      mark(927, 19, gold);
      rect(884, 17, 1.8, 66, gold);
    });
  },
  type({ text, title, author, trim, mark }) {
    text(title, 40, 51, 574, 45, serif, 400);
    text(author, 638, 51, 274, 33, sans, 400);
    mark(958, 12, trim);
  },
  modern({ text, caps, author }) {
    text(caps, 27, 56, 765, 80, display, 900);
    text(author, 806, 52, 165, 26, sans, 700);
  },
  textbook({ rect, text, title, author, trim, mark }) {
    rect(0, 0, 215, 100, trim);
    text(author, 20, 51, 178, 26, sans, 600, ink);
    rect(236, 0, 7, 100, trim);
    text(title, 273, 51, 600, 50, sans, 600);
    mark(941, 19);
  },
  folio({ text, title, author, mark, trim }) {
    text(title, 45, 49, 626, 41, serif, 400);
    text(author, 695, 49, 186, 28, serif, 'italic');
    mark(939, 14, trim);
  },
  paper({ rect, text, title, author, mark, type }) {
    rect(83, 0, 766, 100, ivory);
    text(title, 101, 37, 728, 43, serif, 700, ink);
    text(author.toUpperCase(), 102, 73, 680, 23, sans, 700, ink);
    mark(927, 18, type);
  },
  grid(book) {
    const { rect, text, title, author, type, trim, mark, seed } = book;
    for (let i = 0; i < 9; i++) rect(16 + i * 16, 8, 12, 18 + ((seed + 6 * i) % 22) * 3, i % 3 ? type : trim);
    text(title, 197, 37, 676, 43, sans, 700);
    text(author, 198, 73, 666, 24, sans, 400);
    mark(938, 16, trim);
  },
  theorem({ ctx, text, author, title, trim, mark }) {
    ctx.strokeStyle = trim;
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 12; i++) {
      ctx.beginPath();
      ctx.ellipse(94, 50, 82, 20, i * 0.21, 0, 2 * Math.PI);
      ctx.stroke();
    }
    text(title, 203, 39, 685, 46, serif, 600);
    text(author, 204, 74, 650, 23, sans, 500);
    mark(942, 16);
  },
  jacket({ ctx, text, author, title, rect, trim, mark }) {
    text(author.toUpperCase(), 43, 30, 531, 27, sans, 700);
    text(title, 42, 65, 795, 49, serif, 'italic bold');
    rect(866, 0, 8, 100, trim);
    stamp(ctx, () => mark(940, 23, gold));
  },
  pulse({ text, rect, caps, author, seed, trim, mark }) {
    for (let i = 0; i < 30; i++) rect(i * 31, 2, 5 + ((seed * i) % 24), 2 + (i % 6), trim);
    text(caps, 30, 54, 670, 69, display, 900);
    text(author.toUpperCase(), 721, 51, 194, 30, mono, 700, trim);
    mark(961, 12);
  },
  orbit(book) {
    const { disc, rect, text, caps, author, trim, dye, type, seed, mark } = book;
    for (let i = 1; i <= 64; i++) disc((i * seed) % 198, (i * i * 17) % 97, (i % 3) + 0.4, type);
    disc(91, 56, 51, trim);
    disc(105, 35, 48, dye);
    rect(49, 75, 113, 1.6, type);
    text(caps, 218, 38, 658, 46, sans, 600);
    text(author, 219, 75, 613, 27, sans, 400);
    mark(939, 17, trim);
  },
  desert(book) {
    const { ctx, disc, text, author, caps, trim, dye, type, mark } = book;
    disc(770, 29, 31, trim);
    for (let k = 0; k < 5; k++) {
      ctx.fillStyle = k % 2 ? dye : type;
      ctx.beginPath();
      ctx.moveTo(610, 100);
      ctx.quadraticCurveTo(814, 15 + 15 * k, 900, 74 + 13 * k);
      ctx.lineTo(900, 101);
      ctx.fill();
    }
    text(caps, 39, 36, 574, 50, display, 800);
    text(author, 41, 76, 567, 30, serif, 500);
    mark(952, 18);
  },
};

// Facing jackets are printed only where a gap exposes the board.
// A different stock, register and type scale than the spine keep the
// broad panels legible when sighted at a shallow angle.
function seascape(ctx, book) {
  ctx.fillStyle = book.trim;
  ctx.beginPath();
  ctx.arc(138, 132, 38, 0, 2 * Math.PI);
  ctx.fill();
  ctx.fillStyle = book.type;
  ctx.beginPath();
  ctx.moveTo(0, 177);
  ctx.quadraticCurveTo(46, 161, 70, 125);
  ctx.quadraticCurveTo(112, 160, 204, 170);
  ctx.lineTo(204, 210);
  ctx.lineTo(-4, 210);
  ctx.fill();
  for (let j = 0; j < 13; j++) {
    ctx.beginPath();
    ctx.lineWidth = 1 + j * 0.37;
    ctx.strokeStyle = j % 2 ? book.type : book.dye;
    for (let i = -2; i < 204; i += 2) {
      const y = 184 + j * 5 + Math.cos(i * 0.025 + j * 0.61) * 3 + Math.sin(i * 0.052 + j * 0.4) * 2;
      ctx.lineTo(i, y);
    }
    ctx.stroke();
  }
}

function monogram(ctx) {
  ctx.strokeStyle = gold;
  ctx.lineWidth = 2.2;
  ctx.strokeRect(17, 16, 166, 268);
  ctx.strokeRect(20, 19, 160, 262);
  for (let j = 0; j < 5; j++) {
    ctx.lineWidth = 3.4;
    const t = (2 * Math.PI * j) / 5;
    ctx.beginPath();
    ctx.arc(100 + 29 * Math.cos(t), 162 + 29 * Math.sin(t), 26, 0, 2 * Math.PI);
    ctx.stroke();
  }
}

function seal(ctx) {
  ctx.save();
  ctx.translate(156, 216);
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(0, 0, 21, 0, Math.PI * 2);
  ctx.fill();
  stamp(ctx, () => {
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = gold;
    ctx.beginPath();
    ctx.arc(0, 0, 18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const r = i % 2 ? 5 : 14;
      ctx.lineTo(r * Math.cos(i * Math.PI / 8), r * Math.sin(i * Math.PI / 8));
    }
    ctx.fillStyle = gold;
    ctx.fill();
  });
  ctx.restore();
}

function printBlocks(ctx, book) {
  for (let i = 0; i < 49; i++) {
    const x = 23 + (i % 7) * 22;
    const y = 98 + Math.floor(i / 7) * 21;
    const form = (i * book.seed + i * i) % 11;
    ctx.fillStyle = form > 5 ? book.trim : book.type;
    if (form === 0) continue;
    ctx.beginPath();
    if (form % 2) ctx.arc(x + 10, y + 10, 9, 0, 2 * Math.PI);
    else ctx.rect(x, y, 20, 20);
    ctx.fill();
  }
}

function jacketArt(ctx, book) {
  const { left, right, top, bottom } = book.jacket;
  ctx.save();
  ctx.fillStyle = book.dye;
  ctx.fillRect(left - 4, top - 4, right - left + 8, bottom - top + 8);
  ctx.translate(left, top);
  ctx.scale((right - left) / 200, (bottom - top) / 300);
  ctx.beginPath();
  ctx.rect(0, 0, 200, 300);
  ctx.clip();
  if (book.title === 'The Book of Five Rings') stamp(ctx, () => monogram(ctx));
  else if (
    ['Kafka on the Shore', 'The Man in the High Castle', 'Zen Mind, Beginner’s Mind'].includes(book.title)
  ) {
    seascape(ctx, book);
  } else if (book.cloth || book.title === 'The Memory Police') {
    ctx.strokeStyle = book.trim;
    for (let n = 0; n < 22; n++) {
      ctx.beginPath();
      ctx.ellipse(100, 158, 65, n + 4, book.cloth ? n * 0.29 : 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = book.type;
    ctx.beginPath();
    ctx.arc(100, 158, 14, 0, Math.PI * 2);
    ctx.fill();
  } else printBlocks(ctx, book);
  if (book.style === 'jacket') seal(ctx);
  ctx.textAlign = 'center';
  ctx.fillStyle = book.type;
  ctx.font = 'bold 14px ' + sans;
  ctx.fillText(book.author.toUpperCase(), 100, 262, 140);
  ctx.font = 'bold 22px ' + serif;
  const midpoint = book.title.lastIndexOf(' ', Math.ceil(book.title.length * 0.62));
  const split = book.title.length > 14 && midpoint > 0;
  const lines = split ? [book.title.slice(0, midpoint), book.title.slice(midpoint + 1)] : [book.title];
  lines.forEach((line, i) => ctx.fillText(line, 100, split ? 44 + 26 * i : 55, 143));
  ctx.restore();
}

export function printRun(books, width, height, limit) {
  const canvas = document.createElement('canvas');
  const ratio = Math.min(1, limit / width);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext('2d');
  // Opaque padding prevents spurious foil when distant spines share a mip.
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(canvas.width / width, canvas.height / height);
  ctx.textBaseline = 'middle';
  for (const book of books) {
    const { left, right, bottom, dye, style } = book;
    ctx.fillStyle = dye;
    ctx.fillRect(left - 4, 0, right - left + 8, height);
    ctx.save();
    ctx.translate(right, 4);
    ctx.rotate(Math.PI / 2);
    ctx.scale((bottom - 4) / 1000, (right - left) / 100);
    ctx.beginPath();
    ctx.rect(0, 0, 1000, 100);
    ctx.clip();
    designs[style](press(ctx, book));
    ctx.restore();
    if (book.jacket) jacketArt(ctx, book);
  }
  return canvas;
}
