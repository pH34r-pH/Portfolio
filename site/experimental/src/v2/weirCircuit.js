import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { DESK_Y, WEIR_Z } from './deskBuilder.js';
import { createBeveledBox } from './geoUtils.js';

import { LIP, HEIGHT, WIDTH } from './weirStream.js';
import { windowView } from './windowProbe.js';
import { roomProjection } from './roomReflection.js';
export const DRAIN_X = 0.491,
  DRAIN_Z = WEIR_Z + 0.047;

export function addWeirCircuit(group, stream, finish = null) {
  const brass = new THREE.MeshStandardMaterial({
    color: 0xb58a48,
    metalness: 0.89,
    roughness: 0.41,
    roughnessMap: finish,
  });
  const iron = new THREE.MeshStandardMaterial({ color: 0x272b30, metalness: 0.76, roughness: 0.31 });
  function add(geo, material, x, y, z) {
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, DESK_Y + y, z);
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  // Scalloped brass lip and a narrow slot fed up through the left cheek.
  add(createBeveledBox(0.043, 0.062, 0.052, 0.004, 3), iron, -0.546, 0.031, WEIR_Z);
  add(createBeveledBox(0.048, 0.004, 0.056, 0.001), brass, -0.545, 0.002, WEIR_Z);
  const nozzle = createBeveledBox(0.083, 0.016, 0.052, 0.003, 4);
  const uv = nozzle.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 3.9, 0.796 + uv.getY(i) * 1.25);
  add(nozzle, brass, LIP - 0.043, HEIGHT, WEIR_Z);
  add(createBeveledBox(0.077, 0.0022, 0.048, 0.0005), iron, LIP - 0.047, HEIGHT - 0.008, WEIR_Z);
  add(createBeveledBox(0.003, 0.007, WIDTH + 0.002, 0.001), iron, LIP - 0.0015, HEIGHT, WEIR_Z);

  const grating = add(new THREE.CylinderGeometry(0.019, 0.018, 0.004, 36), iron, DRAIN_X, -0.036, DRAIN_Z);
  grating.name = 'Recessed drain';
  const rim = add(new THREE.TorusGeometry(0.018, 0.0016, 8, 40), brass, DRAIN_X, -0.033, DRAIN_Z);
  rim.rotation.x = Math.PI / 2;
  const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.0018, 0.0016), brass, 7);
  const bar = new THREE.Matrix4();
  for (let i = -3; i <= 3; i++) {
    const z = i * 0.0045,
      w = 2 * Math.sqrt(0.0175 ** 2 - z * z);
    bars.setMatrixAt(i + 3, bar.makeScale(w, 1, 1).setPosition(DRAIN_X, DESK_Y - 0.033, DRAIN_Z + z));
  }
  group.add(bars);

  return addFallingSheet(add, stream);
}

function addFallingSheet(add, stream) {
  const uniforms = {
    uTime: { value: 0 },
    uIntercepted: { value: 0 },
    uDay: { value: 0 },
    uWindowMap: { value: null },
    uRefractTex: { value: null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uHasRefract: { value: 0 },
  };
  const fall = add(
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
    }),
    0,
    0,
    WEIR_Z
  );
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
