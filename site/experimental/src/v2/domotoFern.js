// Scale and silhouette follow the small fern tucked into the left fork of
// Domoto's root flare. Control points are millimetres in the pot frame.
// The pale front blade bends toward the viewer. The older ones behind it
// are seen almost edge-on, with irregularly spaced, drooping pinnae.
import * as THREE from 'three';
import { foliageCells } from './foliageCells.js';

const { PI, sin, cos, abs } = Math;
const { lerp, smoothstep } = THREE.MathUtils;
const Vec = THREE.Vector3;
const fronds = [
  {
    path: [
      [-35, 38],
      [-40, 395, 37],
      [-60, 408, 37],
      [-86, 401, 41],
      [-101, 380, 47],
      [-109, 372, 49],
    ],
    pairs: 17,
    span: 12,
    first: 0.245,
    roll: 0.46,
    age: 0.93,
    rgb: [0.048, 0.105, 0.013],
  },
  {
    path: [
      [-33, 34],
      [-36, 399, 26],
      [-45, 424, 9],
      [-54, 430, -13],
      [-61, 420, -34],
      [-61, 407, -42],
    ],
    pairs: 15,
    span: 10,
    first: 0.4,
    roll: -0.22,
    age: 0.69,
    rgb: [0.063, 0.139, 0.017],
  },
  {
    path: [
      [-30, 38],
      [-30, 390, 46],
      [-26, 402, 57],
      [-22, 397, 68],
      [-20, 381, 72],
      [-14, 366, 78],
    ],
    pairs: 14,
    span: 10.5,
    first: 0.235,
    roll: -0.16,
    age: 0.3,
    rgb: [0.121, 0.258, 0.032],
  },
  {
    path: [
      [-33, 40],
      [-38, 387, 48],
      [-46, 394, 57],
      [-54, 390, 63],
      [-61, 381, 65],
    ],
    pairs: 8,
    span: 6.3,
    first: 0.39,
    roll: 0.2,
    age: 0.48,
    rgb: [0.08, 0.16, 0.018],
  },
  {
    // A crozier opening from the base upward. The newest pinnae are
    // clasped together inside the recurved end of the rachis.
    path: [
      [-29, 36],
      [-29, 389, 38],
      [-32, 404, 39],
      [-35, 413, 40],
      [-40, 413, 41],
      [-42, 410, 42],
      [-39, 408, 43],
      [-37, 410, 43],
    ],
    pairs: 6,
    span: 4.6,
    first: 0.45,
    roll: 0.66,
    age: 0,
    rgb: [0.155, 0.244, 0.044],
  },
];

const tint = (color, value) => color.map((c) => c * value);

// Keep a single transmitting lamina. Turn its edges down in a narrow
// arc so the silhouette has substance even when seen nearly edge-on.
// The ~0.13 mm margin thins at the pointed ends and on new growth.
function margin(geo, point, basis, pigment, u, s) {
  const { normal, axis, across, twist, broad, age } = basis;
  const depth = Math.min(broad * 0.33, (0.0001 + 0.000055 * age) * (1.07 - 0.16 * u));
  const rim = point
    .clone()
    .addScaledVector(normal, -depth)
    .addScaledVector(across, depth * (0.22 * s + twist * u))
    .addScaledVector(axis, depth * (0.22 * cos(PI * u) - 0.22 * u));
  return geo.point(rim.x, rim.y, rim.z, tint(pigment, 0.79), 1 + u, s);
}

function appendSection(geo, row, p, basis, pigment, u, s) {
  const top = geo.point(p.x, p.y, p.z, pigment, 1 + u, s * 0.958);
  if (abs(s) < 1) return void row.push(top);
  const rim = margin(geo, p, basis, pigment, u, s);
  if (s < 0) row.push(rim, top);
  else row.push(top, rim);
}

// Stagger the teeth, keeping the midrib more rigid than the lobes.
function pinna(geo, node, leaf, random) {
  const { base, tangent, normal, side } = node;
  const { sign, length, width, age, hue, lead } = leaf;
  const axis = side.clone().multiplyScalar(sign).addScaledVector(tangent, lead).normalize();
  const across = normal.clone().cross(axis);
  const curl = 0.13 + 0.212 * random();
  const warp = (random() - 0.46) * 0.47;
  const twist = (random() - 0.5) * 1.21;
  const burn = age > 0.65 && random() < 0.16;
  const damage = burn || (age > 0.55 && random() < 0.08);
  const browning = [0.168, 0.081, 0.019];
  let prev;
  for (let j = 0; j <= 10; j++) {
    const u = .5 - .5 * cos(PI * j / 10);
    const arch = sin(PI * u);
    const center = base
      .clone()
      .addScaledVector(axis, length * u)
      .addScaledVector(normal, length * (0.077 * arch + u * (0.34 * (1 - age) - curl * u)))
      .addScaledVector(across, length * warp * u * (1 - u));
    const broad = width * (.032 + .91 * arch ** .53) * (1.21 - .49 * u);
    const tinting = hue.map((c, i) => lerp(c, browning[i], burn ? smoothstep(u, 0.72, 0.92) : 0));
    const row = [];
    const basis = { normal, axis, across, twist, broad, age };
    for (const s of [-1, -0.48, 0, 0.48, 1]) {
      const edge = abs(s);
      const toothed = s < 0 ? j % 2 === 0 : j % 2 === 1;
      const bite = damage && s < 0 && j === 7 ? 0.79 : 1;
      // Stagger the sinus and points of each margin. The centre vein
      // continues through them, so a bite never kinks the spine.
      const wave = sin(11.5*u + 3*s + 19*twist);
      const tooth = toothed ? 1.02+.08*wave : .91+.05*wave;
      const w = broad * s * (1 + .09 * s * sign) * (edge === 1 ? tooth * bite : 1);
      const p = center
        .clone()
        .addScaledVector(across, w)
        .addScaledVector(axis, edge**2 * broad * (.044*wave + (toothed ? .079 : -.035)))
        .addScaledVector(normal, w * twist * u + broad * (.16 * (1 - edge) + .12 * edge ** 2))
        .addScaledVector(normal, arch * edge * broad * (.11 * wave - .08));
      const vein = s === 0 ? 1.04 : .85 + .22 * random();
      const pigment = tint(tinting, vein * (0.66 + 0.33 * u + 0.14 * arch));
      appendSection(geo, row, p, basis, pigment, u, s);
    }
    if (prev) geo.join(prev, row, false);
    prev = row;
  }
}

function outline(frond, soilHeight) {
  const [[x, z], ...pts] = frond.path;
  const root = new Vec(0.001 * x, soilHeight(0.001 * x, 0.001 * z) - 0.003, 0.001 * z);
  const arc = new THREE.CatmullRomCurve3([root, ...pts.map((p) => new Vec(...p).multiplyScalar(0.001))]);
  const transport = new Vec(arc.points.at(-1).z - root.z, 0, root.x - arc.points.at(-1).x).normalize();
  return {
    length: arc.getLength(),
    frame(t) {
      const tangent = arc.getTangentAt(t);
      const base = arc.getPointAt(t);
      // Parallel transport keeps the cross section continuous through
      // the curl, even where the tip reverses direction.
      transport.addScaledVector(tangent, -transport.dot(tangent)).normalize();
      const roll = frond.roll * (t - 0.32) * 2 + 0.18 * sin(7 * t + frond.age * 3);
      const side = transport.clone().applyAxisAngle(tangent, roll);
      return { base, tangent, side, normal: tangent.clone().cross(side), t };
    },
  };
}

function rachis(geo, frames, frond) {
  let prev;
  for (const { base, side, normal, t } of frames) {
    const radius =
      frond.age === 0 ? 0.00054 - 0.00031 * smoothstep(t, 0.96, 1) : 0.00011 + 0.00049 * (1 - t) ** 0.87;
    const shade = frond.rgb.map((c, i) => lerp([0.081, 0.051, 0.019][i], c, smoothstep(t, 0.07, 0.65)));
    const ring = Array.from({ length: 5 }, (_, i) => {
      const a = (i * 2 * PI) / 5;
      const p = base
        .clone()
        .addScaledVector(side, radius * cos(a))
        .addScaledVector(normal, -radius * sin(a));
      return geo.point(p.x, p.y, p.z, tint(shade, 0.68 + 0.26 * t));
    });
    if (prev) geo.join(prev, ring);
    prev = ring;
  }
}

function grow(geo, frond, random, soilHeight) {
  const { pairs, span, age, rgb, first } = frond;
  const curve = outline(frond, soilHeight);
  const step = (1 - first) / pairs;
  const frames = [0, first * 0.33, first * 0.67].map(curve.frame);
  // Keep every blade socket on a stem ring. Only the tightly curled
  // rachis needs extra rings between the pinnae.
  function station(t) {
    const from = frames.at(-1).t;
    if (age === 0) {
      for (let j = 1; j < 4; ++j) frames.push(curve.frame(lerp(from, t, j / 4)));
    }
    const node = curve.frame(t);
    frames.push(node);
    return node;
  }
  for (let j = 0; j < 2 * pairs; j++) {
    const sign = j % 2 ? -1 : 1;
    const t = first + step * (j * 0.5 + 0.14 * random());
    const node = station(t);
    const u = (t - first) / (1 - first);
    const growth = 0.42 + 0.58 * sin(PI * u ** 0.81);
    const fold = age === 0 ? smoothstep(u, 0.12, 0.84) : 0;
    const length = span * 0.001 * growth * (0.78 + 0.34 * random()) * (1 - 0.82 * fold);
    const width = Math.min(length * 0.335, curve.length * step * (0.504 - 0.089 * age));
    const lead = 0.18 + 0.124 * random() + u ** 5 * 1.2 + fold;
    const hue = tint(rgb, (0.76 + 0.34 * random()) * (0.78 + 0.48 * u));
    pinna(geo, node, { sign, length, width, age, hue, lead }, random);
  }
  station(1);
  rachis(geo, frames, frond);
}

// Use the pot's indexed batch writer so all blades, veins and stems
// participate in shadowing and export with one material and one draw.
export function growFern(geo, soilHeight) {
  let seed = 139;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (const frond of fronds) grow(geo, frond, random, soilHeight);
}

// The green band survives passage through the blade more readily than
// red or blue. These RGB weights approximate the trend in measurements of
// different fern species (https://pmc.ncbi.nlm.nih.gov/articles/PMC10072100/).
// RE_Direct receives the irradiance after both room and tree shadow tests.
const throughBlade = /* glsl */ `
  float fernPass;
  void fernLight(const in IncidentLight light, const in vec3 p, const in vec3 n,
      const in vec3 v, const in vec3 coat, const in PhysicalMaterial surface,
      inout ReflectedLight result) {
    vec3 prior = result.directDiffuse;
    RE_Direct_Physical(light,p,n,v,coat,surface,result);
    float rear = max(-dot(n,light.direction),0.);
    float forward = max(-dot(v,light.direction),0.);
    vec3 pigment = surface.diffuseContribution * vec3(.62,1.,.40);
    vec3 transmitted = BRDF_Lambert(pigment) * light.color * rear * (.84+.44*pow4(forward));
    result.directDiffuse = mix(result.directDiffuse,prior+transmitted,fernPass);
  }
  #undef RE_Direct
  #define RE_Direct fernLight
`;

// A fan of secondary veins divides partway to each tooth. Suppress
// relief below the pixel footprint but retain the sheet's optical depth.
const bladeGrain = /* glsl */ `
  float blade=step(.5,bladeUV.x);
  float axis=bladeUV.x-1., span=abs(bladeUV.y);
  float mottled=leafNoise(bladeSpace.xy*684.+bladeSpace.z*381.)-.5;
  float phase=(axis-.078*span-.082*span*span)*5.6+.12*bladeUV.y+.064*mottled;
  float fork=smoothstep(.27,.96,span);
  float branch=abs(abs(fract(phase)-.5)-.185*fork);
  float px=fwidth(phase)+.27*fwidth(span);
  float resolved=(1.-smoothstep(.24,.67,px))*blade;
  float veins=(1.-smoothstep(.005,.084+px*.33,branch))*(1.-.54*span);
  float costa=(1.-smoothstep(.012,.11-.067*axis,span))*(1.-smoothstep(.76,.98,axis));
  float rib=costa+.51*veins;
  float rim=smoothstep(.76,1.,span);
  float pores=(leafNoise(bladeSpace.xz*6750.+bladeSpace.y*3720.)-.5)*(1.-smoothstep(.021,.12,px));
  float underside=blade*(gl_FrontFacing ? 0. : 1.);
  float relief=resolved*(rib+.17*pores+.29*mottled);
  vec3 pigmentShift=vec3(.46,.28,.06)*rib+.32*mottled+.37*pores-.12*rim;
  float youth=smoothstep(.06,.27,diffuseColor.g);
  diffuseColor.rgb*=1.+resolved*pigmentShift+vec3(.09,.03,.18)*underside;
  fernPass=blade*(.17+.095*youth+.05*rim)*max(.21,1.-.71*resolved*rib);
`;

const bladeRelief = /* glsl */ `
  normal=leafBump(normal,-vViewPosition,relief*.000034);
  roughnessFactor=mix(roughnessFactor,.46+.08*rim+.08*rib+.15*mottled+.06*underside,blade);
`;

export function fernMaterial(mesh) {
  mesh.material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec2 bladeUV; varying vec3 bladeSpace;\n' +
      shader.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nbladeUV=uv; bladeSpace=position;');
    shader.fragmentShader =
      'varying vec2 bladeUV; varying vec3 bladeSpace;\n' +
      shader.fragmentShader
        .replace(
          '#include <lights_physical_pars_fragment>',
          '#include <lights_physical_pars_fragment>\n' + throughBlade + foliageCells
        )
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + bladeGrain)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + bladeRelief)
        .replace(
          '#include <lights_physical_fragment>',
          `#include <lights_physical_fragment>
          // Neutral dielectric specular reflectance, F0 for a cuticle at IOR 1.42.
          material.specularColor = vec3(.0301);
          material.specularColorBlended = material.specularColor;`
        );
  };
  mesh.material.customProgramCacheKey = () => 'domoto-fern-sheet';
  return mesh;
}
