import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { carveSampan } from './jadeSampan.js';
import { carveBasalt } from './vesicularBasalt.js';
import { dielectric } from './surfaceOptics.js';

export { basaltRadius, boatWidth, boatDeck, boatKeel, boatCanopy } from './weirProfiles.js';

let mineralField;
function mineralNoise() {
  if (mineralField) return mineralField;
  // A tiny shared volume. Every cut in the jade reveals the continuation
  // of a vein through the stone, even across the hollow canopy and rails.
  let seed = 7190138;
  const noise = Uint8Array.from({length: 32**3}, () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed >>> 24;
  });
  const field = new THREE.Data3DTexture(noise, 32, 32, 32);
  field.format = THREE.RedFormat;
  field.wrapS = field.wrapT = field.wrapR = THREE.RepeatWrapping;
  field.magFilter = THREE.LinearFilter;
  field.minFilter = THREE.LinearMipmapLinearFilter;
  field.generateMipmaps = true;
  field.needsUpdate = true;
  return mineralField = field;
}

const local = /* glsl */ `
  varying vec3 vStonePosition;
  varying vec3 vStoneDetail;
`;

const common = /* glsl */ `
  uniform sampler2D uRunoff;
  uniform highp sampler3D uMineral;
  float inclusion(vec3 p) {
    return texture(uMineral,p).r;
  }

  // Reconstruct the gradient of sub-mm relief in the camera frame.
  vec3 stipple(vec3 n, vec3 eye, float height) {
    vec3 dx = dFdx(eye), dy = dFdy(eye);
    vec3 a = cross(dy,n), b = cross(n,dx);
    float det = dot(dx,a);
    vec3 grad = (dFdx(height)*a+dFdy(height)*b) * sign(det);
    return normalize(n-grad/max(abs(det),1e-11));
  }
`;

const wetness = /* glsl */ `
  vec3 localP = vStonePosition;
  float grain = inclusion(localP*31.);
  vec3 worldP = cameraPosition - vViewPosition * mat3(viewMatrix);
  float spray = texture2D(uRunoff,.5+localP.xz/.132).r;
  float film = 1.-smoothstep(.406,.424,worldP.y+.003*(grain-.5));
  film = max(film,smoothstep(.015,.86,spray+.025*grain));
`;

const basalt = /* glsl */ `
  vec2 stoneUV = vStoneDetail.xy + vec2(grain-.5,inclusion(localP.zyx*47.)-.5)*vec2(.0014,.0028);
  vec4 pit = texture2D(uVesicles,stoneUV);
  float ground = inclusion(localP*4.7);
  float sediment = smoothstep(.50,.82,ground*.46 + grain*.18 + inclusion(localP*1.63)*.36);
  vec3 rock = mix(vec3(.058,.061,.065),vec3(.139,.111,.085),sediment);
  rock *= (.49+.51*ground+.55*pit.b) * (1.-.85*pit.g);
  rock += (.042 * pit.a + .21*smoothstep(.71,1.,pit.a))*vec3(1.,.95,.86);
  diffuseColor.rgb = rock * mix(1.16,.4,film);
  float relief = .000086*pit.b + .000117*pit.a + .000048*grain - .00076*pit.r;
  float roughnessFactor = mix(.75,.21,film) + .11*(pit.b-.5) + .14*pit.g;
  float coatCoverage = film * (1.-.88*pit.g);
`;

// Signed, antialiased strokes cut perpendicular to the grain of the awning.
// Occasional gaps in the mat alternate over-under at the binding threads.
const jade = /* glsl */ `
  vec3 band = vec3(localP.x-.33*localP.y,localP.y+.44*localP.x,localP.z+.18*localP.y);
  vec3 p = band*vec3(.95,2.2,1.67);
  float aggregate = inclusion(p * 7.64);
  float cloud = inclusion(p + .026*(aggregate-.5));
  float stria = inclusion(p*2.95 + .015*grain);
  float stain = .57*cloud + .29*stria + .14*aggregate;
  float vein = 1.-smoothstep(.014,.077,abs(stain-.56 + .025*(grain-.5)));
  float snow = smoothstep(.54,.79,stain);
  vec3 stone = mix(vec3(.008,.092,.045),vec3(.033,.308,.168),smoothstep(.19,.61,stain));
  stone = mix(stone,vec3(.345,.628,.452),snow);
  stone *= 1.-vec3(.62,.39,.46)*vein;
  stone += .051*smoothstep(.72,.90,.43*aggregate+.57*grain);
  float cabin = max(0.,1.-abs(vStoneDetail.z-1.));
  float deck = max(0.,1.-abs(vStoneDetail.z-2.));
  float twine = max(0.,1.-abs(vStoneDetail.z-3.));
  float brim = max(0.,1.-abs(vStoneDetail.z-4.));
  float px = max(length(dFdx(localP)),length(dFdy(localP)));
  float resolved = 1.-smoothstep(.00035,.0012,px);
  float angle = atan(abs(localP.z),max(.0001,localP.y-.012));
  vec2 loom = vec2(localP.x*520.,sign(localP.z)*angle*14.) + .27*vec2(aggregate,stria);
  float matting = cos(6.283*loom.x + .48*sin(3.1416*loom.y));
  matting = .5*matting + .5*cos(6.283*loom.y + .55*sin(3.1416*loom.x));
  float groove = abs(fract((localP.z+.0002)*196.)-.5);
  float joins = 1.-smoothstep(.014,.044+clamp(px*150.,0.,.44),groove);
  joins *= 1.-smoothstep(.001,.004,px);
  float cuts = resolved*(cabin*matting + .66*twine*cos(localP.y*5280.) + brim*sin(localP.y*7840.));
  float relief = .000013*grain + .000012*aggregate + .000057*cuts - .00024*joins*deck;
  float roughnessFactor = mix(.245,.148,film) + .048*(grain-.5) + .032*vein;
  float coatCoverage = .23 + .67*film;
  stone *= (1.08+.108*cuts-.41*joins*deck) * mix(1.,.79,film);
  diffuseColor.rgb = stone * vStoneDetail.x;
`;

// Reuse each shadowed light from the worktop pass. Approximate jadeite's
// granular scattering with a thickness-dependent wrapped diffuse term and
// a forward lobe strongest at the polished edges. No scene transmission pass.
// https://www.gia.edu/jade
const scatter = /* glsl */ `
  #include <lights_physical_pars_fragment>
  void scatterJade(const in IncidentLight beam, const in vec3 p, const in vec3 n,
                   const in vec3 v, const in vec3 coat, const in PhysicalMaterial mat,
                   inout ReflectedLight flux) {
    RE_Direct_Physical(beam,p,n,v,coat,mat,flux);
    float thin = vStoneDetail.y;
    float rim = 1.-saturate(dot(v,n));
    float wrap = .24 * saturate(1.-abs(dot(n,beam.direction)));
    float forward = pow(saturate(dot(-v,beam.direction)),3.);
    float pass = thin * (.28 + .68*forward + .38*rim*rim) * saturate(-dot(n,beam.direction));
    vec3 jade = sqrt(max(mat.diffuseColor,vec3(0.))) * vec3(.37,.78,.56);
    flux.directDiffuse += RECIPROCAL_PI*beam.color*jade*(wrap*(.23+thin) + pass);
  }
  #undef RE_Direct
  #define RE_Direct scatterJade
`;

function finish(shape, texture) {
  const isBasalt = Boolean(texture);
  const mat = new THREE.MeshPhysicalMaterial({
    roughness: isBasalt ? .68 : .24,
    ior: isBasalt ? 1.52 : 1.669,
    clearcoat: .4,
    clearcoatRoughness: .16,
  });
  const runoff = mat.userData.runoff = {value:null};
  // The two renderers share the carving's exact pocket and inclusion fields.
  mat.userData.mineral = mineralNoise();
  if (isBasalt) mat.userData.vesicles = texture;
  mat.customProgramCacheKey = () => isBasalt ? 'weir-vesicles' : 'weir-sampan';
  mat.onBeforeCompile = shader => {
    shader.uniforms.uRunoff = runoff;
    shader.uniforms.uMineral = {value:mat.userData.mineral};
    if (isBasalt) shader.uniforms.uVesicles = {value:texture};
    const attribute = isBasalt ? '' : 'attribute vec3 aCarve;\n';
    const payload = isBasalt ? 'vec3(uv,0.)' : 'aCarve';
    shader.vertexShader = local + attribute + shader.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>\n vStonePosition = position; vStoneDetail = ${payload};`);
    const sampler = isBasalt ? 'uniform sampler2D uVesicles;\n' : '';
    if (!isBasalt) shader.fragmentShader =
      shader.fragmentShader.replace('#include <lights_physical_pars_fragment>',scatter);
    shader.fragmentShader = local + sampler + common + shader.fragmentShader
      .replace('#include <roughnessmap_fragment>',wetness + (isBasalt ? basalt : jade))
      .replace('#include <normal_fragment_maps>',`
        normal = stipple(normal,-vViewPosition,relief);
      `);
    const response = isBasalt
      ? 'mix((.023+.014*pit.a)*(1.-.8*pit.g),.005,coatCoverage)'
      : 'mix(.049-.01*joins*deck,.011,film)';
    shader.fragmentShader = dielectric(shader.fragmentShader, response, `
        material.clearcoat = coatCoverage;
        material.clearcoatRoughness = max(geometryRoughness,mix(.24,.105,film));
        material.clearcoatF0 = vec3(mix(.049,.0204,film));
      `);
  };
  const mesh = new THREE.Mesh(shape, mat);
  mesh.name = isBasalt ? 'Vesicular basalt' : 'Jadeite fishing sampan';
  mesh.userData.kind = 'weir';
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

export function createBasalt() {
  const { shape, texture } = carveBasalt();
  return finish(shape, texture);
}

export function createJadeBoat() {
  return finish(carveSampan());
}
