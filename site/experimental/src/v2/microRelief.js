// Approximate the horizon around a grain from the opposing slopes one
// filter footprint away. Four reads per fragment, shared across lights.
// Each emitter tests the horizon in its own tangent-space direction.
const slopes = /* glsl */ `
  #ifdef USE_NORMALMAP_TANGENTSPACE
    vec2 grainTexel = 1. / vec2(textureSize(normalMap,0));
    vec2 stepUV = max(grainTexel, fwidth(vNormalMapUv)) * 1.35;
    vec4 ridges = vec4(
      texture2D(normalMap,vNormalMapUv+vec2(stepUV.x,0.)).r,
      texture2D(normalMap,vNormalMapUv+vec2(0.,stepUV.y)).g,
      texture2D(normalMap,vNormalMapUv-vec2(stepUV.x,0.)).r,
      texture2D(normalMap,vNormalMapUv-vec2(0.,stepUV.y)).g);
    // A surface climbing toward +U has a normal pointing toward -U.
    ridges = (.5-ridges)*vec4(2.,2.,-2.,-2.)*sign(normalScale.xyxy);
    ridges = clamp(ridges * clamp(abs(normalScale.xyxy)*1.8,.38,1.35),0.,.84);
    float pores = dot(ridges,vec4(.25));
  #endif
`;

const horizon = /* glsl */ `
  #ifdef USE_NORMALMAP_TANGENTSPACE
    {
      vec3 localBeam = directLight.direction * tbn;
      float rise = dot(max(vec4(localBeam.xy,-localBeam.xy),0.),ridges);
      float shade = smoothstep(.0,.23,rise - localBeam.z + .055);
      directLight.color *= 1.-.71*shade;
    }
  #endif
`;

export function microRelief(shader) {
  if (shader.microRelief) return;
  shader.microRelief = true;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + slopes)
    .replaceAll('RE_Direct( directLight,', horizon + '\nRE_Direct( directLight,')
    .replace(
      '#include <aomap_fragment>',
      `
      #include <aomap_fragment>
      #ifdef USE_NORMALMAP_TANGENTSPACE
        reflectedLight.indirectDiffuse *= 1.-.41*pores;
        reflectedLight.indirectSpecular *= 1.-.58*pores;
      #endif
    `
    );
}
