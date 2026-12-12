import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { DESK_Y, WEIR_Z } from './deskBuilder.js';
import { createBeveledBox } from './geoUtils.js';

export const INLET_X = -0.491,
  INLET_Z = WEIR_Z - 0.047;
export const DRAIN_X = 0.491,
  DRAIN_Z = WEIR_Z + 0.047;

export function addWeirCircuit(group) {
  const brass = new THREE.MeshStandardMaterial({ color: 0xc49451, metalness: 0.82, roughness: 0.28 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x272b30, metalness: 0.76, roughness: 0.31 });
  function add(geo, material, x, y, z) {
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, DESK_Y + y, z);
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  // Scalloped brass lip and a narrow slot fed up through the left cheek.
  add(createBeveledBox(0.043, 0.062, 0.052, 0.004, 3), iron, -0.546, 0.031, INLET_Z);
  add(createBeveledBox(0.048, 0.004, 0.056, 0.001), brass, -0.545, 0.002, INLET_Z);
  add(createBeveledBox(0.067, 0.016, 0.052, 0.003, 3), brass, -0.536, 0.062, INLET_Z);
  add(createBeveledBox(0.003, 0.007, 0.041, 0.001), iron, -0.502, 0.062, INLET_Z);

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

  return addFallingSheet(add);
}

function addFallingSheet(add) {
  // Vertices follow the trajectory of a thin sheet leaving a horizontal slot.
  // The stream narrows as it accelerates and terminates below the local level.
  const uniforms = { uTime: { value: 0 }, uDrop: { value: 0.06 }, uDay: { value: 0 } };
  const fall = add(
    new THREE.PlaneGeometry(1, 1, 18, 24),
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uDrop;
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vUv = uv;
        float p = 1.0 - uv.y;
        float age = p * sqrt(2.0 * uDrop / 9.81);
        float flow = sin(43.0 * (uTime - age) + 16.0 * uv.x);
        vec3 offset = vec3(0.117 * age + flow * p * 0.00055,
                           -0.5 * 9.81 * age * age,
                           (uv.x - 0.5) * 0.039 * (1.0 - 0.29 * p * p));
        vWorld = (modelMatrix * vec4(offset, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }
    `,
      fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uDay;
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vec3 N = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
        vec3 V = normalize(cameraPosition - vWorld);
        float phase = 62.0 * uTime + 7.4 * vUv.y;
        float thread = pow(0.5 + 0.5 * sin(49.0 * vUv.x + 0.62 * sin(phase)), 6.0);
        float edge = smoothstep(0.77, 1.0, abs(vUv.x * 2.0 - 1.0));
        float fresnel = pow(1.0 - abs(dot(N, V)), 3.0);
        vec3 soft = mix(vec3(0.22, 0.26, 0.31), vec3(0.67, 0.73, 0.79), uDay);
        gl_FragColor = vec4(soft + 0.58 * edge + 0.35 * thread + fresnel * 0.35,
          min(0.90, 0.15 + edge * 0.46 + thread * 0.13 + fresnel * 0.31));
      }
    `,
    }),
    -0.501,
    0.062,
    INLET_Z
  );
  fall.name = 'Spillway';
  fall.renderOrder = 7;
  fall.material.forceSinglePass = true;
  return (dt, level, day) => {
    uniforms.uTime.value = (uniforms.uTime.value + dt) % 1000;
    uniforms.uDrop.value = 0.062 + 0.04 - level + 0.003;
    uniforms.uDay.value = day;
  };
}
