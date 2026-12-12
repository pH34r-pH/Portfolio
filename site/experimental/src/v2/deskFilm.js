import { windowView } from './windowProbe.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { DESK_Y, DESK_Z, WEIR_Z } from './deskBuilder.js';

const vertexShader = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const fragmentShader = /* glsl */ `
  ${windowView}
  uniform sampler2D uWetTex;
  uniform float uDayFactor;
  uniform float uRingLight;
  uniform vec3 uHeroPos;
  uniform float uHeroShadowStrength;
  uniform float uHeroShadowRadius;
  varying vec3 vWorldPos;

  // The granite extends beyond the old overlay on the front lip. Taper
  // towards both bevels, stopping at the outside of the titanium trim.
  float slabMask(vec2 p) {
    vec2 rim = abs(p - vec2(0., ${WEIR_Z.toFixed(3)})) - vec2(.5275, .084);
    vec2 edge = vec2(.775, .408) - abs(p - vec2(0., ${(DESK_Z + 0.003).toFixed(3)}));
    return smoothstep(0., .007, max(rim.x, rim.y)) * smoothstep(0., .008, min(edge.x, edge.y));
  }

  float contactShadow(vec2 p) {
    vec2 shift = mix(vec2(.045, .030), vec2(-.025, .065), uDayFactor);
    vec2 d = (p - (uHeroPos.xz + shift)) / max(uHeroShadowRadius, .08);
    float r2 = dot(d, d);
    float soft = exp(-r2 * 1.45) * .65 + exp(-r2 * 4.5) * .35;
    return clamp(soft * uHeroShadowStrength * .56, 0., .62);
  }

  // G holds optical depth, B encodes signed capillary displacement. Use
  // the wetness texture's actual cell size on each axis (metres).
  vec3 filmNormal(vec2 uv, inout float coverage) {
    vec2 cell = 1. / vec2(textureSize(uWetTex, 0));
    vec2 left  = texture2D(uWetTex, uv - vec2(cell.x, 0.)).gb;
    vec2 right = texture2D(uWetTex, uv + vec2(cell.x, 0.)).gb;
    vec2 back  = texture2D(uWetTex, uv - vec2(0., cell.y)).gb;
    vec2 front = texture2D(uWetTex, uv + vec2(0., cell.y)).gb;
    float mean = .25 * (left.x + right.x + back.x + front.x);
    coverage = mix(coverage, mean, .36) * smoothstep(0., .16, coverage);
    vec2 heights = vec2(.00085, .0013);
    vec2 slope = vec2(dot(right - left, heights), dot(front - back, heights));
    slope /= 2. * cell * vec2(2.30, 1.60);
    return normalize(vec3(-slope.x, 1., -slope.y));
  }

  // Project the reflected ray onto the real window and hallway planes.
  // Soft edges approximate reflection blur on the uneven stone substrate.
  vec3 roomLight(vec3 p, vec3 ray) {
    vec2 pane = p.xy + ray.xy * ((1.825 + p.z) / max(.001, -ray.z));
    float frame = max(abs(pane.x) - 1.76, abs(pane.y - 1.475) - 1.35);
    float window = (1. - smoothstep(-.1, .1, frame)) * step(.001, -ray.z);
    window *= mix(.52, 1., smoothstep(0., .09, abs(abs(pane.x) - 1.16)));
    vec2 hall = p.zy + ray.zy * ((1.815 - p.x) / max(.001, ray.x));
    float border = max(abs(hall.x - .19) - .58, abs(hall.y - 1.475) - 1.35);
    float frosted = (1. - smoothstep(-.16, .16, border)) * step(.001, ray.x);
    vec3 sky = mix(vec3(.061, .082, .135), vec3(.72, .84, .96), uDayFactor);
    sky = .38 * sky + 1.35 * cityLight(ray, 1.2);
    return vec3(.018, .017, .016) + sky * window + vec3(.31, .36, .42) * frosted;
  }

  float ringImage(vec3 p, vec3 ray) {
    vec3 origin = (viewMatrix * vec4(p, 1.)).xyz;
    vec3 r = mat3(viewMatrix) * ray;
    vec2 hit = origin.xy - r.xy * origin.z / max(.001, r.z);
    float d = abs(length(hit) - .088);
    float blur = .0082 + .014 * abs(origin.z);
    return step(.001, r.z) * (1. - smoothstep(0., blur, d)) * (.0082 / blur);
  }

  vec3 reflection(vec3 n, vec3 p) {
    vec3 v = normalize(cameraPosition - p);
    vec3 r = reflect(-v, n);
    float fresnel = .0204 + .9796 * pow(1. - clamp(dot(v, n), 0., 1.), 5.);
    vec3 lamp = vec3(-1.24, 1.18, -.18) - p;
    float spot = pow(max(0., dot(r, normalize(lamp))), 95.) / dot(lamp, lamp);
    vec3 light = roomLight(p, r) + vec3(1., .79, .52) * spot * mix(3.6, 1.35, uDayFactor);
    light += vec3(1., .975, .94) * uRingLight * 35. * ringImage(p, r);
    // Compress the small emitter peaks before blending over the granite.
    vec3 spec = light * fresnel;
    return spec / (1. + spec * 4.);
  }

  void main() {
    vec2 p = vWorldPos.xz;
    float mask = slabMask(p);
    if (mask <= 0.) discard;
    float shadow = contactShadow(p) * mask;
    vec2 uv = (p + 1.15) / vec2(2.30, 1.60);
    float wet = texture2D(uWetTex, uv).g;
    vec3 spec = vec3(0.);
    if (wet > 0.) {
      vec3 n = filmNormal(uv, wet);
      wet *= mask;
      spec = reflection(n, vWorldPos) * wet * (1. - shadow);
    } else if (shadow < .001) discard;
    // Premultiplied blending keeps the original rock grain under the
    // thin layer. Absorption and reflected light vary independently.
    gl_FragColor = vec4(spec, 1. - (1. - shadow) * (1. - .42 * wet));
  }
`;

function dryTexture() {
  const texture = new THREE.DataTexture(new Uint8Array([0, 0, 128, 255]), 1, 1);
  texture.needsUpdate = true;
  return texture;
}

export function createDeskFilm(deskWetTex) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uWindowMap: { value: null },
      uWetTex: { value: deskWetTex || dryTexture() },
      uDayFactor: { value: 0 },
      uRingLight: { value: 0 },
      uHeroPos: { value: new THREE.Vector3(0, DESK_Y + 0.25, DESK_Z - 0.05) },
      uHeroShadowStrength: { value: 0.82 },
      uHeroShadowRadius: { value: 0.24 },
    },
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    vertexShader,
    fragmentShader,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 0.816), material);
  mesh.name = 'Granite surface film';
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, DESK_Y + 0.0006, DESK_Z + 0.003);
  mesh.renderOrder = 3;
  return mesh;
}
