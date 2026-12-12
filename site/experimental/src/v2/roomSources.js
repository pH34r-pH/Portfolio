import { microRelief } from './microRelief.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Project the solar disk through both faces of the steel frame. The half-angle
// is 0.266 degrees. Grazing incidence stretches the disk across the window.
export const sunAperture = /* glsl */ `
  float windowSun(vec3 P, vec3 toSun) {
    if (toSun.z >= -.001) return 0.;
    vec2 slope = toSun.xy / -toSun.z;
    float distanceToGlass = max(0., P.z + 1.81);
    vec2 ray = P.xy + slope * distanceToGlass;
    vec2 jamb = abs(ray - vec2(0.,1.46)) + abs(slope) * vec2(.055,.070);
    vec2 edge = vec2(1.759,1.37) - jamb;
    vec2 disk = max(vec2(.0008), .00465 * distanceToGlass / -toSun.z * sqrt(1.+slope*slope));
    edge.x = min(edge.x, abs(abs(ray.x)-1.16) - .031 - .055*abs(slope.x));
    vec2 light = smoothstep(-disk, disk, edge);
    return light.x * light.y;
  }
`;

const sunlight = 'getDirectionalLightInfo( directionalLight, directLight );';
const spot = 'getSpotLightInfo( spotLight, geometryPosition, directLight );';
const point = 'getPointLightInfo( pointLight, geometryPosition, directLight );';
const spotShadow = 'spotLightShadow = spotLightShadows[ i ];';
const day = THREE.ShaderChunk.lights_fragment_begin.replace(
  sunlight,
  `${sunlight}
  directLight.color *= windowSun(cameraPosition - vViewPosition * mat3(viewMatrix),
    directLight.direction * mat3(viewMatrix));`
);

// A single atlas holds three masks per plane and one RGB row for projected
// sky irradiance. Sample by the contact UVs, clamped inside each island.
const declaration = /* glsl */ `
  uniform sampler2D roomSources;
  uniform float roomReady;
  bool roomSource(vec3 source, vec3 position) {
    return distance(source,(viewMatrix * vec4(position,1.)).xyz) < .002;
  }
`;

// Keep each emitter's term isolated, so blocking the hall leaves lamp and
// daylight intact. Use the sampled diffuser across static penumbras. In
// clear regions the live lamp map can still pick up a moving object.
const emitters = day
  .replace(
    spot,
    `${spot}
    if (roomSource(spotLight.position,vec3(2.05,2.02,.19))) directLight.color *= roomLight.r;
    if (roomSource(spotLight.position,vec3(-1.24,1.18,-.18))) directLight.color *= roomLight.g;`
  )
  .replace(
    spotShadow,
    `${spotShadow}
    if (roomSource(spotLight.position,vec3(-1.24,1.18,-.18)))
      spotLightShadow.shadowIntensity *= smoothstep(.95,1.,roomLight.g);`
  )
  .replace(
    point,
    `${point}
    if (roomSource(pointLight.position,vec3(1.59,.98,.19))) directLight.color *= roomLight.r;
    if (roomSource(pointLight.position,vec3(-1.38,.384,1.30))) directLight.color *= roomLight.b;`
  );

// Most light on the sand is reflected from the underside of the roof.
// Rays escaping past the outer lip still resolve the six upright shadows.
const garden = day.replace(point, `${point}
  if (distance(pointLight.position,(viewMatrix*vec4(-1.38,.384,1.30,1.)).xyz)<.002) {
    vec3 q = cameraPosition - vViewPosition*mat3(viewMatrix)-vec3(-1.38,.384,1.30);
    float r = length(q.xz);
    float opening = smoothstep(.10,.28,abs(sin(3.*atan(q.z,q.x))));
    float pass = smoothstep(1.45,2.9,r/max(.01,-q.y));
    float spill = .22+.78*pass*opening;
    if (q.y > -.056 && q.y < .06 && r < .157) spill = 1.;
    if (q.y > .055 || (q.y < -.056 && r < .103)) spill = 0.;
    directLight.color *= spill;
  }
`);

function plane(shader, uniforms, row) {
  Object.assign(shader.uniforms, uniforms);
  const sample = /* glsl */ `
    vec2 roomUV = clamp(vAoMapUv,.5/256.,1.-.5/256.);
    vec2 sourceUV = vec2(roomUV.x,(roomUV.y+${row}.)*.25);
    vec3 roomLight = mix(vec3(1.),texture2D(roomSources,sourceUV).rgb,roomReady);
  `;
  // Replace part of the omnidirectional environment with the cosine
  // integral of the actual sky aperture. Keep the Cycles bounce separate.
  const sky = /* glsl */ `
    float windowFlux = texture2D(roomSources,vec2(roomUV.x,(roomUV.y+3.)*.25))[${row}];
    reflectedLight.indirectDiffuse *= 1. - .32 * roomReady * power.g;
    vec3 skyFlux = sourceColor(vec4(0.,windowFlux * power.g,0.,0.));
    reflectedLight.indirectDiffuse += .65 * diffuseColor.rgb * roomReady * skyFlux;
  `;
  shader.fragmentShader =
    declaration +
    shader.fragmentShader
      .replace('#include <lights_fragment_begin>', sample + emitters)
      .replace('#include <aomap_fragment>', sky + '#include <aomap_fragment>');
}

function install(material, key, hook) {
  const compile = material.onBeforeCompile;
  const prior = material.customProgramCacheKey();
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    shader.fragmentShader = sunAperture + shader.fragmentShader;
    hook(shader);
    if (material.normalMap) microRelief(shader);
  };
  material.customProgramCacheKey = () => prior + '-room-source-' + key;
  material.needsUpdate = true;
}

export function attachRoomSources(room, planes, loader = new THREE.TextureLoader()) {
  const roomReady = { value: 0 };
  const url = new URL('../../assets/v4/room-sources.webp', import.meta.url);
  const map = loader.load(
    url.href,
    () => {
      roomReady.value = 1;
    },
    undefined,
    () => console.warn('Using unoccluded room fill')
  );
  map.name = 'Sanctuary stationary light visibility';
  map.flipY = map.generateMipmaps = false;
  map.minFilter = map.magFilter = THREE.LinearFilter;
  const uniforms = { roomReady, roomSources: { value: map } };
  const seen = new Set();
  planes.forEach(({ material }, row) => {
    seen.add(material);
    install(material, row, (shader) => plane(shader, uniforms, row));
  });
  function shade(material) {
    if (!material?.isMeshStandardMaterial || seen.has(material)) return;
    seen.add(material);
    const courtyard = material.userData.garden;
    install(material, courtyard ? 'garden' : 'window', (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>', courtyard ? garden : day);
    });
  }
  room.traverse(({ material }) => {
    if (Array.isArray(material)) material.forEach(shade);
    else shade(material);
  });
}
