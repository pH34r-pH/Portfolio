import { createPropLighting, glassResponse, sources } from './propLighting.js';
import { mobileLampShadows } from './lampShadows.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Match the five islands in scripts/bake_sanctuary_light.py. A single RGBA
// fetch recovers four independent, square-root encoded diffuse light groups.
const declaration = sources + /* glsl */ `
  uniform sampler2D transport;
  uniform float resolved;

  vec3 indirectAt(vec2 surface, float row) {
    vec2 uv = clamp(surface, .5/80., 1.-.5/80.);
    uv.y = (row + uv.y) / 5.;
    vec4 coded = texture2D(transport, uv);
    return sourceColor(2. * coded * coded * power);
  }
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
    reflectedLight.directDiffuse *= sqrt(ao);
    reflectedLight.directSpecular *= sqrt(ao);
    vec2 uv = (P.xz + vec2(.775,.99)) / vec2(1.55,.82);
    reflectedLight.indirectDiffuse *= mix(1.,.56,resolved);
    reflectedLight.indirectDiffuse += diffuseColor.rgb * indirectAt(uv, 4.);
    reflectedLight.indirectDiffuse *= ao;
    reflectedLight.indirectSpecular *= .64;
    reflectedLight.indirectSpecular += glassLight(P, N, vec3(.028), roughnessFactor) * 1.42;
    reflectedLight.indirectSpecular *= ao;
  }
`;

function fetchTransport(uniforms) {
  const bytes = new Uint8Array(80 * 400 * 4);
  const atlas = new THREE.DataTexture(bytes, 80, 400);
  atlas.name = 'Cycles indirect diffuse';
  atlas.magFilter = atlas.minFilter = THREE.LinearFilter;
  atlas.needsUpdate = true;
  uniforms.transport.value = atlas;
  const url = new URL('../../assets/v4/indirect.rgba', import.meta.url);
  fetch(url)
    .then(async (response) => {
      const data = await response.arrayBuffer();
      if (!response.ok || data.byteLength !== bytes.length) throw new Error('Invalid irradiance atlas');
      bytes.set(new Uint8Array(data));
      atlas.needsUpdate = true;
      uniforms.resolved.value = 1;
    })
    .catch((err) => console.warn('Using contact map fallback', err));
}

export function createIndirectLight() {
  const uniforms = {
    transport: { value: null },
    resolved: { value: 0 },
    power: { value: new THREE.Vector4(0, 0, 0, 0) },
    dusk: { value: 0 },
    uWindowMap: { value: null },
  };
  fetchTransport(uniforms);
  const attachProp = createPropLighting(uniforms);
  function attach(material, lighting, id, mobile = false) {
    const prior = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.onBeforeCompile = function (shader, renderer) {
      prior.call(this, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      if (mobile) shader.fragmentShader = mobileLampShadows(shader.fragmentShader);
      shader.fragmentShader =
        (id === 'slate' ? glassResponse + contacts : '') +
        declaration +
        shader.fragmentShader.replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + lighting);
    };
    material.customProgramCacheKey = () => key + '-bounce-' + id + (mobile ? '-lamp' : '');
    material.needsUpdate = true;
  }
  return {
    uniforms,
    attachProp,
    attachWorkspace(desk) {
      attachProp(desk.group, desk.graniteMat);
    },
    attachDesk(material, texture, mobile = false) {
      uniforms.uWindowMap.value = texture;
      Object.assign(uniforms, material.userData.contacts);
      attach(material, stone, 'slate', mobile);
    },
    attachPlane(material, row) {
      attach(
        material,
        `
      vec3 pWorld = cameraPosition - vec3(vec4(vViewPosition, 0.) * viewMatrix);
      vec2 localUv = ${['pWorld.xz / 3.66 + .5', 'vec2(pWorld.z / 3.66 + .5, pWorld.y / 2.95)', 'vec2(pWorld.x / 3.66 + .5, pWorld.y / 2.95)', 'pWorld.xz / 3.66 + .5'][row]};
      reflectedLight.indirectDiffuse *= mix(1., .66, resolved);
      reflectedLight.indirectDiffuse += diffuseColor.rgb * ambientOcclusion * indirectAt(localUv, ${row}.);
      `,
        row
      );
    },
    update(sun, sky, lamp, twilight) {
      uniforms.power.value.set(sun, sky * 0.87 + 0.04, lamp / 3, 0.72);
      uniforms.dusk.value = twilight;
    },
  };
}
