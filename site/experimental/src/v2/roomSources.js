import { activeLighting, microRelief } from './microRelief.js';
import { PHOTOMETRY } from './sourceBalance.js';
import { HALL, KOTATSU, LAMP, OIL, majorShadowGLSL, hallAreaGLSL } from './roomGeometrySpec.js';
import { sunAperture } from './skylineLight.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Project the solar disk through both faces of the steel frame. The half-angle
// is 0.266 degrees. Grazing incidence stretches the disk across the window.
// Generated from roomGeometrySpec.js, so the bakes and dust share the frame.
export { sunAperture };

// PBR pieces assembled after the static room (casework, tripod and speaker).
// Some share metal or wood with the desktop projector. Resolve that once
// at compile time, including materials whose light loop is already expanded.
export function shadeOfficeExtras(...roots) {
  const seen = new Set();
  function attach(mat) {
    if (!mat?.isMeshStandardMaterial || seen.has(mat)) return;
    seen.add(mat);
    const prior = mat.onBeforeCompile, key = mat.customProgramCacheKey();
    mat.onBeforeCompile = function (shader, renderer) {
      prior.call(this, shader, renderer);
      if (shader.fragmentShader.includes('float windowSun(')) return;
      // Resolve the slab over the cushion even when its geometry is
      // culled from the mobile shadow pass. Keep the custom light loop
      // on the casework, which has its own visibility inside the recess.
      const include = '#include <lights_fragment_begin>';
      if (shader.fragmentShader.includes(include)) {
        shader.fragmentShader = sunAperture + common + shader.fragmentShader.replace(include, day);
        return;
      }
      shader.fragmentShader = sunAperture + shader.fragmentShader.replace(sunlight, `${sunlight}
          #if UNROLLED_LOOP_INDEX == 0
            directLight.color *= windowSun(cameraPosition - vViewPosition * mat3(viewMatrix),
              directLight.direction * mat3(viewMatrix));
          #endif
        `);
    };
    mat.customProgramCacheKey = () => key + '-sunlit';
    mat.needsUpdate = true;
  }
  for (const root of roots) root.traverse(({ material }) => {
    if (Array.isArray(material)) material.forEach(attach);
    else attach(material);
  });
}

const glsl = (v) => {
  const s = Number(v).toPrecision(7);
  return s.includes('.') ? s : s + '.';
};
const vec3 = (p) => `vec3(${p.map(glsl).join(',')})`;
const HALL_AREA = HALL.width * (HALL.top - HALL.bottom);
const heater = vec3([KOTATSU.x, KOTATSU.heaterY, KOTATSU.z]);

// Shared by every room material: emitter identification, the major-blocker
// solar penumbra and the extended hallway emitter.
const common =
  majorShadowGLSL() +
  hallAreaGLSL() +
  /* glsl */ `
  bool roomSource(vec3 source, vec3 position) {
    return distance(source,(viewMatrix * vec4(position,1.)).xyz) < .002;
  }
  // Intersect the ray from the heater with the slab underside. Cross
  // multiplication keeps receivers below the table free of divisions.
  bool behindWalnut(vec3 P) {
    vec3 q = P - ${heater};
    float rise = ${glsl(KOTATSU.height - KOTATSU.thickness - KOTATSU.heaterY)};
    return q.y > rise && max(abs(q.x),abs(q.z))*rise <= ${glsl(KOTATSU.halfWidth)}*q.y;
  }
`;

const sunlight = 'getDirectionalLightInfo( directionalLight, directLight );';
const spot = 'getSpotLightInfo( spotLight, geometryPosition, directLight );';
const point = 'getPointLightInfo( pointLight, geometryPosition, directLight );';
const spotShadow = 'spotLightShadow = spotLightShadows[ i ];';
// Marks the end of the hall area-light block. Emitter visibility follows it.
const HALL_END = '// room-hall-end';

function insertBefore(source, after, anchor, text) {
  const from = source.indexOf(after);
  const at = source.indexOf(anchor, from);
  if (from < 0 || at < 0) throw new Error('Room lighting anchor missing: ' + anchor);
  return source.slice(0, at) + text + source.slice(at);
}
function replaceOnce(source, anchor, text) {
  if (!source.includes(anchor)) throw new Error('Room lighting anchor missing: ' + anchor);
  return source.replace(anchor, text);
}

// Directional lights pass the window frame, then any major fixed blocker.
// Inside a blocker's penumbra the analytic edge, widened by the solar
// half-angle times the blocker distance, replaces the fixed-width shadow
// map. Elsewhere the map keeps every moving contact (dials, pencil,
// drawers, cloth, incense, weir) crisp.
// Three unrolls the light loops by pasting the body once per light with no
// enclosing braces. Scope each test to the pixels that see the window.
let day = replaceOnce(
  THREE.ShaderChunk.lights_fragment_begin,
  sunlight,
  `${sunlight}
  #if UNROLLED_LOOP_INDEX == 0
  directLight.color *= windowSun(cameraPosition - vViewPosition * mat3(viewMatrix),
    directLight.direction * mat3(viewMatrix));
  #else
  directLight.color *= windowFrameSun(cameraPosition - vViewPosition * mat3(viewMatrix),
    directLight.direction * mat3(viewMatrix));
  #endif
  if (directLight.color != vec3(0.)) {
    vec3 roomSunOpen = directLight.color;
    vec2 roomMajor = majorSunShadow(cameraPosition - vViewPosition * mat3(viewMatrix),
      directLight.direction * mat3(viewMatrix));`
);
day = insertBefore(
  day,
  'vec2 roomMajor',
  'RE_Direct(',
  `directLight.color = mix(directLight.color, roomSunOpen * roomMajor.x, roomMajor.y);
  }
  `
);
// An analytic shadow with full weight already replaces the complete PCF
// result. The same applies to the stationary diffuser on covered surfaces.
day = replaceOnce(day, 'receiveShadow ) ? getShadow( directionalShadowMap',
  'receiveShadow && roomMajor.y < 1. ) ? getShadow( directionalShadowMap');
day = replaceOnce(day, 'receiveShadow ) ? getShadow( spotShadowMap',
  'receiveShadow && spotLightShadow.shadowIntensity > 0. ) ? getShadow( spotShadowMap');

// The frosted hallway is an extended rectangle, not a spot. Its radiance
// is the hall intensity (plus the former floor spill) over the pane area,
// so the pane, its spill and the bounce derive from one number. The
// representative direction keeps a plausible specular lobe.
day = replaceOnce(
  day,
  spot,
  `${spot}
    if (roomSource(spotLight.position,${vec3(HALL.spot)})) {
      vec3 hallF = hallIrradiance(cameraPosition - vViewPosition * mat3(viewMatrix));
      float hallFlux = length(hallF);
      directLight.direction = normalize(mat3(viewMatrix) * (hallF / max(hallFlux, 1e-5)));
      directLight.color = spotLight.color * (hallFlux * ${glsl((1 + PHOTOMETRY.spill / PHOTOMETRY.hall) / HALL_AREA)});
      directLight.visible = hallFlux > 1e-5;
    }
    // room-hall-end`
);
// The extended pane already includes the hallway spill. Suppress that
// point source before even computing attenuation on room receivers.
day = replaceOnce(activeLighting(day), 'if (pointLight.color != vec3(0.))',
  `if (pointLight.color != vec3(0.) && !roomSource(pointLight.position,${vec3(HALL.spill)}) &&
    !(roomSource(pointLight.position,${heater}) && behindWalnut(cameraPosition - vViewPosition * mat3(viewMatrix))))`);

// A single atlas holds three masks per plane and one RGB row for projected
// sky irradiance. Sample by the contact UVs, clamped inside each island.
const declaration = /* glsl */ `
  uniform sampler2D roomSources;
  uniform float roomReady;
`;

// Keep each emitter's term isolated, so blocking the hall leaves lamp and
// daylight intact. Use the sampled diffuser across static penumbras. In
// clear regions the live lamp map can still pick up a moving object.
const emitters = day
  .replace(
    HALL_END,
    `${HALL_END}
    if (roomSource(spotLight.position,${vec3(HALL.spot)})) directLight.color *= roomLight.r;
    if (roomSource(spotLight.position,${vec3(LAMP.position)})) directLight.color *= roomLight.g;`
  )
  .replace(
    spotShadow,
    `${spotShadow}
    if (roomSource(spotLight.position,${vec3(LAMP.position)}))
      spotLightShadow.shadowIntensity *= smoothstep(.95,1.,roomLight.g);`
  )
  .replace(
    point,
    `${point}
    if (roomSource(pointLight.position,${vec3(OIL.position)})) directLight.color *= roomLight.b;`
  );

// Most light on the sand is reflected from the underside of the roof.
// Rays escaping past the outer lip still resolve the six upright shadows.
const garden = day.replace(point, `${point}
  if (distance(pointLight.position,(viewMatrix*vec4(${OIL.position.map(glsl).join(',')},1.)).xyz)<.002) {
    vec3 q = cameraPosition - vViewPosition*mat3(viewMatrix)-${vec3(OIL.position)};
    float r = length(q.xz);
    float opening = smoothstep(.10,.28,abs(sin(3.*atan(q.z,q.x))));
    float pass = smoothstep(1.45,2.9,r/max(.01,-q.y));
    float spill = .22+.78*pass*opening;
    if (q.y > -.056 && q.y < .06 && r < .157) spill = 1.;
    if (q.y > .055 || (q.y < -.056 && r < .103)) spill = 0.;
    directLight.color *= spill;
  }
`);

// Specular anti-aliasing. The filtered normal map loses slope variance with
// distance and mip level. Return it to roughness from the screen-space
// spread of the shading normal, bounded so grazing planes stay sharp.
export const normalVariance = /* glsl */ `
  #if defined( USE_NORMALMAP ) || defined( USE_BUMPMAP )
  {
    vec3 slopeX = dFdx(normal), slopeY = dFdy(normal);
    float variance = .25 * (dot(slopeX,slopeX) + dot(slopeY,slopeY));
    roughnessFactor = sqrt(min(1., roughnessFactor*roughnessFactor + min(2.*variance, .18)));
  }
  #endif
`;

function plane(shader, uniforms, row) {
  Object.assign(shader.uniforms, uniforms);
  const sample = /* glsl */ `
    vec2 roomUV = clamp(vAoMapUv,.5/256.,1.-.5/256.);
    vec2 sourceUV = vec2(roomUV.x,(roomUV.y+${row}.)*.25);
    vec3 roomLight = mix(vec3(1.),texture2D(roomSources,sourceUV).rgb,roomReady);
  `;
  // The cosine integral of the actual sky aperture, already visibility
  // weighted by the stationary bake. roomLighting composes it with the
  // residual environment, the Cycles bounce and contact visibility once.
  const sky = /* glsl */ `
    float windowFlux = texture2D(roomSources,vec2(roomUV.x,(roomUV.y+3.)*.25))[${row}];
    vec3 roomWindowIrradiance = roomReady * windowFlux * cityDiffuse(
      cameraPosition - vViewPosition * mat3(viewMatrix), inverseTransformDirection(normal, viewMatrix),
      uWindowMap, cityFocal);
    #define ROOM_WINDOW_TERM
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
    shader.fragmentShader = sunAperture + common + shader.fragmentShader;
    hook(shader);
    if (material.normalMap) {
      microRelief(shader);
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_physical_fragment>',
        normalVariance + '#include <lights_physical_fragment>'
      );
    }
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
