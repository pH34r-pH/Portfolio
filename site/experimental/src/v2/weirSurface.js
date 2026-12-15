import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { sunAperture } from './skylineLight.js';

// Wetness map world bounds shared with deskFilm.js and workspaceProps.js.
const WET_RES = 192;
const WET_MIN_X = -1.15;
const WET_SPAN_X = 2.3;
const WET_MIN_Z = -1.15;
const WET_SPAN_Z = 1.6;

const MAX_DROPS = 280;

// World-space film volume, separately mapped to optical wetness for the desk.
const filmUnit = ((WET_SPAN_X * WET_SPAN_Z) / (WET_RES * WET_RES)) * 0.00045;

// Small displacements on the film are visual only. The two buffers
// propagate waves at 12 cm/s on the same grid as the measured volume.
// A dry cell absorbs the disturbance instead of carrying it across a gap.
const waveStep = 1 / 30;
const courantX = ((0.12 * waveStep * WET_RES) / WET_SPAN_X) ** 2;
const courantZ = ((0.12 * waveStep * WET_RES) / WET_SPAN_Z) ** 2;
class CapillaryWaves {
  constructor() {
    this.height = new Float32Array(WET_RES * WET_RES);
    this.previous = new Float32Array(WET_RES * WET_RES);
    this.elapsed = 0;
    this.active = 0;
  }

  strike(index, depth) {
    this.active = .9;
    this.height[index] = Math.max(-1, this.height[index] - Math.min(0.52, depth * 0.43));
  }

  advance(dt, grid) {
    if (this.active <= 0) return;
    this.active -= dt;
    if (this.active <= 0) {
      this.height.fill(0);
      this.previous.fill(0);
      this.elapsed = 0;
      return;
    }
    this.elapsed += dt;
    while (this.elapsed >= waveStep) {
      this.elapsed -= waveStep;
      this.propagate(grid);
    }
  }

  propagate(grid) {
    const { height, previous } = this;
    for (let i = 0; i < height.length; i++) {
      if (!grid[i] || i < WET_RES || i >= grid.length - WET_RES || !((i + 1) % WET_RES) || !(i % WET_RES)) {
        previous[i] = 0;
        continue;
      }
      const h = height[i];
      const dx = height[i + 1] + height[i - 1] - 2 * h;
      const dz = height[i + WET_RES] + height[i - WET_RES] - 2 * h;
      const velocity = (h - previous[i]) * 0.66;
      const next = h * 0.91 + velocity + courantX * dx + courantZ * dz;
      previous[i] = Math.max(-1, Math.min(1, next));
    }
    this.height = previous;
    this.previous = height;
  }
}

export class SurfaceFilm {
  constructor() {
    const wetGrid = new Float64Array(WET_RES * WET_RES);
    const wetBytes = new Uint8Array(WET_RES * WET_RES * 4);
    for (let i = 0; i < WET_RES * WET_RES; i++) {
      wetBytes[i * 4 + 2] = 128;
      wetBytes[i * 4 + 3] = 255;
    }
    const wetTex = new THREE.DataTexture(
      wetBytes,
      WET_RES,
      WET_RES,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    wetTex.minFilter = THREE.LinearFilter;
    wetTex.magFilter = THREE.LinearFilter;
    wetTex.wrapS = THREE.ClampToEdgeWrapping;
    wetTex.wrapT = THREE.ClampToEdgeWrapping;
    wetTex.needsUpdate = true;
    Object.assign(this, { wetGrid, wetBytes, wetTex });
    this.waves = new CapillaryWaves();
    this.wetActive = false;
    this.wetUploadTimer = 0;
    this.absorbed = 0;
    this.evaporated = 0;
  }

  // Normalize the kernel for splashes, so light and heavy drops leave
  // different amounts of water, even when a pixel is optically saturated.
  film(x, z, radius, volume, fraction = 0) {
    const cx = ((x - WET_MIN_X) / WET_SPAN_X) * WET_RES - 0.5;
    const cz = ((z - WET_MIN_Z) / WET_SPAN_Z) * WET_RES - 0.5;
    const rx = Math.max(1, (radius * WET_RES) / WET_SPAN_X);
    const rz = Math.max(1, (radius * WET_RES) / WET_SPAN_Z);
    let total = 0,
      taken = 0;
    for (let pass = fraction ? 1 : 0; pass < 2; pass++) {
      for (let j = Math.max(0, Math.floor(cz - rz)); j <= Math.min(WET_RES - 1, cz + rz); j++) {
        for (let i = Math.max(0, Math.floor(cx - rx)); i <= Math.min(WET_RES - 1, cx + rx); i++) {
          const weight = Math.max(0, 1 - ((i - cx) / rx) ** 2 - ((j - cz) / rz) ** 2);
          const index = j * WET_RES + i;
          if (fraction) {
            const transfer = this.wetGrid[index] * weight * fraction;
            this.wetGrid[index] -= transfer;
            taken += transfer;
          } else if (!pass) total += weight;
          else {
            const deposit = (volume * weight) / total;
            this.wetGrid[index] += deposit;
            this.waves.strike(index, deposit / filmUnit);
          }
        }
      }
      if (!fraction && !total) return 0;
    }
    this.wetActive = true;
    this.absorbed += taken;
    return Math.min(1, taken / filmUnit);
  }

  addSplash(wx, wz, radius = 0.032, amount = 0.85) {
    this.film(wx, wz, radius, Math.PI * radius * radius * amount * 0.00023);
  }
  wipe(x, z, radius = 0.03, fraction = 0.8) {
    return this.wetActive && fraction > 0 ? this.film(x, z, radius, 0, Math.min(1, fraction)) : 0;
  }
  sampleWetness(x, z) {
    if (!this.wetActive) return 0;
    const i = Math.floor(((x - WET_MIN_X) / WET_SPAN_X) * WET_RES);
    const j = Math.floor(((z - WET_MIN_Z) / WET_SPAN_Z) * WET_RES);
    if (i < 0 || j < 0 || i >= WET_RES || j >= WET_RES) return 0;
    return Math.min(1, this.wetGrid[j * WET_RES + i] / filmUnit);
  }

  evaporate(dt, parked = false) {
    if (!this.wetActive) return;
    this.wetUploadTimer += dt;
    // A film stays on the stone after the last ripple. While walking,
    // update that slow drying at 2 Hz without running any basin physics.
    if (this.wetUploadTimer < (parked ? .5 : this.waves.active > 0 ? waveStep : .15)) return;
    this.waves.advance(this.wetUploadTimer, this.wetGrid);
    // Integrate the depth-dependent loss exactly across different cadences.
    // A 0.45 mm bead takes about a minute to dry. A thin wiped trail
    // disappears first, with the centre of pooled drops lingering.
    const decay = -Math.expm1(-.018 * this.wetUploadTimer);
    this.wetActive = false;
    for (let i = 0; i < this.wetGrid.length; i++) {
      const removal = Math.min(this.wetGrid[i], decay * (.5 * filmUnit + this.wetGrid[i]));
      this.wetGrid[i] -= removal;
      this.evaporated += removal;
      const depth = this.wetGrid[i] / filmUnit;
      if (depth > 0) this.wetActive = true;
      else this.waves.height[i] = this.waves.previous[i] = 0;
      // R preserves the original wetness mask, G rolls off gradually even
      // in deep puddles, and B is a signed ripple around neutral 128.
      this.wetBytes[i * 4] = Math.round(255 * Math.min(1, depth));
      this.wetBytes[i * 4 + 1] = Math.round((255 * depth) / (depth + 0.7));
      this.wetBytes[i * 4 + 2] = 128 + Math.round(127 * this.waves.height[i]);
    }
    this.wetTex.needsUpdate = true;
    this.wetUploadTimer = 0;
  }
}

const dropVertex = /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vec4 instPos = instanceMatrix * vec4(position, 1.0);
        vec4 wp = modelMatrix * instPos;
        vWorldPos = wp.xyz;
        mat3 scale = mat3(instanceMatrix);
        vec3 scale2 = vec3(dot(scale[0], scale[0]), dot(scale[1], scale[1]), dot(scale[2], scale[2]));
        vWorldNormal = normalize(mat3(modelMatrix) * scale * (normal / scale2));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `;
const dropFragment = /* glsl */ `
      precision highp float;
      uniform float uDayFactor, uSunPower, uHasRefract, uRing;
      uniform vec3 uLamp, uSunDir;
      ${sunAperture}
      uniform vec2 uResolution;
      uniform sampler2D uRefractTex;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        // Physical water IOR 1.333: crystal-transparent interior, crisp gleaming refractive rim + bright pinpoint glints!
        float fres = pow(1.0 - ndv, 2.8);
        vec3 lampDir = normalize(uLamp - vWorldPos);
        vec3 winDir  = uSunDir;
        vec3 hallDir = normalize(vec3(1.80, 1.45, 0.20) - vWorldPos);
        float sLamp = pow(max(dot(N, normalize(V + lampDir)), 0.0), 140.0) * mix(2.8, 0.9, uDayFactor);
        float sWin  = pow(max(dot(N, normalize(V + winDir)), 0.0), 180.0) * (.11 + 3.8*uSunPower*windowSun(vWorldPos,winDir));
        float sHall = pow(max(dot(N, normalize(V + hallDir)), 0.0), 120.0) * 1.1;
        // Internal caustic refraction glow near lower hemisphere of droplet
        float caust = pow(clamp(1.0 - abs(ndv - 0.35), 0.0, 1.0), 3.0) * 0.38;
        vec3 rimCol = mix(vec3(0.76, 0.86, 0.98), vec3(0.96, 0.99, 1.0), uDayFactor);
        vec3 col = rimCol * (fres * 0.95 + caust * 0.45)
                 + vec3(1.0, 0.82, 0.56) * sLamp
                 + vec3(1.0, 0.99, 0.97) * sWin
                 + vec3(0.86, 0.94, 1.0) * sHall;
        float alpha = clamp(0.14 + fres * 0.68 + clamp(sLamp + sWin + sHall, 0.0, 1.0) * 0.85, 0.0, 0.96);
        // Bend the same capture as the basin. Restrict displacement to
        // the drop footprint and add the camera ring to the curved lens.
        vec3 ray = reflect(-V,N);
        float angle = length(cross(ray,V));
        float ring = uRing*step(0.,dot(ray,V))*(1.-smoothstep(.018,.071,
          abs(angle-.088/max(.14,distance(cameraPosition,vWorldPos)))));
        col += vec3(1.,.98,.94)*ring*1.65;
        alpha = min(.98,alpha+ring);
        if (uHasRefract>.5) {
          vec3 bend = mat3(viewMatrix)*(refract(-V,N,.7502)+V);
          vec2 uv = (gl_FragCoord.xy+bend.xy*9.)/uResolution;
          vec3 image = texture2D(uRefractTex,clamp(uv,.001,.999)).rgb;
          float transmit = (1.-alpha)*.52;
          col = (col*alpha+image*transmit)/(alpha+transmit);
          alpha += transmit;
        }
        gl_FragColor = vec4(col, alpha);
      }
    `;

// Draw only active droplets, stretched along their trajectories. Their
// simulation tracks physical volume independently of render geometry.
function addDropMesh(group) {
  const dropGeo = new THREE.IcosahedronGeometry(0.0046, 1);
  const dropUniforms = {
    uDayFactor: { value: 0.0 },
  };
  const dropMat = new THREE.ShaderMaterial({
    uniforms: dropUniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: dropVertex,
    fragmentShader: dropFragment,
  });
  const dropInst = new THREE.InstancedMesh(dropGeo, dropMat, MAX_DROPS);
  dropInst.name = 'Weir_SplashDroplets';
  dropInst.frustumCulled = false;
  dropInst.renderOrder = 8;
  group.add(dropInst);

  dropInst.count = 0;
  dropInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return dropInst;
}

export function createDroplets(group) {
  const dropInst = addDropMesh(group);
  const drops = Array.from({ length: MAX_DROPS }, () => ({
    active: false,
    x: 0,
    y: -10,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    r: 1.0,
    age: 0,
    volume: 0,
  }));
  const dummyPos = new THREE.Vector3();
  const dummyQuat = new THREE.Quaternion();
  const dummyScale = new THREE.Vector3();
  const dummyMat = new THREE.Matrix4();
  const upAxis = new THREE.Vector3(0, 1, 0);
  const velDir = new THREE.Vector3();

  function upload(day) {
    dropInst.material.uniforms.uDayFactor.value = day;
    let active = 0;
    for (const d of drops) {
      if (!d.active) continue;
      dummyPos.set(d.x, d.y, d.z);
      const speed = velDir.set(d.vx, d.vy, d.vz).length();
      if (speed > 0.08) dummyQuat.setFromUnitVectors(upAxis, velDir.normalize());
      else dummyQuat.identity();
      const stretch = 1 + Math.min(1.27, speed * 0.46);
      const width = d.r / Math.sqrt(stretch);
      dummyScale.set(width, d.r * stretch, width);
      dummyMat.compose(dummyPos, dummyQuat, dummyScale);
      dropInst.setMatrixAt(active++, dummyMat);
    }
    dropInst.count = active;
    if (active) dropInst.instanceMatrix.needsUpdate = true;
  }

  return { drops, upload, uniforms: dropInst.material.uniforms };
}
