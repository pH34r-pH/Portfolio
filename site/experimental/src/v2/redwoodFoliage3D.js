// Keeled 3D needles and lighter folded ridges share the same outlines.
// The sprig transforms, bend and pigment remain stable as depth changes.
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

const V4_BASE = new URL('../../assets/v4/', import.meta.url).href;

/**
 * Builds ONE of 4 genuinely distinct organic 3D solid-needle Coast Redwood sprig archetypes:
 *  - Archetype 0: Asymmetric Mature Flat Comb (varied needle lengths 0.60x-1.40x, irregular gaps & twist)
 *  - Archetype 1: Wild Forked Growing Shoot (Y-branching twin tip with tender bright chartreuse growth)
 *  - Archetype 2: Gnarled Wind-Swept Compact Spur (curled tousled older needles + occasional dry copper needle)
 *  - Archetype 3: Sparse Irregular Interior Twig (crooked woody rachis with scattered uneven needles)
 *
 * Vertex color channels encode:
 *   R = freshness (0.06 deep mature forest -> 0.96 bright spring tip; > 1.05 flags aged copper winter needle!)
 *   G = dorsal/ventral keel shading (0.56 underside -> 1.0 glossy upper midrib)
 *   B = woody stem mask (1.0 on rachis twig, 0.0 on evergreen needles)
 */
function createSprigArchetypeGeometry(archId) {
  const positions = [];
  const colors = [];
  const indices = [];
  const folded = [];
  const anatomy = [];

  let seed = (1391960 + archId * 7919) >>> 0;
  function rand() {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function rRange(lo, hi) {
    return lo + rand() * (hi - lo);
  }

  function pushVert(x, y, z, r, g, b) {
    const idx = positions.length / 3;
    positions.push(x, y, z);
    colors.push(r, g, b);
    if (b === 1) anatomy.push(0, -1);
    return idx;
  }

  function pushTri(a, b, c) {
    indices.push(a, b, c);
  }

  const bendX = rRange(-0.085, 0.085);
  const droopY = 0.14 + rRange(-0.05, 0.12);
  const archY = 0.065 + rRange(-0.025, 0.04);
  const wobbleFreq = rRange(1.0, 1.85);
  const wobbleAmp = archId === 3 ? 0.042 : 0.022;

  function spinePoint(t, forkSide = 0.0) {
    const z = t;
    const x =
      Math.sin(t * Math.PI * wobbleFreq) * wobbleAmp +
      t * t * bendX +
      forkSide * Math.max(0.0, t - 0.42) * 0.48;
    const y = Math.sin(t * Math.PI) * archY - t * t * droopY;
    return [x, y, z];
  }

  const sprig = { pushVert, pushTri, folded, anatomy, spinePoint, rand, rRange };
  if (archId === 1) {
    addStemBranch(sprig, 0.0, 0.46, 0.0, 0.023);
    addStemBranch(sprig, 0.42, 0.94, -0.45, 0.015);
    addStemBranch(sprig, 0.42, 0.92, 0.45, 0.014);
  } else {
    addStemBranch(sprig, 0.0, 0.94, 0.0, archId === 2 ? 0.024 : 0.021);
  }

  populateSprig(sprig, archId);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('aBlade', new THREE.Float32BufferAttribute(anatomy, 2));
  geo.userData.folded = new Uint16Array(folded);
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function populateSprig(sprig, archId) {
  const { spinePoint, rRange } = sprig;
  // Two ranks with occasional missing or copper-coloured needles.
  const pairs = [12, 10, 11, 8][archId];
  for (let i = 0; i < pairs; i++) {
    const tRaw = 0.06 + (i / Math.max(1, pairs - 1)) * 0.85 + rRange(-0.032, 0.032);
    const t = Math.max(0.05, Math.min(0.94, tRaw));
    const forks = archId === 1 && t > 0.45 ? [-0.45, 0.45] : [0.0];
    for (const fb of forks) {
      const env = Math.pow(Math.sin(Math.min(0.95, Math.max(0.08, t)) * Math.PI), 0.46);
      addNeedlePair(sprig, archId, i, t, fb, env, spinePoint(t, fb));
    }
  }
  for (const fb of archId === 1 ? [-0.45, 0.45] : [0]) {
    const tip = spinePoint(0.93, fb);
    for (const side of [-1, 1]) {
      const d = [side * 0.22 + fb * 0.35 + rRange(-0.1, 0.1), rRange(0.0, 0.22), 0.96];
      const length = side < 0 ? rRange(0.16, 0.28) : rRange(0.15, 0.26);
      const width = rRange(0.017, 0.026);
      const curve = [rRange(-0.2, 0.2), 0.03, rRange(-0.04, 0.04)];
      addNeedle(sprig, tip, d, [length, width, 0.013], side < 0 ? 0.94 : 0.96, curve);
    }
  }
}

function addStemBranch(sprig, tStart, tEnd, forkSide, rBase) {
  const { pushVert, pushTri, folded, spinePoint } = sprig;
  const segs = 5;
  const rings = [];
  for (let i = 0; i <= segs; i++) {
    const f = i / segs;
    const t = tStart + (tEnd - tStart) * f;
    const [sx, sy, sz] = spinePoint(t, forkSide);
    const rad = rBase * (1.0 - f * 0.68);
    const r = 0.22 + t * 0.48;
    rings.push([
      pushVert(sx, sy + rad, sz, r, 0.95, 1.0),
      pushVert(sx + rad, sy, sz, r, 0.78, 1.0),
      pushVert(sx, sy - rad, sz, r, 0.55, 1.0),
      pushVert(sx - rad, sy, sz, r, 0.78, 1.0),
    ]);
  }
  for (let i = 0; i < segs; i++) {
    const r0 = rings[i],
      r1 = rings[i + 1];
    for (let s = 0; s < 4; s++) {
      const sn = (s + 1) % 4;
      pushTri(r0[s], r1[sn], r0[sn]);
      pushTri(r0[s], r1[s], r1[sn]);
      if (s === 0 || s === 3) folded.push(r0[s], r1[sn], r0[sn], r0[s], r1[s], r1[sn]);
    }
  }
  const tip = pushVert(...spinePoint(tEnd + 0.024, forkSide), 0.8, 0.92, 1.0);
  const last = rings[rings.length - 1];
  for (let s = 0; s < 4; s++) {
    pushTri(last[s], tip, last[(s + 1) % 4]);
    if (s === 0 || s === 3) folded.push(last[s], tip, last[(s + 1) % 4]);
  }
}

function rolledFrame(axis, rollRad) {
  const [dx, dy, dz] = axis;
  const dLen = Math.hypot(dx, dy, dz) || 1.0;
  const fx = dx / dLen,
    fy = dy / dLen,
    fz = dz / dLen;
  let rx = fz,
    ry = 0,
    rz = -fx;
  const rLen = Math.hypot(rx, ry, rz) || 1.0;
  rx /= rLen;
  rz /= rLen;
  const ux = fy * rz - fz * ry;
  const uy = fz * rx - fx * rz;
  const uz = fx * ry - fy * rx;
  const cr = Math.cos(rollRad),
    sr = Math.sin(rollRad);
  const rx2 = rx * cr + ux * sr,
    ry2 = ry * cr + uy * sr,
    rz2 = rz * cr + uz * sr;
  const ux2 = -rx * sr + ux * cr,
    uy2 = -ry * sr + uy * cr,
    uz2 = -rz * sr + uz * cr;

  return [fx, fy, fz, rx2, ry2, rz2, ux2, uy2, uz2];
}

// Two four-sided sections taper from the stem to a single pointed apex.
function addNeedle(sprig, origin, axis, dimensions, freshness, curve) {
  const [ox, oy, oz] = origin;
  const [len, halfW, halfThick] = dimensions;
  const [rollRad, curveBow, curveLat] = curve;
  const { pushVert, pushTri, anatomy, folded, rRange } = sprig;
  const [fx, fy, fz, rx2, ry2, rz2, ux2, uy2, uz2] = rolledFrame(axis, rollRad);
  const midFrac = 0.55 + rRange(-0.08, 0.08);
  const bX = ox,
    bY = oy,
    bZ = oz;
  const mX = ox + fx * (len * midFrac) + ux2 * (len * curveBow) + rx2 * (len * curveLat * 0.45);
  const mY = oy + fy * (len * midFrac) + uy2 * (len * curveBow) + ry2 * (len * curveLat * 0.45);
  const mZ = oz + fz * (len * midFrac) + uz2 * (len * curveBow) + rz2 * (len * curveLat * 0.45);
  const tX = ox + fx * len + ux2 * (len * curveBow * 0.25) + rx2 * (len * curveLat);
  const tY = oy + fy * len + uy2 * (len * curveBow * 0.25) + ry2 * (len * curveLat);
  const tZ = oz + fz * len + uz2 * (len * curveBow * 0.25) + rz2 * (len * curveLat);

  const isCopper = freshness > 1.05;
  const fBase = isCopper ? 1.25 : Math.max(0.05, freshness * 0.62);
  const fMid = isCopper ? 1.25 : Math.min(1.0, freshness * 0.9 + 0.06);
  const fTip = isCopper ? 1.25 : Math.min(1.0, freshness * 1.05 + 0.14);

  const bw = halfW * 0.57;
  const bt = halfThick * 0.85;
  const bRing = [
    pushVert(bX + ux2 * bt, bY + uy2 * bt, bZ + uz2 * bt, fBase, 0.94, 0.0),
    pushVert(bX + rx2 * bw, bY + ry2 * bw, bZ + rz2 * bw, fBase, 0.78, 0.0),
    pushVert(bX - ux2 * bt * 0.7, bY - uy2 * bt * 0.7, bZ - uz2 * bt * 0.7, fBase, 0.56, 0.0),
    pushVert(bX - rx2 * bw, bY - ry2 * bw, bZ - rz2 * bw, fBase, 0.78, 0.0),
  ];
  const mRing = [
    pushVert(mX + ux2 * halfThick, mY + uy2 * halfThick, mZ + uz2 * halfThick, fMid, 1.0, 0.0),
    pushVert(mX + rx2 * halfW, mY + ry2 * halfW, mZ + rz2 * halfW, fMid, 0.84, 0.0),
    pushVert(
      mX - ux2 * halfThick * 0.75,
      mY - uy2 * halfThick * 0.75,
      mZ - uz2 * halfThick * 0.75,
      fMid,
      0.58,
      0.0
    ),
    pushVert(mX - rx2 * halfW, mY - ry2 * halfW, mZ - rz2 * halfW, fMid, 0.84, 0.0),
  ];
  const vTip = pushVert(tX, tY, tZ, fTip, 0.96, 0.0);
  // Signed distance from the midrib, followed by distance along the blade.
  anatomy.push(0, 0, 1, 0, 0, 0, -1, 0, 0, midFrac, 1, midFrac, 0, midFrac, -1, midFrac, 0, 1);

  for (let s = 0; s < 4; s++) {
    const sn = (s + 1) % 4;
    pushTri(bRing[s], mRing[s], mRing[sn]);
    pushTri(bRing[s], mRing[sn], bRing[sn]);
    pushTri(mRing[s], vTip, mRing[sn]);
    if (s === 0 || s === 3) {
      folded.push(bRing[s], mRing[s], mRing[sn], bRing[s], mRing[sn], bRing[sn], mRing[s], vTip, mRing[sn]);
    }
  }
}

function addNeedlePair(sprig, archId, i, t, fb, env, base) {
  const [sx, sy, sz] = base;
  const { rand, rRange } = sprig;
  for (const side of [-1, 1]) {
    // Real biological gaps (missing/broken/unevenly spaced needles!)
    if (archId === 3 && rand() < 0.26) continue;
    if (archId === 0 && rand() < 0.09) continue;

    // Wide organic variation in splay angle, upward/downward pitch, needle length, width, and curve!
    const splayRad = side * (1.06 - t * 0.46 + rRange(-0.26, 0.26)) + fb * 0.3;
    const pitchY = 0.12 - t * 0.1 + rRange(-0.28, 0.3);
    const dx = Math.sin(splayRad);
    const dz = Math.cos(splayRad);
    const lenVar = rRange(0.58, 1.44) * (archId === 2 ? 0.84 : 1.0);
    const widVar = rRange(0.72, 1.36);
    const nLen = (0.22 + 0.26 * env) * lenVar;
    const nHalfW = (0.016 + 0.010 * env) * widVar;
    const nHalfT = (0.006 + 0.003 * env) * rRange(0.78, 1.28);

    // Occasional weathered dry copper-brown winter needle near base of gnarled spurs!
    const isCopper = archId === 2 && i < 3 && rand() < 0.24;
    const fresh = isCopper ? 1.25 : Math.min(1.0, Math.max(0.04, t * 0.78 + 0.1 + rRange(-0.18, 0.2)));
    const roll = side * rRange(-0.24, 0.54);
    const bow = rRange(-0.035, 0.085);
    const lat = rRange(-0.065, 0.065);
    addNeedle(sprig, [sx + side * 0.008, sy, sz], [dx, pitchY, dz], [nLen, nHalfW, nHalfT], fresh, [
      roll,
      bow,
      lat,
    ]);
  }
}

/**
 * Physically based Coast Redwood botanical shader with per-instance organic vertex warping (`aSprigSeed`),
 * authentic Domoto #139 emerald + chartreuse + weathered winter-copper spectrum, restrained waxy cuticle
 * specular, Lagarde specular occlusion, and spectral chlorophyll backlit SSS!
 */
function createTrue3DNeedleMaterial(sharedUniforms) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.56,
    metalness: 0.0,
    clearcoat: 0.08,
    clearcoatRoughness: 0.36,
    sheen: 0.06,
    sheenRoughness: 0.74,
    sheenColor: new THREE.Color('#34581e'),
    envMapIntensity: 0.26,
    vertexColors: true,
    side: THREE.FrontSide,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCyclesDay = sharedUniforms.uCyclesDay;
    shader.uniforms.uCyclesTwilight = sharedUniforms.uCyclesTwilight;
    shader.uniforms.uCyclesLightning = sharedUniforms.uCyclesLightning;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aSprigAO;
        attribute float aSprigHue;
        attribute float aSprigSeed;
        varying float vSprigAO;
        varying float vSprigHue;
        varying vec3 vNeedleWorldPos;
        varying vec3 vNeedleWorldNorm;
        varying vec3 vNeedleMeta;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vSprigAO = aSprigAO;
        vSprigHue = aSprigHue;
        vNeedleMeta = color;
        // V10 Per-Instance Biological Micro-Warping: bends, droops, and twists EVERY sprig uniquely
        // so zero two needle sprays ever share identical silhouette or orientation!
        float zProg = clamp(transformed.z, 0.0, 1.2);
        float sA = sin(aSprigSeed * 62.8318);
        float sB = cos(aSprigSeed * 43.173);
        float sC = sin(aSprigSeed * 91.412 + transformed.z * 7.5 + transformed.x * 9.0);
        transformed.x += (zProg * zProg) * sA * 0.14 + sC * 0.018 * zProg;
        transformed.y += (zProg * zProg) * sB * 0.12 - abs(transformed.x) * (0.06 * sA);
        // Subtle axial twist along the shoot
        float tw = zProg * sB * 0.34;
        float ct = cos(tw), st = sin(tw);
        vec2 rxy = vec2(transformed.x * ct - transformed.y * st, transformed.x * st + transformed.y * ct);
        transformed.xy = rxy;

        vec4 instWPos = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        vNeedleWorldPos = instWPos.xyz;
        vNeedleWorldNorm = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uCyclesDay;
        uniform float uCyclesTwilight;
        uniform float uCyclesLightning;
        varying float vSprigAO;
        varying float vSprigHue;
        varying vec3 vNeedleWorldPos;
        varying vec3 vNeedleWorldNorm;
        varying vec3 vNeedleMeta;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float freshness = vNeedleMeta.r;
        float keelShade = vNeedleMeta.g;
        float isWoodStem = vNeedleMeta.b;

        // Mature deep Pacific pine-emerald -> luminous chartreuse-emerald new spring growth tips (matched to Domoto #139!)
        vec3 matureDark = mix(vec3(0.016, 0.062, 0.016), vec3(0.026, 0.082, 0.019), vSprigHue);
        vec3 sunlitMid  = mix(vec3(0.052, 0.158, 0.028), vec3(0.095, 0.215, 0.034), vSprigHue);
        vec3 freshTip   = mix(vec3(0.145, 0.285, 0.042), vec3(0.215, 0.355, 0.052), vSprigHue);

        vec3 needleCol = mix(matureDark, sunlitMid, smoothstep(0.05, 0.62, freshness));
        needleCol = mix(needleCol, freshTip, smoothstep(0.58, 0.98, freshness));
        // Occasional authentic dried copper-bronze winter needle tucked inside gnarled spurs!
        if (freshness > 1.05) {
          needleCol = mix(vec3(0.19, 0.105, 0.038), vec3(0.25, 0.145, 0.052), vSprigHue);
        }
        float underMask = clamp(1.0 - keelShade * 1.25, 0.0, 1.0);
        needleCol = mix(needleCol, needleCol * vec3(0.74, 0.88, 0.86), underMask * 0.38);
        needleCol *= mix(0.66, 1.12, keelShade);

        vec3 stemCol = mix(vec3(0.14, 0.075, 0.042), vec3(0.12, 0.14, 0.052), min(freshness, 1.0));
        diffuseColor.rgb = mix(needleCol * vec3(.53, .61, .76), stemCol, isWoodStem);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float isDry = step(1.05, vNeedleMeta.r);
        float nRough = mix(mix(0.60, 0.46, clamp(vNeedleMeta.r, 0.0, 1.0)), 0.86, isDry);
        roughnessFactor = mix(nRough, 0.88, vNeedleMeta.b);`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float ao = clamp(vSprigAO, 0.12, 1.0);
        float aoSq = ao * ao;
        vec3 nightAmb = vec3(0.24, 0.20, 0.15) * (0.48 + 0.52 * ao);
        vec3 dayAmb   = vec3(0.78, 0.86, 0.94) * (0.36 + 0.64 * ao);
        vec3 ambIrrad = mix(nightAmb, dayAmb, uCyclesDay);
        vec3 twiTint  = mix(vec3(1.0), vec3(1.18, 0.88, 0.70), uCyclesTwilight * 0.65);
        ambIrrad = ambIrrad * twiTint + vec3(0.28, 0.38, 0.58) * uCyclesLightning * 0.42;

        float upWrap = 0.55 + 0.45 * clamp(vNeedleWorldNorm.y, -1.0, 1.0);
        reflectedLight.indirectDiffuse = diffuseColor.rgb * ambIrrad * ao * upWrap * 0.95;

        vec3 vDir = normalize(cameraPosition - vNeedleWorldPos);
        float ndotv = clamp(dot(vNeedleWorldNorm, vDir), 0.0, 1.0);
        float specOcc = clamp(pow(ndotv + ao, exp2(-16.0 * roughnessFactor - 1.0)) - 1.0 + ao, 0.0, 1.0);
        reflectedLight.indirectSpecular *= specOcc * mix(0.22, 1.0, ao);
        reflectedLight.directDiffuse *= mix(0.22, 1.0, aoSq);
        reflectedLight.directSpecular *= mix(0.14, 1.0, ao);

        // Spectral Chlorophyll Translucent Subsurface Scattering (backlit emerald-gold glow!)
        if (vNeedleMeta.b < 0.5 && vNeedleMeta.r < 1.05) {
          vec3 winL  = normalize(vec3(0.12, 0.46, -1.0));
          vec3 lampL = normalize(vec3(-1.24, 1.18, -0.18) - vNeedleWorldPos);
          float backWin  = pow(clamp(dot(vDir, -winL + vNeedleWorldNorm * 0.32), 0.0, 1.0), 2.6);
          float backLamp = pow(clamp(dot(vDir, -lampL + vNeedleWorldNorm * 0.32), 0.0, 1.0), 2.8);
          float thinMask = (0.35 + 0.65 * vNeedleMeta.r) * smoothstep(0.22, 0.88, ao);
          vec3 chloroSpectrum = vec3(0.42, 0.86, 0.14);
          vec3 sssWin  = chloroSpectrum * backWin  * (0.16 + 0.88 * uCyclesDay) * 0.44;
          vec3 sssLamp = chloroSpectrum * vec3(1.18, 0.90, 0.55) * backLamp * mix(0.68, 0.18, uCyclesDay) * 0.38;
          reflectedLight.indirectDiffuse += diffuseColor.rgb * (sssWin + sssLamp) * thinMask;
        }`
      );
  };
  mat.customProgramCacheKey = () => 'v10-true3d-redwood-4archetype-pbr';
  return mat;
}

/**
 * Loads `redwood_sprigs.bin` (14 floats/sprig: pos, quat, scale, ao, hue, archetype, seed)
 * and builds 4 GPU-instanced true-3D solid Coast Redwood foliage archetype batches!
 */
export async function loadTrue3DRedwoodFoliage(sharedUniforms, onLayout, material, pause) {
  const res = await fetch(V4_BASE + 'redwood_sprigs.bin');
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} loading redwood_sprigs.bin`);
  }
  const buf = await res.arrayBuffer();
  const data = new Float32Array(buf);
  return makeSprigs(data, material ?? createTrue3DNeedleMaterial(sharedUniforms), pause, onLayout);
}

export async function makeSprigs(data, mat, pause, onLayout) {
  const STRIDE = data.length % 14 === 0 ? 14 : 12;
  const totalCount = Math.floor(data.length / STRIDE);
  if (totalCount <= 0) return null;

  if (STRIDE === 14) onLayout?.(data);

  // Partition sprigs into 4 biological archetype buckets
  const buckets = [[], [], [], []];
  for (let i = 0; i < totalCount; i++) {
    const o = i * STRIDE;
    const archId = STRIDE === 14 ? Math.max(0, Math.min(3, Math.round(data[o + 12]))) : i % 4;
    buckets[archId].push(o);
  }

  const foliageGroup = new THREE.Group();
  foliageGroup.name = 'Redwood_True3DNeedles_4Archetypes';

  const dummyPos = new THREE.Vector3();
  const dummyQuat = new THREE.Quaternion();
  const dummyScale = new THREE.Vector3();
  const mat4 = new THREE.Matrix4();

  for (let archId = 0; archId < 4; archId++) {
    const offsets = buckets[archId];
    if (offsets.length === 0) continue;

    const geo = createSprigArchetypeGeometry(archId);
    const aoArr = new Float32Array(offsets.length);
    const hueArr = new Float32Array(offsets.length);
    const seedArr = new Float32Array(offsets.length);
    geo.setAttribute('aSprigAO', new THREE.InstancedBufferAttribute(aoArr, 1));
    geo.setAttribute('aSprigHue', new THREE.InstancedBufferAttribute(hueArr, 1));
    geo.setAttribute('aSprigSeed', new THREE.InstancedBufferAttribute(seedArr, 1));

    const inst = new THREE.InstancedMesh(geo, mat, offsets.length);
    inst.name = `Redwood_3DArchetype_${archId}`;
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.frustumCulled = false;

    for (let k = 0; k < offsets.length; k++) {
      const o = offsets[k];
      dummyPos.set(data[o], data[o + 1], data[o + 2]);
      dummyQuat.set(data[o + 3], data[o + 4], data[o + 5], data[o + 6]).normalize();
      dummyScale.set(data[o + 7], data[o + 8], data[o + 9]);
      mat4.compose(dummyPos, dummyQuat, dummyScale);
      inst.setMatrixAt(k, mat4);
      aoArr[k] = data[o + 10];
      hueArr[k] = data[o + 11];
      seedArr[k] = STRIDE === 14 ? data[o + 13] : (k * 0.6180339887) % 1.0;
    }
    inst.instanceMatrix.needsUpdate = true;
    geo.attributes.aSprigAO.needsUpdate = true;
    geo.attributes.aSprigHue.needsUpdate = true;
    geo.attributes.aSprigSeed.needsUpdate = true;
    inst.computeBoundingSphere();
    foliageGroup.add(inst);
    if (offsets.length > 256) await pause?.();
  }
  return foliageGroup;
}
