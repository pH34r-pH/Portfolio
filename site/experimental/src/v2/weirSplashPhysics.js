import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { DESK_Y, DESK_Z, WEIR_Z } from './deskBuilder.js';
import { addWeirCircuit, INLET_X, INLET_Z, DRAIN_X, DRAIN_Z } from './weirCircuit.js';

const NX = 96;
const NZ = 16;
const TROUGH_W = 1.03;
const TROUGH_D = 0.152;
const TROUGH_HALF_W = TROUGH_W * 0.5;
const TROUGH_HALF_D = TROUGH_D * 0.5;

// Wetness map world bounds (must match v4RoomLoader.js shader: X in [-1.15, 1.15], Z in [-1.15, 0.45])
const WET_RES = 192;
const WET_MIN_X = -1.15;
const WET_SPAN_X = 2.30;
const WET_MIN_Z = -1.15;
const WET_SPAN_Z = 1.60;

const MAX_DROPS = 280;

export function createWeirSplashSystem(random = Math.random) {
  const group = new THREE.Group();
  group.name = 'Recirculating water weir';
  const updateFall = addWeirCircuit(group);

  // Finite volumes. h in metres, face velocities in m/s, all exchanged volumes in cubic metres.
  const cells = NX * NZ;
  const h = new Float64Array(cells), change = new Float64Array(cells);
  const u = new Float32Array(cells), w = new Float32Array(cells);
  const energy = new Float32Array(cells);
  const dx = TROUGH_W / NX, dz = TROUGH_D / NZ, area = dx * dz;
  const bed = DESK_Y - 0.040, nominal = 0.025, fixedDt = 1 / 180;
  const xx = Float64Array.from({ length: NX }, (_, i) => (i + 0.5) * dx - TROUGH_HALF_W);
  const zz = Float64Array.from({ length: NZ }, (_, i) => WEIR_Z + (i + 0.5) * dz - TROUGH_HALF_D);
  let initial = 0, incoming = 0, drained = 0, spilled = 0, evaporated = 0, absorbed = 0;
  let stone = null, elapsed = 0, clock = 0;
  const clamp = THREE.MathUtils.clamp;
  const waveBytes = new Uint8Array(NX * NZ * 4);
  for (let i = 0; i < NX * NZ; i++) {
    waveBytes[i * 4 + 0] = 128;
    waveBytes[i * 4 + 1] = 128;
    waveBytes[i * 4 + 2] = 128;
    waveBytes[i * 4 + 3] = 0;
  }
  const waveTex = new THREE.DataTexture(waveBytes, NX, NZ, THREE.RGBAFormat, THREE.UnsignedByteType);
  waveTex.minFilter = THREE.LinearFilter;
  waveTex.magFilter = THREE.LinearFilter;
  waveTex.wrapS = THREE.ClampToEdgeWrapping;
  waveTex.wrapT = THREE.ClampToEdgeWrapping;
  waveTex.needsUpdate = true;
  const solidMask = new Uint8Array(NX * NZ);

  // World-space film volume, separately mapped to optical wetness for the desk.
  const filmUnit = WET_SPAN_X * WET_SPAN_Z / (WET_RES * WET_RES) * 0.00045;
  const wetGrid = new Float64Array(WET_RES * WET_RES);
  const wetBytes = new Uint8Array(WET_RES * WET_RES * 4);
  for (let i = 0; i < WET_RES * WET_RES; i++) {
    wetBytes[i * 4 + 3] = 255;
  }
  const wetTex = new THREE.DataTexture(wetBytes, WET_RES, WET_RES, THREE.RGBAFormat, THREE.UnsignedByteType);
  wetTex.minFilter = THREE.LinearFilter;
  wetTex.magFilter = THREE.LinearFilter;
  wetTex.wrapS = THREE.ClampToEdgeWrapping;
  wetTex.wrapT = THREE.ClampToEdgeWrapping;
  wetTex.needsUpdate = true;

  let wetActive = false;
  let wetUploadTimer = 0;

  // Instanced ballistic drops.
  const dropGeo = new THREE.IcosahedronGeometry(0.0046, 1);
  const dropUniforms = {
    uDayFactor: { value: 0.0 },
  };
  const dropMat = new THREE.ShaderMaterial({
    uniforms: dropUniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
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
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uDayFactor;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        // Physical water IOR 1.333: crystal-transparent interior, crisp gleaming refractive rim + bright pinpoint glints!
        float fres = pow(1.0 - ndv, 2.8);
        vec3 lampDir = normalize(vec3(-1.24, 1.18, -0.18) - vWorldPos);
        vec3 winDir  = normalize(vec3(0.15, 0.55, -0.82));
        vec3 hallDir = normalize(vec3(1.80, 1.45, 0.20) - vWorldPos);
        float sLamp = pow(max(dot(N, normalize(V + lampDir)), 0.0), 140.0) * mix(2.8, 0.9, uDayFactor);
        float sWin  = pow(max(dot(N, normalize(V + winDir)), 0.0), 180.0) * (0.65 + 2.4 * uDayFactor);
        float sHall = pow(max(dot(N, normalize(V + hallDir)), 0.0), 120.0) * 1.1;
        // Internal caustic refraction glow near lower hemisphere of droplet
        float caust = pow(clamp(1.0 - abs(ndv - 0.35), 0.0, 1.0), 3.0) * 0.38;
        vec3 rimCol = mix(vec3(0.76, 0.86, 0.98), vec3(0.96, 0.99, 1.0), uDayFactor);
        vec3 col = rimCol * (fres * 0.95 + caust * 0.45)
                 + vec3(1.0, 0.82, 0.56) * sLamp
                 + vec3(1.0, 0.99, 0.97) * sWin
                 + vec3(0.86, 0.94, 1.0) * sHall;
        float alpha = clamp(0.14 + fres * 0.68 + clamp(sLamp + sWin + sHall, 0.0, 1.0) * 0.85, 0.0, 0.96);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const dropInst = new THREE.InstancedMesh(dropGeo, dropMat, MAX_DROPS);
  dropInst.name = 'Weir_SplashDroplets';
  dropInst.frustumCulled = false;
  dropInst.renderOrder = 8;
  group.add(dropInst);

  const drops = Array.from({ length: MAX_DROPS }, () => ({
    active: false,
    x: 0, y: -10, z: 0,
    vx: 0, vy: 0, vz: 0,
    r: 1.0,
    age: 0, volume: 0,
  }));
  let dropCursor = 0;
  let splashCooldown = 0;
  let totalSplashEnergy = 0; // Exposed for subtle audio plip feedback!

  const dummyPos = new THREE.Vector3();
  const dummyQuat = new THREE.Quaternion();
  const dummyScale = new THREE.Vector3();
  const dummyMat = new THREE.Matrix4();
  const upAxis = new THREE.Vector3(0, 1, 0);
  const velDir = new THREE.Vector3();


  dropInst.count = 0;
  dropInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  // Normalize the kernel for splashes, so light and heavy drops leave
  // different amounts of water, even when a pixel is optically saturated.
  function film(x, z, radius, volume, fraction = 0) {
    const cx = (x - WET_MIN_X) / WET_SPAN_X * WET_RES - 0.5;
    const cz = (z - WET_MIN_Z) / WET_SPAN_Z * WET_RES - 0.5;
    const rx = Math.max(1, radius * WET_RES / WET_SPAN_X);
    const rz = Math.max(1, radius * WET_RES / WET_SPAN_Z);
    let total = 0, taken = 0;
    for (let pass = fraction ? 1 : 0; pass < 2; pass++) {
      for (let j = Math.max(0, Math.floor(cz - rz)); j <= Math.min(WET_RES - 1, cz + rz); j++) {
        for (let i = Math.max(0, Math.floor(cx - rx)); i <= Math.min(WET_RES - 1, cx + rx); i++) {
          const weight = Math.max(0, 1 - ((i - cx) / rx) ** 2 - ((j - cz) / rz) ** 2);
          const index = j * WET_RES + i;
          if (fraction) {
            const transfer = wetGrid[index] * weight * fraction;
            wetGrid[index] -= transfer;
            taken += transfer;
          } else if (!pass) total += weight;
          else wetGrid[index] += volume * weight / total;
        }
      }
      if (!fraction && !total) return 0;
    }
    wetActive = true;
    absorbed += taken;
    return Math.min(1, taken / filmUnit);
  }

  function addSplash(wx, wz, radius = 0.032, amount = 0.85) {
    film(wx, wz, radius, Math.PI * radius * radius * amount * 0.00023);
  }
  function wipe(x, z, radius = 0.03, fraction = 0.8) {
    return wetActive && fraction > 0 ? film(x, z, radius, 0, Math.min(1, fraction)) : 0;
  }
  function sampleWetness(x, z) {
    if (!wetActive) return 0;
    const i = Math.floor((x - WET_MIN_X) / WET_SPAN_X * WET_RES);
    const j = Math.floor((z - WET_MIN_Z) / WET_SPAN_Z * WET_RES);
    if (i < 0 || j < 0 || i >= WET_RES || j >= WET_RES) return 0;
    return Math.min(1, wetGrid[j * WET_RES + i] / filmUnit);
  }

  function evaporate(dt) {
    if (!wetActive) return;
    wetUploadTimer += dt;
    if (wetUploadTimer < 1 / 30) return;
    wetActive = false;
    for (let i = 0; i < wetGrid.length; i++) {
      const removal = Math.min(wetGrid[i], wetUploadTimer * (0.09 * filmUnit + 0.17 * wetGrid[i]));
      wetGrid[i] -= removal;
      evaporated += removal;
      const wet = Math.min(1, wetGrid[i] / filmUnit);
      if (wet > 0) wetActive = true;
      wetBytes[i * 4] = wetBytes[i * 4 + 1] = wetBytes[i * 4 + 2] = Math.round(255 * wet);
    }
    wetTex.needsUpdate = true;
    wetUploadTimer = 0;
  }

  const col = x => clamp(Math.floor((x + TROUGH_HALF_W) / dx), 0, NX - 1);
  const row = z => clamp(Math.floor((z - WEIR_Z + TROUGH_HALF_D) / dz), 0, NZ - 1);
  function closestWater(x, z) {
    const i = col(x);
    let j = row(z);
    const direction = z < WEIR_Z ? -1 : 1;
    while (solidMask[j * NX + i]) j += direction;
    return j * NX + i;
  }

  // Update a moving, impermeable ellipse. The fluid displaced by the nose
  // replenishes cells exposed at the tail. Spread any residual over nearby
  // open cells (the amount varies as the ellipse crosses cell boundaries).
  function moveStone(next, speed = 0) {
    if (next === stone) return;
    const first = stone === null;
    const start = first ? 0 : col(Math.min(next, stone) - 0.093);
    const end = first ? NX - 1 : col(Math.max(next, stone) + 0.093);
    let volume = 0, fluid = 0, open = 0;
    for (let j = 0; j < NZ; j++) {
      const side = (zz[j] - WEIR_Z) / 0.045;
      for (let i = start; i <= end; i++) {
        const k = j * NX + i;
        const inside = ((xx[i] - next) / 0.054) ** 2 + side * side < 1;
        if (first) {
          h[k] = inside ? 0 : nominal;
          initial += h[k] * area;
        } else if (inside) {
          volume += h[k];
          h[k] = 0;
        } else {
          // A provisional depth for the just-exposed wake. Correct below
          // even if the channel is almost drained after repeated splashes.
          if (solidMask[k]) {
            const exposed = nominal * (1 - Math.min(0.65, Math.abs(speed) * 0.32));
            h[k] = exposed;
            volume -= exposed;
          }
          fluid += h[k];
          open++;
        }
        solidMask[k] = inside;
      }
    }
    if (!first) {
      const scale = volume < 0 && fluid > 0 ? Math.max(0, 1 + volume / fluid) : 1;
      const fill = Math.max(0, volume) / open;
      const push = clamp(speed, -1.8, 1.8);
      for (let j = 0; j < NZ; j++) {
        for (let i = start; i <= end; i++) {
          const k = j * NX + i;
          if (solidMask[k]) continue;
          h[k] = h[k] * scale + fill;
          // Drag along the moving boundary, with stronger pressure on the
          // leading side. Tangential velocity can flow past the stone.
          const sx = (xx[i] - next) / 0.054, sz = (zz[j] - WEIR_Z) / 0.045;
          const impact = Math.max(0, push * sx) * Math.max(0, 1.65 - sx * sx - sz * sz);
          u[k] += (push * 0.7 - u[k]) * impact * 0.28;
          w[k] += (sz * Math.abs(push) - w[k]) * impact * 0.20;
        }
      }
    }
    stone = next;
  }
  // A droplet carries the exact volume removed from its source cell.
  function eject(k, vx, vy, vz, radius) {
    if (h[k] < 0.003) return;
    const d = drops[dropCursor];
    if (d.active) return;
    const volume = Math.min(4 * Math.PI / 3 * radius ** 3, 0.32 * area * h[k]);
    d.active = true;
    d.x = xx[k % NX] + dx * (random() - 0.5);
    d.z = zz[Math.floor(k / NX)] + dz * (random() - 0.5);
    d.y = bed + h[k];
    d.vx = vx; d.vy = vy; d.vz = vz;
    d.r = Math.cbrt(volume * 3 / (4 * Math.PI)) / 0.0046;
    d.volume = volume;
    d.age = 0;
    h[k] -= volume / area;
    energy[k] = 1;
    dropCursor = (dropCursor + 1) % MAX_DROPS;
  }

  function injectImpulse(x, z, vx = 0, vz = 0, strength = 1) {
    if (stone === null) return;
    const power = clamp(strength, 0, 1.6);
    const speed = Math.min(3, Math.hypot(vx, vz));
    const radius = 0.024 + 0.012 * power;
    for (let j = row(z - radius); j <= row(z + radius); j++) {
      for (let i = col(x - radius); i <= col(x + radius); i++) {
        const k = j * NX + i;
        const sx = (xx[i] - x) / radius, sz = (zz[j] - z) / radius;
        const gain = Math.max(0, 1 - sx * sx - sz * sz) * power;
        u[k] += gain * (0.9 * (sx + dx / radius * 0.5) + vx * 0.22);
        w[k] += gain * (0.9 * (sz + dz / radius * 0.5) + vz * 0.22);
        energy[k] += gain * 0.72;
      }
    }
    totalSplashEnergy = Math.min(1, totalSplashEnergy + power * 0.45);
    if (splashCooldown > 0) return;
    splashCooldown = 0.032;
    const burst = Math.floor((6 + speed * 6 + random() * 9) * power);
    const direction = Math.atan2(vz, vx) + (random() - 0.5) * 0.7;
    for (let i = 0; i < burst; i++) {
      const angle = direction + (random() - 0.5) * (6.28 - 1.25 * speed);
      const ax = Math.cos(angle), az = Math.sin(angle);
      const k = closestWater(x + ax * radius * random(), z + az * radius * random());
      const r = 0.0011 + 0.0053 * random() ** 1.7;
      const impulse = (0.22 + 0.5 * random()) * (1.3 - 84 * r) * power;
      eject(k, ax * impulse + vx * 0.27, 0.35 + impulse + speed * 0.21, az * impulse + vz * 0.27, r);
    }
  }


  const inlet = closestWater(INLET_X, INLET_Z), drain = closestWater(DRAIN_X, DRAIN_Z);
  function flow(dt, vx, tiltX, tiltZ) {
    // A 52 mL/s feed and a head-dependent drain.
    const feed = 0.000052 * dt * (1 + 0.036 * Math.sin(12 * clock));
    incoming += feed;
    const mean = (h[drain] + h[drain - 1] + h[drain - NX] + h[drain - NX - 1]) * 0.25;
    const out = 0.000052 * dt * Math.pow(Math.max(0, (mean - 0.015) / 0.0094), 1.5);
    for (let n = 0; n < 4; n++) {
      const a = inlet + (n - 1) * NX;
      const b = drain - (n & 1) - (n >> 1) * NX;
      h[a] += feed * 0.25 / area;
      u[a] += dt * 0.35;
      energy[a] = 0.25 + 0.09 * Math.sin(clock * 31 + n);
      const flux = Math.min(h[b] * area * 0.3, out * 0.25);
      h[b] -= flux / area;
      drained += flux;
    }
    change.fill(0);
    const fric = Math.exp(-dt * 1.9);
    const gx = 9.81 * dt / dx, gz = 9.81 * dt / dz;
    for (let j = 0; j < NZ; j++) {
      for (let i = 0; i < NX; i++) {
        const k = j * NX + i;
        if (solidMask[k]) { u[k] = 0; w[k] = 0; continue; }
        // Each face transfers at most 1/4 of its donor volume. Preserve
        // nonnegative depths at all speeds without ever clipping mass.
        if (i < NX - 1 && !solidMask[k + 1]) {
          const vel = u[k] = clamp((u[k] + gx * (h[k] - h[k + 1]) - dt * tiltX * 0.27) * fric, -0.95, 0.95);
          const flux = clamp(vel * dt / dx, -0.24, 0.24) * (vel > 0 ? h[k] : h[k + 1]);
          change[k] -= flux;
          change[k + 1] += flux;
        } else u[k] = 0;
        if (j < NZ - 1 && !solidMask[k + NX]) {
          const vel = w[k] = clamp((w[k] + gz * (h[k] - h[k + NX]) - dt * tiltZ * 0.27) * fric, -0.95, 0.95);
          const flux = clamp(vel * dt / dz, -0.24, 0.24) * (vel > 0 ? h[k] : h[k + NX]);
          change[k] -= flux;
          change[k + NX] += flux;
        } else w[k] = 0;
      }
    }
    const moving = Math.abs(vx);
    for (let k = 0; k < cells; k++) {
      h[k] += change[k];
      energy[k] *= 0.966;
      if (h[k] < 0.033) continue;
      const i = k % NX, j = (k / NX) | 0;
      const atEdge = !i || i === NX - 1 || !j || j === NZ - 1;
      const breaking = (h[k] - 0.033) * 80 + Math.max(0, change[k] / dt) * 0.25;
      if (atEdge && h[k] > 0.045) {
        const spill = (h[k] - 0.045) * 0.47;
        h[k] -= spill;
        spilled += spill * area;
        film(xx[i] + (i === 0 ? -0.026 : i === NX - 1 ? 0.026 : 0),
          zz[j] + (j === 0 ? -0.031 : j === NZ - 1 ? 0.031 : 0), 0.023, spill * area);
      }
      if (change[k] <= 0 || random() > Math.min(0.65, breaking * 0.34)) continue;
      const side = Math.sign(zz[j] - WEIR_Z);
      const drive = Math.abs(xx[i] - stone) < 0.09 ? clamp(vx, -3, 3) : 0;
      const kick = Math.min(1.6, 0.44 + 0.41 * breaking + 0.23 * Math.abs(drive));
      const r = Math.min(0.007, 0.0013 + random() ** 1.6 * 0.0058 * kick);
      eject(k, u[k] + drive * 0.28 + (random() - 0.5) * 0.3,
        kick * (0.58 + random() * 0.63), w[k] + side * (random() * 0.58 + 0.1) * kick, r);
    }
    if (moving > 0.37 && splashCooldown <= 0) {
      const impulse = Math.min(2, (moving - 0.28) * 0.78);
      const sideBias = random();
      const sign = Math.sign(vx);
      const count = Math.floor((4 + random() * 8) * impulse * clamp(moving / 3, 1, 2.25));
      for (let i = 0; i < count; i++) {
        const side = random() < sideBias ? 1 : -1;
        const k = closestWater(stone + sign * (0.035 + random() * 0.026),
          WEIR_Z + side * (0.028 + random() * 0.026));
        const r = 0.0014 + random() ** 1.4 * (0.0032 + 0.0016 * impulse);
        const kick = (1.08 - r * 60) * (0.45 + impulse * 0.51);
        eject(k, u[k] + sign * kick * (0.21 + random()),
          kick * (0.39 + 1.14 * random()), w[k] + side * kick * (0.22 + random() * 0.89), r);
      }
      splashCooldown = Math.max(0.016, 0.042 - impulse * 0.011);
      totalSplashEnergy = Math.min(1, totalSplashEnergy + impulse * 0.21);
    }
  }
  function fly(dt) {
    for (const d of drops) {
      if (!d.active) continue;
      d.age += dt;
      d.vy -= 9.81 * dt;
      const drag = Math.exp(-dt * (0.34 + 0.30 / d.r));
      d.vx *= drag;
      d.vz *= drag;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      if (d.vy > 0) continue;
      const inside = Math.abs(d.x) < TROUGH_HALF_W && Math.abs(d.z - WEIR_Z) < TROUGH_HALF_D;
      if (inside) {
        const k = closestWater(d.x, d.z);
        if (d.y > bed + h[k]) continue;
        h[k] += d.volume / area;
        u[k] += 0.09 * d.vx * d.r;
        w[k] += 0.09 * d.vz * d.r;
        energy[k] = Math.min(1, energy[k] + d.r * 0.35);
      } else {
        const desk = Math.abs(d.x) <= 0.78 && Math.abs(d.z - DESK_Z) <= 0.41;
        if (d.y > (desk ? DESK_Y : 0.065)) continue;
        spilled += d.volume;
        film(d.x, d.z, 0.009 + d.r * 0.017, d.volume * 0.88);
        film(d.x + d.vx * 0.023, d.z + d.vz * 0.023, 0.011, d.volume * 0.12);
      }
      d.active = false;
    }
  }

  function upload() {
    for (let j = 0; j < NZ; j++) {
      for (let i = 0; i < NX; i++) {
        const k = j * NX + i;
        const left = i && !solidMask[k - 1] ? h[k - 1] : h[k];
        const right = i < NX - 1 && !solidMask[k + 1] ? h[k + 1] : h[k];
        const back = j && !solidMask[k - NX] ? h[k - NX] : h[k];
        const front = j < NZ - 1 && !solidMask[k + NX] ? h[k + NX] : h[k];
        const p = k * 4;
        const height = solidMask[k] ? nominal : h[k];
        waveBytes[p] = clamp(Math.round((height - nominal) * 127 / 0.030 + 128), 0, 255);
        waveBytes[p + 1] = clamp(Math.round((right - left) * 63.5 / dx + 128), 0, 255);
        waveBytes[p + 2] = clamp(Math.round((front - back) * 63.5 / dz + 128), 0, 255);
        waveBytes[p + 3] = Math.min(255, Math.round(energy[k] * 255));
      }
    }
    waveTex.needsUpdate = true;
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

  function step(dt, weirX, weirVel, tiltX = 0, tiltZ = 0, day = 0, quiet = false) {
    const target = clamp(weirX, -0.44, 0.44);
    if (stone === null) moveStone(target);
    const start = stone;
    elapsed += clamp(dt, 0, 0.1);
    const count = Math.floor(elapsed / fixedDt);
    if (!count) return;
    elapsed -= fixedDt * count;
    // Derive physical speed from the actual swept distance, independent of how
    // many pointer events or normalized slider increments arrived this frame.
    // Programmatic changes of demonstration are eased hydraulically so
    // switching drawers does not douse the desk.
    const travel = (target - start) / (count * fixedDt);
    const velocity = quiet ? clamp(travel, -0.24, 0.24) : travel;
    for (let n = 1; n <= count; n++) {
      clock += fixedDt;
      splashCooldown -= fixedDt;
      totalSplashEnergy *= Math.exp(-fixedDt * 4.5);
      moveStone(start + (target - start) * n / count, velocity);
      flow(fixedDt, velocity, tiltX, tiltZ);
      fly(fixedDt);
    }
    evaporate(count * fixedDt);
    dropUniforms.uDayFactor.value = day;
    updateFall(count * fixedDt, h[inlet], day);
    upload();
  }

  function getVolumes() {
    // All fields are in cubic metres except meanDepth (m). Spilled includes water that
    // left the desk. Evaporated and absorbed are subsets of that spill.
    let basin = 0, airborne = 0, open = 0;
    for (let k = 0; k < cells; k++) {
      basin += h[k] * area;
      if (!solidMask[k]) open++;
    }
    for (const d of drops) if (d.active) airborne += d.volume;
    return { initial, incoming, drained, spilled, airborne, basin, evaporated, absorbed,
      meanDepth: basin / (open * area || 1) };
  }

  return { group, waveTex, wetTex, injectImpulse, addSplash, sampleWetness, wipe, step, getVolumes,
    getSplashEnergy: () => totalSplashEnergy };
}
