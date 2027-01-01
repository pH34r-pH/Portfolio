import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { finishPair, slopeGain } from './finishMips.js';

// The same two moments as the WebGPU finish filter. Hardware colour
// mipmaps cannot transport the unresolved normal spread into roughness.
const fragmentShader = /* glsl */ `
precision highp float;
precision highp sampler2D;
uniform sampler2D normals, finishes;
uniform int level;
uniform float gain;
layout(location = 0) out vec4 normalOut;
layout(location = 1) out vec4 finishOut;
void main() {
  ivec2 origin = 2 * ivec2(gl_FragCoord.xy);
  vec2 mean = vec2(0.);
  float energy = 0., alpha2 = 0.;
  for(int i = 0; i < 4; ++i) {
    ivec2 p = origin + ivec2(i & 1, i >> 1);
    vec3 n = texelFetch(normals,p,level).xyz * 2. - 1.;
    vec2 slope = n.xy / max(.25,n.z);
    float r = texelFetch(finishes,p,level).g;
    mean += .25 * slope;
    energy += .25 * dot(slope,slope);
    alpha2 += .25 * r*r*r*r;
  }
  float width = sqrt(sqrt(alpha2 + gain * max(0.,energy - dot(mean,mean))));
  normalOut = vec4(.5 + .5 * normalize(vec3(mean,1.)),1.);
  finishOut = vec4(vec3(width),1.);
}`;

function reduceLevels(renderer, target, quad, maps) {
  const camera = new THREE.Camera();
  const bounds = new THREE.Box2(new THREE.Vector2(), new THREE.Vector2());
  for (let size = target.width, level = 0; size >= 1; size /= 2, level++) {
    quad.material.uniforms.level.value = level;
    target.viewport.set(0, 0, size, size);
    renderer.setRenderTarget(target);
    renderer.render(quad, camera);
    bounds.max.set(size, size);
    for (let i = 0; i < 2; i++) {
      renderer.copyTextureToTexture(target.textures[i], maps[i], bounds, null, 0, level + 1);
    }
  }
}

// Reuse one pair of half-size scratch attachments for all levels. The
// original maps retain their ordinary mip storage, anisotropy and UVs.
export function filterGLFinish(renderer, normal, rough) {
  const key = finishPair(normal, rough);
  if (!key || !renderer.isWebGLRenderer) return;
  const size = normal.image.width / 2;
  const previous = renderer.getRenderTarget();
  const face = renderer.getActiveCubeFace();
  const mip = renderer.getActiveMipmapLevel();
  const target = new THREE.WebGLRenderTarget(size, size, { count: 2, depthBuffer: false });
  const material = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      normals: { value: normal }, finishes: { value: rough },
      level: { value: 0 }, gain: { value: slopeGain[key] },
    },
    vertexShader: 'in vec3 position; void main(){gl_Position=vec4(position,1.);}',
    fragmentShader,
    depthTest: false, depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  try {
    reduceLevels(renderer, target, quad, [normal, rough]);
  } finally {
    renderer.setRenderTarget(previous, face, mip);
    quad.geometry.dispose();
    material.dispose();
    target.dispose();
  }
}
