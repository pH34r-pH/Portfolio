import * as THREE from 'three';
import { wickSmoke } from './wickSmoke.js';

function turned(parent, profile, material) {
  const points = profile.map(([r, h]) => new THREE.Vector2(r / 1000, 0.328 + h / 1000));
  const part = new THREE.Mesh(new THREE.LatheGeometry(points, 48), material);
  part.castShadow = part.receiveShadow = true;
  parent.add(part);
  return part;
}

// The bright mantle surrounds a dim fuel-rich cone. Keep the base anchored
// on the wick as convection moves the tip, including the last gust of air.
function mantle(lantern) {
  const shape = new THREE.SphereGeometry(1, 18, 24);
  const material = new THREE.ShaderMaterial({
    uniforms: { lean: { value: new THREE.Vector2() }, strength: { value: 1 } },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform vec2 lean;
      uniform float strength;
      varying float h;
      varying vec3 n;
      void main() {
        h = position.y*.5+.5;
        vec2 edge = position.xz * (.012-.010*h) * sqrt(strength);
        vec2 p = edge + lean * h*h;
        n = normalMatrix*normal;
        gl_Position = projectionMatrix * modelViewMatrix *
          vec4(p.x,.362+.043*h*strength,p.y,1.);
      }`,
    fragmentShader: `
      varying float h;
      varying vec3 n;
      uniform float strength;
      void main() {
        float depth = abs(normalize(n).z);
        float mantle = smoothstep(.04,.26,h+.24*(1.-depth))*(1.-smoothstep(.36,1.,h));
        float cone = smoothstep(.08,.4,h+.46*(1.-depth));
        vec3 c = mix(vec3(.17,.33,1.7),vec3(3.8,.62,.035),smoothstep(.06,.24,h));
        c += vec3(10.,4.7,.95)*mantle*cone;
        float alpha = smoothstep(.01,.42,depth)*(.2+.78*cone)*(1.-smoothstep(.68,1.,h));
        gl_FragColor=vec4(c, smoothstep(.02,.35,strength)*alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const flame = new THREE.Mesh(shape, material);
  // Vertices live in unit-sphere coordinates until the shader. Give the
  // picker and frustum a wick-sized envelope in lantern space.
  shape.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.383, 0), 0.053);
  flame.raycast = (raycaster, hits) => {
    const core = shape.boundingSphere.clone().applyMatrix4(flame.matrixWorld);
    core.radius = 0.031;
    const point = raycaster.ray.intersectSphere(core, new THREE.Vector3());
    if (point) hits.push({ distance: point.distanceTo(raycaster.ray.origin), point, object: flame });
  };
  flame.renderOrder = 3;
  lantern.add(flame);
  return flame;
}

function oilBowl(lantern) {
  lantern.name = 'Yukimi / oil lantern';
  const bronze = new THREE.MeshStandardMaterial({ color: 0xa86b36, roughness: 0.36, metalness: 0.84 });
  turned(
    lantern,
    [
      [0, 0],
      [16, 0],
      [17, 2],
      [13, 4],
      [26, 7],
      [34, 15],
      [36, 20],
      [36.5, 22],
      [36, 23],
      [34, 23],
      [33, 20],
      [30, 15],
      [18, 9],
      [0, 9],
    ],
    bronze
  );
  turned(
    lantern,
    [
      [0, 18],
      [31, 18],
      [32.5, 18.6],
      [33, 19],
    ],
    new THREE.MeshPhysicalMaterial({ color: 0x4d280c, roughness: 0.11, clearcoat: 0.85 })
  );
  turned(
    lantern,
    [
      [0, 18],
      [8, 18],
      [5, 20],
      [3, 21],
      [3, 25],
      [0, 25],
    ],
    bronze
  );
}

export function createOilLamp(garden, lantern) {
  oilBowl(lantern);
  const char = new THREE.MeshStandardMaterial({ color: 0x231811, emissive: 0xff4606, roughness: 1 });
  turned(
    lantern,
    [
      [2, 25],
      [1.7, 34],
      [0, 35],
    ],
    char
  );
  const flame = mantle(lantern);
  const smoke = wickSmoke(lantern);
  const u = flame.material.uniforms;
  const light = new THREE.PointLight(0xffa04a, 0, 2.25, 2);
  // Fixed radiometric centre for the six pillar shadows in room-sources.
  light.position.copy(garden.position).add(lantern.position);
  light.position.y += 0.376;
  let lit = true,
    heat = 1,
    gust = 0;
  function toggle() {
    lit = !lit;
    gust = lit ? 0 : 1;
    smoke.toggle(lit);
    return lit;
  }
  function update(dt, time, exposure, day = 0) {
    heat = THREE.MathUtils.damp(heat, +lit, lit ? 6 : 15, dt);
    gust *= Math.exp(-7 * dt);
    smoke.update(dt, day, gust);
    const draft = Math.sin(5.1 * time + 0.7 * Math.sin(2.9 * time));
    const ripple = 0.55 * Math.sin(time * 23 + draft) + 0.45 * Math.cos(36.4 * time);
    const power = heat > 0.008 ? heat * (0.99 + 0.081 * draft + 0.09 * ripple) : 0;
    u.strength.value = power;
    u.lean.value.set(
      0.004 * draft + 0.002 * ripple + 0.035 * gust,
      0.005 * draft + 0.003 * Math.sin(12 * time) - 0.03 * gust
    );
    flame.visible = power > 0;
    char.emissiveIntensity = 0.21 * power + 1.9 * gust;
    light.intensity = power * exposure;
    light.color.setRGB(1, 0.35 + 0.048 * ripple, 0.052 + 0.014 * draft);
  }
  return {
    light,
    toggle,
    update,
    get lit() {
      return lit;
    },
  };
}
