// Pacific Bonsai Museum no. 139. Registration: Chris Light, Coast Redwood
// 2015-06 103, at 852 x 1278 with an 8 px margin. Positive Z faces the
// viewer. Front and rear depths are an interpretation of the two photos.
export const unit = 0.00066;
export const yaw = 0.84;

// Centre line and local half-width. Preserve the old asymmetric basal
// swelling, the straighter stretch below the first fork, and the lean.
export const leader = [
  [429, 1076, -4, 70],
  [423, 1045, -3, 60],
  [430, 1015, 1, 50],
  [434, 998, 2, 42],
  [429, 977, 0, 32],
  [427, 956, -4, 27],
  [429, 935, -6, 30],
  [429, 902, -7, 25],
  [430, 843, -7, 25],
  [427, 792, -5, 23],
  [424, 741, 1, 22],
  [423, 713, 3, 24],
  [425, 674, 2, 22],
  [422, 619, 1, 21],
  [421, 569, -1, 21],
  [418, 538, 0, 22],
  [415, 496, 3, 18],
  [413, 454, 4, 16],
  [410, 420, 5, 15],
  [411, 348, 2, 14],
  [405, 275, -4, 12],
  [400, 218, 1, 9],
  [396, 168, 4, 6],
  [396, 119, 9, 1],
];

// Each record gives a junction height, branch radius, the path of the
// bough, then one or more ellipsoids of shoot sockets (not leaf bounds).
// The lower-left pendant branch was still present in 2015 and 2016.
// prettier-ignore
export const tiers = [
  [713,12,[[395,726,12],[379,747,20],[358,782,27],[337,791,32],[318,801,40],[267,822,50],[211,834,67]],
    [249,787,29,56,16,73],[216,852,54,48,13,76],[284,865,85,35,10,50],[348,809,111,36,12,55],[277,823,19,30,8,29]],
  [679,12,[[459,677,-5],[498,705,-4],[565,726,3],[639,757,19],[699,776,39]],
    [670,769,35,52,19,79],[613,752,89,52,23,69],[553,694,-30,56,22,64],[647,709,-9,33,16,48]],
  [645,8,[[471,683,108],[490,706,184],[548,747,236]],
    [512,694,182,45,16,40],[551,736,223,52,17,35]],
  [637,9,[[463,645,-77],[520,653,-143],[558,657,-196]],
    [463,683,40,24,9,30],[487,641,-135,43,12,63],[565,664,-179,38,14,51]],
  [647,9,[[366,654,-64],[292,682,-143],[228,696,-202]],
    [268,681,-156,49,15,53],[215,681,-213,40,22,45]],
  [609,12,[[378,625,3],[323,661,8],[263,681,1],[210,709,15],[144,698,27]],
    [186,698,35,52,15,74],[255,653,2,69,12,73],[328,637,52,44,13,63]],
  [559,9,[[398,592,77],[372,606,140],[364,625,223]],
    [363,613,185,48,14,69],[407,599,215,36,13,44]],
  [532,10,[[391,552,-29],[357,589,-57],[306,607,-82],[237,613,-98]],
    [259,595,-86,44,21,57],[334,578,-139,41,11,55]],
  [536,10,[[455,541,8],[479,556,17],[511,586,14],[575,603,24],[648,618,49],[687,601,68]],
    [648,601,43,42,15,79],[560,579,84,39,16,42],[582,578,12,58,20,58],[539,570,-74,27,14,56]],
  [493,10,[[459,501,-68],[513,511,-115],[575,529,-136],[663,532,-162]],
    [625,504,12,40,20,65],[606,510,-140,52,24,55],[659,525,-161,30,13,40],[533,512,-100,34,12,52]],
  [488,11,[[378,501,4],[333,531,10],[280,542,7],[214,538,12]],
    [251,522,14,50,18,83],[296,502,-26,46,16,69],[348,481,8,36,11,53]],
  [471,8,[[400,486,63],[390,491,128],[316,469,204]],
    [321,466,192,48,13,41],[408,470,145,42,19,59]],
  [453,9,[[443,461,53],[490,453,116],[520,457,182]],
    [460,443,110,49,20,65],[519,443,177,37,18,46]],
  [424,10,[[467,415,6],[524,430,2],[582,445,15],[637,457,29]],
    [592,429,20,46,20,64],[630,448,4,23,13,40],[539,416,-34,34,11,45]],
  [396,10,[[376,401,13],[322,421,38],[263,440,44],[210,436,35]],
    [245,420,42,36,18,60],[313,397,17,58,20,65],[385,421,135,36,14,42],[245,427,112,28,12,31],[318,411,97,33,12,49]],
  [375,7,[[369,387,-68],[331,400,-143],[262,396,-166]],
    [286,392,-155,47,17,45],[373,390,-127,44,15,57]],
  [367,9,[[449,389,-90],[516,383,-129],[557,390,-142]],
    [494,385,-118,58,13,66],[548,382,-146,25,10,47]],
  [350,8,[[398,359,67],[368,359,128],[320,369,186]],
    [332,360,169,35,15,46],[407,342,138,42,19,50]],
  [331,8,[[455,353,25],[515,360,42],[589,356,34]],
    [529,339,56,51,20,69],[589,342,25,24,13,46],[471,342,-3,26,14,56]],
  [308,8,[[366,322,-6],[322,337,-21],[274,355,-25],[235,347,-18]],
    [258,335,-24,34,20,63],[319,317,-59,37,12,64]],
  [284,7,[[444,290,-17],[485,296,-26],[541,286,-35]],
    [516,274,-42,43,17,61],[469,268,-98,29,13,52]],
  [272,7,[[381,300,46],[324,307,97],[290,310,103]],
    [317,295,108,37,15,49],[379,287,87,29,17,56]],
  [253,7,[[374,258,-38],[318,276,-64],[257,282,-68]],
    [286,265,-73,37,14,59],[324,246,-48,36,8,55]],
  [232,6,[[432,253,15],[484,253,29],[526,247,55]],
    [491,242,47,31,12,57],[435,248,90,22,10,42]],
  [330,6,[[407,341,50],[397,356,117],[424,358,168]], [418,343,147,39,16,39],[368,345,114,29,11,44]],
  [251,5,[[409,251,75],[393,266,151]], [392,255,139,36,13,46]],
  [205,6,[[380,210,51],[336,214,72],[299,205,90]],
    [396,209,95,33,11,35],[317,198,61,31,11,45],[380,199,75,32,12,46]],
  [195,6,[[441,208,-4],[486,197,-22]],
    [475,189,-14,28,11,47],[431,199,-53,28,13,46]],
  [175,5,[[365,180,-12],[324,184,-33]],
    [345,171,-22,32,12,44]],
  [151,5,[[417,162,19],[453,157,23]],
    [428,153,23,26,11,50]],
  [141,4,[[371,136,-12],[358,132,-15]],
    [403,140,19,23,10,38],[377,132,-10,27,8,35],[431,139,-20,27,9,36]]
];

// The visible fork at the shoulder of the pendant limb divides before
// the first spray. Five separate twigs support the horizontal fans below.
export const pendantForks = [
  [
    [355, 779, 26],
    [321, 784, 25],
    [292, 795, 24],
    [252, 802, 29],
    [212, 801, 28],
  ],
  [
    [318, 801, 40],
    [296, 816, 47],
    [268, 837, 59],
    [222, 854, 55],
    [182, 852, 53],
  ],
  [
    [269, 822, 50],
    [271, 845, 59],
    [296, 861, 78],
    [264, 882, 86],
    [232, 880, 82],
  ],
  [
    [360, 779, 27],
    [349, 789, 61],
    [361, 798, 91],
    [332, 812, 113],
    [318, 818, 118],
  ],
  [
    [337, 791, 32],
    [306, 805, 26],
    [290, 824, 20],
    [246, 832, 25],
  ],
];

const { sin, cos, exp } = Math;

// Azimuth from the front, height in the traced image, lateral and
// vertical radii, slant, depth. Wound wood is part of the living surface.
const wounds = [
  [0.92, 997, 15, 19, 0.38, 0.21],
  [-0.29, 986, 11, 17, -0.49, 0.13],
  [0.1, 938, 10, 13, -0.36, 0.2],
  [0.67, 787, 6, 11, 0.48, 0.17],
  [-0.56, 692, 6, 11, 0.17, 0.24],
  [-0.29, 495, 6, 12, 0.36, 0.22],
  [2.9, 970, 17, 23, -0.31, 0.21],
  [-2.41, 871, 8, 20, 0.26, 0.18],
  [2.26, 747, 9, 13, 0.16, 0.18],
];

function woundField(y, radius) {
  const nearby = wounds.filter((w) => Math.abs(w[1] - y) < w[3] * 2.1);
  return (a, mark) => {
    for (const [angle, h, w, l, lean, depth] of nearby) {
      const v = (y - h) / l;
      const d = Math.atan2(sin(a - angle), cos(a - angle));
      const u = (radius * d) / w + v * lean + 0.13 * sin(v * 3);
      const r = Math.hypot(u, v) * (1 + 0.08 * sin(v * 7 + u * 2));
      if (r > 2.15) continue;
      const rim = exp(-((r - 1) ** 2) * 6.3);
      const hollow = exp(-r * r * 3.7);
      mark.width += depth * (0.54 * rim - 1.28 * hollow);
      mark.tone *= 1 + 0.23 * rim - 0.83 * hollow;
      mark.warp += (u * exp(-r * r * 0.93) * w) / radius;
    }
  };
}

// Root buttresses merge all the way around the trunk. Their undersides
// spread below the crown, letting each ridge disappear into the soil.
function rootField(a, y) {
  if (y < 860) return 0;
  const crown = exp(-(((y - 1000) / 54) ** 2));
  const spread = exp(-(((y - 1068) / 41) ** 2));
  const turn = a + 0.15 * sin(a * 3 + y * 0.054) + 0.004 * (y - 982);
  const ridge = (0.5 + 0.5 * cos(7 * turn - 0.84 * sin(a * 4))) ** 3;
  const knee = exp(-(((y - 997) / 28) ** 2)) * Math.max(0, cos(a + 0.48)) ** 7;
  return 0.19 * knee + (0.19 * crown + 0.59 * spread) * (ridge - 0.2) + 0.12 * crown * cos(a * 3 - 1.1);
}

// Periodic around the circumference, aperiodic along the tree. Each
// elongated cell has its own termination, colour and projecting lip.
function hash(x, y) {
  let h = Math.imul(x, 0x526ab739) ^ Math.imul(y, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

export function plate(turn, height, count) {
  const x = turn * count;
  let first = 10,
    second = 10,
    fleck = 0;
  const u = Math.floor(x),
    v = Math.floor(height);
  for (let i = u - 1; i <= u + 1; i++) {
    const key = (i + count * 10) % count;
    for (let j = v - 1; j <= v + 1; j++) {
      const seed = hash(key, j);
      const dx = i + 0.12 + 0.76 * seed - x;
      const dy = j + 0.07 + 0.86 * hash(key + 132, j + 7) - height;
      const d = dx * dx + dy * dy;
      if (d < first) {
        second = first;
        first = d;
        fleck = hash(key + 35, j);
      } else if (d < second) second = d;
    }
  }
  const gap = Math.sqrt(second) - Math.sqrt(first);
  const crack = exp(-gap * 10);
  const lip = exp(-(((gap - 0.15) / 0.087) ** 2));
  return { crack, fleck, lip, lift: (0.48 + fleck) * (0.34 * lip - crack) };
}

// Older bark opens into long uneven rents. The pale lifted edge has
// a different width from the exposed dark fibre below it. Stagger their
// end heights and let the same grain field lead them around the cuts.
const rents = Array.from({ length: 166 }, (_, i) => ({
  a: (i * 2.399963 + hash(i, 10) * 0.29) % (2 * Math.PI),
  mid: 0.012 + i * 0.00357 + 0.028 * hash(i, 11),
  half: 0.014 + 0.047 * hash(i, 12) ** 2,
  width: 0.038 + 0.047 * hash(i, 13),
  tilt: (hash(i, 14) - 0.5) * 0.24,
  side: hash(i, 15) > 0.5 ? 1 : -1,
  depth: 0.54 + 0.46 * hash(i, 16),
}));

function peel(turn, h, strips, mark) {
  for (const strip of strips) {
    const f = (h - strip.mid) / strip.half;
    const offset = turn - strip.a + strip.tilt * f + 0.013 * sin(10 * f + strip.a);
    const x = offset - 2 * Math.PI * Math.round(offset / (2 * Math.PI));
    if (Math.abs(x) > 0.3) continue;
    const t = (strip.side * x) / strip.width;
    const fade = strip.depth * (1 - f * f);
    const cleft = exp(-t * t * 1.64) * fade;
    const edge = exp(-((t - 1.18) ** 2) * 2.5) * fade;
    // The mesh and its shadow already shelter the split. Keep the colour
    // change for raw fibre independent of that shading, even on deep cuts.
    mark.width += 0.044 * edge - 0.054 * cleft;
    mark.tone *= (1 - 0.49 * cleft) * (1 + 0.25 * edge);
  }
}

// Long strands divide around wounds and the living tissue above the
// branch. A raised tongue descends on either side of the lower union.
function attachment(a, y, radius, joins, mark) {
  for (const joint of joins) {
    const dh = (y - joint.origin.y) / joint.size;
    const dx = (Math.atan2(sin(a - joint.angle), cos(a - joint.angle)) * radius) / joint.size;
    if (Math.abs(dx) > 3.4) continue;
    const peak = dh > 0 ? 1.6 : 2.24;
    const distance = Math.hypot(dx, dh / peak);
    const roll = exp(-distance * distance * 0.78);
    const ridge = exp(-(((dh - 1.12 + 0.42 * Math.abs(dx)) / 0.31) ** 2) - dx * dx * 0.65);
    const fold = exp(-(((Math.abs(dx) - 0.73 + 0.12 * dh) / 0.27) ** 2) - dh * dh * 0.22);
    mark.warp += (dx * roll * 0.62 * joint.size) / radius;
    mark.width += ((0.34 * roll + 0.115 * ridge + 0.078 * fold) * joint.size) / radius;
    mark.tone *= 1 + 0.13 * ridge - 0.15 * fold - 0.21 * exp(-((dh + 1.2) ** 2) - dx * dx);
  }
}

// Six copies of the scan wrap the flared foot. The shared material
// repeats twice in U, so the weld spans three whole UV units.
export const stemSpan = 3;

// The shaded split, newly exposed inner fibres and worn, grey outer
// face belong to one relief field. Keep the narrow walls warm even
// where the opposing lips have bleached almost to the colour of ash.
export function rind(long, fine, tone, patina, age) {
  const split = Math.max(long.crack, 0.64 * fine.crack);
  const worn = Math.min(1, age * (0.26 + 0.8 * long.fleck + 0.39 * fine.fleck + 0.3 * fine.lip));
  const face = worn * (1 - Math.sqrt(split));
  const edge = long.lip * 0.15 + fine.lip * 0.09;
  // A crossing exposes the same cinnamon-coloured fibres once. Using the
  // deepest split avoids multiplying two occlusion terms into the albedo.
  const light = tone * (0.67 + 0.34 * long.fleck + 0.15 * fine.fleck + edge) * (1 - 0.52 * split);
  return [
    light * (1.21 - 0.25 * face) * (1 - 0.48 * patina),
    light * (0.63 + 0.45 * face + 0.09 * edge) * (1 - 0.16 * patina),
    light * (0.37 + 0.81 * face) * (1 - 0.34 * patina),
  ];
}

export function boleSection(p, radius, joints) {
  const h = p.y - 0.366;
  const y = 1045 - h / unit;
  const wound = woundField(y, radius / unit);
  const local = joints.filter((j) => Math.abs(p.y - j.origin.y) < 5.5 * j.size);
  const strips = rents.filter((r) => Math.abs(h - r.mid) < r.half);
  const foot = exp(-(((h - 0.013) / 0.037) ** 2));
  const damp = exp(-(((h - 0.074) / 0.068) ** 2));
  const drift = 0.076 * sin(h * 26) + 0.018 * sin(h * 83 + 1) + 0.165 * sin(h * 12.3);
  // Integrate a shorter repeat on the narrower upper stem. At the foot
  // the scan covers ~60 mm vertically, matching the broad buttresses.
  const along = 0.25 * (29 * h - 0.32 * Math.tanh(h * 38) + 0.047 * sin(h * 31));
  return (a) => {
    const mark = { width: 1 + rootField(a, y), tone: 1, warp: 0 };
    wound(a, mark);
    attachment(a, p.y, radius, local, mark);
    const turn =
      a -
      mark.warp +
      0.056 * sin(4 * a + h * 34) +
      0.029 * cos(9 * a - h * 14) +
      0.009 * sin(7 * a + h * 184);
    peel(turn, h, strips, mark);
    const u = turn / (2 * Math.PI);
    const long = plate(u, h * 15.6 + 0.14 * sin(6 * a + 13 * h), 19);
    const fine = plate(u + 0.003 * sin(11 * a + h * 253), h * 41.3 + 0.19 * cos(3 * a), 33);
    const fluting = 0.034 * sin(7 * turn + 13 * h) + 0.022 * cos(11 * turn - 7 * h);
    // Millimetre-scale plates over the broad flutes. Larger excursions
    // at the same sample pitch turn a ragged edge into a serrated wall.
    const lamina = 0.028 * (long.fleck - 0.5) + 0.054 * long.lift + 0.026 * fine.lift;
    const r =
      radius * (mark.width + fluting + 0.006 * sin(a * 41 + h * 105)) + Math.min(radius, 0.02) * lamina;
    // Patches follow plates up the damp lower trunk, with darker staining in the grooves.
    const stain = Math.max(0, 0.64 - long.fleck + 0.45 * long.crack + 0.19 * fine.fleck);
    const patina = Math.min(1, damp * stain + foot * (0.42 + 0.27 * sin(4 * a + 82 * h) + 0.17 * cos(8 * a - h * 255)));
    const weather = 0.52 + Math.min(0.48, radius * 28) + 0.14 * sin(3 * a + h * 40);
    const rgb = rind(long, fine, mark.tone * (1 + fluting), patina, weather);
    const warp = 0.016 * sin(4 * a + h * 41) + 0.004 * sin(9 * a - h * 123) - 0.092 * mark.warp;
    const uv = [0.5 * (stemSpan * (a / Math.PI + warp) + drift), along];
    return { x: p.x + sin(a) * r, y: p.y, z: p.z + cos(a) * r, rgb, uv };
  };
}
