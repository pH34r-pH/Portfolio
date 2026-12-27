// Keep the light counts fixed when the ring, ember or lightning switches
// off. The outer branch is uniform across the draw. The inner one also
// rejects fragments outside a beam or blacked out by the light's mask.
// Test colour after the receiver hooks: the hall can illuminate points
// outside Three's spotlight, and a solar penumbra can reopen a black PCF tap.
export function activeLighting(chunk) {
  const light = /(get\w+LightInfo\( (\w+),[^;]+\);[\s\S]*?)(RE_Direct\( directLight,[^;]+\);)/g;
  return chunk.replace(light, (_, evaluate, source, direct) => `
    // source-normal
    if (${source}.color != vec3(0.)) {
      ${evaluate}
      if (directLight.color != vec3(0.)) {
        ${direct}
      }
    }`);
}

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
      // Resolve the local light after all aperture, object and room
      // shadows. At grazing incidence even a small slope can catch light.
      float beam = dot(directLight.color,vec3(.2126,.7152,.0722));
      float visibleGrain = smoothstep(.025,.56,beam*(1.+.86*(1.-abs(localBeam.z))));
      geometryNormal = normalize(mix(nonPerturbedNormal,normal,.23+.77*visibleGrain));
      float rise = dot(max(vec4(localBeam.xy,-localBeam.xy),0.),ridges);
      float shade = smoothstep(.0,.23,rise - localBeam.z + .055);
      directLight.color *= 1.-(.22+.49*visibleGrain)*shade;
    }
  #endif
`;

export function microRelief(shader) {
  if (shader.microRelief) return;
  shader.microRelief = true;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + slopes)
    // The hemisphere reads the final geometryNormal. A skipped dark beam
    // must leave the same grain response as evaluating it at zero flux.
    .replaceAll('// source-normal', `
      #ifdef USE_NORMALMAP_TANGENTSPACE
        geometryNormal = normalize(mix(nonPerturbedNormal,normal,.23));
      #endif`)
    .replace('#include <lights_fragment_maps>', `
      #ifdef USE_NORMALMAP_TANGENTSPACE
        // The hemisphere averages small facets. Preserve sharper reflected
        // detail on polished materials and in directly illuminated patches.
        float directSignal = dot(reflectedLight.directDiffuse+reflectedLight.directSpecular,vec3(.2126,.7152,.0722));
        float resolve = max(smoothstep(.008,.078,directSignal),1.-smoothstep(.1,.44,roughnessFactor));
        geometryNormal = normalize(mix(nonPerturbedNormal,normal,.25+.75*resolve));
      #endif
      #include <lights_fragment_maps>
    `)
    .replaceAll('RE_Direct( directLight,', horizon + '\nRE_Direct( directLight,')
    .replace(
      '#include <aomap_fragment>',
      `
      #include <aomap_fragment>
      #ifdef USE_NORMALMAP_TANGENTSPACE
        float shadedPores = pores*mix(.16,1.,smoothstep(.002,.048,directSignal));
        reflectedLight.indirectDiffuse *= 1.-.41*shadedPores;
        reflectedLight.indirectSpecular *= 1.-.58*shadedPores;
      #endif
    `
    );
}

// The broad pigment sample comes from the same scan. Only the fine part
// of the diffuse signal loses contrast at low luminance. Leave glints,
// surface boundaries, projected shadows and the mean colour intact.
export function pigmentResponse(source, ratio = 'broadPigment / max(diffuseColor.rgb,vec3(.0003))') {
  return source.replace('#include <transmission_fragment>', `
    const vec3 observer = vec3(.2126,.7152,.0722);
    float localSignal = dot(totalDiffuse+totalSpecular,observer);
    float glintSignal = dot(totalSpecular,observer);
    float reveal = max(smoothstep(.004,.068,localSignal),smoothstep(.0018,.021,glintSignal));
    vec3 pigmentRatio = clamp(${ratio},.46,1.88);
    totalDiffuse *= mix(pigmentRatio,vec3(1.),.2+.8*reveal);
    #include <transmission_fragment>
  `);
}
