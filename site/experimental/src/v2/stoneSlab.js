import { pigmentResponse } from './microRelief.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// All cuts use the same coordinate system, including the separate sliding
// lid. The scan covers 1.68 x 1.68 m, leaving no full repeats on the table.
const scanSize = 1.68;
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

function roundedPath(shape, left, right, bottom, top, radius) {
  const r = radius;
  shape.moveTo(left + r, bottom);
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
  const shape = roundedPath(new THREE.Shape(), -0.777, 0.777, -0.413, 0.407, 0.006);
  shape.holes.push(roundedPath(new THREE.Path(), -0.523, 0.523, -0.368, -0.202, 0.007));
  const depth = 2 * (halfThickness - bevel);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelSegments: 3,
    bevelThickness: bevel,
    bevelSize: bevel,
    curveSegments: 4,
  });
  geometry.translate(0, 0, -depth / 2);
  geometry.rotateX(-Math.PI / 2);
  return mapStone(geometry, halfThickness);
}

// A few compressed crevices decode below the tangent plane. A honed
// surface cannot have inverted pits, which would sparkle in motion.
export function softenStoneNormals(shader) {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <normal_fragment_maps>',
    `#include <normal_fragment_maps>
    #ifdef USE_NORMALMAP_TANGENTSPACE
      normal = normalize(tbn * vec3(mapN.xy, max(.56, mapN.z)));
    #endif`
  );
}

export function polishedStone(slate, wear) {
  const material = new THREE.MeshPhysicalMaterial({
    ...slate,
    normalScale: new THREE.Vector2(0.026, 0.026),
    color: new THREE.Color(0.69, 0.67, 0.64),
    roughness: 0.41,
    clearcoat: 0.045,
    clearcoatRoughness: 0.28,
  });
  material.onBeforeCompile = (shader) => {
    softenStoneNormals(shader);
    shader.uniforms.uSlabWear = { value: wear };
    shader.fragmentShader =
      'uniform sampler2D uSlabWear;\n' +
      shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
      vec2 wearUV = vMapUv * vec2(1., 2.) - vec2(0., .5);
      float wear = texture2D(uSlabWear, wearUV).r - .5;
      roughnessFactor = clamp(roughnessFactor + wear * .37, .23, .52);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * vec3(.020, .023, .027), .28);
      float wearTint = 1. + min(0., wear) * .26;
      diffuseColor.rgb *= wearTint;
      vec3 broadPigment = diffuse * mix(texture2D(map,vMapUv,3.7).rgb,vec3(.020,.023,.027),.28)*wearTint;`
      );
    shader.fragmentShader = pigmentResponse(shader.fragmentShader);
  };
  material.customProgramCacheKey = () => 'v18-honed-slate';
  return material;
}
