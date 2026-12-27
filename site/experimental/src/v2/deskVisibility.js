import { activeLighting, microRelief } from './microRelief.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { sunAperture } from './roomSources.js';

export const worktopLight = /* glsl */ `
  uniform sampler2D worktopAtlas;
  uniform mat4 worktopMatrix[3];
  uniform vec3 worktopPower, worktopLamp, worktopRing, worktopSun;

  // Average the projected source footprint, leaving the centre hollow for
  // the camera's LED ring. A fractional mip integrates the space between
  // taps. It also avoids temporally noisy sampling in still photographs.
  vec3 emitter(vec2 uv, vec2 span, float lod, bool ring) {
    vec2 a = vec2(.5, .8660254) * span;
    vec2 b = vec2(-a.x,a.y);
    vec2 c = vec2(span.x,0.);
    vec3 rim = textureLod(worktopAtlas,uv+a,lod).rgb + textureLod(worktopAtlas,uv-a,lod).rgb
             + textureLod(worktopAtlas,uv+b,lod).rgb + textureLod(worktopAtlas,uv-b,lod).rgb
             + textureLod(worktopAtlas,uv+c,lod).rgb + textureLod(worktopAtlas,uv-c,lod).rgb;
    if (ring) return rim / 6.;
    return rim * .125 + textureLod(worktopAtlas,uv,lod).rgb * .25;
  }

  vec3 throughDesk(vec3 p, int tile) {
    float enabled = tile == 0 ? worktopPower.x : tile == 1 ? worktopPower.y : worktopPower.z;
    if (enabled < .5 || p.y < .38) return vec3(1.);
    vec4 clip = worktopMatrix[tile] * vec4(p,1.);
    vec2 local = .5 + .5 * clip.xy / max(.001,clip.w);
    if (clip.w < .001 || any(greaterThan(abs(local-.5),vec2(.499)))) return vec3(1.);
    vec2 uv = vec2(local.x,(local.y+float(tile))/3.);
    vec4 sample0 = textureLod(worktopAtlas, uv, 0.);
    // Test each elevated receiver against the highest blocker on this ray.
    // Quantisation is 3.14 mm. The bias prevents a fold shading itself.
    float height = max(0., p.y - .42);
    #ifdef ELEVATED_RECEIVER
    float self = smoothstep(.0035,.007,.8*(1.-sample0.a)-height);
    return mix(vec3(1.),sample0.rgb,self);
    #else
    float blocker = .8 * (1.-sample0.a);
    if (height > .002) {
      float covered = smoothstep(.0035,.007,blocker-height);
      return mix(vec3(1.),sample0.rgb,covered);
    }
    // Search beyond the last covered texel, otherwise a silhouette would
    // soften only on the inside. A white sample has inverse height one.
    float width = float(textureSize(worktopAtlas,0).x);
    vec4 coarse = textureLod(worktopAtlas,uv,tile == 0 ? 2. : 4.);
    float mask = max(.12,1.-min(coarse.r,min(coarse.g,coarse.b)));
    blocker = max(blocker, .8*(1.-coarse.a)/mask);
    if (blocker < .002) return sample0.rgb;
    // Solar half-angle, lamp diffuser and 88 mm LED ring radius. For
    // close emitters use the actual source-to-blocker distance.
    bool ring = tile == 2;
    float rise = (ring ? worktopRing.y : worktopLamp.y) - .42;
    float radius = tile == 0 ? .00465 * blocker / max(.15,worktopSun.y)
      : (ring ? .088 : .065) * blocker / max(.04,rise-blocker);
    radius = min(.044, radius);
    float guard = min(.5-abs(local.x-.5),.5-abs(local.y-.5));
    radius = min(radius,guard*.42);
    float lod = max(0.,log2(max(1.,radius*width*.36)));
    vec2 spread = radius * vec2(1./1.68,1./2.88) * (ring ? .92 : .69);
    return emitter(uv,spread,lod,ring);
    #endif
  }
`;

const sun = 'getDirectionalLightInfo( directionalLight, directLight );';
const spot = 'getSpotLightInfo( spotLight, geometryPosition, directLight );';
const point = 'getPointLightInfo( pointLight, geometryPosition, directLight );';

// Inject before BRDF evaluation. Reflected skylight, hall bounce, lightning
// and the tiny ember must remain when a single direct source is blocked.
const lighting = activeLighting(THREE.ShaderChunk.lights_fragment_begin)
  .replace(
    'spotLightShadow = spotLightShadows[ i ];',
    `$&
    // Keep room depth for walls and furniture. On the worktop use the
    // finite emitters once, without a harder shadow nested inside each.
    if (worktopPoint.y > .415 &&
        (distance(spotLight.position,(viewMatrix * vec4(worktopLamp,1.)).xyz)<.002 ||
        (worktopPower.z>.5 && distance(spotLight.position,(viewMatrix * vec4(worktopRing,1.)).xyz)<.002)))
      spotLightShadow.shadowIntensity = 0.;`
  )
  .replace(
    'receiveShadow ) ? getShadow( spotShadowMap',
    'receiveShadow && spotLightShadow.shadowIntensity > 0. ) ? getShadow( spotShadowMap'
  )
  .replace(
    sun,
    `${sun}
    if (dot(directLight.direction,mat3(viewMatrix)*worktopSun) > .99998)
      directLight.color *= windowSun(worktopPoint,worktopSun) * throughDesk(worktopPoint,0);`
  )
  .replace(
    spot,
    `${spot}
    if (directLight.visible) {
      if (distance(spotLight.position,(viewMatrix * vec4(worktopLamp,1.)).xyz)<.002)
        directLight.color *= throughDesk(worktopPoint,1);
      else if (distance(spotLight.position,(viewMatrix * vec4(worktopRing,1.)).xyz)<.002)
        directLight.color *= worktopLED;
    }`
  )
  .replace(
    point,
    `${point}
    if (directLight.visible && distance(pointLight.position,(viewMatrix*vec4(worktopRing,1.)).xyz)<.002)
      directLight.color *= worktopLED;`
  );

function attach(mat, uniforms, elevated) {
  const original = mat.onBeforeCompile,
    key = mat.customProgramCacheKey();
  mat.onBeforeCompile = function (shader, renderer) {
    original.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    const prefix = elevated ? '#define ELEVATED_RECEIVER\n' : '';
    shader.fragmentShader =
      prefix +
      worktopLight +
      sunAperture +
      shader.fragmentShader.replace(
        '#include <lights_fragment_begin>',
        `vec3 worktopPoint = cameraPosition - vViewPosition * mat3(viewMatrix);
      vec3 worktopLED = throughDesk(worktopPoint,2);
      ` + lighting
      );
    if (mat.normalMap) microRelief(shader);
  };
  mat.customProgramCacheKey = () => key + (elevated ? '-desk-prop' : '-worktop');
  mat.needsUpdate = true;
}

export function installDeskReceivers(uniforms, desk, cloth, hero) {
  const materials = new Set([desk.graniteMat]);
  desk.attachWeirFinish = material => attach(material, uniforms, true);
  function collect(m) {
    if (m.isMesh && m.material.isMeshStandardMaterial) materials.add(m.material);
  }
  for (const item of desk.group.children) {
    if (item !== desk.deskGroup && item !== desk.zabuton) item.traverse(collect);
  }
  cloth.mesh.traverse(collect);
  hero.incense.group.traverse(collect);
  for (const mat of materials) attach(mat, uniforms, mat !== desk.graniteMat);
}
