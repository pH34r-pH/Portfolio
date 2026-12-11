/**
 * V10 Responsive Shallow-Water Slosh, Ballistic 3D Splash Droplets & Dynamic Drying Wetness Engine.
 *
 * - Runs a real-time 64x12 2D shallow-water heightfield inside the desk weir trough (1.03m x 0.152m)
 *   with reflective titanium wall boundaries, weir bow-wave displacement, direct tap/swipe splashes,
 *   and subtle phone-tilt sloshing.
 * - Spawns gleaming 3D ballistic water droplets (InstancedMesh, 180 beads) whenever waves crest
 *   the rim or the user swipes/sloshes the weir fast.
 * - Tracks impacts on the Resolute granite desktop, walnut edge, river stones, clock, barometer,
 *   carpet, and front zabuton pillow — painting into a live 128x128 wetness DataTexture (`wetTex`)
 *   that visibly darkens & glosses wet surfaces and organically dries from the edges inward over ~6-12s!
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { DESK_Y, DESK_Z, WEIR_Z } from './deskBuilder.js';

const NX = 96;
const NZ = 20;
const TROUGH_W = 1.03;
const TROUGH_D = 0.152;
const TROUGH_HALF_W = TROUGH_W * 0.5;
const TROUGH_HALF_D = TROUGH_D * 0.5;

// Wetness map world bounds (must match v4RoomLoader.js shader: X in [-1.15, 1.15], Z in [-1.15, 0.45])
const WET_RES = 128;
const WET_MIN_X = -1.15;
const WET_SPAN_X = 2.30;
const WET_MIN_Z = -1.15;
const WET_SPAN_Z = 1.60;

const MAX_DROPS = 280;

export function createWeirSplashSystem() {
  const group = new THREE.Group();
  group.name = 'v10-weir-splash-physics';

  // 1. 2D Shallow-Water Wave Grid (64x12)
  const h = new Float32Array(NX * NZ);
  const v = new Float32Array(NX * NZ);
  const hNext = new Float32Array(NX * NZ);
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

  // 2. Live 128x128 Surface Wetness Map (shared by Mat_GraniteTop, Walnut, Carpet, Zabuton, Stones!)
  const wetGrid = new Float32Array(WET_RES * WET_RES);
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

  // 3. V14 Crystal-Clear High-IOR 3D Ballistic Water Droplets (280 glass-clear Fresnel beads — ZERO clay/milky opacity!)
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
        vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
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
    age: 0,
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

  // Initialize hidden offscreen matrices
  dummyMat.makeScale(0, 0, 0);
  for (let i = 0; i < MAX_DROPS; i++) {
    dropInst.setMatrixAt(i, dummyMat);
  }
  dropInst.instanceMatrix.needsUpdate = true;

  function worldToWaveGrid(wx, wz) {
    const gx = ((wx + TROUGH_HALF_W) / TROUGH_W) * (NX - 1);
    const gz = ((wz - (WEIR_Z - TROUGH_HALF_D)) / TROUGH_D) * (NZ - 1);
    return [gx, gz];
  }

  /** Paints an organic splashed puddle + tiny satellite droplets into the 128x128 wetness buffer. */
  function addSplash(wx, wz, radiusM = 0.032, amount = 0.85) {
    const u = (wx - WET_MIN_X) / WET_SPAN_X;
    const wv = (wz - WET_MIN_Z) / WET_SPAN_Z;
    if (u < 0.01 || u > 0.99 || wv < 0.01 || wv > 0.99) return;
    const cx = u * (WET_RES - 1);
    const cz = wv * (WET_RES - 1);
    const rx = (radiusM / WET_SPAN_X) * WET_RES;
    const rz = (radiusM / WET_SPAN_Z) * WET_RES;
    const x0 = Math.max(1, Math.floor(cx - rx - 1));
    const x1 = Math.min(WET_RES - 2, Math.ceil(cx + rx + 1));
    const z0 = Math.max(1, Math.floor(cz - rz - 1));
    const z1 = Math.min(WET_RES - 2, Math.ceil(cz + rz + 1));
    for (let iz = z0; iz <= z1; iz++) {
      const dz = (iz - cz) / Math.max(rz, 0.5);
      for (let ix = x0; ix <= x1; ix++) {
        const dx = (ix - cx) / Math.max(rx, 0.5);
        const r2 = dx * dx + dz * dz;
        if (r2 < 1.0) {
          const fall = (1.0 - r2) * (1.0 - r2 * 0.45);
          const idx = iz * WET_RES + ix;
          wetGrid[idx] = Math.min(1.0, wetGrid[idx] + amount * fall);
          wetActive = true;
        }
      }
    }
  }

  /** Samples current wetness (0..1) at any world (x, z) — used to make stones, clock & barometer wet! */
  function sampleWetness(wx, wz) {
    if (!wetActive) return 0.0;
    const u = (wx - WET_MIN_X) / WET_SPAN_X;
    const wv = (wz - WET_MIN_Z) / WET_SPAN_Z;
    if (u <= 0 || u >= 1 || wv <= 0 || wv >= 1) return 0.0;
    const ix = Math.min(WET_RES - 1, Math.max(0, Math.round(u * (WET_RES - 1))));
    const iz = Math.min(WET_RES - 1, Math.max(0, Math.round(wv * (WET_RES - 1))));
    return wetGrid[iz * WET_RES + ix];
  }

  function spawnDroplet(x, y, z, vx, vy, vz, scale = 1.0) {
    const d = drops[dropCursor];
    dropCursor = (dropCursor + 1) % MAX_DROPS;
    d.active = true;
    d.x = x; d.y = y; d.z = z;
    d.vx = vx; d.vy = vy; d.vz = vz;
    d.r = scale;
    d.age = 0;
  }

  /** Injects a direct finger tap / swipe splash into the shallow-water trough! */
  function injectImpulse(wx, wz, vx = 0, vz = 0, strength = 1.0) {
    const [gx, gz] = worldToWaveGrid(wx, wz);
    const rad = 2.8;
    for (let iz = Math.max(1, Math.floor(gz - rad)); iz <= Math.min(NZ - 2, Math.ceil(gz + rad)); iz++) {
      for (let ix = Math.max(1, Math.floor(gx - rad)); ix <= Math.min(NX - 2, Math.ceil(gx + rad)); ix++) {
        const d2 = (ix - gx) * (ix - gx) + (iz - gz) * (iz - gz);
        if (d2 < rad * rad) {
          const w = Math.exp(-d2 * 0.45);
          // Displace downward at center + push positive wave ring outward!
          v[iz * NX + ix] -= strength * 0.24 * w;
          if (ix + 1 < NX - 1) v[iz * NX + ix + 1] += vx * 0.09 * w;
          if (ix - 1 > 0)      v[iz * NX + ix - 1] -= vx * 0.09 * w;
        }
      }
    }
    // Launch a dense, cohesive crown of sparkling plain-water droplets right where the user tapped/swiped!
    const speed = Math.hypot(vx, vz);
    const nSpawn = Math.min(28, Math.floor(8 + strength * 10 + speed * 7));
    for (let k = 0; k < nSpawn; k++) {
      const ang = Math.random() * Math.PI * 2;
      const outSpd = 0.18 + Math.random() * 0.54 + speed * 0.34;
      spawnDroplet(
        wx + (Math.random() - 0.5) * 0.028,
        DESK_Y - 0.006,
        wz + (Math.random() - 0.5) * 0.028,
        Math.cos(ang) * outSpd + vx * 0.42,
        0.48 + Math.random() * 0.74 + Math.min(0.6, speed * 0.35),
        Math.sin(ang) * outSpd + vz * 0.48,
        0.48 + Math.random() * 1.05
      );
    }
    totalSplashEnergy = Math.min(1.0, totalSplashEnergy + 0.38 * strength);
  }

  let prevWeirX = 0;

  function step(dt, weirX, weirVel, gyroTiltX = 0, gyroTiltZ = 0, dayFactor = 0.0) {
    const safeDt = Math.min(dt, 0.033);
    dropUniforms.uDayFactor.value = dayFactor;
    splashCooldown = Math.max(0, splashCooldown - safeDt);
    totalSplashEnergy *= Math.exp(-safeDt * 4.5);

    // 1. Solid Elliptical Weir-Stone Obstacle Mask + Physical Bow-Wave & Flanking Wake!
    // Precompute solid stone occupancy on the 96x20 wave grid so waves NEVER pass through the stone:
    // they reflect off its solid rim, build a bow wave on the upstream/leading face, and split cleanly around both flanks!
    const stoneRx = 0.056;
    const stoneRz = 0.046;
    solidMask.fill(0);
    for (let iz = 0; iz < NZ; iz++) {
      const wz = (WEIR_Z - TROUGH_HALF_D) + (iz / (NZ - 1)) * TROUGH_D;
      const dzS = (wz - WEIR_Z) / stoneRz;
      for (let ix = 0; ix < NX; ix++) {
        const wx = -TROUGH_HALF_W + (ix / (NX - 1)) * TROUGH_W;
        const dxS = (wx - weirX) / stoneRx;
        if (dxS * dxS + dzS * dzS < 0.94) {
          solidMask[iz * NX + ix] = 1;
        }
      }
    }

    // Gentle steady ambient stream bow-wave piling up on the upstream (-X) nose & flanking side currents
    const [gxStone, gzStone] = worldToWaveGrid(weirX, WEIR_Z);
    const ixUp = Math.min(NX - 2, Math.max(1, Math.round(gxStone - 5.2)));
    const ixDn = Math.min(NX - 2, Math.max(1, Math.round(gxStone + 5.8)));
    for (let iz = 2; iz < NZ - 2; iz++) {
      const dzN = (iz - gzStone) / 5.5;
      const wNose = Math.exp(-dzN * dzN * 1.4);
      const wFlank = Math.exp(-Math.pow(Math.abs(dzN) - 1.05, 2) * 3.0);
      if (!solidMask[iz * NX + ixUp]) v[iz * NX + ixUp] += 0.0045 * wNose;
      if (!solidMask[iz * NX + ixDn]) v[iz * NX + ixDn] -= 0.0022 * wNose;
      const ixMid = Math.min(NX - 2, Math.max(1, Math.round(gxStone + 1.0)));
      if (!solidMask[iz * NX + ixMid]) v[iz * NX + ixMid] += 0.0030 * wFlank;
    }

    const absVel = Math.abs(weirVel);
    if (absVel > 0.02) {
      const dir = Math.sign(weirVel);
      // Bounded smooth displacement so whipping fast builds energetic peaked waves without flat-top plateau saturation!
      const push = Math.tanh(absVel * 0.65) * 0.145;
      for (let iz = 1; iz < NZ - 1; iz++) {
        const dz = (iz - gzStone) * 0.35;
        const wzW = Math.exp(-dz * dz * 0.55);
        const ixFront = Math.min(NX - 2, Math.max(1, Math.round(gxStone + dir * 5.6)));
        const ixBack  = Math.min(NX - 2, Math.max(1, Math.round(gxStone - dir * 5.4)));
        if (!solidMask[iz * NX + ixFront]) v[iz * NX + ixFront] += push * wzW;
        if (!solidMask[iz * NX + ixBack])  v[iz * NX + ixBack]  -= push * 0.68 * wzW;
        // Displaced water forced sideways around the stone flanks toward the titanium trough walls!
        const izSide1 = Math.min(NZ - 2, Math.max(1, iz + 3));
        const izSide2 = Math.min(NZ - 2, Math.max(1, iz - 3));
        const ixFlank = Math.min(NX - 2, Math.max(1, Math.round(gxStone + dir * 2.0)));
        if (!solidMask[izSide1 * NX + ixFlank]) v[izSide1 * NX + ixFlank] += push * 0.48 * wzW;
        if (!solidMask[izSide2 * NX + ixFlank]) v[izSide2 * NX + ixFlank] += push * 0.48 * wzW;
      }

      // Fast weir whip throws proportionally sized clear-water droplets (heavy arcs + medium beads + fine mist)!
      if (absVel > 0.22 && splashCooldown <= 0) {
        const intensity = Math.min(2.2, (absVel - 0.18) * 0.85);
        const burst = Math.min(24, Math.floor(4 + intensity * 10));
        for (let k = 0; k < burst; k++) {
          const sideSign = Math.random() < 0.55 ? 1 : -1;
          // Natural droplet size distribution: a few heavier droplets + many medium & fine satellite beads
          const uSize = Math.random();
          const dropScale = uSize < 0.20
            ? (1.05 + Math.random() * 0.55) * Math.min(1.35, 0.75 + intensity * 0.35)
            : uSize < 0.65
              ? (0.58 + Math.random() * 0.45)
              : (0.28 + Math.random() * 0.32);
          // Smaller droplets launch faster & farther than heavier blobs (real ballistic splash physics!)
          const massFactor = 1.15 / Math.max(0.55, dropScale);
          const spreadX = dir * (0.24 + Math.random() * 0.48) * (0.6 + intensity * 0.45) * massFactor + (Math.random() - 0.5) * 0.26;
          const spreadZ = sideSign * (0.22 + Math.random() * 0.56) * (0.55 + intensity * 0.42) * massFactor;
          const launchY = (0.42 + Math.random() * 0.64) * (0.55 + intensity * 0.48) * Math.min(1.35, massFactor);
          spawnDroplet(
            weirX + dir * 0.058 + (Math.random() - 0.5) * 0.026,
            DESK_Y - 0.008,
            WEIR_Z + sideSign * (0.044 + Math.random() * 0.024),
            spreadX, launchY, spreadZ,
            dropScale
          );
        }
        splashCooldown = Math.max(0.018, 0.042 - intensity * 0.012);
        totalSplashEnergy = Math.min(1.0, totalSplashEnergy + Math.min(0.65, absVel * 0.28));
      }
    }
    prevWeirX = weirX;

    // 2. Subtle phone gyro tilt sloshing (tilting S26 Ultra tilts water gently inside the trough!)
    if (Math.abs(gyroTiltX) > 0.002 || Math.abs(gyroTiltZ) > 0.002) {
      for (let iz = 1; iz < NZ - 1; iz++) {
        v[iz * NX + 1]      -= gyroTiltX * 0.14;
        v[iz * NX + NX - 2] += gyroTiltX * 0.14;
      }
      for (let ix = 1; ix < NX - 1; ix++) {
        v[1 * NX + ix]        -= gyroTiltZ * 0.14;
        v[(NZ - 2) * NX + ix] += gyroTiltZ * 0.14;
      }
    }

    // 3. Step High-Density 96x20 2D Shallow-Water Wave Equation with Neumann Solid-Stone Boundary!
    // Uses smooth tanh soft-ceiling (ZERO flat-top plateau clamping!) + physical breaking-wave crest shedding!
    const subDt = safeDt / 3.0;
    const c2 = 40.0; // Crisp capillary+gravity wave propagation for dense real water!
    const damp = Math.exp(-subDt * 1.42);
    for (let stepIdx = 0; stepIdx < 3; stepIdx++) {
      for (let iz = 0; iz < NZ; iz++) {
        const zU = Math.max(0, iz - 1);
        const zD = Math.min(NZ - 1, iz + 1);
        for (let ix = 0; ix < NX; ix++) {
          const idx = iz * NX + ix;
          if (solidMask[idx]) {
            v[idx] = 0.0;
            hNext[idx] = 0.0;
            continue;
          }
          const xL = Math.max(0, ix - 1);
          const xR = Math.min(NX - 1, ix + 1);
          const hi = h[idx];
          // Reflect wave cleanly off any neighbor occupied by the solid weir stone (Neumann no-penetration BC!)
          const hL = solidMask[iz * NX + xL] ? hi : h[iz * NX + xL];
          const hR = solidMask[iz * NX + xR] ? hi : h[iz * NX + xR];
          const hU = solidMask[zU * NX + ix] ? hi : h[zU * NX + ix];
          const hD = solidMask[zD * NX + ix] ? hi : h[zD * NX + ix];
          const lap = hL + hR + hU + hD - 4.0 * hi;
          v[idx] = (v[idx] + lap * c2 * subDt) * damp;
          // Smooth tanh wave-crest saturation prevents artificial flat-top plateau clamping!
          const rawH = hi + v[idx] * subDt;
          hNext[idx] = 0.0175 * Math.tanh(rawH / 0.0175);
        }
      }
      h.set(hNext);
    }

    // 3b. Physical Breaking-Wave Crest Shedding: energetic wave peaks break into proportional 3D droplets
    // instead of piling up into a stiff plateau!
    let crestDropsBudget = 14;
    for (let iz = 1; iz < NZ - 1 && crestDropsBudget > 0; iz += 2) {
      for (let ix = 2; ix < NX - 2 && crestDropsBudget > 0; ix += 2) {
        const idx = iz * NX + ix;
        const hi = h[idx];
        const vi = v[idx];
        if (hi > 0.0085 && vi > 0.04) {
          const excess = hi - 0.0082;
          // Drain excess crest energy directly into ejected water droplets!
          h[idx] -= excess * 0.58;
          v[idx] *= 0.55;
          if (Math.random() < 0.65) {
            const wx = -TROUGH_HALF_W + (ix / (NX - 1)) * TROUGH_W;
            const wz = (WEIR_Z - TROUGH_HALF_D) + (iz / (NZ - 1)) * TROUGH_D;
            const slopeX = (h[iz * NX + (ix + 1)] - h[iz * NX + (ix - 1)]) * 18.0;
            const slopeZ = (h[(iz + 1) * NX + ix] - h[(iz - 1) * NX + ix]) * 18.0;
            const propScale = Math.min(1.45, 0.38 + excess * 120.0 + Math.random() * 0.45);
            spawnDroplet(
              wx + (Math.random() - 0.5) * 0.014,
              DESK_Y - 0.014 + hi,
              wz + (Math.random() - 0.5) * 0.014,
              -slopeX + (Math.random() - 0.5) * 0.35 + weirVel * 0.25,
              0.38 + excess * 68.0 + Math.random() * 0.42,
              -slopeZ + (Math.random() - 0.5) * 0.42,
              propScale
            );
            crestDropsBudget--;
          }
        }
      }
    }

    // 4. Rim Slosh Overflow: when waves pile up high against the front/back/end walls, water physically spills over!
    for (let ix = 2; ix < NX - 2; ix += 2) {
      const hBack  = h[1 * NX + ix];
      const hFront = h[(NZ - 2) * NX + ix];
      const wx = -TROUGH_HALF_W + (ix / (NX - 1)) * TROUGH_W;
      if (hFront > 0.0082 && Math.random() < 0.35) {
        // Wave crests over front titanium lip -> spills onto front lip / carpet / zabuton!
        spawnDroplet(wx, DESK_Y + 0.002, WEIR_Z + TROUGH_HALF_D + 0.008, (Math.random() - 0.5) * 0.18, 0.24 + hFront * 18.0, 0.28 + hFront * 24.0, 0.72 + Math.random() * 0.55);
        addSplash(wx, WEIR_Z + TROUGH_HALF_D + 0.024, 0.026, 0.55);
        h[(NZ - 2) * NX + ix] *= 0.72;
      }
      if (hBack > 0.0082 && Math.random() < 0.35) {
        // Wave crests over rear titanium lip -> spills onto Resolute granite desktop toward hero/stones!
        spawnDroplet(wx, DESK_Y + 0.002, WEIR_Z - TROUGH_HALF_D - 0.008, (Math.random() - 0.5) * 0.18, 0.24 + hBack * 18.0, -(0.28 + hBack * 24.0), 0.72 + Math.random() * 0.55);
        addSplash(wx, WEIR_Z - TROUGH_HALF_D - 0.026, 0.028, 0.55);
        h[1 * NX + ix] *= 0.72;
      }
    }

    // Encode height + surface slopes + crest foam into waveTex
    for (let iz = 0; iz < NZ; iz++) {
      const zU = Math.max(0, iz - 1);
      const zD = Math.min(NZ - 1, iz + 1);
      for (let ix = 0; ix < NX; ix++) {
        const xL = Math.max(0, ix - 1);
        const xR = Math.min(NX - 1, ix + 1);
        const idx = iz * NX + ix;
        const hi = h[idx];
        const dx = (h[iz * NX + xR] - h[iz * NX + xL]) * 0.5;
        const dz = (h[zD * NX + ix] - h[zU * NX + ix]) * 0.5;
        const foam = Math.min(1.0, Math.max(0.0, (Math.abs(hi) - 0.0045) * 95.0 + Math.abs(v[idx]) * 3.8));
        const p = idx * 4;
        waveBytes[p + 0] = Math.max(0, Math.min(255, Math.round((hi / 0.024) * 127 + 128)));
        waveBytes[p + 1] = Math.max(0, Math.min(255, Math.round((dx / 0.010) * 127 + 128)));
        waveBytes[p + 2] = Math.max(0, Math.min(255, Math.round((dz / 0.010) * 127 + 128)));
        waveBytes[p + 3] = Math.max(0, Math.min(255, Math.round(foam * 255)));
      }
    }
    waveTex.needsUpdate = true;

    // 5. Simulate 3D Ballistic Water Droplets & Detect Impacts on Desk / Trough / Floor / Zabuton!
    let anyDropChanged = false;
    for (let i = 0; i < MAX_DROPS; i++) {
      const d = drops[i];
      if (!d.active) continue;
      anyDropChanged = true;
      d.age += safeDt;
      d.vy -= 9.8 * safeDt;
      d.vx *= Math.exp(-safeDt * 0.65);
      d.vz *= Math.exp(-safeDt * 0.65);
      d.x += d.vx * safeDt;
      d.y += d.vy * safeDt;
      d.z += d.vz * safeDt;

      // Check landing on Resolute granite desktop (Y = DESK_Y) vs back inside trough vs floor/zabuton!
      const inTrough = Math.abs(d.x) < TROUGH_HALF_W - 0.006 && Math.abs(d.z - WEIR_Z) < TROUGH_HALF_D - 0.006;
      const onDesk = Math.abs(d.x) < 0.785 && d.z > DESK_Z - 0.415 && d.z < DESK_Z + 0.418;

      if (inTrough && d.vy < 0 && d.y <= DESK_Y - 0.014) {
        // Droplet splashes back into the water trough -> creates a tiny plip ripple!
        const [gx, gz] = worldToWaveGrid(d.x, d.z);
        const ix = Math.min(NX - 2, Math.max(1, Math.round(gx)));
        const iz = Math.min(NZ - 2, Math.max(1, Math.round(gz)));
        v[iz * NX + ix] -= 0.045 * d.r;
        d.active = false;
      } else if (onDesk && !inTrough && d.vy < 0 && d.y <= DESK_Y + 0.002) {
        // Droplet lands on Resolute honed granite desktop (or stones/clock/barometer) -> PAINTS WET SPLASH!
        const splatRad = 0.022 + d.r * 0.020;
        addSplash(d.x, d.z, splatRad, 0.75 + 0.25 * d.r);
        // 2 tiny micro-splatter beads next to main hit for hyperrealistic splatter shape!
        addSplash(d.x + (Math.random() - 0.5) * 0.036, d.z + (Math.random() - 0.5) * 0.036, 0.012, 0.52);
        d.active = false;
      } else if (!onDesk && d.vy < 0 && d.y <= 0.075) {
        // Spilled over the front/side edge of the desk -> splashes onto front zabuton pillow or carpet!
        addSplash(d.x, d.z, 0.034 + d.r * 0.022, 0.82);
        d.active = false;
      } else if (d.age > 1.8 || d.y < -0.1) {
        d.active = false;
      }

      if (d.active) {
        dummyPos.set(d.x, d.y, d.z);
        const spd = Math.hypot(d.vx, d.vy, d.vz);
        if (spd > 0.08) {
          velDir.set(d.vx / spd, d.vy / spd, d.vz / spd);
          dummyQuat.setFromUnitVectors(upAxis, velDir);
        } else {
          dummyQuat.identity();
        }
        const stretch = 1.0 + Math.min(1.6, spd * 0.72);
        const rad = d.r * (0.85 + 0.15 * Math.min(1, d.age * 8));
        dummyScale.set(rad / Math.sqrt(stretch), rad * stretch, rad / Math.sqrt(stretch));
        dummyMat.compose(dummyPos, dummyQuat, dummyScale);
        dropInst.setMatrixAt(i, dummyMat);
      } else {
        dummyMat.makeScale(0, 0, 0);
        dropInst.setMatrixAt(i, dummyMat);
      }
    }
    if (anyDropChanged) {
      dropInst.instanceMatrix.needsUpdate = true;
    }

    // 6. Natural Capillary Evaporation Drying of Wet Puddles Over ~6–12 Seconds!
    if (wetActive) {
      wetUploadTimer += safeDt;
      if (wetUploadTimer >= 0.033) {
        const evapDt = wetUploadTimer;
        wetUploadTimer = 0;
        let maxWet = 0;
        for (let i = 0; i < WET_RES * WET_RES; i++) {
          let w = wetGrid[i];
          if (w > 0.001) {
            // Thin outer fringes evaporate faster (~5s), deeper puddle cores dry steadily (~10-12s)!
            const rate = 0.075 + (1.0 - w) * 0.085;
            w = Math.max(0.0, w - rate * evapDt);
            wetGrid[i] = w;
            if (w > maxWet) maxWet = w;
          }
          const byte = Math.min(255, Math.round(w * 255));
          const p = i * 4;
          wetBytes[p + 0] = byte;
          wetBytes[p + 1] = byte;
          wetBytes[p + 2] = byte;
        }
        wetTex.needsUpdate = true;
        if (maxWet < 0.002) {
          wetActive = false;
        }
      }
    }
  }

  return {
    group,
    waveTex,
    wetTex,
    injectImpulse,
    addSplash,
    sampleWetness,
    step,
    getSplashEnergy: () => totalSplashEnergy,
  };
}
