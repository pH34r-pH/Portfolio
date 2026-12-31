import * as THREE from 'three';
import { activeLighting, microRelief } from './microRelief.js';

const lighting = activeLighting(THREE.ShaderChunk.lights_fragment_begin);

// The two pedestals, underside and back form a deep, open-front recess.
// Test each light ray against the actual 620 x 372 mm mouth. The tiny
// undercut below the rear rail can also admit a grazing ray from outside.
const aperture = /* glsl */ `
  bool inKneehole(vec3 p) {
    return abs(p.x)<.338 && p.y<.374 && p.z>-.899 && p.z<-.19;
  }
  float deskAperture(vec3 p,vec3 dir) {
    bool front = dir.z > 0.;
    float dz = front ? -.19-p.z : p.z+.932;
    vec2 atEdge = p.xy + dir.xy*max(dz,0.)/max(.0001,abs(dir.z));
    float width = mix(.291,.310,smoothstep(.032,.041,atEdge.y));
    vec2 margin = vec2(width-abs(atEdge.x), (front ? .356 : .036)-atEdge.y);
    float blur = .002+.045*max(dz,0.);
    return smoothstep(-blur,blur,min(atEdge.y,min(margin.x,margin.y)));
  }
`;

// Share the actual opening with the native path. In particular, neither
// the panoramic probes nor the bounce grid resolves the 36 mm undercut.
export const deskOpeningWGSL = aperture
  .replace('bool inKneehole(vec3 p)', 'fn inKneehole(p:vec3f)->bool')
  .replace('float deskAperture(vec3 p,vec3 dir)', 'fn deskAperture(p:vec3f,dir:vec3f)->f32')
  .replace('front ? -.19-p.z : p.z+.932', 'select(p.z+.932,-.19-p.z,front)')
  .replace('front ? .356 : .036', 'select(.036,.356,front)')
  .replace(/\b(?:float|vec2|bool) (\w+) =/g, 'let $1 =')
  .replaceAll('vec2(', 'vec2f(');

function shadeBase(shader) {
  // Some trim also appears on the dials. Chain the desk projector and
  // preserve its penumbra instead of replacing its light loop.
  shader.fragmentShader =
    aperture +
    shader.fragmentShader
      .replace('#include <lights_fragment_begin>', lighting)
      .replace(
        '#include <lights_physical_fragment>',
        `
      vec3 recess = cameraPosition - vViewPosition*mat3(viewMatrix);
      bool inside = inKneehole(recess);
      #include <lights_physical_fragment>`
      )
      .replaceAll(
        'RE_Direct( directLight,',
        `
      if (inside && directLight.visible)
        directLight.color *= deskAperture(recess,directLight.direction*mat3(viewMatrix));
      RE_Direct( directLight,`
      )
      .replace(
        'vec3 totalDiffuse =',
        `
      if (inside) {
        // Projected opening area shrinks with distance. The bounce volume
        // is coarser than these recesses and otherwise leaks across the slab.
        float depth = max(0.,-.19-recess.z);
        // Diffuse light has bounced off both side panels before it
        // reaches the back. Specular light retains the narrower cone.
        float access = inversesqrt(1.+depth*depth/.095);
        reflectedLight.indirectDiffuse *= access;
        vec3 reflection = reflect(normalize(recess-cameraPosition), inverseTransformDirection(normal,viewMatrix));
        float opening = deskAperture(recess,reflection);
        reflectedLight.indirectSpecular *= access*access*mix(.025,1.,opening);
        #ifdef USE_CLEARCOAT
          clearcoatSpecularIndirect *= access*access*mix(.025,1.,opening);
        #endif
      }
      vec3 totalDiffuse =`
      );
  microRelief(shader);
}

export function shadeRecess(desk) {
  const materials = new Set([desk.woodTrimMat, desk.graniteMat]);
  materials.add(desk.pedestals.material);
  const panel = desk.deskGroup.getObjectByName('Window-facing relief');
  materials.add(panel.material[4]);
  for (const mat of materials) {
    const compile = mat.onBeforeCompile,
      key = mat.customProgramCacheKey();
    mat.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer);
      shadeBase(shader);
    };
    mat.customProgramCacheKey = () => key + '-recess';
    mat.needsUpdate = true;
  }
}
