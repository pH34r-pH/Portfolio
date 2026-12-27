import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// One packed map for all rows. Use the same tight-frustum trigger as the
// printed jackets. Until the image arrives both renderers retain the
// procedural stock, including metallic blocking and the embossed titles.
export function coverStock() {
  const map = new THREE.Texture();
  map.name = 'NVIDIA SimReady / book C01 board finish';
  map.anisotropy = 4;
  // Positive V follows the unfolded scan down the image. This convention
  // keeps its tangent Y component aligned with the source's flipped V.
  map.flipY = false;
  let requested = false;
  function load() {
    if (requested) return;
    requested = true;
    const url = new URL('../../assets/v4/simready-binding.webp', import.meta.url);
    new THREE.ImageLoader().load(url.href, (image) => {
      map.image = image;
      map.needsUpdate = true;
    });
  }
  return {map,load};
}

// Unfold both cover boards around the centre strip, matching the actual
// shoulder in bookGeometry. Each edition turns the sheet and shifts the
// interior grain slightly while keeping the rubbed edges on the trim.
export const coverGLSL = /* glsl */ `
// Keep the exposed paper, abrasions and spine wear at the same age as
// the stock mixed in bookGeometry. Dims.w packs the depth after the seed.
float bindingAge(float encoded) {
  return fract((floor(encoded)*97.+29.)/251.);
}
float cutEdge(vec3 point, vec4 dims) {
  // Paper yellows at the exposed edge and collects dust on the head.
  float fore=fract(dims.w)*512.+point.z;
  float head=dims.y-point.y;
  return max(1.-smoothstep(.8,18.,fore),.68*(1.-smoothstep(2.,10.,head)));
}
vec2 editionUV(vec3 point, vec4 dims, float face) {
  float seed=floor(dims.w);
  float depth=fract(dims.w)*512.;
  float shoulder=3.2+.062*dims.x;
  float run=clamp((-point.z-shoulder)/(depth-shoulder),0.,1.);
  float spine=.076*point.x/dims.x;
  float board=sign(point.x)*(.038+.458*run);
  float y=point.y/dims.y;
  float warp=(fract(seed*.618)-.5)*.38*y*(1.-y);
  vec2 chart=vec2(y-.5+warp,mix(spine,board,step(.5,face)));
  vec2 flip=step(vec2(.5),fract(seed*vec2(.137,.311)))*2.-1.;
  return clamp(.5+flip*chart,vec2(.002),vec2(.998));
}
`;

export const coverWGSL = coverGLSL
  .replace('float bindingAge(float encoded)', 'fn bindingAge(encoded:f32)->f32')
  .replace('float cutEdge(vec3 point, vec4 dims)', 'fn cutEdge(point:vec3f,dims:vec4f)->f32')
  .replace('vec2 editionUV(vec3 point, vec4 dims, float face)', 'fn editionUV(point:vec3f,dims:vec4f,face:f32)->vec2f')
  .replace(/\b(?:float|vec2) (\w+)=/g, 'let $1=')
  .replace(/\bvec2\(/g, 'vec2f(');
