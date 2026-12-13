import { createPropLighting, glassResponse, sources } from './propLighting.js';
import { RESIDUAL_AO_STRENGTH } from './sourceBalance.js';
import { solarDirection, sunSampleGLSL, SUN_SAMPLES } from './roomGeometrySpec.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Match the five islands in scripts/bake_sanctuary_light.py. A single RGBA
// fetch recovers four independent, square-root encoded diffuse light groups.
// The islands are square; 80 and 128 texel bakes are both accepted.
export const ISLANDS = 5;
export const DEFAULT_ISLAND = 80;
// Cycles baked its single sun at 13:00 on the solar track.
export const CYCLES_SUN_HOUR = 13;
// Directional sun bounce (scripts/bake-room-sources.mjs --sun-bounce): per
// island, four bytes hold the bounce for SUN_SAMPLES relative to the Cycles
// sun. Ratios are stored over RATIO_RANGE, so 1 encodes as 64.
export const RATIO_RANGE = 4;

export function islandSize(byteLength) {
  const size = Math.sqrt(byteLength / (ISLANDS * 4));
  return Number.isInteger(size) && size >= 16 ? size : 0;
}

const g = (v) => {
  const s = Number(v).toPrecision(7);
  return s.includes('.') || s.includes('e') ? s : s + '.';
};
const cyclesSun = solarDirection(CYCLES_SUN_HOUR);

// The atlas stacks the transport islands (rows 0-4) over the directional
// sun ratios (rows 5-9) in one texture, so the sun adds no sampler unit.
// Stored values are irradiance / pi: the caller multiplies albedo once.
const declaration = sources + sunSampleGLSL + /* glsl */ `
  uniform sampler2D transport;
  uniform float resolved, sunResolved, transportSize;

  vec4 transportFlux(vec2 surface, float row) {
    vec2 uv = clamp(surface, .5/transportSize, 1.-.5/transportSize);
    uv.y = (row + uv.y) / ${g(2 * ISLANDS)};
    vec4 coded = texture2D(transport, uv);
    return 2. * coded * coded;
  }
  // Interpolate the bounce of the sunlit patch by the live solar direction.
  vec3 indirectAt(vec2 surface, float row, vec3 toSun) {
    vec4 flux = transportFlux(surface, row);
    vec2 uv = clamp(surface, .5/transportSize, 1.-.5/transportSize);
    uv.y = (row + ${g(ISLANDS)} + uv.y) / ${g(2 * ISLANDS)};
    vec4 ratio = texture2D(transport, uv) * ${g(RATIO_RANGE)};
    flux.r *= mix(1., dot(sunSampleWeights(toSun), ratio), sunResolved);
    return sourceColor(flux * power);
  }
  vec3 indirectAt(vec2 surface, float row) {
    return sourceColor(transportFlux(surface, row) * power);
  }
`;

// World-space direction toward the key light. Three sorts shadow-casting
// lights first, so the sun is directionalLights[0]; the lightning flash
// has no shadow. Fall back to the Cycles sun without directional lights.
const roomToSun = /* glsl */ `
    #if NUM_DIR_LIGHTS > 0
      vec3 roomToSun = normalize(directionalLights[ 0 ].direction * mat3(viewMatrix));
    #else
      vec3 roomToSun = vec3(${cyclesSun.map(g).join(',')});
    #endif
`;

// Metre-scale contact footprints. A tight occlusion at the edge opens out
// into a softer penumbra. The dial groups advance and scale on selection.
const contacts = /* glsl */ `
  uniform vec3 clockBase, barometerBase, pencilBase;

  float edgeDistance(vec2 p, vec2 halfSize, vec2 axis) {
    vec2 local = vec2(dot(p, axis), dot(p, vec2(-axis.y, axis.x)));
    return length(max(abs(local) - halfSize, 0.));
  }
  float contactLight(float distanceToEdge, float width) {
    float decay = exp2(-distanceToEdge / width);
    float tight = decay * decay;
    return 1. - decay * (.43 + .47 * tight * tight);
  }
  float deskLight(vec2 p) {
    if (p.y > -.38) return 1.;
    vec2 lead = p - pencilBase.xz;
    float pencil = length(vec2(max(0.,abs(lead.x - .003) - .077), lead.y));
    float light = contactLight(pencil, .005);
    if (abs(p.x) < .26 || p.y > -.46) return light;
    vec3 dial = p.x > 0. ? clockBase : barometerBase;
    vec2 offset = vec2(abs(p.x), p.y) - vec2(abs(dial.x), dial.z);
    float scale = (dial.y - .42) / .078;
    float foot = edgeDistance(offset / scale, vec2(.043,.031), vec2(.94275,.33349));
    light *= mix(1., contactLight(foot, .035), smoothstep(.26, .34, abs(p.x)));
    if (p.x < 0.) {
      float book = edgeDistance(p - vec2(-.65,-.878),vec2(.095,.073),vec2(.99639,-.08490));
      light *= contactLight(book, .012);
      float cup = max(0., length(p - vec2(-.64,-.70)) - .026);
      return light * contactLight(cup, .022);
    }
    float pad = edgeDistance(p - vec2(.64,-.675), vec2(.0785,.105), vec2(.99281,.11971));
    return light * contactLight(pad, .012);
  }
`;

const stone = /* glsl */ `
  vec3 P = cameraPosition - vec3(vec4(vViewPosition, 0.) * viewMatrix);
  if (P.y > .416) {
    vec3 N = inverseTransformDirection(normal, viewMatrix);
    float ao = deskLight(P.xz);
    // Preserve direct sources that can see into the contact patch.
    vec2 uv = (P.xz + vec2(.775,.99)) / vec2(1.55,.82);
    ${roomToSun}
    reflectedLight.indirectDiffuse *= mix(1.,.56,resolved);
    reflectedLight.indirectDiffuse += diffuseColor.rgb * indirectAt(uv, 4., roomToSun);
    reflectedLight.indirectDiffuse *= ao;
    reflectedLight.indirectSpecular *= .64;
    reflectedLight.indirectSpecular += glassLight(P, N, material.specularColorBlended, material.roughness) * 1.12;
    reflectedLight.indirectSpecular *= ao;
  }
`;

// Bilinear resample of one RGBA island, for a sun bake whose resolution
// differs from the transport atlas.
function resampleIsland(source, from, to, island) {
  const out = new Uint8Array(to * to * 4);
  const base = island * from * from * 4;
  for (let j = 0; j < to; j++) {
    const y = Math.min(from - 1, Math.max(0, ((j + 0.5) * from) / to - 0.5));
    const y0 = Math.floor(y), y1 = Math.min(from - 1, y0 + 1), ty = y - y0;
    for (let i = 0; i < to; i++) {
      const x = Math.min(from - 1, Math.max(0, ((i + 0.5) * from) / to - 0.5));
      const x0 = Math.floor(x), x1 = Math.min(from - 1, x0 + 1), tx = x - x0;
      for (let c = 0; c < 4; c++) {
        const at = (yy, xx) => source[base + (yy * from + xx) * 4 + c];
        const top = at(y0, x0) * (1 - tx) + at(y0, x1) * tx;
        const bottom = at(y1, x0) * (1 - tx) + at(y1, x1) * tx;
        out[(j * to + i) * 4 + c] = Math.round(top * (1 - ty) + bottom * ty);
      }
    }
  }
  return out;
}

export function composeAtlas(transportBytes, sunBytes) {
  const size = islandSize(transportBytes.byteLength);
  if (!size) throw new Error('Invalid irradiance atlas');
  const island = size * size * 4;
  const bytes = new Uint8Array(island * ISLANDS * 2);
  bytes.set(transportBytes);
  const sunSize = sunBytes ? islandSize(sunBytes.byteLength) : 0;
  if (sunSize) {
    for (let k = 0; k < ISLANDS; k++) {
      const part = sunSize === size ? sunBytes.subarray(k * island, (k + 1) * island) : resampleIsland(sunBytes, sunSize, size, k);
      bytes.set(part, (ISLANDS + k) * island);
    }
  }
  return { bytes, size, sun: sunSize > 0 };
}

function fetchBytes(name) {
  // A synchronous throw from fetch (or a stub) must reject, not escape.
  const url = new URL('../../assets/v4/' + name, import.meta.url);
  return new Promise((resolve) => resolve(fetch(url))).then(async (response) => {
    const data = await response.arrayBuffer();
    if (!response.ok) throw new Error('Missing ' + name);
    return new Uint8Array(data);
  });
}

function fetchTransport(uniforms) {
  const blank = (size) => {
    const atlas = new THREE.DataTexture(new Uint8Array(size * size * ISLANDS * 2 * 4), size, size * ISLANDS * 2);
    atlas.name = 'Cycles indirect diffuse';
    atlas.magFilter = atlas.minFilter = THREE.LinearFilter;
    atlas.needsUpdate = true;
    return atlas;
  };
  uniforms.transport.value = blank(DEFAULT_ISLAND);
  uniforms.transportSize.value = DEFAULT_ISLAND;
  let transport = null,
    sun = null;
  function upload() {
    if (!transport) return;
    const { bytes, size, sun: directional } = composeAtlas(transport, sun);
    let atlas = uniforms.transport.value;
    if (atlas.image.width !== size) {
      atlas.dispose();
      atlas = uniforms.transport.value = blank(size);
    }
    atlas.image.data.set(bytes);
    atlas.needsUpdate = true;
    uniforms.transportSize.value = size;
    uniforms.resolved.value = 1;
    uniforms.sunResolved.value = directional ? 1 : 0;
  }
  fetchBytes('indirect.rgba')
    .then((data) => {
      if (!islandSize(data.byteLength)) throw new Error('Invalid irradiance atlas');
      transport = data;
      upload();
    })
    .catch((err) => console.warn('Using contact map fallback', err));
  // Optional. Without it the Cycles 13:00 sun bounce is used at every hour.
  fetchBytes('indirect-sun.rgba')
    .then((data) => {
      if (!islandSize(data.byteLength)) throw new Error('Invalid sun bounce atlas');
      sun = data;
      upload();
    })
    .catch(() => {});
}

// JS twin of sunSampleWeights() applied to one texel's four ratios.
export function sunBounceRatio(direction, ratios) {
  const s = SUN_SAMPLES.map((x) => x.slope);
  const slope = direction[0] / Math.max(1e-4, -direction[2]);
  const t = [0, 1, 2].map((i) => Math.min(1, Math.max(0, (slope - s[i]) / (s[i + 1] - s[i]))));
  const w = [1 - t[0], t[0] * (1 - t[1]), t[1] * (1 - t[2]), t[2]];
  return w.reduce((sum, x, i) => sum + x * ratios[i], 0);
}

export function createIndirectLight() {
  const uniforms = {
    transport: { value: null },
    transportSize: { value: DEFAULT_ISLAND },
    resolved: { value: 0 },
    sunResolved: { value: 0 },
    power: { value: new THREE.Vector4(0, 0, 0, 0) },
    dusk: { value: 0 },
    uWindowMap: { value: null },
  };
  fetchTransport(uniforms);
  const attachProp = createPropLighting(uniforms);
  function attach(material, lighting, id) {
    const prior = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.onBeforeCompile = function (shader, renderer) {
      prior.call(this, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader =
        (id === 'slate' ? glassResponse + contacts : '') +
        declaration +
        shader.fragmentShader.replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + lighting);
    };
    material.customProgramCacheKey = () => key + '-bounce-' + id;
    material.needsUpdate = true;
  }
  return {
    uniforms,
    attachProp,
    attachWorkspace(desk) {
      attachProp(desk.group, desk.graniteMat);
    },
    attachDesk(material, texture) {
      uniforms.uWindowMap.value = texture;
      Object.assign(uniforms, material.userData.contacts);
      attach(material, stone, 'slate');
    },
    attachPlane(material, row) {
      // Inside roomLighting the plane hands the transport to the single
      // composition (ROOM_COMPOSE). Standalone it keeps the legacy blend.
      attach(
        material,
        `
      vec3 pWorld = cameraPosition - vec3(vec4(vViewPosition, 0.) * viewMatrix);
      vec2 localUv = ${['pWorld.xz / 3.66 + .5', 'vec2(pWorld.z / 3.66 + .5, pWorld.y / 2.95)', 'vec2(pWorld.x / 3.66 + .5, pWorld.y / 2.95)', 'pWorld.xz / 3.66 + .5'][row]};
      ${roomToSun}
      #ifdef ROOM_COMPOSE
        roomBaked = indirectAt(localUv, ${row}., roomToSun);
      #else
        reflectedLight.indirectDiffuse *= mix(1., .66, resolved);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * ambientOcclusion * indirectAt(localUv, ${row}., roomToSun);
      #endif
      `,
        row
      );
    },
    // Screen-space AO left for the camera once the lighting grounds the
    // furniture (Track B multiplies its AO strength by this).
    residualAoStrength: RESIDUAL_AO_STRENGTH,
    update(sun, sky, lamp, twilight, hall = 2.25) {
      uniforms.power.value.set(sun, sky * 0.91, lamp / 3, 0.32 * hall);
      uniforms.dusk.value = twilight;
    },
  };
}
