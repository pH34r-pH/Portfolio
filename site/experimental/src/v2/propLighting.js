import { windowView } from './windowProbe.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// The planar Cycles atlas and room probes use the same four radiometric
// channels. Only their weights and the sun/sky chromaticities vary at runtime.
export const sources = /* glsl */ `
  uniform vec4 power;
  uniform float dusk;

  vec3 sourceColor(vec4 flux) {
    vec3 sun = mix(vec3(1.17, .84, .56), vec3(1.45, .54, .15), dusk);
    vec3 sky = mix(vec3(.80, .97, 1.18), vec3(1., .68, .71), dusk);
    return flux.r * sun + flux.g * sky + flux.b * vec3(1.38,.79,.40) + flux.a * vec3(.95, .94, .99);
  }
`;

// Clip the live sky to the actual window as seen in reflection. The
// angular spread of the specular lobe also softens the mullion edges.
export const glassResponse =
  windowView +
  /* glsl */ `
  vec3 glassLight(vec3 P, vec3 N, vec3 F0, float roughness) {
    vec3 eye = normalize(cameraPosition - P);
    vec3 R = reflect(-eye, N);
    vec2 q = P.xy + R.xy * ((1.82+P.z) / max(.001, -R.z));
    vec2 edge = abs(q-vec2(0.,1.46))-vec2(1.76,1.36);
    float sigma = roughness * roughness * (1.+abs(P.z+1.82)*1.72);
    float windowRefl = (1.-smoothstep(-sigma, sigma, max(edge.x, edge.y))) * step(.01, -R.z);
    windowRefl *= mix(.36, 1., smoothstep(.01, .035+.33*sigma, abs(abs(q.x)-1.16)));
    vec3 f = mix(F0, vec3(1.), pow(1.-clamp(dot(N,eye),0.,1.),5.));
    float finish = max(0., 1.-1.29*roughness);
    if (windowRefl*finish <= 0.) return vec3(0.);
    return windowRefl * f * finish * cityLight(R, 1.35 + 8.*roughness);
  }
`;

// Diffuse fill on props: the residual share of Three's global environment
// plus the local probe irradiance (stored as irradiance / pi, multiplied by
// the diffuse albedo once). Polished reflections and direct light are kept.
export const PROBE_FILL = Object.freeze({ environmentResidual: 0.5, probeGain: 0.6 });

// Supported probe grids (cells along x, y, z). Four SH islands lie side by
// side along x, so the texture is 4 * x wide. The 24x19x24 grid is the
// higher-density upgrade; the shipped 16x13x16 grid stays valid.
export const PROBE_GRIDS = Object.freeze([
  [16, 13, 16],
  [24, 19, 24],
]);
export function probeGrid(byteLength) {
  return PROBE_GRIDS.find(([x, y, z]) => 4 * x * y * z * 4 === byteLength) || null;
}

const g = (v) => {
  const s = Number(v).toPrecision(6);
  return s.includes('.') || s.includes('e') ? s : s + '.';
};

// Store the four first-order spherical harmonic coefficients side by side.
// Clamp to the outer cell centres before addressing the islands, so a book
// or a lamp against a wall cannot interpolate into another coefficient.
// Visibility-aware lookup: probes inside furniture or behind a wall are
// invalid, so step the lookup half a cell off the surface along the normal
// (and keep it inside the room shell) before interpolating.
const probe = /* glsl */ `
  uniform highp sampler3D officeVolume;
  uniform float probeReady;
  uniform vec3 probeCells;

  vec4 signedMoment(vec3 q, float offsetX) {
    return (texture(officeVolume, q + vec3(offsetX,0.,0.)) * 255. - 128.) / 127.;
  }
  vec3 irradianceAt(vec3 p, vec3 n) {
    vec3 cell = vec3(3.66,2.95,3.66) / probeCells;
    vec3 lookup = p + n * (.5 * dot(abs(n), cell));
    lookup = clamp(lookup, vec3(-1.83,0.,-1.83) + .5*cell, vec3(1.83,2.95,1.83) - .5*cell);
    vec3 uv = (lookup + vec3(1.83,0.,1.83)) / vec3(3.66,2.95,3.66);
    vec3 edge = .5 / probeCells;
    vec3 q = clamp(uv, edge, 1.-edge) * vec3(.25,1.,1.);
    vec4 energy = texture(officeVolume, q)
      + n.x * signedMoment(q,.25) + n.y * signedMoment(q,.50) + n.z * signedMoment(q,.75);
    // Undo the per-source storage gains in bake_office_probes.mjs.
    vec4 response = max(energy, vec4(0.)) * vec4(.125,1.,.0625,.25);
    return sourceColor(response * power);
  }
`;

const localBounce = /* glsl */ `
  {
    vec3 p = cameraPosition - vec3(vec4(vViewPosition, 0.) * viewMatrix);
    vec3 n = inverseTransformDirection(normal, viewMatrix);
    vec3 incoming = irradianceAt(p, n);
    #ifdef USE_AOMAP
      incoming *= ambientOcclusion;
    #endif
    // Replace part of the global diffuse fill. Preserve the environment
    // reflection on polished metal and all direct shadows.
    reflectedLight.indirectDiffuse *= 1. - ${g(1 - PROBE_FILL.environmentResidual)} * probeReady;
    reflectedLight.indirectDiffuse += ${g(PROBE_FILL.probeGain)} * probeReady * material.diffuseContribution * incoming;
    #ifdef OFFICE_REFLECTION
      reflectedLight.indirectSpecular += .76 * glassLight(p, n, material.specularColorBlended, material.roughness);
    #endif
  }
`;

function volumeTexture(grid) {
  const [x, y, z] = grid;
  const volume = new THREE.Data3DTexture(new Uint8Array(4 * x * y * z * 4), 4 * x, y, z);
  volume.name = 'Office diffuse irradiance';
  volume.minFilter = volume.magFilter = THREE.LinearFilter;
  volume.needsUpdate = true;
  return volume;
}

function fetchVolume(officeVolume, probeCells, ready) {
  officeVolume.value = volumeTexture(PROBE_GRIDS[0]);
  fetch(new URL('../../assets/v4/office-irradiance.rgba', import.meta.url))
    .then(async (response) => {
      const array = await response.arrayBuffer();
      const grid = response.ok && probeGrid(array.byteLength);
      if (!grid) throw new Error('Invalid office volume');
      let volume = officeVolume.value;
      if (volume.image.width !== 4 * grid[0]) {
        volume.dispose();
        volume = officeVolume.value = volumeTexture(grid);
      }
      volume.image.data.set(new Uint8Array(array));
      volume.needsUpdate = true;
      probeCells.value.set(...grid);
      ready.value = 1;
    })
    .catch((err) => console.warn('Using hemispheric fill on office props', err));
}

export function createPropLighting({ power, dusk, uWindowMap }) {
  const probeReady = { value: 0 };
  const officeVolume = { value: null };
  const probeCells = { value: new THREE.Vector3(...PROBE_GRIDS[0]) };
  fetchVolume(officeVolume, probeCells, probeReady);
  const applied = new WeakSet();
  function attach(mat) {
    if (!mat.isMeshStandardMaterial || applied.has(mat)) return;
    applied.add(mat);
    const polished = mat.userData.reflectiveFinish || mat.map?.userData.reflectiveFinish ||
      mat.metalness > 0.55 || mat.roughness < 0.13 || mat.clearcoat > 0.3;
    const prefix = polished ? '#define OFFICE_REFLECTION\n' + glassResponse : '';
    const key = mat.customProgramCacheKey();
    const previous = mat.onBeforeCompile;
    mat.onBeforeCompile = function (shader, renderer) {
      previous.call(this, shader, renderer);
      Object.assign(shader.uniforms, { officeVolume, probeReady, probeCells, power, dusk, uWindowMap });
      shader.fragmentShader =
        prefix +
        sources +
        probe +
        shader.fragmentShader.replace(
          '#include <aomap_fragment>',
          '#include <aomap_fragment>\n' + localBounce
        );
    };
    mat.customProgramCacheKey = () => key + (polished ? '-office-polished' : '-office-probes');
    mat.needsUpdate = true;
  }
  return function attachProp(group, exclude) {
    group.traverse(({ material }) => {
      if (!material || material === exclude) return;
      if (Array.isArray(material)) material.forEach(attach);
      else attach(material);
    });
  };
}
