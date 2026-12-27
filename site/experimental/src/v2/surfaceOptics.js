// Apply the effective normal-incidence return of the exposed material
// before Three evaluates any lights. Retain the grazing Fresnel term.
// The separate blended value feeds the environment and the window probe.
export function dielectric(source, reflectance, finish = '') {
  return source.replace(
    '#include <lights_physical_fragment>',
    `#include <lights_physical_fragment>
    material.specularColor = vec3(${reflectance});
    material.specularColorBlended = mix(material.specularColor, diffuseColor.rgb, metalnessFactor);
    ${finish}`
  );
}
