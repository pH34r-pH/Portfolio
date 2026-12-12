import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
const clamp = THREE.MathUtils.clamp;

// Separate Lagrangian particles. A swipe can open a gap in the plume without
// stretching a strip across it. A shared velocity field keeps the core thin.
const count = 3510,
  lifetime = 5.4,
  emission = 644;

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
        gl_PointSize = max(px, 1.5);
        vDensity = density * min(1.0, px / 1.5);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uDay;
      varying float vDensity;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float falloff = max(0., 1. - dot(p, p));
        vec3 color = mix(vec3(0.55, 0.62, 0.71), vec3(.79, .84, .91), uDay);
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
    this.cursor = 0;
    this.carry = 0;
    this.strand = new Float32Array(count);
    this.v = new THREE.Vector3();
    this.radial = new THREE.Vector3();
    this.direction = new THREE.Vector3();
  }

  reset() {
    this.ages.fill(lifetime);
    this.carry = 0;
  }

  disturb(ray, delta, isPuff) {
    const { ages, positions, velocity, scatter, v, radial, direction } = this;
    const magnitude = Math.min(2.4, delta.length() * 23);
    for (let i = 0; i < count; i++) {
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
    const { strand, seed, ages, positions, velocity, scatter } = this;
    this.carry += emitting ? emission * dt : 0;
    while (this.carry >= 1) {
      this.carry--;
      const i = this.cursor,
        j = i * 3;
      this.cursor = (this.cursor + 1) % count;
      const fraction = this.carry / emission;
      // Preserve a common thin core. Advect lighter wisps away from it
      // after buoyancy gives way to turbulence, even in still air.
      strand[i] = seed[i] > 0.75 ? 1 : seed[i] < 0.21 ? -1 : 0;
      ages[i] = 0;
      positions[j] = emitter.x + (seed[i] - 0.5) * 0.0004;
      positions[j + 1] = emitter.y - fraction * 0.24;
      positions[j + 2] = emitter.z;
      velocity[j] = velocity[j + 2] = scatter[i] = 0;
      velocity[j + 1] = 0.24;
    }
  }

  advance(dt, t, emitter, emitting, air, day, cameraDirection) {
    const { positions, ages, velocity, scatter, strand, seed, opacity, sizes, points } = this;
    points.material.uniforms.uDay.value = day;
    this.emit(dt, emitter, emitting);
    let any = false;
    for (let i = 0; i < count; i++) {
      const age = (ages[i] += dt);
      if (age >= lifetime) {
        opacity[i] = 0;
        continue;
      }
      any = true;
      const j = i * 3;
      const x = positions[j],
        y = positions[j + 1],
        z = positions[j + 2];
      const churn = clamp((age - 0.32 + air * 0.27) / 0.7, 0, 1);
      const eddy = churn * (0.128 + 0.031 * seed[i]);
      const phase = (strand[i] * .91 + (seed[i] - .5) * .91) * clamp((age - .52) / 1.42, 0, 1);
      const a = 20 * x + t * 1.56 + phase;
      const b = 25 * y - t * 3.1 + phase * 0.69;
      const c = 21 * z + t * 1.12 - phase;
      const wind = air * (0.23 + 0.042 * Math.sin(t + age));
      const dx = eddy * (Math.sin(b) + 0.64 * Math.cos(c)) + wind * cameraDirection.x;
      const dy = 0.24 - 0.06 * churn + eddy * (Math.sin(c) - Math.cos(a)) + wind * cameraDirection.y;
      const dz = eddy * (Math.sin(a) - 0.75 * Math.cos(b)) + wind * cameraDirection.z;
      const ease = Math.min(1, dt * (6.5 - scatter[i] * 2.8));
      velocity[j] += (dx - velocity[j]) * ease;
      velocity[j + 1] += (dy - velocity[j + 1]) * ease;
      velocity[j + 2] += (dz - velocity[j + 2]) * ease;
      positions[j] += velocity[j] * dt;
      positions[j + 1] += velocity[j + 1] * dt;
      positions[j + 2] += velocity[j + 2] * dt;
      // A jet from a high viewpoint can strike the desktop and fan out.
      if (positions[j + 1] < 0.005) {
        positions[j + 1] = 0.005;
        velocity[j + 1] = Math.max(0, -velocity[j + 1] * 0.15);
        scatter[i] = Math.max(0.5, scatter[i]);
      }
      const airiness = age / lifetime;
      sizes[i] =
        (0.00195 + 0.00094 * age + churn * (0.0028 + 0.014 * airiness)) * (0.78 + seed[i] * 0.44) +
        scatter[i] * 0.012;
      opacity[i] =
        (0.052 - 0.029 * churn) * (1 - airiness ** 1.7) * Math.min(1, age * 32) * (1 - scatter[i] * 0.9);
    }
    points.visible = any;
    for (const attr of Object.values(points.geometry.attributes)) attr.needsUpdate = true;
  }
}

export function makeSmoke() {
  return new Smoke();
}
