import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { DESK_Y, WEIR_Z } from './deskBuilder.js';
import { fixedParts } from './fixedParts.js';
import { turned } from './weirJoinery.js';
import { createBeveledBox } from './geoUtils.js';

import { windowView } from './windowProbe.js';
import { roomProjection } from './roomReflection.js';
export const DRAIN_X = 0.491,
  DRAIN_Z = WEIR_Z + 0.047;

function basketDrain(add) {
  const at = (geometry) => geometry.translate(DRAIN_X, 0, DRAIN_Z - WEIR_Z);
  add('iron', at(turned([[20.7, -40], [20.7, -38.7], [20.22, -38], [0, -38]])));
  add('brass', at(turned([
    [20.22, -38], [20.2, -36.8], [19.85, -35.8], [19.72, -33.1], [19.6, -32.5],
    [19.3, -32.1], [18.7, -31.9], [17.2, -31.9], [16.48, -32.1], [16.2, -32.74], [16.2, -38],
  ])));
  for (let i = -3; i <= 3; i++) {
    const z = i * .0045;
    const w = 2 * Math.sqrt(.0175 ** 2 - z * z);
    add('brass', at(createBeveledBox(w, .0018, .0016, .00028).translate(0, -.0333, z)));
  }
}

export function addWeirCircuit(group, stream, finish = null) {
  const brass = new THREE.MeshStandardMaterial({
    name: 'Satin brass drain grille', color: 0xb58a48, metalness: .89, roughness: .41, roughnessMap: finish,
  });
  const iron = new THREE.MeshStandardMaterial({
    name: 'Dark drain basket', color: 0x343940, metalness: .72, roughness: .46, roughnessMap: finish,
  });
  brass.userData.turningOxide = 1;
  iron.userData.turningOxide = .21;
  const fittings = fixedParts({ brass, iron }, 'Weir plumbing');
  basketDrain(fittings.add);
  const hardware = fittings.finish();
  hardware.position.set(0, DESK_Y, WEIR_Z);
  group.add(hardware);
  return addFallingSheet(group, stream);
}

function addFallingSheet(group, stream) {
  const uniforms = {
    uTime: { value: 0 },
    uIntercepted: { value: 0 },
    uDay: { value: 0 },
    uWindowMap: { value: null },
    uRefractTex: { value: null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uHasRefract: { value: 0 },
  };
  const fall = new THREE.Mesh(
    stream.mesh,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorld;
      varying vec3 vSheetNormal;
      void main() {
        vUv = uv;
        vSheetNormal = mat3(modelMatrix)*normal;
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }
    `,
      fragmentShader: sheetFragment,
    })
  );
  fall.position.set(0, DESK_Y, WEIR_Z);
  fall.receiveShadow = true;
  group.add(fall);
  fall.name = 'Spillway';
  fall.renderOrder = 7;
  fall.material.forceSinglePass = true;
  return uniforms;
}

const sheetFragment = /* glsl */ `
      ${windowView}
      ${roomProjection}
      uniform sampler2D uRefractTex;
      uniform float uHasRefract;
      uniform vec2 uResolution;
      uniform float uIntercepted;
      uniform float uTime;
      uniform float uDay;
      varying vec2 vUv;
      varying vec3 vWorld;
      varying vec3 vSheetNormal;
      void main() {
        vec3 V = normalize(cameraPosition - vWorld);
        vec3 N = normalize(vSheetNormal);
        N = faceforward(N,-V,N);
        float phase = 49. * (uTime - vUv.y);
        float rib = sin(33. * vUv.x + .82 * sin(phase + 11. * vUv.x)
                      + .51 * sin(phase * 1.72 + vUv.x * 23.) + 1.2 * sin(19. * vUv.x + .41*phase));
        float edge = smoothstep(.81, 1., abs(vUv.x * 2. - 1.));
        N = normalize(N + vec3(.028 * sin(phase), .044 * cos(phase + 7. * vUv.x), .095 * rib));
        float fresnel = .02 + .98 * pow(1. - abs(dot(N, V)), 5.);
        vec3 R = reflect(-V, N);
        vec3 room = mix(vec3(.055,.051,.047), vec3(.88,.92,.96), smoothstep(.03,.91,R.y));
        vec2 pane = reflectedPane(vWorld, R, .037);
        vec3 reflected = room * (.14 + .74*uDay) * (1. - .94 * pane.x);
        if (pane.y > 0.) reflected += cityLightAt(vWorld, R, 1.2) * pane.y;
        float sparkle = pow(max(dot(R,normalize(vec3(-.72,.79,-.17))),0.), 95.);
        float glint = edge * .21 + .083 * pow(max(0.,rib), 5.) + sparkle * .6;
        float alpha = clamp(.063 + .76 * fresnel + glint, .065, .89);
        vec3 color = reflected + vec3(.55,.68,.77) * glint * (.38 + uDay);
        // Share the basin's unwarped background. At the crown a thin
        // moving lens reveals the mineral vein through the running water.
        if (uHasRefract > .5 && uIntercepted > .01) {
          vec2 uv = gl_FragCoord.xy / uResolution;
          vec3 front = faceforward(N, -V, N);
          vec3 bend = mat3(viewMatrix) * (refract(-V, front, .7502) + V);
          float film = smoothstep(.418,.441,vWorld.y) * smoothstep(.029,.064,vUv.y);
          float lens = .014 + edge*.014 + .008 * rib;
          vec2 offset = bend.xy * lens * vec2(uResolution.y / uResolution.x, 1.);
          vec3 through = texture2D(uRefractTex, clamp(uv + offset,.001,.999)).rgb;
          float transmission = (1. - alpha) * film * .69 * uIntercepted;
          color = (color * alpha + through * transmission) / (alpha + transmission);
          alpha += transmission;
        }
        gl_FragColor = vec4(color,alpha);
      }
    `;
