import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { DESK_Y, DESK_Z, WEIR_Z } from './deskBuilder.js';
import { createDeskOptics } from './deskOptics.js';
import { createIncenseDemo } from './incense.js';

export const HERO_CENTER = new THREE.Vector3(0, DESK_Y + 0.25, DESK_Z - 0.05);

const WATER_VS = /* glsl */ `
uniform float uWaterPhase;
uniform float uWeirX;
uniform sampler2D uWaveTex;
varying vec3 vWorldPos;
varying vec2 vUv;
varying float vWaveFoam;
varying float vWaveH;
varying vec2 vProjection;

// Exact organic waterline contour matching deskBuilder.js createOrganicStoneGeometry(9.4, 0.056, 0.042, 0.046)
float weirStoneRadius(vec2 dir) {
  float n1 = sin(dir.x * 3.1 + 9.4) * cos(dir.y * 2.7 - 9.4 * 0.6) * 0.09;
  float n2 = sin((dir.x + dir.y) * 5.2 + 9.4 * 1.4) * 0.04;
  return 0.965 * (1.0 + n1 + n2);
}

void main() {
  // PlaneGeometry rotated into XZ has UV.y decreasing as world Z increases.
  vUv = vec2(uv.x, 1.0 - uv.y);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec4 waveData = texture2D(uWaveTex, vUv);
  float simH = (waveData.r * 255.0 - 128.0) * (0.030 / 127.0);
  vec2 d = (wp.xz - vec2(uWeirX, ${WEIR_Z.toFixed(3)})) / vec2(0.056, 0.046);
  float r = length(d);
  float distOut = r - weirStoneRadius(d / max(r, 1e-4));
  float outsideMask = smoothstep(-0.15, 0.14, distOut);
  float capillary = cos(wp.x * 42.0 - uWaterPhase * 7.2 + wp.z * 28.0) * 0.00025;
  float meniscus = 0.0018 * exp(-abs(distOut) * 8.0);
  float hTotal = mix(-0.005, simH + capillary + meniscus, outsideMask);
  vWaveH = hTotal;
  vProjection = vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
  vWaveFoam = waveData.a * outsideMask;
  wp.y += hTotal;
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const WATER_FS = /* glsl */ `
precision highp float;
varying vec3 vWorldPos;
varying vec2 vUv;
varying float vWaveFoam;
varying float vWaveH;
varying vec2 vProjection;

uniform sampler2D uRefractTex;
uniform sampler2D uWaveTex;
uniform vec2 uResolution;
uniform float uWaterPhase;
uniform float uWeirX;
uniform float uDayFactor;
uniform float uHasRefract;
uniform float uRing;
uniform vec3 uLamp;
uniform sampler2D uProbe;
uniform float uHasProbe;
uniform sampler2D uBedTex;

// Exact organic waterline contour matching deskBuilder.js weirStone
float weirStoneRadiusFS(vec2 dir) {
  float n1 = sin(dir.x * 3.1 + 9.4) * cos(dir.y * 2.7 - 9.4 * 0.6) * 0.09;
  float n2 = sin((dir.x + dir.y) * 5.2 + 9.4 * 1.4) * 0.04;
  return 0.965 * (1.0 + n1 + n2);
}

// Sharp refracted optical caustic filament web (signature of pure crystal-clear plain water!)
float sharpCaustics(vec2 p, float ph) {
  vec2 q1 = p * 28.0 + vec2(-ph * 2.6, ph * 0.7);
  vec2 q2 = mat2(0.80, -0.60, 0.60, 0.80) * p * 36.0 + vec2(ph * 2.1, -ph * 0.9);
  float w1 = abs(sin(q1.x + sin(q1.y * 1.2 + ph * 1.4)) + cos(q1.y + sin(q1.x * 0.95 - ph)));
  float w2 = abs(sin(q2.x - cos(q2.y * 1.15 - ph * 1.2)) + cos(q2.y + sin(q2.x * 1.1 + ph)));
  float f1 = pow(clamp(1.0 - w1 * 0.72, 0.0, 1.0), 5.5);
  float f2 = pow(clamp(1.0 - w2 * 0.72, 0.0, 1.0), 5.5);
  return clamp((f1 + f2 * 0.95) * 1.15, 0.0, 1.6);
}

void main() {
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec2 p = vWorldPos.xz;

  // 0. SOLID WEIR-STONE SILHOUETTE CUTOUT + 2D ANALYTICAL POTENTIAL FLOW AROUND THE STONE!
  // Water NEVER clips through the stone — it splits smoothly around both flanks & forms a Kelvin V-wake!
  vec2 dRel = (p - vec2(uWeirX, ${WEIR_Z.toFixed(3)})) / vec2(0.056, 0.046);
  float rStone = length(dRel);
  vec2 dirStone = dRel / max(rStone, 1e-4);
  float rRim = weirStoneRadiusFS(dirStone);
  float rimDist = rStone - rRim;
  if (rimDist < -0.015) discard;

  // Analytical 2D potential-flow streamline deflection around an ellipse (phi + psi):
  // Streamlines bend outward around +/-Z flanks, accelerate past the sides, and close gently downstream!
  float invR2 = 1.0 / max(rStone * rStone, 0.85);
  float flankAccel = exp(-max(rimDist, 0.0) * 1.85);
  vec2 flowDeflect = vec2(
    -(dirStone.x * dirStone.x - dirStone.y * dirStone.y) * invR2 * 0.018,
    -(2.0 * dirStone.x * dirStone.y) * invR2 * 0.022
  );
  // Warped streamline coordinate makes ripples & caustics visibly curve around the pebble!
  vec2 pStream = p + flowDeflect * (0.85 + 0.55 * flankAccel);

  // Fluid slopes plus fine ripples below the grid spacing.
  vec4 wSample = texture2D(uWaveTex, vUv);
  float sloshDx = (wSample.g * 255.0 - 128.0) / 63.5;
  float sloshDz = (wSample.b * 255.0 - 128.0) / 63.5;
  float wakeDist = max(0.0, dRel.x - 0.25);
  float vArm = abs(abs(dRel.y) - (0.76 + wakeDist * 0.44));
  float vWakeWave = cos(rStone * 24.0 - uWaterPhase * 13.5) * exp(-vArm * 3.0) * exp(-wakeDist * 0.6) * smoothstep(0.0, 0.55, dRel.x);
  float bowWave = sin(rimDist * 34.0 - uWaterPhase * 10.5) * exp(-max(rimDist, 0.0) * 4.0) * (1.0 - smoothstep(-0.75, 0.35, dirStone.x));

  float r1 = sin(pStream.x * 44.0 - uWaterPhase * 5.8 + pStream.y * 34.0);
  float r2 = cos(pStream.x * 70.0 - uWaterPhase * 8.4 - pStream.y * 52.0);
  float r3 = sin((pStream.x + pStream.y * 0.8) * 118.0 - uWaterPhase * 11.0);
  vec3 N = normalize(vec3(
    (r1 * 0.030 + r2 * 0.017 + r3 * 0.008 - sloshDx * 0.50 + dirStone.x * bowWave * 0.075 + dirStone.x * vWakeWave * 0.055),
    1.0,
    (r2 * 0.026 - r1 * 0.019 + r3 * 0.008 - sloshDz * 0.50 + dirStone.y * bowWave * 0.065 + sign(dRel.y) * vWakeWave * 0.065)
  ));

  // Disturbance at the inlet and the much smaller curl at the drain.
  vec2 inlet = p - vec2(-0.491, ${(WEIR_Z - 0.047).toFixed(3)});
  vec2 drain = p - vec2(0.491, ${(WEIR_Z + 0.047).toFixed(3)});
  float ripple = sin(length(inlet) * 380.0 - uWaterPhase * 100.0) * exp(-length(inlet) * 28.0);
  N.xz += 0.11 * ripple * inlet / max(0.001, length(inlet));
  N.xz += vec2(drain.y - drain.x, -drain.x - drain.y) * exp(-length(drain) * 57.0) * 9.0;
  N = normalize(N);
  vec3 T = refract(-V, N, 1.0 / 1.333);
  vec3 D = T * (max(0.0, 0.025 + vWaveH) / max(0.2, -T.y));
  vec3 bed;
  if (uHasRefract > 0.5) {
    vec2 screenUv = gl_FragCoord.xy / max(uResolution, vec2(1.0));
    // Project a refracted ray onto the channel floor in camera space.
    vec3 screenD = mat3(viewMatrix) * D;
    vec3 P = (viewMatrix * vec4(vWorldPos, 1.0)).xyz;
    vec2 delta = (screenD.xy - screenD.z * P.xy / min(-0.01, P.z)) / max(0.04, -P.z - screenD.z);
    vec2 uv = screenUv + delta * 0.5 * vProjection;
    bed = texture2D(uRefractTex, clamp(uv, 0.002, 0.998)).rgb * vec3(0.98, 0.99, 1.00);
  } else {
    // Without a refraction pass, trace to the same scanned stone as the live bed.
    float grain = texture2D(uBedTex, (p + D.xz) * 1.7).r;
    float wallAO = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.86, 1.0, vUv.y)) * smoothstep(0.0, 0.04, vUv.x) * (1.0 - smoothstep(0.96, 1.0, vUv.x));
    // Subtle dark wet contact shadow directly around the submerged flanks of the stone
    float stoneAO = 0.55 + 0.45 * smoothstep(0.0, 0.55, rimDist);
    bed = mix(vec3(0.048, 0.054, 0.062), vec3(0.14, 0.16, 0.18), uDayFactor) * (0.78 + grain * 0.45) * (0.52 + 0.48 * wallAO) * stoneAO;
  }

  // 2. RAZOR-SHARP STREAMLINE-DEFLECTED OPTICAL CAUSTICS DANCING AROUND THE STONE!
  float c = sharpCaustics(pStream + N.xz * 0.032, uWaterPhase);
  vec3 cCol = mix(vec3(1.00, 0.84, 0.60), vec3(0.96, 0.98, 1.00), uDayFactor);
  bed += cCol * c * (0.012 + 0.052 * uDayFactor + wSample.a * 0.14 + abs(vWakeWave) * 0.055);

  // 3. PHYSICAL WATER FRESNEL (IOR 1.333, F0 = 0.02) + PINPOINT SPECULAR SPARKLE!
  float NdotV = max(dot(N, V), 0.001);
  float F = 0.02 + 0.98 * pow(1.0 - NdotV, 5.0);
  vec3 R = reflect(-V, N);
  vec3 refl = mix(vec3(0.05, 0.06, 0.08), vec3(0.52, 0.60, 0.72), uDayFactor);
  refl += mix(vec3(0.22, 0.30, 0.44), vec3(1.15, 1.20, 1.28), uDayFactor) * smoothstep(0.05, 0.72, -R.z) * 0.72;
  refl += vec3(0.88, 0.94, 1.05) * smoothstep(0.32, 0.85, R.x) * 0.68;

  if (uHasProbe > 0.5) {
    // Parallax-correct the same office panorama used by the gem and ferrofluid.
    vec3 signR = mix(vec3(-1.), vec3(1.), step(vec3(0.), R));
    vec3 box = vec3(1.83, 1.4, 1.83) * signR + vec3(0., 1.4, 0.);
    vec3 t = (box - vWorldPos) * signR / max(abs(R), vec3(0.0001));
    vec3 probeDir = normalize(vWorldPos + R * min(t.x, min(t.y, t.z)) - vec3(0., 0.92, -0.15));
    vec2 probeUv = vec2(atan(probeDir.x, -probeDir.z) * 0.15915494, asin(clamp(probeDir.y, -1., 1.)) * 0.31830989) + 0.5;
    refl = mix(refl, texture2D(uProbe, probeUv).rgb, 0.80);
  }
  vec3 lampDir = normalize(uLamp - vWorldPos);
  vec3 winDir  = normalize(vec3(0.10, 0.55, -0.82));
  vec3 hallDir = normalize(vec3(1.80, 1.45, 0.20) - vWorldPos);
  float sLamp = pow(max(dot(N, normalize(V + lampDir)), 0.0), 340.0) * mix(3.4, 0.85, uDayFactor);
  float sWin  = pow(max(dot(N, normalize(V + winDir)), 0.0), 380.0) * (0.55 + 2.8 * uDayFactor);
  float sHall = pow(max(dot(N, normalize(V + hallDir)), 0.0), 260.0) * 1.15;
  vec3 specGlints = vec3(1.0, 0.82, 0.56) * sLamp + vec3(1.0, 0.99, 0.97) * sWin + vec3(0.88, 0.95, 1.0) * sHall;

  // Ring-light radius and tube cross-section match the tripod model.
  vec3 origin = (viewMatrix * vec4(vWorldPos, 1.0)).xyz;
  vec3 reflected = mat3(viewMatrix) * R;
  vec2 hit = origin.xy + reflected.xy * (-origin.z / max(0.001, reflected.z));
  float ringD = abs(length(hit) - 0.088);
  float aa = max(fwidth(ringD) * 0.6, 0.0001);
  float led = (1.0 - smoothstep(0.0082 - aa, 0.0082 + aa, ringD)) * min(1.0, 0.0082 / aa);
  specGlints += vec3(1.0, 0.975, 0.94) * uRing * step(0.0, reflected.z) * F * 35.0 * led;

  // Tight sparkling clear-water meniscus collar hugging the exact organic stone rim (brighter on upstream bow!)
  float meniscus = (1.0 - smoothstep(0.02, 0.20, rimDist)) * smoothstep(-0.015, 0.025, rimDist) * (0.30 + 0.28 * (1.0 - smoothstep(-0.8, 0.2, dirStone.x)));
  float wakeSparkle = clamp(abs(vWakeWave), 0.0, 1.0) * 0.20;
  float wallRim = ((1.0 - smoothstep(0.008, 0.045, vUv.y)) + smoothstep(0.955, 0.992, vUv.y)) * 0.16;
  float crestSparkle = smoothstep(0.42, 0.94, max(vWaveFoam, wSample.a)) * 0.32;

  vec3 col = mix(bed, refl, clamp(F * 1.05, 0.02, 0.78))
           + specGlints
           + mix(vec3(0.88, 0.90, 0.94), vec3(1.0, 1.0, 1.0), uDayFactor) * (meniscus + wakeSparkle + wallRim + crestSparkle);
  float edgeFade = smoothstep(0.0, 0.02, vUv.x) * (1.0 - smoothstep(0.98, 1.0, vUv.x)) *
                   smoothstep(0.0, 0.04, vUv.y) * (1.0 - smoothstep(0.96, 1.0, vUv.y));
  // Crisp feathered contact right at the exact organic stone waterline (zero hard stair-step, zero clipping!)
  float stoneFeather = smoothstep(-0.015, 0.045, rimDist);
  float baseAlpha = (uHasRefract > 0.5) ? 0.94 : clamp(0.46 + F * 0.50 + clamp(sLamp + sWin + sHall, 0.0, 0.45) + crestSparkle * 0.35 + meniscus * 0.5, 0.42, 0.94);
  gl_FragColor = vec4(col, baseAlpha * edgeFade * stoneFeather);
}
`;

export function createHeroShowcase(textures, refractTex, initialResolution) {
  const group = new THREE.Group();
  group.name = 'hero-showcase';

  const { ferroMesh, ferroUniforms, prismGroup, prismUniforms, optics } =
    createDeskOptics(HERO_CENTER, refractTex, initialResolution);
  group.add(ferroMesh, prismGroup);

  const incenseSystem = createIncenseDemo(textures);
  group.add(incenseSystem.group);

  // --- 5. SHALLOW WATER WITH A RECIRCULATING SPILLWAY ---
  const dummyWaveTex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 0]), 1, 1);
  dummyWaveTex.needsUpdate = true;
  const waterUniforms = {
    uRefractTex: { value: refractTex },
    uWaveTex: { value: dummyWaveTex },
    uResolution: { value: initialResolution.clone() },
    uWaterPhase: { value: 0.0 },
    uWeirX: { value: 0.0 },
    uDayFactor: { value: 0.0 },
    uHasRefract: { value: 1.0 },
    uLamp: ferroUniforms.uLamp,
    uProbe: ferroUniforms.uProbe,
    uHasProbe: ferroUniforms.uHasProbe,
    uBedTex: { value: textures.granite.map },
    uRing: { value: 0.0 },
  };
  const waterGeo = new THREE.PlaneGeometry(1.03, 0.152, 96, 20);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMesh = new THREE.Mesh(
    waterGeo,
    new THREE.ShaderMaterial({
      vertexShader: WATER_VS,
      fragmentShader: WATER_FS,
      uniforms: waterUniforms,
      transparent: true,
      depthWrite: false,
    })
  );
  waterMesh.position.set(0, DESK_Y - 0.015, WEIR_Z);
  waterMesh.renderOrder = 5;
  waterMesh.userData = { kind: 'water' };
  group.add(waterMesh);

  // Invisible hit-volume around HERO_CENTER for effortless touch-and-drag hero & smoke whorl manipulation!
  const heroHitMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 12, 10),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  heroHitMesh.position.copy(HERO_CENTER);
  heroHitMesh.userData = { kind: 'hero' };
  group.add(heroHitMesh);

  return {
    group,
    ferroMesh,
    ferroUniforms,
    prismGroup,
    prismUniforms,
    optics,
    incense: incenseSystem,
    waterMesh,
    waterUniforms,
    heroHitMesh,
  };
}
