import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { createBeveledBox } from './geoUtils.js';
import { coating, grip } from './hardwareFinish.js';
import { brushedFinish } from './surfaceWear.js';

const vec = (x, y, z) => new THREE.Vector3(x, y, z);
const up = vec(0, 1, 0);
const offset = (p, axis, distance) => p.clone().addScaledVector(axis, distance);
const midpoint = (a, b) => a.clone().lerp(b, 0.5);
const foot = vec(-1.46, 0.42, -0.18);
// The existing spot and all optical shaders use the centre of the diffuser.
const light = vec(-1.24, 1.18, -0.18);
const axis = light
  .clone()
  .sub(vec(0.05, 0.36, -0.58))
  .normalize();
const shoulder = vec(foot.x, 0.554, foot.z);
const elbow = vec(-1.625, 0.871, -0.022);
const wrist = offset(light, axis, 0.156);
const pivot = elbow.clone().sub(shoulder).cross(wrist.clone().sub(shoulder)).normalize();

function finishes({ wood }) {
  return {
    walnut: new THREE.MeshPhysicalMaterial({
      map: wood.map,
      normalMap: wood.normalMap,
      roughnessMap: wood.roughnessMap,
      normalScale: new THREE.Vector2(0.34, 0.34),
      color: 0x79553a,
      roughness: 0.64,
      clearcoat: 0.19,
      clearcoatRoughness: 0.43,
    }),
    // Black pigment below a colourless lacquer. The steel reflects
    // through the coating only where the edge has been chipped away.
    graphite: new THREE.MeshPhysicalMaterial({
      color: 0x191b20,
      roughness: 0.44,
      specularIntensity: 0.32,
      clearcoat: 0.86,
      clearcoatRoughness: 0.205,
      clearcoatRoughnessMap: coating,
    }),
    brass: brushedFinish('brass'),
    rubber: grip(),
    diffuser: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
  };
}

// Keep the model in a fixed working pose. Accumulate indexed parts by finish
// so that even the individual springs, pivots and collars cost five draws.
function workshop(materials) {
  const batches = new Map();
  function add(name, geometry, center, direction = up, tint) {
    if (center) {
      const q = new THREE.Quaternion().setFromUnitVectors(up, direction);
      geometry.applyQuaternion(q).translate(center.x, center.y, center.z);
    }
    if (!batches.has(name)) batches.set(name, { position: [], normal: [], uv: [], color: [], index: [] });
    const dst = batches.get(name);
    const base = dst.position.length / 3;
    const count = geometry.attributes.position.count;
    const index = geometry.index;
    for (let j = 0; j < (index ? index.count : count); j++) {
      dst.index.push(base + (index ? index.getX(j) : j));
    }
    for (const key of ['position', 'normal', 'uv']) dst[key].push(...geometry.attributes[key].array);
    if (tint) {
      for (let j = 0; j < count; j++) dst.color.push(...tint(geometry.attributes.uv.getY(j)));
    }
    geometry.dispose();
  }

  function finish() {
    const group = new THREE.Group();
    group.name = 'Counterbalanced architect lamp';
    for (const [name, batch] of batches) {
      const geometry = new THREE.BufferGeometry();
      geometry.setIndex(batch.index);
      for (const key of ['position', 'normal', 'uv', 'color']) {
        if (!batch[key].length) continue;
        geometry.setAttribute(key, new THREE.Float32BufferAttribute(batch[key], key === 'uv' ? 2 : 3));
      }
      const mesh = new THREE.Mesh(geometry, materials[name]);
      mesh.name = 'Architect lamp / ' + name;
      mesh.castShadow = mesh.receiveShadow = name !== 'diffuser';
      group.add(mesh);
    }
    return group;
  }
  return { add, finish };
}

function box(add, material, center, dimensions, bevel) {
  add(material, createBeveledBox(...dimensions, bevel, 2), center);
}

function cylinder(add, material, a, b, radius, sides = 18) {
  const geometry = new THREE.CylinderGeometry(radius, radius, a.distanceTo(b), sides);
  add(material, geometry, midpoint(a, b), b.clone().sub(a).normalize());
}

function turn(add, name, center, direction, profile, tint) {
  const points = profile.map(([x, y]) => new THREE.Vector2(x, y));
  add(name, new THREE.LatheGeometry(points, 48), center, direction, tint);
}

function plinth(add) {
  const at = (y) => vec(foot.x, y, foot.z);
  box(add, 'rubber', at(0.007), [0.246, 0.014, 0.246], 0.002);
  box(add, 'walnut', at(0.203), [0.26, 0.378, 0.26], 0.003);
  box(add, 'brass', at(0.393), [0.257, 0.002, 0.257], 0.0003);
  box(add, 'walnut', at(0.407), [0.26, 0.026, 0.26], 0.003);
  turn(add, 'graphite', foot, up, [
    [0, 0],
    [0.092, 0],
    [0.096, 0.002],
    [0.096, 0.009],
    [0.094, 0.012],
    [0.083, 0.018],
    [0.062, 0.021],
    [0.036, 0.023],
    [0.028, 0.027],
    [0.024, 0.034],
    [0, 0.034],
  ]);
  cylinder(add, 'brass', at(0.426), at(0.428), 0.0964, 48);
  cylinder(add, 'brass', at(0.454), at(0.475), 0.021, 32);
  cylinder(add, 'graphite', at(0.475), shoulder, 0.015);
  cylinder(add, 'brass', at(0.496), at(0.499), 0.016);
  cylinder(add, 'rubber', at(0.501), at(0.503), 0.0155);
}

function hinge(add, center, radius) {
  const at = (x) => offset(center, pivot, x);
  cylinder(add, 'graphite', at(-0.022), at(0.022), radius, 28);
  for (const sign of [-1, 1]) {
    cylinder(add, 'brass', at(0.022 * sign), at(0.026 * sign), radius * 0.83, 28);
    cylinder(add, 'rubber', at(0.026 * sign), at(0.027 * sign), radius * 0.58);
    cylinder(add, 'brass', at(0.027 * sign), at(0.032 * sign), radius * 0.44, 6);
    cylinder(add, 'graphite', at(0.032 * sign), at(0.0326 * sign), radius * 0.19, 6);
  }
}

function tensionSpring(add, a, b, turns) {
  const wire = [];
  const step = b.clone().sub(a);
  const radial = pivot.clone().cross(step).normalize();
  // The first and last turns close tightly over the brass attachment pins.
  for (let i = 0; i <= turns * 10; i++) {
    const t = i / (turns * 10);
    const phase = 0.2 * Math.PI * i;
    const r = 0.0065 * Math.min(1, t * 20, (1 - t) * 20);
    wire.push(
      offset(a, step, t)
        .addScaledVector(pivot, Math.cos(phase) * r)
        .addScaledVector(radial, Math.sin(phase) * r)
    );
  }
  const curve = new THREE.CatmullRomCurve3(wire);
  add('brass', new THREE.TubeGeometry(curve, turns * 10, 0.00115, 5, false));
}

function linkage(add, start, end, turns, side) {
  // The two parallel linkages straddle the elbow pivot in separate planes.
  const a = offset(start, pivot, side * 0.008);
  const b = offset(end, pivot, side * 0.008);
  const dir = b.clone().sub(a).normalize();
  const lateral = pivot.clone().cross(dir).normalize();
  for (const sign of [-1, 1]) {
    // Each end seats inside the circular hinge cheek.
    const rail = offset(midpoint(a, b), lateral, sign * 0.014);
    const frame = new THREE.Matrix4().makeBasis(lateral, dir, pivot.clone().negate());
    const beam = createBeveledBox(0.009, a.distanceTo(b), 0.014, 0.00125, 2);
    beam.applyMatrix4(frame);
    add('graphite', beam, rail);
  }
  const springA = a.clone().lerp(b, 0.12);
  const springB = a.clone().lerp(b, 0.53);
  for (const joint of [springA, springB]) {
    cylinder(add, 'graphite', offset(joint, lateral, -0.016), offset(joint, lateral, 0.016), 0.0047);
    cylinder(add, 'brass', offset(joint, pivot, -0.014), offset(joint, pivot, 0.014), 0.0033);
  }
  tensionSpring(add, offset(springA, pivot, side * 0.011), offset(springB, pivot, side * 0.011), turns);
}

// A shallow impact near the rolled lip. Carry the deformation through
// the reflector as well as the enamel shell, keeping the wall thickness.
function dentedShell(add, name, profile, tint) {
  const points = profile.map(([x,y])=>new THREE.Vector2(x,y));
  const g = new THREE.LatheGeometry(points,112);
  const p = g.attributes.position;
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const r=Math.hypot(x,z);
    const d2=((x-.052)/.012)**2+((z-.080)/.011)**2+((y+.007)/.014)**2;
    const offset=.0032*Math.exp(-d2)-.0005*Math.exp(-d2*.32);
    const s=1-offset/Math.max(r,.01);
    p.setXYZ(i,x*s,y-offset*.36,z*s);
  }
  g.computeVertexNormals();
  add(name,g,light,axis,tint);
}

function chippedEnamel(shader) {
  const impact = vec(.051,-.009,.078).applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(up,axis)).add(light);
  shader.uniforms.chipPoint = { value:impact };
  shader.fragmentShader = 'uniform vec3 chipPoint;\n' + shader.fragmentShader
    .replace('#include <metalnessmap_fragment>', `
      #include <metalnessmap_fragment>
      vec3 dp = cameraPosition - vViewPosition*mat3(viewMatrix) - chipPoint;
      float scratch = length(dp*vec3(.47,1.,.82)) + .00067*sin(dp.x*3200.)*cos(dp.y*2350.);
      float blur = .00041 + .45*fwidth(scratch);
      float bare = 1.-smoothstep(.0025-blur,.0025+blur,scratch);
      float fracture = 1.-smoothstep(.0037-blur,.0037+blur,scratch);
      diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.42,.36,.28),bare);
      metalnessFactor = .95*bare;
      roughnessFactor = mix(roughnessFactor,.64,fracture) - .24*bare;
    `)
    .replace('#include <lights_physical_fragment>', `
      #include <lights_physical_fragment>
      #ifdef USE_CLEARCOAT
        material.clearcoat *= 1.-fracture;
      #endif
    `);
}

function shade(add) {
  const at = (h) => offset(light, axis, h);
  // Rolled edge, spun enamel shell, stepped neck and rear ventilation gaps.
  dentedShell(add, 'graphite', [
    [0.101, -0.026],
    [0.105, -0.026],
    [0.107, -0.023],
    [0.106, -0.019],
    [0.098, -0.011],
    [0.078, 0.019],
    [0.068, 0.034],
    [0.052, 0.048],
    [0.04, 0.052],
    [0.036, 0.055],
    [0.035, 0.06],
    [0.035, 0.086],
    [0.033, 0.088],
    [0, 0.088],
  ]);
  cylinder(add, 'brass', at(0.085), at(0.093), 0.034, 36);
  cylinder(add, 'rubber', at(0.093), at(0.132), 0.027, 32);
  for (let i = 0; i < 5; i++) {
    const y = 0.094 + i * 0.007;
    cylinder(add, 'graphite', at(y), at(y + 0.0048), 0.0315, 32);
  }
  cylinder(add, 'brass', at(0.131), at(0.157), 0.015);
  const rim = new THREE.TorusGeometry(0.104, 0.0024, 8, 56);
  add('brass', rim.rotateX(Math.PI * 0.5), at(-0.025), axis);

  // Reverse winding inside the bell, with a warmer, brighter throat.
  dentedShell(
    add,
    'diffuser',
    [
      [0, 0.051],
      [0.034, 0.051],
      [0.05, 0.045],
      [0.065, 0.031],
      [0.075, 0.017],
      [0.095, -0.012],
      [0.101, -0.022],
      [0.101, -0.026],
    ],
    (t) => {
      const gain = 0.32 + 2.65 * (1 - t) ** 2;
      return [gain, 0.66 * gain, 0.32 * gain];
    }
  );
  cylinder(add, 'brass', at(0.024), at(0.052), 0.016, 24);
  turn(
    add,
    'diffuser',
    light,
    axis,
    [
      [0, -0.031],
      [0.01, -0.029],
      [0.02, -0.024],
      [0.027, -0.014],
      [0.03, -0.004],
      [0.029, 0.006],
      [0.025, 0.013],
      [0.018, 0.021],
      [0.015, 0.026],
      [0, 0.026],
    ],
    (t) => {
      const gain = 9.5 - 5 * t * t;
      return [gain, gain * 0.76, gain * 0.43];
    }
  );
}

function mains(add) {
  // High and low sections of the cable pass through the hollow plinth.
  // Stay behind the speaker base instead of passing through its plate.
  const along = (x) => vec(x, 0.145, 0.3);
  box(add, 'graphite', vec(-1.825, 0.15, 0.3), [0.01, 0.11, 0.072], 0.0016);
  box(add, 'rubber', along(-1.807), [0.026, 0.032, 0.024], 0.002);
  for (const y of [0.107, 0.193]) {
    cylinder(add, 'brass', vec(-1.821, y, 0.3), vec(-1.819, y, 0.3), 0.003);
  }
  cylinder(add, 'rubber', along(-1.794), along(-1.775), 0.0074);
  const cord = new THREE.CatmullRomCurve3([
    along(-1.775),
    vec(-1.765, 0.13, 0.297),
    vec(-1.766, 0.038, 0.235),
    vec(-1.768, 0.008, 0.138),
    vec(-1.731, 0.0065, 0.033),
    vec(-1.6, 0.0065, -0.009),
    vec(-1.48, 0.009, -0.026),
    vec(-1.46, 0.024, -0.05),
  ]);
  add('rubber', new THREE.TubeGeometry(cord, 48, 0.0042, 8, false));
  const flex = new THREE.CatmullRomCurve3([
    offset(shoulder, up, -0.036),
    offset(shoulder, pivot, -0.039),
    offset(midpoint(shoulder, elbow), pivot, -0.015),
    offset(elbow, pivot, -0.043),
    offset(midpoint(elbow, wrist), pivot, -0.033),
    offset(wrist, pivot, -0.041),
    offset(light, axis, 0.11),
  ]);
  add('rubber', new THREE.TubeGeometry(flex, 64, 0.0029, 7, false));
}

export function addArchitectLamp(room, textures) {
  const materials = finishes(textures);
  materials.graphite.onBeforeCompile = chippedEnamel;
  const { add, finish } = workshop(materials);
  plinth(add);
  linkage(add, shoulder, elbow, 18, 1);
  linkage(add, elbow, wrist, 16, -1);
  hinge(add, shoulder, 0.025);
  hinge(add, elbow, 0.024);
  hinge(add, wrist, 0.021);
  shade(add);
  mains(add);
  const lamp = finish();
  room.add(lamp);
  return lamp;
}
