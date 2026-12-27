import { installRoomReflection } from './roomReflection.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
export { installRoomReflection };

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

// Diffuse fill on props: the residual share of Three's global environment
// plus the local probe irradiance (stored as irradiance / pi, multiplied by
// the diffuse albedo once). Polished reflections and direct light are kept.
export const PROBE_FILL = Object.freeze({ environmentResidual: 0.5, probeGain: 0.6 });

// Four SH islands followed by two per-source colour ratios along x.
// The original, neutral volume can still be served by a warm asset cache.
const BANDS = 6;
export const PROBE_GRIDS = Object.freeze([
  [16, 13, 16],
  [24, 19, 24],
]);
export function probeGrid(byteLength) {
  return PROBE_GRIDS.find(([x, y, z]) => [4, BANDS].includes(byteLength / (x * y * z * 4))) || null;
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
    const float stride = 1. / ${g(BANDS)};
    vec3 q = clamp(uv, edge, 1.-edge) * vec3(stride,1.,1.);
    vec4 energy = texture(officeVolume, q)
      + n.x * signedMoment(q,stride) + n.y * signedMoment(q,2.*stride) + n.z * signedMoment(q,3.*stride);
    // Undo the per-source storage gains in bake_office_probes.mjs.
    vec4 response = max(energy, vec4(0.)) * vec4(.125,1.,.0625,.25);
    // Red/blue gains are energy-weighted over all first hits, separately
    // for sun, sky, lamp and hall. Restore green at constant luminance.
    vec4 red = texture(officeVolume, q + vec3(4.*stride,0.,0.)) * (255./112.);
    vec4 blue = texture(officeVolume, q + vec3(5.*stride,0.,0.)) * (255./112.);
    vec4 green = (1. - .2126*red - .0722*blue) / .7152;
    vec4 incident = response * power;
    return vec3(sourceColor(incident * red).r, sourceColor(incident * green).g, sourceColor(incident * blue).b);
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
  }
`;

function volumeTexture(grid) {
  const [x, y, z] = grid;
  const volume = new THREE.Data3DTexture(new Uint8Array(BANDS * x * y * z * 4), BANDS * x, y, z);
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
      if (volume.image.width !== BANDS * grid[0]) {
        volume.dispose();
        volume = officeVolume.value = volumeTexture(grid);
      }
      const bytes = new Uint8Array(array);
      const { data, width } = volume.image;
      if (bytes.length === data.length) data.set(bytes);
      else {
        data.fill(112);
        const row = 16 * grid[0];
        for (let i = 0; i < bytes.length / row; i++) {
          data.set(bytes.subarray(i * row, (i + 1) * row), i * width * 4);
        }
      }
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
    const key = mat.customProgramCacheKey();
    const previous = mat.onBeforeCompile;
    mat.onBeforeCompile = function (shader, renderer) {
      previous.call(this, shader, renderer);
      if (polished) installRoomReflection(shader);
      Object.assign(shader.uniforms, { officeVolume, probeReady, probeCells, power, dusk, uWindowMap });
      shader.fragmentShader =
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
