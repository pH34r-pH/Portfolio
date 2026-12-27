// Deform the weave with the cloth, including on the reverse face. Fade
// each axis independently once the yarn spacing falls below two pixels.
// At distance only the directional grazing sheen remains.
const interlace = /* glsl */ `
        // Alternate warp and weft on successive picks. As magnification
        // drops, converge to the averaged sheen of the yarn below.
        if (uLinenDetail > .01 && max(resolved.x, resolved.y) > .01) {
          vec2 crown = cos(yarn * 3.141593 + bundle * .235);
          float over = crown.x * crown.y * uLinenDetail * min(resolved.x, resolved.y);
          yarnExposure = vec2(1. + over, 1. - over);
          ridge *= yarnExposure;
          diffuseColor.rgb *= 1. + .105 * over * (crown.x*crown.x - crown.y*crown.y) * loft;
        }
      `;

// The dye controls diffuse absorption. The exposed fibre tips control the
// neutral reflection and the softer grazing lobe, even across printed areas.
// Modify both F0 values before Three evaluates direct and environment lights.
export function textileResponse(source, finish) {
  return source.replace(
    '#include <lights_physical_fragment>',
    `
      #ifdef USE_NORMALMAP_TANGENTSPACE
        ${finish}
      #endif
      #include <lights_physical_fragment>
      #ifdef USE_NORMALMAP_TANGENTSPACE
        material.specularColor *= fibreReturn;
        material.specularColorBlended = mix(material.specularColor, diffuseColor.rgb, metalnessFactor);
        #ifdef USE_SHEEN
          material.sheenColor *= napReturn;
        #endif
      #endif`
  );
}

export function withFibres(source, metres, finish, handkerchief = false) {
  return textileResponse(
    source,
    `
        vec2 yarn = (${metres}) * vec2(710., 740.);
        vec2 footprint = fwidth(yarn);
        vec2 resolved = 1. - smoothstep(vec2(.17), vec2(.47), footprint);
        vec2 bundle = sin(yarn * 1.12 + sin(yarn.yx * .089));
        vec2 ridge = resolved * sin(yarn * 6.283185 + bundle * .47);
        float loft = ${handkerchief ? '1. - .81*damp' : '1.'};
        vec2 yarnExposure = vec2(1.);
        ${handkerchief ? interlace : interlace.replaceAll('uLinenDetail', '1.')}
        // Include transverse motion of the twist in the filtering footprint.
        vec2 plySpan = 3.3 * footprint + .42 * footprint.yx;
        vec2 visiblePly = 1. - smoothstep(vec2(.17), vec2(.47), plySpan);
        vec2 strands = vec2(0.);
        if (max(visiblePly.x,visiblePly.y) > .001) {
          strands = visiblePly * yarnExposure * sin(yarn*18.84956 + yarn.yx*vec2(2.3,-2.3) + 1.48*bundle);
        }
        float lint = dot(strands, vec2(.025,.022));
        normal = normalize(normal + tbn * vec3((.135*ridge + .044*strands)*loft, 0.));
        vec2 streak = bundle * (1. - smoothstep(vec2(.7), vec2(2.75), footprint));
        diffuseColor.rgb *= 1. + (dot(streak, vec2(.036, .023)) + lint) * loft;
        // The scan averages .72 roughness. Yarn crowns are smoother than
        // the loose fibres in the gaps. Let both signals filter with distance.
        float yarnWidth = roughnessFactor / max(.01,roughness);
        float crownReturn = clamp((.72 - yarnWidth)*2.6 + dot(streak,vec2(.15)) + 3.*lint, -.65, .65);
        float alongWarp = dot(normalize(vViewPosition), tbn[0]);
        float yarnSheen = (.89 + .31 * alongWarp * alongWarp) * loft * (1. + .34*crownReturn);
        ${finish}`
  );
}

// The wool scan is already charcoal. Tint around its linear-light mean
// instead of multiplying two nearly black colours. Leave the check in the
// dye only. Use the registered loop roughness and slope for the pile.
const pile = /* glsl */ `
  diffuseColor.rgb = mix(.57 * diffuse, 75. * diffuseColor.rgb, .16);
  vec2 floorPoint = (cameraPosition - vViewPosition*mat3(viewMatrix)).xz;
  // Slight compression along the route from the door to the front cushion.
  vec2 path = floorPoint - vec2(.17,.48);
  vec2 run = vec2(1.65,.91);
  vec2 offset = path - run * clamp(dot(path,run)/dot(run,run),0.,1.);
  float traffic = 1. - smoothstep(.045,.36,length(offset));
  float loopTop = clamp(.54 + 1.85*(.62 - roughnessFactor) - 3.*dot(mapN.xy,mapN.xy),0.,1.);
  float nap = dot(normalize(vViewPosition), tbn[1]);
  float fibreReturn = .42 + .26*loopTop + .08*traffic;
  float napReturn = (.42 + .68*loopTop) * (1. - .26*traffic + .21*nap);
  // Keep the measured spread between loop crowns and hollows. A single
  // high roughness suppresses even the low window reflection under the desk.
  roughnessFactor = clamp(.7*roughnessFactor + .285 - .118*loopTop - .066*traffic,.5,.96);
`;

export function finishCarpet(material) {
  material.userData.loopPile = true;
  const prior = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = function (shader, renderer) {
    prior.call(this, shader, renderer);
    shader.fragmentShader = textileResponse(shader.fragmentShader, pile);
  };
  material.customProgramCacheKey = () => key + '-loop-pile';
}
