// The low, banded oval and split slate in the Domoto redwood's 2015 portrait.
// Local x/z are relative to the trunk. Heights and the finished vertices are in world metres.
import * as THREE from 'three';

const { sin, cos, exp, max, abs } = Math;
const { smoothstep, lerp } = THREE.MathUtils;
const tau = 2 * Math.PI;
const tint = (rgb, value) => rgb.map((c) => c * value);
const clay = [0.088, 0.05, 0.04];
const sachets = [
  [-0.075, 0.061, -0.34, 0.015],
  [0.091, 0.041, 0.42, 0.021],
];

function batch() {
  const xyz = [],
    color = [],
    uv = [],
    indices = [];
  return {
    point(x, y, z, pigment, u = x, v = z) {
      xyz.push(x - 1.32, y, z - 0.78);
      color.push(...pigment);
      uv.push(u, v);
      return xyz.length / 3 - 1;
    },
    join(from, to, closed = true) {
      const n = from.length;
      for (let i = 0; i < (closed ? n : n - 1); i++) {
        const next = (i + 1) % n;
        indices.push(from[i], to[i], from[next], from[next], to[i], to[next]);
      }
    },
    cap(ring, center) {
      ring.forEach((p, i) => indices.push(p, center, ring[(i + 1) % ring.length]));
    },
    mesh(name, options) {
      const geo = new THREE.BufferGeometry();
      geo.setIndex(indices);
      for (const [attr, data, width] of [
        ['position', xyz, 3],
        ['color', color, 3],
        ['uv', uv, 2],
      ]) {
        geo.setAttribute(attr, new THREE.Float32BufferAttribute(data, width));
      }
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: 0.34, ...options });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'Domoto | ' + name;
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    },
  };
}

function layers(geo, sides, profile, sample, underside) {
  let prev;
  for (const section of profile) {
    const ring = Array.from({ length: sides }, (_, i) => sample(section, i / sides));
    if (prev) geo.join(prev, ring);
    else if (underside !== undefined) geo.cap([...ring].reverse(), underside);
    prev = ring;
  }
  return prev;
}

function slate(textures) {
  const geo = batch();
  // Each thin cleavage has its own wavering lip. Inset rings darken the
  // contact patch under the foot even on phones without shadow maps.
  const profile = [
    [0, 1, 0.38],
    [0.8, 0, 0.75],
    [4.7, 0, 0.95],
    [5.4, 0.5, 0.71],
    [5.8, 2, 0.37],
    [6.5, 0.5, 0.79],
    [10.5, 0, 0.91],
    [11.6, 0.6, 1.06],
    [12, 1.8, 1],
    [12, 7, 1],
    [12, 30, 1],
    [12, 52, 1],
    [12, 88, 1],
  ];
  const top = layers(geo, 96, profile, ([h, inset, value], fraction) => {
    const i = fraction * 4,
      side = Math.floor(i);
    const t = (i - side) * 2 - 1;
    const cleft = sin(29 * i + h) * cos(73 * i) * 0.37;
    const margin = (inset + cleft) * 0.001;
    const x = [1, -t, -1, t][side] * (0.211 - margin);
    const z = [t, 1, -t, -1][side] * (0.15 - margin);
    const y = 0.282 + (h + (h > 0 && h < 12 ? cleft : 0)) * 0.001;
    const shadow = smoothstep(Math.hypot(x / 0.174, z / 0.126), 0.9, 1.12);
    const shade = value * (1 + cleft * (h === 12 ? 0.06 : 0.24)) * lerp(0.24, 1, shadow);
    const unfold = 1 + (0.294 - y) * 6;
    return geo.point(
      x,
      y,
      z,
      tint([0.87, 0.94, 1.05], shade),
      0.5 + 1.8 * x * unfold,
      0.5 - 1.8 * z * unfold
    );
  });
  geo.cap(top, geo.point(0, 0.294, 0, [0.19, 0.21, 0.24], 0.5, 0.5));
  return geo.mesh('slate', {
    map: textures.slate?.map ?? null,
    color: textures.slate?.map ? 0xffffff : 0x5b5855,
    normalMap: textures.slate?.normalMap ?? null,
    normalScale: new THREE.Vector2(0.18, 0.18),
    roughness: 0.74,
  });
}

// Shallow, nearly rectangular feet tucked behind the bottom bead.
function potFoot(geo, sx, sz) {
  const shape = [
    [294, 0.89, 0.24],
    [295, 1, 0.5],
    [297, 0.93, 0.5],
    [300, 0.88, 0.34],
    [302, 1.06, 0.22],
  ];
  const angle = -sx * sz * 0.48;
  layers(geo, 24, shape, ([h, scale, light], f) => {
    const round = (t) => Math.sign(t) * abs(t) ** 0.42;
    const u = 0.025 * scale * round(cos(tau * f)),
      v = 0.008 * scale * round(sin(tau * f));
    const x = sx * 0.098 + u * cos(angle) - v * sin(angle);
    const z = sz * 0.084 + u * sin(angle) + v * cos(angle);
    return geo.point(x, h * 0.001, z, tint(clay, light), 4 * x, h * 0.004);
  });
}

// Small areas of exposed clay on the outside of the lip. The same
// patch field continues down as a faint stain under the beaded edge.
function kilnColour(a, h, tone) {
  const bloom = max(0, cos(a * 7 + 0.28 * sin(21 * a) + h * 0.014)) ** 5;
  const run = max(0, sin(31 * a + sin(9 * a) + 0.01 * h)) ** 3;
  const salts = bloom * (0.26 + 0.74 * run) * exp(-(((h - 352) / 10) ** 2));
  const powder = exp(-(((h - 304) / 1.65) ** 2)) * 0.024;
  const value =
    tone *
    (0.94 + 0.066 * cos(a * 4 + h * 0.05) + 0.062 * sin(a * 14 + h * 0.17) + 0.067 * cos(47 * a) * sin(h));
  return clay.map((v, i) => v * value + (0.027 * salts + powder * run) * (0.85 + 0.09 * i));
}

function stoneware(textures) {
  const geo = batch();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) potFoot(geo, sx, sz);
  // Height, inset (mm), firing tone. The outside turns over the lip,
  // then returns down the inner wall below the lowest possible soil line.
  const profile = [
    [301, 10, 0.36],
    [301, 6.4, 0.61],
    [301.6, 5.3, 0.76],
    [303, 4.9, 0.94],
    [304, 5.2, 1.18],
    [304.5, 6.3, 0.84],
    [305, 6.5, 0.72],
    [319, 5.3, 0.86],
    [320.4, 5, 0.66],
    [321.3, 3.6, 0.72],
    [322.5, 2.8, 0.9],
    [333.6, 1.5, 0.98],
    [334.8, 1.6, 1.05],
    [335.5, 2.2, 1.14],
    [336.2, 3.7, 0.84],
    [337.5, 4, 0.81],
    [350, 1.9, 1.02],
    [353, 0.6, 1.02],
    [354.8, 0, 1.16],
    [355.7, 0.6, 1.17],
    [356, 1.8, 1.09],
    [356, 6.6, 1],
    [355.4, 7.7, 0.94],
    [354.3, 8, 0.82],
    [344, 10, 0.38],
  ];
  layers(
    geo,
    208,
    profile,
    ([h, inset, tone], fraction) => {
      const a = fraction * tau;
      const rim = smoothstep(h, 352, 356);
      const wear = max(0, sin(21 * a + cos(9 * a))) ** 14 * max(0, cos(8 * a));
      const varied = 0.31 * sin(5 * a) + 0.16 * cos(9 * a) + 0.19 * rim * wear;
      const offset = (inset + varied) * 0.001;
      const x = (0.175 - offset) * cos(a),
        z = (0.125 - offset) * sin(a);
      const y = (h + 0.24 * sin(a * 7 + h * 0.03) + rim * (0.22 * sin(4 * a) - 0.46 * wear)) * 0.001;
      return geo.point(x, y, z, kilnColour(a, h, tone), 3 * fraction, (y + inset * 0.0004) * 3.2);
    },
    geo.point(0, 0.301, 0, tint(clay, 0.3))
  );
  return geo.mesh('stoneware', {
    roughness: 0.53,
    normalMap: textures.slate?.normalMap ?? null,
    normalScale: new THREE.Vector2(0.075, 0.082),
  });
}

// These functions are shared by ground cover and exposed roots. Sampling
// either at any point does not advance the seeded distribution of gravel.
function substrate(x, z) {
  const hummock = sin(68 * x + 17 * z) * cos(86 * z - 22 * x);
  const patch = 0.42 * sin(47 * x - 27 * z) + 0.35 * cos(41 * z) + 0.39 * hummock;
  const fine = sin(379 * x + 82 * z) * cos(267 * z - 42 * x);
  const edge = smoothstep(Math.hypot(x / 0.166, z / 0.116), 0.84, 1);
  return smoothstep(patch + 0.27 * fine, -0.49, 0.85) * (1 - edge);
}

export function mossCover(x, z) {
  // Keep the live tufts from growing through the two sachets.
  const [cx, cz, angle, width] = sachets[x < 0 ? 0 : 1];
  const u = abs((x - cx) * cos(angle) + (z - cz) * sin(angle));
  const v = abs((z - cz) * cos(angle) - (x - cx) * sin(angle));
  const outside = max(u - width, v - width * 0.75);
  return substrate(x, z) * smoothstep(outside, 0.0016, 0.005);
}

export function soilHeight(x, z) {
  const radius2 = (x / 0.166) ** 2 + (z / 0.116) ** 2;
  const rise = 0.014 * exp(-4.5 * radius2);
  const ridges = 0.0015 * sin(57 * x + 35 * z) * cos(78 * z);
  const grain = 0.00058 * sin(351 * x + 142 * z) * cos(454 * z - 82 * x);
  const near = exp(-(((Math.hypot(x, z) - 0.046) / 0.022) ** 2));
  const bank = 0.0048 * near * (0.72 + 0.37 * sin(139 * x + 47 * z) + 0.24 * cos(167 * z - 28 * x));
  return 0.35 + rise + ridges + 0.0022 * substrate(x, z) + grain + bank;
}

function soilBed(geo, random) {
  const inner = layers(
    geo,
    112,
    Array.from({ length: 39 }, (_, i) => 39 - i),
    (ring, f) => {
      const r = (ring + (ring === 39 ? 0 : 0.58 * random() - 0.29)) / 39;
      const a = f * tau + 0.03 * (random() - 0.5);
      const x = 0.167 * r * cos(a),
        z = 0.117 * r * sin(a);
      const green = mossCover(x, z);
      const under = [0.047, 0.027, 0.013],
        algae = [0.045, 0.073, 0.017];
      const shade =
        (0.32 + 1.17 * random()) *
        (1 - smoothstep(r, 0.94, 1) * 0.56) *
        (0.56 + 0.44 * smoothstep(r, 0.18, 0.57));
      const color = under.map((c, i) => lerp(c, algae[i], green) * shade);
      return geo.point(x, soilHeight(x, z), z, color, 0.5 + x * 2.8, 0.5 + z * 2.8);
    }
  );
  geo.cap(inner, geo.point(0, soilHeight(0, 0), 0, [0.019, 0.025, 0.01]));
}

// Little fractured akadama grains. Their irregular collars lie beneath
// the substrate, only the crowns of the grains break the surface.
function gravel(geo, random) {
  const palette = [
    [0.037, 0.016, 0.007],
    [0.09, 0.054, 0.028],
    [0.17, 0.088, 0.029],
    [0.315, 0.24, 0.14],
  ];
  for (let i = 0; i < 3650; ++i) {
    const d = 0.967 * Math.sqrt(random()),
      a = tau * random();
    const x = 0.166 * d * cos(a),
      z = 0.116 * d * sin(a);
    if (d < 0.18 || random() < substrate(x, z) * 0.61) continue;
    const r = 0.00077 + random() ** 2 * 0.00159;
    const y = soilHeight(x, z);
    const col = palette[Math.floor(random() ** 4 * 4)];
    const base = [],
      shoulder = [];
    const sides = r > 0.00175 ? 4 : 5;
    const height = r * (0.41 + 0.32 * random());
    for (let j = 0; j < sides; j++) {
      const f = (tau * j) / sides + a;
      const u = r * cos(f) * (1 + 0.44 * random()),
        v = r * sin(f);
      base.push(geo.point(x + u, y - 0.0009, z + v, tint(col, 0.33 + 0.47 * random())));
      if (sides === 4) {
        const crown = height * (0.49 + 0.41 * random());
        shoulder.push(geo.point(x + 0.63 * u, y + crown, z + 0.57 * v, tint(col, 0.7 + random() * 0.42)));
      }
    }
    if (shoulder.length) geo.join(base, shoulder);
    geo.cap(
      shoulder.length ? shoulder : base,
      geo.point(x + r * 0.17, y + height, z, tint(col, 0.86 + random() * 0.6))
    );
  }
}

// Thin, tea-stained mesh bags resting on the soil in the portrait.
function sachet(geo, cx, cz, angle, width, random) {
  let previous;
  for (let k = -5; k <= 5; k++) {
    const row = [];
    for (let j = -7; j <= 7; j++) {
      const u = (j + 0.29 * random()) / 7,
        v = (k + 0.37 * random()) / 5;
      const x = cx + width * (u * cos(angle) - v * sin(angle) * 0.75);
      const z = cz + width * (u * sin(angle) + v * cos(angle) * 0.75);
      const seam = smoothstep(max(abs(u), abs(v)), 0.69, 0.98);
      const rise = max(0, 1 - u ** 2) * max(0, 1 - v ** 2);
      const y =
        soilHeight(x, z) +
        0.0022 -
        0.0015 * seam +
        rise * 0.0038 +
        0.00058 * sin(j * 17 + k) +
        random() * 0.0005;
      const tone = 0.39 + 0.66 * random() + 0.43 * seam;
      row.push(geo.point(x, y, z, tint([0.156, 0.096, 0.054], tone)));
    }
    if (previous) geo.join(previous, row, false);
    previous = row;
  }
}

// Bronze leaf litter lodges in the valleys between the rosettes.
// The tips dip into the height field to anchor the curved blades.
function litter(geo, random) {
  for (let i = 0; i < 155; i++) {
    const angle = random() * tau;
    const r = 0.29 + 0.61 * random();
    const x = 0.166 * r * cos(angle),
      z = 0.116 * r * sin(angle);
    if (mossCover(x, z) > 0.85 || sachets.some(([cx, cz, , w]) => Math.hypot(x - cx, z - cz) < w * 1.6))
      continue;
    const a = angle + 1.5 + sin(93 * x + 42 * z) + 2 * (random() - 0.5);
    const width = 0.00036 + random() * 0.00032;
    const length = 0.006 + 0.008 * random();
    const colour = tint([0.149, 0.061, 0.015], 0.45 + 0.79 * random());
    let last;
    for (let k = 0; k <= 4; k++) {
      const t = k / 4,
        curve = sin(Math.PI * t);
      const row = [-1, 0, 1].map((s) => {
        const u = (t - 0.5) * length;
        const v = 0.0013 * curve + width * s * (0.05 + 0.95 * curve);
        const px = x + u * cos(a) + v * sin(a),
          pz = z + u * sin(a) - v * cos(a);
        const y = soilHeight(px, pz) - 0.00068 + 0.00255 * curve - abs(s) * 0.00031;
        return geo.point(px, y, pz, tint(colour, 1 + 0.18 * s), px, pz);
      });
      if (last) geo.join(last, row, false);
      last = row;
    }
  }
}

async function soil(pause, textures) {
  const geo = batch();
  let seed = 201505;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  soilBed(geo, random);
  await pause();
  gravel(geo, random);
  for (const bag of sachets) sachet(geo, ...bag, random);
  litter(geo, random);
  return geo.mesh('soil', {
    color: 0xa5a295,
    roughness: 0.96,
    normalMap: textures.slate?.normalMap ?? null,
    normalScale: new THREE.Vector2(0.47, 0.47),
  });
}

// Fronds arch away from the root flare. A creased midrib and scalloped
// pinnae retain their shape and their underside when viewed from the back.
const Vec = THREE.Vector3;

function pinna(geo, frame, length, hue, sign) {
  const { base, tangent, side, normal } = frame;
  const direction = side.clone().multiplyScalar(sign).addScaledVector(tangent, 0.42).normalize();
  const across = normal.clone().cross(direction);
  let previous;
  const widths = [0.055, 0.175, 0.136, 0.195, 0.13, 0.168, 0.12, 0.016];
  for (let i = 0; i < widths.length; i++) {
    const t = i / (widths.length - 1);
    const center = base.clone().addScaledVector(direction, length * t);
    center.addScaledVector(normal, length * (0.38 * t - 0.65 * t * t));
    const row = [-1, 0, 1].map((s) => {
      const width = length * widths[i] * 1.23;
      const point = center.clone().addScaledVector(across, s * width);
      point.addScaledVector(normal, (1 - abs(s)) * width * 0.26);
      const color = tint(hue, 0.86 + t * 0.32 - 0.14 * abs(s));
      return geo.point(point.x, point.y, point.z, color);
    });
    if (previous) geo.join(previous, row, false);
    previous = row;
  }
}

function frond(geo, control, tip, pairs, span, shade) {
  const root = new Vec(-0.025, 0.355, 0.022);
  const arc = new THREE.CubicBezierCurve3(
    root,
    new Vec(-0.026, 0.407, 0.027),
    new Vec(...control),
    new Vec(...tip)
  );
  const side = new Vec(tip[2] - root.z, 0, root.x - tip[0]).normalize();
  const pigment = tint([0.138, 0.283, 0.036], shade);
  // The narrow stem is tapered towards the tip. Its local frame is
  // transported by projecting the original width axis onto the curve.
  function frame(t) {
    const tangent = arc.getTangentAt(t);
    const normal = tangent.clone().cross(side).normalize();
    return { base: arc.getPointAt(t), tangent, normal, side: normal.clone().cross(tangent) };
  }
  const stem = Array.from({ length: pairs * 2 + 1 }, (_, i) => frame(i / (pairs * 2)));
  layers(geo, 4, stem, ({ base, side: width, normal }, f) => {
    const r = 0.00017 + (0.00056 * base.distanceTo(arc.v3)) / arc.getLength();
    const p = base
      .clone()
      .addScaledVector(width, r * cos(tau * f))
      .addScaledVector(normal, -r * sin(tau * f));
    return geo.point(p.x, p.y, p.z, tint(pigment, 0.59));
  });
  for (let i = 0; i < pairs * 2; i++) {
    const u = i / (pairs * 2);
    const length = span * (0.42 + 0.61 * sin(0.27 + u * 3.02)) * (1 + 0.09 * sin(29 * i));
    pinna(geo, frame(0.36 + 0.63 * u), length, tint(pigment, 0.78 + u * 0.4), i % 2 ? -1 : 1);
  }
}

function fern() {
  const geo = batch();
  frond(geo, [-0.094, 0.486, 0.051], [-0.104, 0.369, 0.069], 19, 0.013, 0.65);
  frond(geo, [-0.049, 0.483, 0.007], [-0.059, 0.391, -0.036], 11, 0.009, 0.86);
  frond(geo, [-0.029, 0.431, 0.069], [-0.009, 0.365, 0.066], 13, 0.009, 1.25);
  frond(geo, [-0.053, 0.431, 0.048], [-0.059, 0.395, 0.055], 9, 0.007, 0.9);
  return geo.mesh('fern', { side: THREE.DoubleSide, roughness: 0.77 });
}

export async function potDisplay(textures, pause) {
  const base = slate(textures),
    bowl = stoneware(textures);
  await pause();
  const land = await soil(pause, textures);
  await pause();
  return [base, bowl, land, fern()];
}
