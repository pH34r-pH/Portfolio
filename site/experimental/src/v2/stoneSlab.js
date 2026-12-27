import { pigmentResponse } from './microRelief.js';
import { mineralGLSL, slateGLSL, SLATE_SPAN } from './mineralDetail.js';
import { FEED_X } from './weirJoinery.js';
import { dielectric } from './surfaceOptics.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// All cuts use the same coordinate system, including the separate sliding
// lid. The scan covers 1.68 x 1.68 m, leaving no full repeats on the table.
const scanSize = SLATE_SPAN;
const halfThickness = 0.024;

export function mapStone(geometry, height, offsetZ = 0) {
  const { position, normal, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    // Unfold vertical edges into the continuation of the top face instead
    // of pinching the whole map into the height of a 48 mm slab.
    const drop = height - position.getY(i);
    const u = position.getX(i) + drop * normal.getX(i);
    const v = position.getZ(i) + drop * normal.getZ(i) + offsetZ;
    uv.setXY(i, 0.5 + u / scanSize, 0.5 - v / scanSize);
  }
  uv.needsUpdate = true;
  return geometry;
}

function roundedPath(shape, left, right, bottom, top, radius, flecks = []) {
  const r = radius;
  shape.moveTo(left + r, bottom);
  for (const [x, width] of flecks) {
    for (const t of [-1, -0.46, 0, 0.35, 1]) shape.lineTo(x + width * t, bottom);
  }
  shape.lineTo(right - r, bottom);
  shape.absarc(right - r, bottom + r, r, -Math.PI / 2, 0);
  shape.lineTo(right, top - r);
  shape.absarc(right - r, top - r, r, 0, Math.PI / 2);
  shape.lineTo(left + r, top);
  shape.absarc(left + r, top - r, r, Math.PI / 2, Math.PI);
  shape.lineTo(left, bottom + r);
  shape.absarc(left + r, bottom + r, r, Math.PI, Math.PI * 1.5);
  shape.closePath();
  return shape;
}

export function createSlab() {
  // One continuous solid around the weir. ExtrudeGeometry grows the outside
  // by the bevel radius and contracts the cutout by the same amount.
  const bevel = 0.003;
  const flecks = [
    [-0.582, 0.0048, 0.0012],
    [0.349, 0.007, 0.00175],
    [0.3567, 0.0006, 0.00042],
  ];
  const shape = roundedPath(new THREE.Shape(), -0.777, 0.777, -0.413, 0.407, 0.006, flecks);
  shape.holes.push(roundedPath(new THREE.Path(), -0.523, 0.523, -0.368, -0.202, 0.007));
  // 34 mm through the stone (30–43 mm rough-in range). The 3 mm
  // eased edge stays inside the 45 mm underside seal.
  const feed = new THREE.EllipseCurve(FEED_X, -.285, .020, .020);
  shape.holes.push(new THREE.Path(feed.getPoints(24)));
  const stone = cutStone(shape, halfThickness, bevel, 0);
  // Two small conchoidal chips catch light on the sitter's edge. Only
  // deform the bevel, leaving the work surface completely planar.
  const p = stone.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getZ(i) < 0.4131 || p.getY(i) < 0.02099) continue;
    for (const [x, width, depth] of flecks) {
      const t = (p.getX(i) - x) / width;
      if (Math.abs(t) >= 1) continue;
      const flake = depth * (1 - t * t) * (t < 0 ? 0.66 : 1);
      p.setZ(i, p.getZ(i) - flake * 0.65);
      p.setY(i, p.getY(i) - flake);
    }
  }
  stone.computeVertexNormals();
  return stone;
}

// The removable lid sits on the 5 mm titanium rim. Its eased corners
// leave the adjacent brass graduations uncovered.
export function createWeirLid() {
  const shape = roundedPath(new THREE.Shape(), -0.5335, 0.5335, -0.086, 0.086, 0.006);
  return cutStone(shape, 0.004, 0.0015, 0.285);
}

function cutStone(shape, halfHeight, bevel, centre) {
  const depth = 2 * (halfHeight - bevel);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelSegments: 3,
    bevelThickness: bevel,
    bevelSize: bevel,
    curveSegments: 4,
  });
  geometry.translate(0, 0, -depth / 2);
  geometry.rotateX(-Math.PI / 2);
  return mapStone(geometry, halfHeight, centre);
}

// A few compressed crevices decode below the tangent plane. A honed
// surface cannot have inverted pits, which would sparkle in motion.
export function softenStoneNormals(shader, detail='') {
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
  roughnessFactor = clamp(roughnessFactor + .105*(.5-honed) + wear*.31 - grit.w,.215,.59);
  float wearTint = 1. + min(0., wear)*.26;
  const vec3 ground = vec3(.020,.023,.027);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuse*ground, .28)*wearTint*(1.+grit.z);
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
    softenStoneNormals(shader, 'normal = normalize(normal + tbn * vec3(grit.xy,0.));');
    shader.uniforms.uSlabWear = { value: wear };
    const source = mineralGLSL + slateGLSL + 'uniform sampler2D uSlabWear;\n' +
      shader.fragmentShader.replace('#include <roughnessmap_fragment>', hone);
    shader.fragmentShader = dielectric(pigmentResponse(source), 'mix(.029,.041,honed)*(1.+grit.w)', `
      #ifdef USE_CLEARCOAT
        material.clearcoat *= .24 + 1.22*honed;
        material.clearcoatRoughness = clamp(material.clearcoatRoughness+.12*(.5-honed),.18,1.);
      #endif
    `);
  };
  material.customProgramCacheKey = () => 'honed-slate-minerals';
  return material;
}
