import { pigmentResponse } from './microRelief.js';
import { dielectric } from './surfaceOptics.js';
import { walnutGLSL } from './walnutGrain.js';
// Reveal the growth lines and varying pore density in the walnut veneer
// under the oil finish. Sample a wider region of the same scan at low
// frequency to break up the uniformity of long, separately cut boards.
const finish = /* glsl */ `
  // The scan, its normal and its oil map share the same transform.
  vec2 plankUV = walnutUv(vMapUv);
  #define vMapUv plankUV
  #define vNormalMapUv plankUV
  #define vRoughnessMapUv plankUV
  #include <map_fragment>
  vec3 fibre = sampledDiffuseColor.rgb;
  vec2 uv = vMapUv * vec2(.31,.094) + .19;
  uv.y += sin(vMapUv.x*4.8 + 3.*vMapUv.y)*.0025;
  float figure = texture2D(map, uv).r;
  float stain = clamp(.84 + (figure-.24)*2.75 + (fibre.r-.24)*1.24, .33, 1.4);
  vec3 broader = texture2D(map,vMapUv,2.8).rgb;
  float broadStain = clamp(.84+(figure-.24)*2.75+(broader.r-.24)*1.24,.33,1.4);
  vec3 broadPigment = diffuseColor.rgb * (broader / max(fibre,vec3(.001))) * vec3(1.1,.96,.81)*broadStain;
  diffuseColor.rgb *= vec3(1.1, .96, .81) * stain;
  // Local grain contrast in linear light, before dye, edge wear, or a
  // spill. Fibres run along U. Use the wider footprint to distinguish
  // an open vessel from a uniformly dark board.
  float fibreRatio = dot(fibre,vec3(.25,.65,.10))/max(.035,dot(broader,vec3(.25,.65,.10)));
  float openGrain = 1.-smoothstep(.73,1.06,fibreRatio);
  float rubbedGrain = smoothstep(1.,1.29,fibreRatio);
  vec3 grainFilter = mix(vec3(1.),vec3(.87,.83,.79),openGrain);
  vec3 walnutCuts = walnutDetail(plankUV,openGrain);
  diffuseColor.rgb *= grainFilter*(1.-.43*walnutCuts.x)*(1.+vec3(.21,.15,.08)*walnutCuts.y);
  vec3 grainAverage = broadPigment/max(diffuseColor.rgb,vec3(.0003));
`;

const oil = /* glsl */ `
  #include <roughnessmap_fragment>
  // Oil sinks into open pores. The independent scan describes broad
  // variations in polish, including lighter patches which are still matte.
  float scannedOil = .57;
  #ifdef USE_ROUGHNESSMAP
    scannedOil = texelRoughness.g;
  #endif
  float polish = clamp(.56 + (.57-scannedOil)*3.2
      + .32*rubbedGrain - .59*openGrain - .34*walnutCuts.x + .17*walnutCuts.y,0.,1.);
  float poreRoughness = .098*walnutCuts.x - .024*walnutCuts.y;
  roughnessFactor = clamp(.15+.78*roughnessFactor + .15*(.5-polish) + poreRoughness,.255,.68);
`;

const relief = /* glsl */ `
  #include <normal_fragment_maps>
  #ifdef USE_NORMALMAP_TANGENTSPACE
    normal = normalize(normal+tbn[1]*(.113*walnutCuts.z));
  #endif
  #undef vMapUv
  #undef vNormalMapUv
  #undef vRoughnessMapUv
`;

const coatResponse = /* glsl */ `
  #ifdef USE_CLEARCOAT
    material.clearcoat *= .23 + .77*polish;
    material.clearcoatRoughness = clamp(material.clearcoatRoughness+.15*(.5-polish),.18,1.);
  #endif
`;

function coat(material) {
  material.metalness = 0;
  if (material.isMeshPhysicalMaterial && material.normalMap) material.anisotropy = 0.43;
  const prior = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = function (shader, renderer) {
    prior.call(this, shader, renderer);
    const source = walnutGLSL + shader.fragmentShader
      .replace('#include <map_fragment>', finish)
      .replace('#include <roughnessmap_fragment>', oil)
      .replace('#include <normal_fragment_maps>', relief);
    const response = dielectric(source, 'mix(.021,.043,polish)', coatResponse);
    shader.fragmentShader = pigmentResponse(response, 'grainAverage');
  };
  material.customProgramCacheKey = () => key + '-walnut-oil-grain';
  material.needsUpdate = true;
}

export function finishTimber(scene, scan) {
  const finished = new Set();
  function visit(material) {
    if (!material?.isMeshStandardMaterial || material.map !== scan || finished.has(material)) return;
    coat(material);
    finished.add(material);
  }
  scene.traverse(({ material }) => {
    if (Array.isArray(material)) material.forEach(visit);
    else visit(material);
  });
}
