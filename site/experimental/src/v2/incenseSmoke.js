import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { sunAperture } from './roomSources.js';
import { ThermalColumn } from './thermalColumn.js';
import { PlumeScatter } from './plumeScatter.js';
const clamp = THREE.MathUtils.clamp;

const lifetime = 24;
const initialRise = 0.082; // metres per second at the ember
const slowRise = 0.017;
const count = 8192;

function smokeMaterial() {
  return new THREE.ShaderMaterial({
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
      attribute float secondary;
      attribute float radius;
      ${sunAperture}
      uniform float uHeight, uDay, uSunPower, uRing, uHeat;
      uniform vec3 uLamp, uSunDir, uEmber;
      varying float vDensity, vFalloff;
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
        vScatter *= 1. + secondary * vec3(.78,.84,.91);
        vec4 cameraPoint = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * cameraPoint;
        float px = .5 * radius * uHeight * projectionMatrix[1][1] * length(modelMatrix[0].xyz)
          / max(0.05, -cameraPoint.z);
        float variance = .19 * px * px + 1./12.;
        gl_PointSize = min(120., 7. * sqrt(variance));
        vFalloff = .125 * gl_PointSize * gl_PointSize / variance;
        vDensity = density * px * px / (6. * variance);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vScatter;
      varying float vDensity, vFalloff;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float depth = exp(-vFalloff * dot(p,p)) * vDensity;
        gl_FragColor = vec4(vScatter, 1.-exp(-depth));
      }
    `,
  });
}

export function makeSmokePoints(positions, sizes, opacity, secondary) {
  const geometry = new THREE.BufferGeometry();
  for (const [key, data, size] of [
    ['position', positions, 3],
    ['radius', sizes, 1],
    ['density', opacity, 1],
    ['secondary', secondary, 1],
  ]) {
    geometry.setAttribute(key, new THREE.BufferAttribute(data, size).setUsage(THREE.DynamicDrawUsage));
  }
  const mat = smokeMaterial();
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
    this.secondary = new Float32Array(count);
    this.points = makeSmokePoints(positions, sizes, opacity, this.secondary);
    Object.assign(this, { positions, sizes, opacity, ages, velocity, scatter, seed });
    this.live = 0;
    this.emission = 260;
    this.burning = 0;
    this.weight = new Float32Array(count);
    this.carry = 0;
    this.heat = new Float32Array(count);
    this.cooling = 0;
    this.v = new THREE.Vector3();
    this.draft = new THREE.Vector3();
    this.radial = new THREE.Vector3();
    this.direction = new THREE.Vector3();
    this.across = new THREE.Vector3();
  }

  reset() {
    this.burning = 0;
    if (!this.live) return;
    this.opacity.fill(0, 0, this.live);
    this.live = this.carry = 0;
    this.points.geometry.setDrawRange(0, 0);
    this.points.visible = false;
  }

  setDetail(level) {
    this.emission = 144 + 192 * clamp(level, 0, 1);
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
    this.heat[i] = this.heat[j];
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
    const { seed, positions, velocity, scatter, emission } = this;
    this.burning = emitting ? this.burning + dt : 0;
    this.carry += emitting ? emission * dt : 0;
    while (this.carry >= 1 && this.live < count) {
      this.carry--;
      const i = this.live++,
        j = i * 3;
      // Birth time is continuous even at 20 Hz. Weight follows the particle
      // so changing quality cannot flash the whole column brighter.
      // Fade in at the time of birth, so the front of a fresh column
      // stays diffuse as it climbs instead of forming a flat cap.
      const birth = this.burning - this.carry / emission;
      this.weight[i] = (240 / emission) * THREE.MathUtils.smoothstep(birth, 0, 0.48);
      this.ages[i] = this.carry / emission - dt;
      // Sample the full burning disc. There are no discrete filaments.
      const r = 0.00137 * Math.sqrt(seed[i]);
      const angle = this.seed[(i + 571) % count] * 2 * Math.PI;
      this.heat[i] = 1 - 0.039 * seed[i];
      positions[j] = emitter.x + r * Math.cos(angle);
      positions[j + 1] = emitter.y;
      positions[j + 2] = emitter.z + r * Math.sin(angle);
      velocity[j] = velocity[j + 2] = scatter[i] = 0;
      velocity[j + 1] = initialRise;
    }
  }

  // Heat drives the vertical speed. A smooth curl field entrains cool
  // air above the laminar zone. Every parcel at a point sees the same
  // velocity, even when an earlier gesture folded the plume back on itself.
  transport(i, step, t, emitter, air, camera) {
    const { positions, velocity, scatter, heat } = this;
    const j = 3 * i;
    const x = positions[j] - emitter.x,
      z = positions[j + 2] - emitter.z;
    const h = positions[j + 1] - emitter.y;
    const transition = THREE.MathUtils.smoothstep(h, 0.9, 1.12);
    const pressure = air * Math.max(0, -camera.y);
    scatter[i] += (1 - scatter[i]) * step * (0.38 * air + 0.61 * pressure);
    const churn = Math.min(1, transition + scatter[i] + 0.7 * air);
    const stirring = 1 - 1 / (1 + step * 3.2);
    this.column.mix(this, i, emitter, stirring);
    heat[i] /= 1 + step * (0.034 + 0.23 * scatter[i] + 0.095 * transition);
    const breeze = air * (0.153 + 0.016 * Math.sin(0.85 * t));
    const a = 32 * x + 0.59 * t;
    const b = 29 * h - 0.87 * t;
    const c = 35 * z - 0.46 * t;
    const roll = Math.sin(51 * (x + h) - 1.9 * t);
    const eddy = 0.029 * churn;
    // A weak breathing mode in the hot core keeps the silhouette from
    // looking machined. Its displacement is measured in millimetres.
    const wave = t - this.ages[i];
    const spread = (0.24 * heat[i] + 0.1 + 0.13 * Math.cos(wave * 1.65)) * Math.max(0, 1 - h / 0.36);
    const dx =
      air * this.draft.x +
      breeze * camera.x +
      x * spread +
      0.0028 * Math.sin(1.38 * t - 7 * h) +
      eddy * (Math.sin(b) + 0.76 * Math.cos(c) + 0.41 * roll);
    const dz =
      air * this.draft.z +
      breeze * camera.z +
      z * spread +
      0.0024 * Math.cos(1.61 * t - 9 * h) +
      eddy * (Math.sin(a) - 0.84 * Math.cos(b));
    const lift = slowRise + (initialRise - slowRise) * heat[i];
    const curl = eddy * 0.39 * (Math.sin(c) - Math.cos(a) - 0.41 * roll);
    const dy = Math.max(slowRise, (lift + curl) * (1 - 0.39 * scatter[i] - 0.22 * pressure));
    const drag = 1 - 1 / (1 + step * (5.6 - 2 * churn));
    velocity[j] += (dx - velocity[j]) * drag;
    velocity[j + 1] = clamp(velocity[j + 1] + (dy - velocity[j + 1]) * drag, slowRise, 0.225);
    velocity[j + 2] += (dz - velocity[j + 2]) * drag;
    positions[j] += velocity[j] * step;
    positions[j + 1] += velocity[j + 1] * step;
    positions[j + 2] += velocity[j + 2] * step;
    return churn;
  }

  // Overlapping kernels integrate optical depth. A cool parcel spreads
  // its mass over a wider area. Wind and turbulent mixing dilute it faster.
  density(i, age, t, churn) {
    const radius = 0.0034 + 0.0021 * Math.sqrt(age);
    const width = radius + 0.011 * churn + 0.009 * this.scatter[i];
    const flux = 0.83 + 0.12 * Math.sin((t - age) * 2.1) + 0.09 * Math.cos((t - age) * 3.73);
    const fade = 1 - THREE.MathUtils.smoothstep(age, 16, lifetime);
    // Do not manufacture more smoke as the column widens aloft.
    const spread = radius / width;
    this.sizes[i] = width;
    this.opacity[i] =
      this.weight[i] *
      flux *
      fade *
      Math.min(1, age * 30) *
      (0.000132 / radius) *
      Math.min(1, 0.0058 / radius) *
      spread *
      spread *
      (1 - 0.88 * this.scatter[i]) *
      (1 - this.cooling);
  }

  advance(dt, t, emitter, emitting, air, day, cameraDirection) {
    const { ages, points } = this;
    points.material.uniforms.uDay.value = day;
    // Relighting starts a new stream. Preserve the dilution of smoke
    // already aloft when we reset the burnout fade.
    if (emitting && this.cooling > 0) {
      for (let i = 0; i < this.live; i++) this.weight[i] *= 1 - this.cooling;
    }
    this.cooling = emitting ? 0 : Math.min(1, this.cooling + dt / 5);
    if (this.cooling >= 1) return this.reset();
    this.emit(dt, emitter, emitting);
    this.column ??= new ThermalColumn(count);
    this.column.deposit(this, emitter);
    for (let i = 0; i < this.live; i++) {
      // A birth exactly at frame end can round a few ns below zero in
      // the packed float buffer. Diffusion uses the square root of age.
      const age = (ages[i] = Math.max(0, ages[i] + dt));
      if (age >= lifetime) {
        this.retire(i--);
        continue;
      }
      const churn = this.transport(i, clamp(age, 0, dt), t, emitter, air, cameraDirection);
      this.density(i, age, t, churn);
    }
    points.visible = this.live > 0;
    points.geometry.setDrawRange(0, this.live);
    if (!points.visible) return;
    this.scattering ??= new PlumeScatter();
    this.scattering.resolve(this, emitter);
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
