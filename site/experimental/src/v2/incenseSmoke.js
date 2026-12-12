import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { sunAperture } from './roomSources.js';
const clamp = THREE.MathUtils.clamp;

// Separate Lagrangian particles. A swipe can open a gap in the plume without
// stretching a strip across it. A shared velocity field keeps the core thin.
const lifetime = 5.4;
const initialRise = 0.145; // metres per second at the ember
const slowRise = 0.026;
const count = 4608;

function makePoints(positions, sizes, opacity) {
  const geometry = new THREE.BufferGeometry();
  for (const [key, data, size] of [
    ['position', positions, 3],
    ['radius', sizes, 1],
    ['density', opacity, 1],
  ]) {
    geometry.setAttribute(key, new THREE.BufferAttribute(data, size).setUsage(THREE.DynamicDrawUsage));
  }
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uHeight: { value: 900 },
      uDay: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunPower: { value: 0 },
      uLamp: { value: new THREE.Vector3() },
      uRing: { value: 0 },
      uEmber: { value: new THREE.Vector3() },
      uHeat: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float density;
      attribute float radius;
      ${sunAperture}
      uniform float uHeight, uDay, uSunPower, uRing, uHeat;
      uniform vec3 uLamp, uSunDir, uEmber;
      varying float vDensity;
      varying vec3 vScatter;
      void main() {
        // Forward scattering makes fine smoke visible against the window.
        // Evaluate once per parcel. Keep the ember glow within a few cm.
        vec3 p = (modelMatrix * vec4(position,1.)).xyz;
        vec3 toEye = normalize(cameraPosition-p);
        vec3 cone = p-uLamp;
        float lamp = smoothstep(.48,.975,dot(normalize(cone),normalize(vec3(1.29,-.82,-.4))));
        vec3 d = p-uEmber;
        float ember = uHeat / (.006 + 12.*dot(d,d));
        float phase = .15 + .44*pow(max(0.,dot(-uSunDir,toEye)),3.);
        vScatter = mix(vec3(.21,.24,.31),vec3(.46,.53,.63),uDay);
        vScatter += vec3(1.,.85,.65)*phase*uSunPower*windowSun(p,uSunDir);
        vScatter += vec3(.48,.36,.24)*lamp / (1.+dot(cone,cone));
        vScatter += vec3(.106,.117,.14)*uRing + vec3(.75,.27,.06)*ember;
        vec4 cameraPoint = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * cameraPoint;
        float px = radius * uHeight * projectionMatrix[1][1] * length(modelMatrix[0].xyz)
          / max(0.05, -cameraPoint.z);
        gl_PointSize = clamp(px, 1.5, 72.);
        vDensity = density * min(1.0, px / 1.5);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vScatter;
      varying float vDensity;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float falloff = max(0., 1. - dot(p, p));
        gl_FragColor = vec4(vScatter, falloff * falloff * vDensity);
      }
    `,
  });
  const points = new THREE.Points(geometry, mat);
  points.name = 'Sandalwood smoke';
  points.frustumCulled = false;
  points.renderOrder = 7;
  const size = new THREE.Vector2();
  points.onBeforeRender = (renderer) => {
    mat.uniforms.uHeight.value = renderer.getRenderTarget()?.height || renderer.getDrawingBufferSize(size).y;
  };
  return points;
}

class Smoke {
  constructor() {
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const opacity = new Float32Array(count);
    const ages = new Float32Array(count).fill(lifetime);
    const velocity = new Float32Array(count * 3);
    const scatter = new Float32Array(count);
    const seed = Float32Array.from({ length: count }, () => Math.random());
    this.points = makePoints(positions, sizes, opacity);
    Object.assign(this, { positions, sizes, opacity, ages, velocity, scatter, seed });
    this.live = 0;
    this.emission = 600;
    this.weight = new Float32Array(count);
    this.carry = 0;
    this.strand = new Float32Array(count);
    this.v = new THREE.Vector3();
    this.draft = new THREE.Vector3();
    this.radial = new THREE.Vector3();
    this.direction = new THREE.Vector3();
    this.across = new THREE.Vector3();
  }

  reset() {
    if (!this.live) return;
    this.opacity.fill(0, 0, this.live);
    this.live = this.carry = 0;
    this.points.geometry.setDrawRange(0, 0);
    this.points.visible = false;
  }

  setDetail(level) {
    this.emission = 350 + 460 * clamp(level, 0, 1);
  }

  // Keep a packed, allocation-free active prefix. A cool plume or a low
  // detail tier submits only the surviving particles, even after burnout.
  retire(i) {
    const j = --this.live;
    this.opacity[j] = 0;
    if (i === j) return;
    for (let k = 0; k < 3; k++) {
      this.positions[3 * i + k] = this.positions[3 * j + k];
      this.velocity[3 * i + k] = this.velocity[3 * j + k];
    }
    this.ages[i] = this.ages[j];
    this.scatter[i] = this.scatter[j];
    this.strand[i] = this.strand[j];
    this.weight[i] = this.weight[j];
    const seed = this.seed[i];
    this.seed[i] = this.seed[j];
    this.seed[j] = seed;
  }

  // A downstroke compresses the hot column and sends wisps out to the
  // sides. Split around the ray in the camera's horizontal plane, keeping
  // neighbouring parcels on the same side of a curl. The seeded variation
  // stays with a parcel even if the pointer fires many times in one frame.
  disturb(ray, delta, isPuff) {
    const { positions, velocity, scatter, seed, v, radial, direction, across } = this;
    const magnitude = isPuff ? 0.88 : Math.min(1.15, delta.length() * 11);
    if (!magnitude) return;
    direction.copy(isPuff ? ray.direction : delta).normalize();
    const down = Math.max(0, -direction.y);
    across.set(-ray.direction.z, 0, ray.direction.x);
    if (across.lengthSq() < 1e-6) across.set(1, 0, 0);
    across.normalize();
    // Screen-space downward swipes point partly toward the lens. Divert
    // that component sideways too, so the plume cannot dive at the viewer.
    if (!isPuff) direction.multiplyScalar(1 - 0.92 * down);
    const angular = isPuff && Math.abs(ray.direction.y) > 0.92;
    for (let i = 0; i < this.live; i++) {
      const j = 3 * i;
      v.fromArray(positions, j).sub(ray.origin);
      const along = v.dot(ray.direction);
      if (along <= 0) continue;
      radial.copy(v).addScaledVector(ray.direction, -along);
      const strength = magnitude * Math.exp(-radial.lengthSq() / (isPuff ? 0.008 : 0.0045));
      if (strength < 0.0005) continue;
      const side = Math.tanh(65 * radial.dot(across) + 3.4 * (seed[i] - 0.5));
      const spread = 0.15 + 0.78 * down;
      const lateral = angular ? Math.cos(seed[i] * 6.283185) : side;
      const fanX = angular ? lateral : across.x * lateral;
      const fanZ = angular ? Math.sin(seed[i] * 6.283185) : across.z * lateral;
      const push = strength * (0.78 + 0.29 * seed[i]);
      const vx = velocity[j] + push * (direction.x + fanX * spread + 5 * radial.x);
      const vz = velocity[j + 2] + push * (direction.z + fanZ * spread + 5 * radial.z);
      const scale = 0.64 / Math.max(0.64, Math.sqrt(vx * vx + vz * vz));
      velocity[j] = vx * scale;
      velocity[j + 2] = vz * scale;
      const lift = velocity[j + 1] + push * (0.09 * Math.max(0, direction.y) - 0.11 * down);
      velocity[j + 1] = clamp(lift, slowRise, 0.225);
      const mix = strength * (0.61 + 0.63 * down);
      scatter[i] += (1 - scatter[i]) * (1 - Math.exp(-mix));
    }
  }

  emit(dt, emitter, emitting) {
    const { strand, seed, positions, velocity, scatter, emission } = this;
    this.carry += emitting ? emission * dt : 0;
    while (this.carry >= 1 && this.live < count) {
      this.carry--;
      const i = this.live++,
        j = i * 3;
      // Birth time is continuous even at 20 Hz. Weight follows the particle
      // so changing quality cannot flash the whole column brighter.
      this.weight[i] = 605 / emission;
      this.ages[i] = this.carry / emission - dt;
      // Preserve a common thin core. Advect lighter wisps away from it
      // after buoyancy gives way to turbulence, even in still air.
      strand[i] = seed[i] > 0.75 ? 1 : seed[i] < 0.21 ? -1 : 0;
      positions[j] = emitter.x + (seed[i] - 0.5) * 0.0007;
      positions[j + 1] = emitter.y;
      positions[j + 2] = emitter.z;
      velocity[j] = velocity[j + 2] = scatter[i] = 0;
      velocity[j + 1] = initialRise;
    }
  }

  advance(dt, t, emitter, emitting, air, day, cameraDirection) {
    const { positions, ages, velocity, scatter, strand, seed, opacity, sizes, points } = this;
    points.material.uniforms.uDay.value = day;
    this.emit(dt, emitter, emitting);
    const breeze = air * (0.172 + 0.028 * Math.sin(t));
    const tremor = 0.008 * Math.sin(t * 4.1) + 0.0035 * Math.sin(t * 8.7);
    const pressure = air * Math.max(0, -cameraDirection.y);
    for (let i = 0; i < this.live; i++) {
      const age = (ages[i] += dt);
      if (age >= lifetime) {
        this.retire(i--);
        continue;
      }
      const step = clamp(age, 0, dt);
      const j = i * 3;
      const x = positions[j],
        y = positions[j + 1],
        z = positions[j + 2];
      const churn = clamp((age - 0.34 + air * 0.22) / 1.12, 0, 1);
      const eddy = churn * (0.068 + 0.009 * seed[i]);
      const release = t - age;
      const phase = (strand[i] * 0.82 + (seed[i] - 0.5) * 0.27) * clamp((age - 0.56) / 1.56, 0, 1);
      const a = 20 * x + t * 1.09 + phase;
      const b = 25 * y - t * 2.18 + phase * 0.69;
      const c = 21 * z + t * 0.79 - phase;
      // A narrow laminar core sheds two outer sheets into small eddies.
      // A cool outer wisp has less lift, even at the top of a curl.
      const swirl = 0.29 * Math.sin((x + y) * 57 - t * 3.45 + phase);
      const drift = churn * (0.62 + 0.38 * Math.sin(t * 2.18 + y * 8));
      const dx =
        this.draft.x * drift +
        eddy * (Math.sin(b) + 0.64 * Math.cos(c) + swirl) +
        breeze * cameraDirection.x +
        tremor +
        0.006 * Math.sin(7.4 * release + 2 * Math.sin(1.7 * release));
      // Keep buoyancy independent of the camera pitch. A sustained flow
      // mixes in cool air and widens the stream instead of reversing it.
      const lift = initialRise - 0.029 * churn - (0.022 * age) / lifetime;
      const curl = eddy * 0.23 * (Math.sin(c) - Math.cos(a) - swirl);
      scatter[i] += (1 - scatter[i]) * step * 0.51 * pressure * pressure;
      const dy = Math.max(slowRise, (lift + curl) * (1 - 0.46 * scatter[i] - 0.25 * pressure));
      const dz =
        this.draft.z * drift + eddy * (Math.sin(a) - 0.75 * Math.cos(b)) + breeze * cameraDirection.z;
      const ease = 1 - Math.exp(-step * (6.3 - scatter[i] * 2.3));
      velocity[j] += (dx - velocity[j]) * ease;
      velocity[j + 1] += (dy - velocity[j + 1]) * ease;
      velocity[j + 2] += (dz - velocity[j + 2]) * ease;
      positions[j] += velocity[j] * step;
      positions[j + 1] += velocity[j + 1] * step;
      positions[j + 2] += velocity[j + 2] * step;
      const airiness = age / lifetime;
      const lobe = strand[i] === 0 ? 1 : 0.62;
      const radius =
        (0.0015 + 0.00092 * age + churn * (0.0011 + 0.0095 * airiness) * lobe) * (0.81 + seed[i] * 0.38);
      sizes[i] = radius + scatter[i] * 0.009;
      // The point sprite expands in two dimensions. Dilute it as it
      // spreads so a hard swipe cannot create a bright opaque cloud.
      const ratio = radius / sizes[i];
      opacity[i] =
        this.weight[i] *
        (0.033 - 0.012 * churn) *
        (0.96 + 0.14 * Math.sin(release * 6.8)) *
        (1 - airiness * airiness) *
        Math.min(1, age * 46) *
        ratio *
        ratio *
        (1 - scatter[i] * 0.72);
    }
    points.visible = this.live > 0;
    points.geometry.setDrawRange(0, this.live);
    if (!points.visible) return;
    for (const attr of Object.values(points.geometry.attributes)) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, this.live * attr.itemSize);
      attr.needsUpdate = true;
    }
  }
}

export function makeSmoke() {
  return new Smoke();
}
