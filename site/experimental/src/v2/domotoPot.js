// The low, banded oval and split slate in the Domoto redwood's 2015 portrait.
// Local x/z are relative to the trunk. Heights and the finished vertices are in world metres.
import * as THREE from 'three';
import { growFern, fernMaterial } from './domotoFern.js';
import { dielectric } from './surfaceOptics.js';
import { crumble, feederRoots, soilMaterial, surfaceRoots } from './domotoSoil.js';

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
    mesh(name, options, shared) {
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
      const mat = shared ?? new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: 0.34, ...options });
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
  const bowl = geo.mesh('stoneware', {
    roughness: 0.76,
    normalMap: textures.slate?.normalMap ?? null,
    normalScale: new THREE.Vector2(0.075, 0.082),
  });
  bowl.material.onBeforeCompile = (shader) => {
    // The rim and the feet are handled and rubbed. Kiln flashes on the
    // upright wall colour the clay without turning it into a glaze.
    const source = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      float clayHeight = cameraPosition.y - (vViewPosition * mat3(viewMatrix)).y;
      float polishedClay = smoothstep(.349,.357,clayHeight) + 1.-smoothstep(.296,.301,clayHeight);
      roughnessFactor -= .215*polishedClay;
    `);
    shader.fragmentShader = dielectric(source, 'mix(.018,.031,polishedClay)');
  };
  return bowl;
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

// A shared millimetre-scale height field binds roots, moss and litter to
// the crumbling bank. Bilinear interpolation retains angular shoulders.
function grit(x, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) / 2147483648;
}

function brokenSurface(x, z) {
  const u = x * 194 + z * 71,
    v = z * 194 - x * 71;
  const i = Math.floor(u),
    j = Math.floor(v);
  return lerp(
    lerp(grit(i, j), grit(i + 1, j), u - i),
    lerp(grit(i, j + 1), grit(i + 1, j + 1), u - i),
    v - j
  );
}

export function soilHeight(x, z) {
  const radius2 = (x / 0.166) ** 2 + (z / 0.116) ** 2;
  const rise = 0.0156 * exp(-4.5 * radius2);
  const ridges = 0.0015 * sin(57 * x + 35 * z) * cos(78 * z);
  const grain = 0.00137 * brokenSurface(x, z) + 0.00077 * brokenSurface(0.46 * z, -0.46 * x);
  const near = exp(-(((Math.hypot(x, z) - 0.046) / 0.022) ** 2));
  const bank = 0.0048 * near * (0.72 + 0.37 * sin(139 * x + 47 * z) + 0.24 * cos(167 * z - 28 * x));
  return 0.35 + rise + ridges + 0.0022 * substrate(x, z) + grain + bank;
}

function soilBed(geo, random) {
  const bands = 48;
  const inner = layers(
    geo,
    172,
    Array.from({ length: bands }, (_, i) => bands - i),
    (ring, f) => {
      const r = (ring + (ring === bands ? 0 : 0.54 * random() - 0.27)) / bands;
      const a = f * tau + 0.016 * (random() - 0.5);
      const x = 0.167 * r * cos(a),
        z = 0.117 * r * sin(a);
      const green = mossCover(x, z);
      const under = [0.043, 0.024, 0.012],
        algae = [0.038, 0.064, 0.014];
      // Dark humus collects in the cracks and around the damp root flare.
      const crumb = brokenSurface(x, z);
      const shade =
        (0.48 + 0.89 * random()) *
        (0.99 + 0.62 * crumb) *
        (1 - smoothstep(r, 0.94, 1) * 0.54) *
        (0.55 + 0.45 * smoothstep(r, 0.18, 0.57));
      const color = under.map((c, i) => lerp(c, algae[i], green) * shade);
      return geo.point(x, soilHeight(x, z), z, color);
    }
  );
  geo.cap(inner, geo.point(0, soilHeight(0, 0), 0, [0.019, 0.025, 0.01]));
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
        0.0015 -
        0.00125 * seam +
        rise * 0.00245 +
        0.00058 * sin(j * 17 + k) +
        random() * 0.0005;
      const tone = 0.39 + 0.66 * random() + 0.43 * seam;
      row.push(geo.point(x, y, z, tint([0.117, 0.078, 0.041], tone), x + 1, z));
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
        return geo.point(px, y, pz, tint(colour, 1 + 0.18 * s), px + 1, pz);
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
  geo.clods=[];
  soilBed(geo, random);
  await crumble(geo, soilHeight, mossCover, random, pause);
  await pause();
  surfaceRoots(geo, soilHeight);
  for (const bag of sachets) sachet(geo, ...bag, random);
  litter(geo, random);
  const land = soilMaterial(
    geo.mesh('soil', {
      roughness: 0.96,
      normalMap: textures.slate?.normalMap ?? null,
      normalScale: new THREE.Vector2(0.61, 0.61),
    })
  );
  land.userData.clods = geo.clods;
  land.add(feederRoots(batch(),soilHeight,land.material));
  return land;
}

function fern() {
  const geo = batch();
  growFern(geo, soilHeight);
  return fernMaterial(geo.mesh('fern', { side: THREE.DoubleSide, roughness: 0.73 }));
}

export async function potDisplay(textures, pause) {
  const base = slate(textures),
    bowl = stoneware(textures);
  await pause();
  const land = await soil(pause, textures);
  await pause();
  return [base, bowl, land, fern()];
}
