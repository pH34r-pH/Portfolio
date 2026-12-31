import { pigmentResponse } from './microRelief.js';
import { mineralGLSL, slateGLSL, SLATE_SPAN } from './mineralDetail.js';
import { FEED_X } from './weirJoinery.js';
import { dielectric } from './surfaceOptics.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// The top and the lid share a metre-scale scan. Keep the face cuts fixed
// while rolling a quarter-circle cutter around each boundary.
const chips = [
  [-0.582, 0.0048, 0.0012],
  [0.349, 0.007, 0.00175],
  [0.3567, 0.0006, 0.00042],
];

function perimeter(width, depth, z, radius, segments, flecks = []) {
  const x = width - radius,
    y = depth - radius;
  const ring = [];
  for (let i = 0; i < 4; i++) {
    const cx = i < 2 ? x : -x,
      cz = z + (i === 0 || i === 3 ? y : -y);
    for (let j = 0; j <= segments; j++) {
      const theta = ((i + j / segments) * Math.PI) / 2;
      const nx = Math.sin(theta),
        nz = Math.cos(theta);
      ring.push({ x: cx + radius * nx, z: cz + radius * nz, nx, nz });
    }
    // A short transition spreads the scan's turn over the adjacent flats.
    const end = ring.at(-1);
    const run = 2 * (i % 2 ? x : y);
    const along = (s, chip) =>
      ring.push({
        x: end.x + end.nz * s,
        z: end.z - end.nx * s,
        nx: end.nx,
        nz: end.nz,
        chip,
      });
    along(0.048);
    if (i === 3) {
      for (const [at, span, loss] of flecks) {
        for (const t of [-1, -0.68, -0.35, 0, 0.35, 0.68, 1]) {
          const fade = 1 - t * t;
          along(at + span * t - end.x, { depth: loss * fade * fade, slope: (-4 * loss * t * fade) / span });
        }
      }
    }
    along(run - 0.048);
  }
  return ring;
}

function tapBore() {
  return Array.from({ length: 48 }, (_, i) => {
    const theta = (i * Math.PI) / 24;
    const nx = Math.sin(theta),
      nz = Math.cos(theta);
    return { x: FEED_X + 0.02 * nx, z: 0.285 + 0.02 * nz, nx, nz };
  });
}

function addCaps(mesh, cuts) {
  // Use the GPU's precision before triangulation. Otherwise minute
  // sin(π) residuals on long straight edges create zero-area ears.
  const rings = cuts.map(({ ring }) => ring.map((p) => new THREE.Vector2(Math.fround(p.x), Math.fround(p.z))));
  const faces = THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1));
  const points = rings.flat();
  for (const side of [1, -1]) {
    const first = mesh.positions.length / 3;
    for (const { x, y: z } of points) {
      mesh.positions.push(x, side * mesh.h, z);
      mesh.normals.push(0, side, 0);
      mesh.uv.push(0.5 + x / SLATE_SPAN, 0.5 - (z + mesh.centre) / SLATE_SPAN);
    }
    for (const [a, b, c] of faces) {
      if (side > 0) mesh.index.push(first + a, first + c, first + b);
      else mesh.index.push(first + a, first + b, first + c);
    }
  }
}

// On the rolled edge, distance follows the arc, not the projected height.
// A 48 mm guide radius distributes distortion over the shoulder instead
// of squeezing the entire vertical scan around a 6 mm corner.
function addPoint(mesh, p, row, cut) {
  const { nx, nz, x, z, chip } = p;
  const { out, up, y, distance, damage } = row;
  const loss = chip ? chip.depth * damage : 0;
  const slope = chip ? chip.slope * damage * (0.65 * out + up) : 0;
  const scale = 1 / Math.sqrt(1 + slope * slope);
  mesh.positions.push(x + mesh.b * out * nx, y - loss, z + mesh.b * out * nz - 0.65 * loss);
  mesh.normals.push((out * nx + slope) * scale, up * scale, out * nz * scale);
  let dx = nx,
    dz = nz;
  if (cut.guide) {
    const [w, d, c] = cut.guide;
    dx = x - THREE.MathUtils.clamp(x, -w, w);
    dz = z - THREE.MathUtils.clamp(z - c, -d, d);
    const inv = 1 / Math.hypot(dx, dz);
    dx *= inv;
    dz *= inv;
  }
  const u = x + distance * dx,
    v = z + mesh.centre + distance * dz;
  mesh.uv.push(0.5 + u / SLATE_SPAN, 0.5 - v / SLATE_SPAN);
}

function addRim(mesh, cut, hole) {
  const { ring, steps } = cut;
  const sign = hole ? -1 : 1;
  const { h, b, index } = mesh;
  const count = ring.length;
  const rows = [];
  for (const side of [1, -1]) {
    for (let i = 0; i <= steps; i++) {
      const angle = ((side > 0 ? i : steps - i) * Math.PI) / (2 * steps);
      const up = side * Math.cos(angle),
        out = sign * Math.sin(angle);
      const y = side * (h - b) + b * up;
      const roll = side > 0 ? b * angle : 2 * (h - b) + b * (Math.PI - angle);
      // Unfold the internal cuts onto their waste side too. A negative
      // radius would collapse the UVs below the corners of the opening.
      rows.push({ up, out, y, distance: roll, damage: side > 0 ? out * out : 0 });
    }
    if (side > 0 && cut.chipped) {
      rows.push({ up: 0, out: 1, y: h - b - 0.003, distance: (b * Math.PI) / 2 + 0.003, damage: 0 });
    }
  }
  for (const [r, row] of rows.entries()) {
    const first = mesh.positions.length / 3;
    for (const p of ring) addPoint(mesh, p, row, cut);
    if (r === 0) continue;
    for (let i = 0; i < count; i++) {
      const a = first + i,
        b = first + ((i + 1) % count);
      if (hole) index.push(a - count, b - count, a, a, b - count, b);
      else index.push(a - count, a, b - count, a, b, b - count);
    }
  }
}

function cutStone(h, b, centre, cuts) {
  const mesh = { h, b, centre, positions: [], normals: [], uv: [], index: [] };
  addCaps(mesh, cuts);
  cuts.forEach((cut, i) => addRim(mesh, cut, i !== 0));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(mesh.positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(mesh.normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(mesh.uv, 2));
  geometry.setIndex(mesh.index);
  return geometry;
}

export function createSlab() {
  // Preserve the 34 mm through bore and the 1.04 x .16 m weir opening.
  // Spend the tighter chord tolerance on the sitter-facing silhouette.
  return cutStone(0.024, 0.003, 0, [
    {
      ring: perimeter(0.777, 0.41, 0.003, 0.006, 16, chips),
      steps: 12,
      guide: [0.729, 0.362, 0.003],
      chipped: true,
    },
    { ring: perimeter(0.523, 0.083, 0.285, 0.007, 8), steps: 5, guide: [0.475, 0.035, 0.285] },
    { ring: tapBore(), steps: 4 },
  ]);
}

export function createWeirLid() {
  return cutStone(0.004, 0.0015, 0.285, [
    { ring: perimeter(0.5335, 0.086, 0, 0.006, 12), steps: 8, guide: [0.4855, 0.038, 0] },
  ]);
}

// A few compressed crevices decode below the tangent plane. A honed
// surface cannot have inverted pits, which would sparkle in motion.
export function softenStoneNormals(shader, detail = '') {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <normal_fragment_maps>',
    `#include <normal_fragment_maps>
    #ifdef USE_NORMALMAP_TANGENTSPACE
      normal = normalize(tbn * vec3(mapN.xy, max(.56, mapN.z)));
      ${detail}
    #endif`
  );
}

// Most values in the slate roughness scan lie between .92 and .98.
// Retain the mineral boundaries at the same mip as the colour. Honing
// polishes exposed flakes, fine scratches interrupt the polish and oils
// fill the shallowest pits. The wet overlay has its own air/water interface.
const hone = /* glsl */ `
  #include <roughnessmap_fragment>
  vec2 wearUV = vMapUv * vec2(1., 2.) - vec2(0., .5);
  float wear = texture2D(uSlabWear, wearUV).r - 128./255.;
  vec3 averageSlate = texture2D(map,vMapUv,3.7).rgb;
  float micaReturn = sampledDiffuseColor.g / max(.007,averageSlate.g);
  float flats = smoothstep(.53,1.59,micaReturn);
  float honed = clamp(.51 + (.95-texelRoughness.g)*3.4 + .29*(flats-.5) - wear,0.,1.);
  vec4 grit = slateGrain(vMapUv,flats);
  float inclusion = slateSplit(vMapUv);
  grit.zw += inclusion*vec2(.48,.082);
  vec4 bed = slateBedding(vSlateLocal,vMapUv);
  roughnessFactor = clamp(roughnessFactor + .105*(.5-honed) + wear*.31 - grit.w - .19*bed.w,.215,.59);
  float wearTint = 1. + min(0., wear)*.26;
  const vec3 ground = vec3(.020,.023,.027);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuse*ground, .28)*wearTint*(1.+grit.z+bed.w);
  vec3 broadPigment = diffuse * mix(averageSlate,ground,.28)*wearTint;
`;

export function polishedStone(slate, wear) {
  const material = new THREE.MeshPhysicalMaterial({
    ...slate,
    normalScale: new THREE.Vector2(0.026, 0.026),
    color: new THREE.Color(0.69, 0.67, 0.64),
    roughness: 0.41,
    clearcoat: 0.045,
    clearcoatRoughness: 0.28,
  });
  material.userData.slabWear = wear;
  material.onBeforeCompile = (shader) => {
    const varying = 'varying vec3 vSlateLocal;\n';
    shader.vertexShader =
      varying +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvSlateLocal = position;'
      );
    softenStoneNormals(
      shader,
      `
      normal = normalize(normal + tbn * vec3(grit.xy,0.) - mat3(viewMatrix)*bed.xyz);
    `
    );
    shader.uniforms.uSlabWear = { value: wear };
    const source =
      varying +
      mineralGLSL +
      'uniform sampler2D uSlabWear;\n' +
      shader.fragmentShader
        .replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\n' + slateGLSL)
        .replace('#include <roughnessmap_fragment>', hone);
    shader.fragmentShader = dielectric(
      pigmentResponse(source),
      'mix(.029,.041,honed)*(1.+grit.w)',
      `
      #ifdef USE_CLEARCOAT
        material.clearcoat *= .24 + 1.22*honed;
        material.clearcoatRoughness = clamp(material.clearcoatRoughness+.12*(.5-honed),.18,1.);
      #endif
    `
    );
  };
  material.customProgramCacheKey = () => 'honed-slate-minerals';
  return material;
}
