import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
const clamp = THREE.MathUtils.clamp;

// Separate Lagrangian particles. A swipe can open a gap in the plume without
// stretching a strip across it. A shared velocity field keeps the core thin.
const lifetime = 5.4;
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
    uniforms: { uHeight: { value: 900 }, uDay: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float density;
      attribute float radius;
      uniform float uHeight;
      varying float vDensity;
      void main() {
        vec4 cameraPoint = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * cameraPoint;
        float px = radius * uHeight * projectionMatrix[1][1] * length(modelMatrix[0].xyz)
          / max(0.05, -cameraPoint.z);
        gl_PointSize = clamp(px, 1.5, 72.);
        vDensity = density * min(1.0, px / 1.5);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uDay;
      varying float vDensity;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float falloff = max(0., 1. - dot(p, p));
        vec3 color = mix(vec3(.42, .48, .59), vec3(.71, .79, .88), uDay);
        gl_FragColor = vec4(color, falloff * falloff * vDensity);
      }
    `,
  });
  const points = new THREE.Points(geometry, mat);
  points.name = 'Sandalwood smoke';
  points.frustumCulled = false;
  points.renderOrder = 7;
  const size = new THREE.Vector2();
  points.onBeforeRender = (renderer) => {
    mat.uniforms.uHeight.value =
      renderer.getRenderTarget()?.height || renderer.getDrawingBufferSize(size).y;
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

  disturb(ray, delta, isPuff) {
    const { ages, positions, velocity, scatter, v, radial, direction } = this;
    const magnitude = Math.min(2.4, delta.length() * 23);
    for (let i = 0; i < this.live; i++) {
      if (ages[i] >= lifetime) continue;
      const j = i * 3;
      v.fromArray(positions, j).sub(ray.origin);
      const along = v.dot(ray.direction);
      if (along <= 0) continue;
      radial.copy(v).addScaledVector(ray.direction, -along);
      const distanceSq = radial.lengthSq();
      const influence = Math.exp(-distanceSq / (isPuff ? 0.009 : 0.0045));
      if (influence < 0.01) continue;
      const kick = influence * (isPuff ? 1.35 : magnitude);
      if (isPuff) direction.copy(ray.direction);
      else direction.copy(delta).normalize();
      direction.addScaledVector(radial, 11);
      velocity[j] += kick * (direction.x + (Math.random() - 0.5) * 0.95);
      velocity[j + 1] += kick * (direction.y + (Math.random() - 0.5) * 0.85);
      velocity[j + 2] += kick * (direction.z + (Math.random() - 0.5) * 0.95);
      scatter[i] = Math.min(1, scatter[i] + kick * 0.68);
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
      velocity[j + 1] = 0.24;
    }
  }

  advance(dt, t, emitter, emitting, air, day, cameraDirection) {
    const { positions, ages, velocity, scatter, strand, seed, opacity, sizes, points } = this;
    points.material.uniforms.uDay.value = day;
    this.emit(dt, emitter, emitting);
    const breeze = air * (0.23 + 0.042 * Math.sin(t));
    const tremor = 0.012 * Math.sin(t * 5.4);
    for (let i = 0; i < this.live; i++) {
      const age = (ages[i] += dt);
      if (age >= lifetime) {
        this.retire(i--);
        continue;
      }
      const step = Math.min(dt, age);
      const j = i * 3;
      const x = positions[j],
        y = positions[j + 1],
        z = positions[j + 2];
      const churn = clamp((age - 0.21 + air * 0.2) / 0.75, 0, 1);
      const eddy = churn * (0.116 + 0.011 * seed[i]);
      const phase = (strand[i] * 0.82 + (seed[i] - 0.5) * 0.27) * clamp((age - 0.4) / 1.16, 0, 1);
      const a = 20 * x + t * 1.56 + phase;
      const b = 25 * y - t * 3.1 + phase * 0.69;
      const c = 21 * z + t * 1.12 - phase;
      // A narrow laminar core sheds two outer sheets into small eddies.
      // The secondary curl has zero divergence in the x/y plane.
      const swirl = 0.29 * Math.sin((x + y) * 57 - t * 5.1 + phase);
      const drift = churn * (0.62 + 0.38 * Math.sin(t * 3.1 + y * 8));
      const dx =
        this.draft.x * drift +
        eddy * (Math.sin(b) + 0.64 * Math.cos(c) + swirl) +
        breeze * cameraDirection.x +
        tremor;
      const dy =
        0.24 - 0.048 * churn + eddy * (Math.sin(c) - Math.cos(a) - swirl) + breeze * cameraDirection.y;
      const dz =
        this.draft.z * drift + eddy * (Math.sin(a) - 0.75 * Math.cos(b)) + breeze * cameraDirection.z;
      const ease = Math.min(1, step * (6.5 - scatter[i] * 2.8));
      velocity[j] += (dx - velocity[j]) * ease;
      velocity[j + 1] += (dy - velocity[j + 1]) * ease;
      velocity[j + 2] += (dz - velocity[j + 2]) * ease;
      positions[j] += velocity[j] * step;
      positions[j + 1] += velocity[j + 1] * step;
      positions[j + 2] += velocity[j + 2] * step;
      // A jet from a high viewpoint can strike the desktop and fan out.
      if (positions[j + 1] < 0.005) {
        positions[j + 1] = 0.005;
        velocity[j + 1] = Math.max(0, -velocity[j + 1] * 0.15);
        scatter[i] = Math.max(0.5, scatter[i]);
      }
      const airiness = age / lifetime;
      const lobe = strand[i] === 0 ? 1 : 0.62;
      sizes[i] =
        (0.00153 + 0.0011 * age + churn * (0.00116 + 0.011 * airiness) * lobe) * (0.81 + seed[i] * 0.38) +
        scatter[i] * 0.012;
      opacity[i] =
        this.weight[i] *
        (0.047 - 0.02 * churn) *
        (1 - airiness * airiness) *
        Math.min(1, age * 56) *
        (1 - scatter[i] * 0.9);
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
