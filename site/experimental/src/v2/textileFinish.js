// Deform the weave with the cloth, including on the reverse face. Fade
// each axis independently once the yarn spacing falls below two pixels.
// At distance only the directional grazing sheen remains.
export function withFibres(source, metres, moisture = '0.') {
  return source
    .replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
      #ifdef USE_NORMALMAP_TANGENTSPACE
        vec2 yarn = (${metres}) * vec2(710., 740.);
        vec2 footprint = fwidth(yarn);
        vec2 resolved = 1. - smoothstep(vec2(.17), vec2(.47), footprint);
        vec2 bundle = sin(yarn * 1.12 + sin(yarn.yx * .089));
        vec2 ridge = resolved * sin(yarn * 6.283185 + bundle * .47);
        float loft = 1. - .81 * ${moisture};
        normal = normalize(normal + tbn * vec3(ridge * .115 * loft, 0.));
        vec2 streak = bundle * (1. - smoothstep(vec2(.7), vec2(2.75), footprint));
        diffuseColor.rgb *= 1. + dot(streak, vec2(.036, .023)) * loft;
      #endif`
    )
    .replace(
      '#include <lights_physical_fragment>',
      `#include <lights_physical_fragment>
      #if defined(USE_NORMALMAP_TANGENTSPACE) && defined(USE_SHEEN)
        float alongWarp = dot(normalize(vViewPosition), tbn[0]);
        material.sheenColor *= (.89 + .31 * alongWarp * alongWarp) * loft;
      #endif`
    );
}
