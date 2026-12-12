import { pigmentResponse } from './microRelief.js';
// Reveal the growth lines and varying pore density in the walnut veneer
// under the oil finish. Sample a wider region of the same scan at low
// frequency to break up the uniformity of long, separately cut boards.
const finish = /* glsl */ `
  #include <map_fragment>
  vec3 fibre = texture2D(map, vMapUv).rgb;
  vec2 uv = vMapUv * vec2(.31,.094) + .19;
  uv.y += sin(vMapUv.x*4.8 + 3.*vMapUv.y)*.0025;
  float figure = texture2D(map, uv).r;
  float stain = clamp(.84 + (figure-.24)*2.75 + (fibre.r-.24)*1.24, .33, 1.4);
  vec3 broader = texture2D(map,vMapUv,2.8).rgb;
  float broadStain = clamp(.84+(figure-.24)*2.75+(broader.r-.24)*1.24,.33,1.4);
  vec3 broadPigment = diffuse*broader*vec3(1.1,.96,.81)*broadStain;
  diffuseColor.rgb *= vec3(1.1, .96, .81) * stain;
`;

function coat(material) {
  const prior = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = function (shader, renderer) {
    prior.call(this, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', finish).replace(
      '#include <roughnessmap_fragment>',
      `
        #include <roughnessmap_fragment>
        roughnessFactor = clamp(.12 + roughnessFactor*.68 + (figure-.23)*.26, .26, .53);
      `
    );
    shader.fragmentShader = pigmentResponse(shader.fragmentShader);
  };
  material.customProgramCacheKey = () => key + '-oil';
  material.needsUpdate = true;
}

export function finishTimber(scene, scan) {
  const finished = new Set();
  scene.traverse(({ material }) => {
    if (!material?.isMeshStandardMaterial || material.map !== scan || finished.has(material)) return;
    coat(material);
    finished.add(material);
  });
}
