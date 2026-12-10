/**
 * V7 Pixel-Locked Living Nishi-Shinjuku Tokyo Skyline + Exponential Beer-Lambert Depth Weather
 * + Living Animated Vehicle Sprites (chassis, ground shadow, headlights/taillights, perspective scale)
 * + Walking Pedestrian Silhouettes + High-Altitude AV Traffic & Rooftop Beacons!
 *
 * Every skyscraper, window pane, and avenue is 100.00% pixel-locked across Day, Golden Hour,
 * and Night from the exact same 3200x2400 high-rise vantage, paired with an edge-aligned
 * 1024x768 depth buffer so fog, rain, and snow thicken exponentially with distance!
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

const V4_BASE = new URL('../../assets/v4/', import.meta.url).href;

const CYL_RADIUS = 26.0;
const CYL_HEIGHT = 44.0;
const CYL_ARC = Math.PI * 0.96;
const CYL_THETA_START = Math.PI - CYL_ARC * 0.5;
const CYL_OFFSET_Y = -1.6;
const CYL_OFFSET_Z = -1.8;

/**
 * Exact inverse of TOKYO_PLATE_FS UV mapping: projects a normalized image coordinate
 * (xImg: 0..1 left-to-right, yImg: 0..1 top-to-bottom) onto the curved cyclorama cylinder.
 */
function plateToWorld(xImg, yImg, radius = CYL_RADIUS - 0.55) {
  const uGeo = 1.0 - xImg;
  const pUvY = 1.0 - yImg;
  const vGeo = (pUvY - 0.06) / 0.90;
  const theta = CYL_THETA_START + uGeo * CYL_ARC;
  const x = radius * Math.sin(theta);
  const z = radius * Math.cos(theta) + CYL_OFFSET_Z;
  const y = (vGeo - 0.5) * CYL_HEIGHT + CYL_OFFSET_Y;
  return { x, y, z, theta };
}

/**
 * Procedural top-3/4 miniature urban vehicle sprite with soft contact shadow underneath,
 * tinted windshield, roof catch-light, and crisp silhouette (re-tinted per vehicle via instanceColor).
 */
function createVehicleSpriteTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d');

  // Soft dark ground contact shadow oval directly beneath the chassis
  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
  ctx.filter = 'blur(5px)';
  ctx.beginPath();
  ctx.ellipse(64, 41, 46, 15, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Main painted vehicle chassis (neutral bright value so instanceColor tints cleanly!)
  const bodyGrad = ctx.createLinearGradient(20, 14, 108, 42);
  bodyGrad.addColorStop(0.0, '#d8dde6');
  bodyGrad.addColorStop(0.45, '#ffffff');
  bodyGrad.addColorStop(1.0, '#8d96a6');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.roundRect(18, 17, 92, 26, 9);
  ctx.fill();

  // Dark tinted front & rear glass greenhouse + cabin pillars
  ctx.fillStyle = 'rgba(18, 24, 34, 0.88)';
  ctx.beginPath();
  ctx.roundRect(38, 20, 50, 20, 5);
  ctx.fill();

  // Painted roof panel catching sky/streetlamp sheen
  ctx.fillStyle = 'rgba(235, 242, 250, 0.92)';
  ctx.beginPath();
  ctx.roundRect(50, 22, 28, 16, 3);
  ctx.fill();

  // Subtle hood specular line
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(24, 21);
  ctx.lineTo(102, 21);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Procedural tiny walking pedestrian dark silhouette sprite + soft feet ground shadow.
 */
function createPedestrianSpriteTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');

  // Soft ground shadow oval at feet
  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.filter = 'blur(3px)';
  ctx.beginPath();
  ctx.ellipse(32, 54, 12, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Head
  ctx.fillStyle = '#141820';
  ctx.beginPath();
  ctx.arc(32, 16, 6.2, 0, Math.PI * 2);
  ctx.fill();

  // Coat / torso silhouette
  ctx.fillStyle = '#181d26';
  ctx.beginPath();
  ctx.roundRect(24, 23, 16, 20, 5);
  ctx.fill();

  // Striding legs
  ctx.strokeStyle = '#12161e';
  ctx.lineWidth = 4.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(28, 41);
  ctx.lineTo(24, 53);
  ctx.moveTo(36, 41);
  ctx.lineTo(40, 53);
  ctx.stroke();

  // Subtle shoulder rim catch so figures read subtly in daylight too
  ctx.strokeStyle = 'rgba(170, 185, 205, 0.25)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(32, 25, 7, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const TOKYO_PLATE_VS = /* glsl */ `
out vec2 vUv;
out vec3 vWorldPos;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const TOKYO_PLATE_FS = /* glsl */ `
precision highp float;
in vec2 vUv;
in vec3 vWorldPos;

uniform sampler2D uPlateNight;
uniform sampler2D uPlateDay;
uniform sampler2D uDepthMap;
uniform float uTime;
uniform float uDayFactor;
uniform float uTwilight;
uniform float uCloudCover;
uniform float uFogDensity;
uniform float uRainAmt;
uniform float uSnowAmt;
uniform float uLightning;

out vec4 fragColor;

void main() {
  // Flip X because we view the inside (BackSide) of the curved panoramic plate!
  vec2 uv = vec2(1.0 - vUv.x, vUv.y);
  vec2 pUv = vec2(uv.x, clamp(0.06 + uv.y * 0.90, 0.002, 0.998));

  vec3 nightTex = texture(uPlateNight, pUv).rgb;
  vec3 dayTex   = texture(uPlateDay, pUv).rgb;
  float depthRaw = texture(uDepthMap, pUv).r;

  // Pixel-locked HDR expansion: crisp glowing office windows at night, bright sunlit skyline by day
  float nLum = dot(nightTex, vec3(0.2126, 0.7152, 0.0722));
  vec3 nightHDR = nightTex * (0.90 + smoothstep(0.28, 0.90, nLum) * 2.55);
  // Subtle deep night sky richness
  nightHDR = mix(nightHDR, nightHDR * vec3(0.84, 0.89, 0.98), smoothstep(0.82, 0.99, depthRaw) * 0.42);

  float dLum = dot(dayTex, vec3(0.2126, 0.7152, 0.0722));
  vec3 dayHDR = dayTex * (1.66 + smoothstep(0.52, 0.95, dLum) * 2.65);
  dayHDR = mix(dayHDR, dayHDR * vec3(0.66, 0.72, 0.84), uCloudCover * 0.60);

  // Golden-hour twilight color grade bridging exact pixel-locked Night & Day seamlessly!
  vec3 duskCol = mix(nightHDR * 1.12, dayHDR * vec3(1.18, 0.74, 0.46), 0.50);
  duskCol += vec3(0.46, 0.19, 0.08) * smoothstep(0.60, 0.98, depthRaw) * (1.0 - uCloudCover * 0.55);

  vec3 col = mix(nightHDR, dayHDR, uDayFactor);
  col = mix(col, duskCol, uTwilight * 0.72);

  // =========================================================================
  // V7 TRUE EXPONENTIAL BEER-LAMBERT DEPTH WEATHER (FOG / RAIN / SNOW)!
  // Foreground towers (~48-110m) stay legible while mid (~280m) & distant (~650m+)
  // skyscrapers exponentially dissolve into atmospheric mist, rain curtains, or snow!
  // =========================================================================
  float distM = mix(42.0, 980.0, depthRaw * depthRaw);
  float sigmaBase = 0.00028 + uCloudCover * 0.00058;
  float sigmaFog  = uFogDensity * 0.0118;
  float sigmaRain = uRainAmt * 0.0040;
  float sigmaSnow = uSnowAmt * 0.0066;
  float sigma = sigmaBase + sigmaFog + sigmaRain + sigmaSnow;

  // Exponential Beer-Lambert optical thickness: 1 - exp(-distance * sigma)
  float expExtinction = 1.0 - exp(-distM * sigma);
  // Subtle lower-canyon moisture pooling along street level
  float canyonPool = smoothstep(0.38, 0.04, uv.y) * (uFogDensity * 0.22 + uRainAmt * 0.14);

  // Distant depth-modulated rain & snow veil sheets between skyscraper canyons
  float rainVeil = 0.0;
  if (uRainAmt > 0.04) {
    float r1 = sin(uv.x * 240.0 + uv.y * 26.0 + uTime * 21.0) * 0.5 + 0.5;
    float r2 = sin(uv.x * 390.0 - uv.y * 19.0 + uTime * 31.0) * 0.5 + 0.5;
    rainVeil = (r1 * r2) * uRainAmt * smoothstep(0.10, 0.72, depthRaw) * 0.22;
  }
  float snowVeil = 0.0;
  if (uSnowAmt > 0.04) {
    float s1 = sin(uv.x * 145.0 + sin(uTime * 1.3 + uv.y * 28.0) * 2.2) * cos(uv.y * 105.0 + uTime * 4.8);
    snowVeil = smoothstep(0.30, 0.92, s1 * 0.5 + 0.5) * uSnowAmt * smoothstep(0.08, 0.76, depthRaw) * 0.30;
  }

  vec3 fogNight = mix(vec3(0.024, 0.034, 0.056), vec3(0.070, 0.088, 0.122), uSnowAmt * 0.75 + uFogDensity * 0.22);
  vec3 fogDay   = mix(vec3(0.76, 0.83, 0.91), vec3(0.54, 0.60, 0.68), uCloudCover);
  fogDay = mix(fogDay, vec3(0.84, 0.90, 0.97), uSnowAmt * 0.68);
  vec3 fogCol   = mix(fogNight, fogDay, uDayFactor);
  fogCol = mix(fogCol, vec3(0.62, 0.38, 0.24), uTwilight * 0.56);

  // Preserve slight glowing skyscraper window penetration through mid-distance fog at night!
  float windowPunch = smoothstep(0.55, 1.35, nLum) * (1.0 - uDayFactor) * (1.0 - smoothstep(0.35, 0.85, depthRaw));
  float totalHaze = clamp(expExtinction * 0.97 + canyonPool * (0.25 + 0.75 * depthRaw) + rainVeil + snowVeil - windowPunch * 0.22, 0.0, 0.95);
  col = mix(col, fogCol, totalHaze);

  // Storm sheet lightning flash illuminating the Tokyo sky & distant tower clouds!
  if (uLightning > 0.01) {
    float skyArea = smoothstep(0.35, 0.95, depthRaw);
    col += vec3(0.82, 0.92, 1.28) * uLightning * (0.28 + 1.55 * skyArea);
  }

  fragColor = vec4(col, 1.0);
}
`;

export function buildDowntownCity(textures) {
  const cityGroup = new THREE.Group();
  cityGroup.name = 'v7-tokyo-shinjuku-living-skyline';

  const loader = new THREE.TextureLoader();
  const plateNight = loader.load(V4_BASE + 'shinjuku_night.webp');
  plateNight.colorSpace = THREE.SRGBColorSpace;
  plateNight.anisotropy = 8;

  const plateDay = loader.load(V4_BASE + 'shinjuku_day.webp');
  plateDay.colorSpace = THREE.SRGBColorSpace;
  plateDay.anisotropy = 8;

  const depthMap = loader.load(V4_BASE + 'city_depth.webp');
  depthMap.colorSpace = THREE.NoColorSpace;
  depthMap.minFilter = THREE.LinearFilter;
  depthMap.magFilter = THREE.LinearFilter;

  // =========================================================================
  // 1. CURVED 4K PIXEL-LOCKED SHINJUKU WINDOW CYCLORAMA (R = 26m)
  // =========================================================================
  const plateUniforms = {
    uPlateNight: { value: plateNight },
    uPlateDay: { value: plateDay },
    uDepthMap: { value: depthMap },
    uTime: { value: 0 },
    uDayFactor: { value: 0.0 },
    uTwilight: { value: 0.0 },
    uCloudCover: { value: 0.2 },
    uFogDensity: { value: 0.1 },
    uRainAmt: { value: 0.0 },
    uSnowAmt: { value: 0.0 },
    uLightning: { value: 0.0 },
  };

  const cylGeo = new THREE.CylinderGeometry(
    CYL_RADIUS, CYL_RADIUS, CYL_HEIGHT, 48, 1, true, CYL_THETA_START, CYL_ARC
  );
  const plateMat = new THREE.ShaderMaterial({
    vertexShader: TOKYO_PLATE_VS,
    fragmentShader: TOKYO_PLATE_FS,
    uniforms: plateUniforms,
    side: THREE.BackSide,
    depthWrite: true,
    glslVersion: THREE.GLSL3,
  });
  const cyclorama = new THREE.Mesh(cylGeo, plateMat);
  cyclorama.position.set(0, CYL_OFFSET_Y, CYL_OFFSET_Z);
  cyclorama.renderOrder = -5;
  cityGroup.add(cyclorama);

  const domeMat = new THREE.MeshBasicMaterial({ color: 0x090c14, side: THREE.BackSide, depthWrite: false });
  const outerDome = new THREE.Mesh(new THREE.SphereGeometry(80, 16, 12), domeMat);
  outerDome.renderOrder = -10;
  cityGroup.add(outerDome);

  // =========================================================================
  // 2. LIVING STREET VEHICLE SPRITES ALONG THE 3 CLEANED SHINJUKU AVENUES!
  //    (Perspective-scaled chassis + ground shadow + day/night lighting +
  //     headlights/taillights + exponential depth weather fade!)
  // =========================================================================
  let seed = 42077;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Exact normalized image-space road lanes matching cleaned `shinjuku_day.webp`
  const ROAD_LANES = [
    // Right foreground Shinjuku boulevard (largest perspective scale, closest!)
    { x0: 0.950, y0: 0.772, x1: 0.858, y1: 0.985, scaleMin: 0.42, scaleMax: 0.96, depthM: 75, speed: 0.055 },
    { x0: 0.968, y0: 0.778, x1: 0.888, y1: 0.988, scaleMin: 0.42, scaleMax: 0.96, depthM: 75, speed: 0.068 },
    { x0: 0.922, y0: 0.988, x1: 0.988, y1: 0.788, scaleMin: 0.96, scaleMax: 0.42, depthM: 75, speed: 0.062 },
    // Center diagonal Shinjuku street canyon
    { x0: 0.582, y0: 0.758, x1: 0.376, y1: 0.878, scaleMin: 0.30, scaleMax: 0.62, depthM: 120, speed: 0.048 },
    { x0: 0.392, y0: 0.896, x1: 0.594, y1: 0.774, scaleMin: 0.62, scaleMax: 0.30, depthM: 120, speed: 0.054 },
    // Left distant Shinjuku avenue
    { x0: 0.188, y0: 0.665, x1: 0.118, y1: 0.752, scaleMin: 0.20, scaleMax: 0.34, depthM: 210, speed: 0.042 },
    { x0: 0.132, y0: 0.760, x1: 0.200, y1: 0.672, scaleMin: 0.34, scaleMax: 0.20, depthM: 210, speed: 0.045 },
  ];

  const VEHICLE_PALETTE = [
    new THREE.Color(0xe6ebf2), // Pearl white sedan
    new THREE.Color(0x1f242d), // Obsidian executive black car
    new THREE.Color(0x9aa4b4), // Metallic silver
    new THREE.Color(0x3b4454), // Gunmetal grey
    new THREE.Color(0xd8b43c), // Tokyo taxi yellow
    new THREE.Color(0x2d4a6e), // Deep navy sedan
    new THREE.Color(0x883834), // Deep burgundy
  ];

  const CAR_COUNT = 34;
  const cars = [];
  for (let i = 0; i < CAR_COUNT; i++) {
    const laneIdx = i % ROAD_LANES.length;
    const lane = ROAD_LANES[laneIdx];
    const baseCol = VEHICLE_PALETTE[Math.floor(rand() * VEHICLE_PALETTE.length)];
    cars.push({
      lane,
      t: (Math.floor(i / ROAD_LANES.length) + rand() * 0.65) / Math.ceil(CAR_COUNT / ROAD_LANES.length),
      speed: lane.speed * (0.82 + rand() * 0.36),
      baseCol,
      lenMul: 0.88 + rand() * 0.34,
    });
  }

  const carTex = createVehicleSpriteTexture();
  const carBodyMat = new THREE.MeshBasicMaterial({
    map: carTex,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
  });
  const carBodyInst = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.0, 0.52), carBodyMat, CAR_COUNT);
  carBodyInst.renderOrder = -3;

  const carHeadMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.8, 2.45, 1.85),
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const carTailMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.7, 0.22, 0.14),
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const lightDotGeo = new THREE.PlaneGeometry(0.20, 0.14);
  const carHeadInst = new THREE.InstancedMesh(lightDotGeo, carHeadMat, CAR_COUNT);
  const carTailInst = new THREE.InstancedMesh(lightDotGeo, carTailMat, CAR_COUNT);
  carHeadInst.renderOrder = -2;
  carTailInst.renderOrder = -2;
  cityGroup.add(carBodyInst, carHeadInst, carTailInst);

  // =========================================================================
  // 3. LIVING WALKING PEDESTRIAN SILHOUETTES (SIDEWALKS, PLAZA & SKYBRIDGE!)
  // =========================================================================
  const WALK_PATHS = [
    // Right avenue inner sidewalk
    { x0: 0.935, y0: 0.774, x1: 0.835, y1: 0.975, scaleMin: 0.17, scaleMax: 0.34, depthM: 72 },
    // Right avenue outer sidewalk
    { x0: 0.992, y0: 0.810, x1: 0.942, y1: 0.985, scaleMin: 0.18, scaleMax: 0.34, depthM: 72 },
    // Elevated pedestrian skybridge (right mid-ground!)
    { x0: 0.805, y0: 0.674, x1: 0.982, y1: 0.692, scaleMin: 0.14, scaleMax: 0.18, depthM: 115 },
    // Center Shinjuku plaza & crosswalk
    { x0: 0.560, y0: 0.885, x1: 0.745, y1: 0.945, scaleMin: 0.22, scaleMax: 0.30, depthM: 88 },
    // Center avenue north sidewalk
    { x0: 0.365, y0: 0.865, x1: 0.565, y1: 0.745, scaleMin: 0.24, scaleMax: 0.15, depthM: 122 },
  ];

  const PED_COUNT = 28;
  const peds = [];
  for (let i = 0; i < PED_COUNT; i++) {
    const path = WALK_PATHS[i % WALK_PATHS.length];
    peds.push({
      path,
      t: rand(),
      dir: rand() > 0.5 ? 1 : -1,
      speed: 0.008 + rand() * 0.011,
      phase: rand() * Math.PI * 2,
      stride: 0.85 + rand() * 0.30,
    });
  }

  const pedTex = createPedestrianSpriteTexture();
  const pedMat = new THREE.MeshBasicMaterial({
    map: pedTex,
    transparent: true,
    opacity: 0.90,
    depthWrite: false,
  });
  const pedInst = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.0, 1.0), pedMat, PED_COUNT);
  pedInst.renderOrder = -2;
  cityGroup.add(pedInst);

  // =========================================================================
  // 4. CYBERPUNK 2077-STYLE CORPO & TACTICAL AERODYNE (AV) FLEET + BEACONS
  //    (Rayfield Excalibur Executive Spinners + Militech/Trauma Heavy Dual-Pod AVs
  //     with articulated VTOL nacelles, glowing plasma jets, LED lightbars & searchlights!)
  // =========================================================================
  const avHullDarkMat = new THREE.MeshStandardMaterial({
    color: 0x1a1e26,
    metalness: 0.78,
    roughness: 0.30,
  });
  const avHullGunmetalMat = new THREE.MeshStandardMaterial({
    color: 0x343c48,
    metalness: 0.72,
    roughness: 0.36,
  });
  const avLiveryMat = new THREE.MeshStandardMaterial({
    color: 0xc8d2de,
    metalness: 0.45,
    roughness: 0.42,
  });
  const avCanopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x09111c,
    metalness: 0.25,
    roughness: 0.08,
    clearcoat: 1.0,
    emissive: new THREE.Color(0x0b2c4a),
    emissiveIntensity: 0.55,
  });
  const avHeadLightMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.9, 2.2) });
  const avTailBarMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 0.16, 0.10) });
  const avThrusterMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.28, 0.92, 2.6) });
  const avPlumeMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.18, 0.72, 2.2),
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const avSearchMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.85, 0.94, 1.15),
    transparent: true,
    opacity: 0.09,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  function buildExecutiveAV(strobeMat) {
    // Sleek angular stealth-black Corpo Executive AV (inspired by Rayfield Excalibur / Arasaka AV)
    // Built facing +X!
    const ship = new THREE.Group();

    // Sculpted angular fuselage core + swept nose wedge + tapered tail deck
    const core = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.36, 0.86), avHullDarkMat);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.24, 0.66), avHullDarkMat);
    nose.position.set(1.12, -0.04, 0);
    nose.rotation.z = -0.14;
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.26, 0.98), avHullGunmetalMat);
    tail.position.set(-1.05, 0.02, 0);

    // Recessed panoramic cockpit canopy
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.22, 0.72), avCanopyMat);
    canopy.position.set(0.32, 0.16, 0);
    canopy.rotation.z = -0.08;

    // Swept dorsal fin & subtle silver corporate trim
    const trim = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.04, 0.90), avLiveryMat);
    trim.position.set(-0.08, -0.05, 0);
    ship.add(core, nose, tail, canopy, trim);

    // 4 Articulated VTOL tilt-jet thruster nacelles (2 forward, 2 wider rear haunches)
    const pods = [
      [0.62, -0.08,  0.54, 0.48, 0.22, 0.24],
      [0.62, -0.08, -0.54, 0.48, 0.22, 0.24],
      [-0.78, -0.04,  0.64, 0.66, 0.26, 0.28],
      [-0.78, -0.04, -0.64, 0.66, 0.26, 0.28],
    ];
    for (const [px, py, pz, sx, sy, sz] of pods) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), avHullGunmetalMat);
      pod.position.set(px, py, pz);
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.10, 0.06, 8), avThrusterMat);
      nozzle.position.set(px - 0.04, py - sy * 0.52, pz);
      nozzle.rotation.z = 0.22; // Vectored slightly aft for forward thrust!
      const plume = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.42, 8, 1, true), avPlumeMat);
      plume.position.set(px - 0.10, py - sy * 0.52 - 0.22, pz);
      plume.rotation.z = 0.22;
      ship.add(pod, nozzle, plume);
    }

    // Dual razor-sharp LED headlights (+X nose) & full-width Cyberpunk crimson tail lightbar (-X)
    for (const lz of [-0.24, 0.24]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.14), avHeadLightMat);
      hl.position.set(1.46, -0.06, lz);
      ship.add(hl);
    }
    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.88), avTailBarMat);
    tailBar.position.set(-1.39, 0.02, 0);
    const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.055, 6, 6), strobeMat);
    strobe.position.set(-1.05, 0.22, 0);
    ship.add(tailBar, strobe);

    return ship;
  }

  function buildTacticalAV(strobeMat) {
    // Heavy Armored Tactical / Trauma-Style Dual-Pod AV (inspired by Militech Manticore / Zetatech Valgus)
    // Built facing +X!
    const ship = new THREE.Group();

    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.56, 0.96), avHullGunmetalMat);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.36, 0.80), avHullDarkMat);
    nose.position.set(1.28, -0.08, 0);
    nose.rotation.z = -0.22;
    const spine = new THREE.Mesh(new THREE.BoxGeometry(1.50, 0.16, 0.52), avLiveryMat);
    spine.position.set(-0.15, 0.34, 0);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.22, 0.78), avCanopyMat);
    visor.position.set(1.06, 0.10, 0);
    visor.rotation.z = -0.28;
    // Outrigger strut wings connecting 4 heavy VTOL engine pods
    const strutF = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.10, 1.56), avHullDarkMat);
    strutF.position.set(0.58, 0.02, 0);
    const strutR = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 1.66), avHullDarkMat);
    strutR.position.set(-0.72, 0.04, 0);
    ship.add(hull, nose, spine, visor, strutF, strutR);

    for (const [px, pz] of [[0.58, 0.76], [0.58, -0.76], [-0.72, 0.80], [-0.72, -0.80]]) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.34, 0.34), avHullDarkMat);
      pod.position.set(px, -0.02, pz);
      const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.08, 8), avThrusterMat);
      jet.position.set(px - 0.04, -0.20, pz);
      jet.rotation.z = 0.18;
      const plume = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.54, 8, 1, true), avPlumeMat);
      plume.position.set(px - 0.10, -0.46, pz);
      plume.rotation.z = 0.18;
      ship.add(pod, jet, plume);
    }

    // Dual nose floodlights, twin crimson tailbars, belly strobe & downward volumetric searchlight cone!
    for (const lz of [-0.28, 0.28]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.16), avHeadLightMat);
      hl.position.set(1.58, -0.14, lz);
      ship.add(hl);
    }
    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.10, 0.86), avTailBarMat);
    tailBar.position.set(-1.10, 0.06, 0);
    const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.065, 6, 6), strobeMat);
    strobe.position.set(-0.20, 0.46, 0);

    const searchCone = new THREE.Mesh(new THREE.ConeGeometry(0.85, 4.6, 12, 1, true), avSearchMat);
    searchCone.position.set(1.65, -2.25, 0);
    searchCone.rotation.z = 0.34;
    ship.add(tailBar, strobe, searchCone);

    return ship;
  }

  // 10 Cyber-Corpo AV ships gliding across 3 dramatic depth corridors outside the high-rise window!
  const AV_SPECS = [
    // Near dramatic window corridor (clearly readable ship silhouette, VTOL pods & searchlight!)
    { type: 'exec', x: -6.5,  y: 2.3, z: -10.8, speed:  2.35, dir:  1, scale: 0.62 },
    { type: 'tact', x:  8.5,  y: 4.4, z: -12.4, speed: -1.85, dir: -1, scale: 0.68 },
    // Mid-canyon corridor between the Shinjuku skyscrapers
    { type: 'exec', x: -14.0, y: 1.2, z: -15.6, speed:  2.85, dir:  1, scale: 0.72 },
    { type: 'tact', x:  13.0, y: 6.2, z: -16.8, speed: -2.10, dir: -1, scale: 0.78 },
    { type: 'exec', x:  2.0,  y: 3.6, z: -17.5, speed:  3.10, dir:  1, scale: 0.74 },
    { type: 'exec', x: -10.0, y: 7.4, z: -18.2, speed: -2.65, dir: -1, scale: 0.76 },
    // Far skyline transit corridor
    { type: 'tact', x:  16.0, y: 2.6, z: -20.6, speed: -2.30, dir: -1, scale: 0.85 },
    { type: 'exec', x: -17.0, y: 5.5, z: -21.4, speed:  3.40, dir:  1, scale: 0.82 },
    { type: 'exec', x:  5.0,  y: 8.6, z: -22.0, speed: -2.95, dir: -1, scale: 0.85 },
    { type: 'tact', x: -3.5,  y: 0.4, z: -19.8, speed:  1.95, dir:  1, scale: 0.78 },
  ];

  const avFleet = AV_SPECS.map((spec, idx) => {
    const strobeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 0.16, 0.12) });
    const mesh = spec.type === 'tact' ? buildTacticalAV(strobeMat) : buildExecutiveAV(strobeMat);
    mesh.scale.setScalar(spec.scale);
    cityGroup.add(mesh);
    return {
      ...spec,
      mesh,
      strobeMat,
      phase: idx * 1.37,
    };
  });

  // Blinking red aviation beacons locked to the exact pixel-locked Shinjuku rooftop crowns!
  const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.14, 0.10) });
  const beaconImgCoords = [
    [0.34, 0.035],
    [0.64, 0.015],
    [0.558, 0.365], // Docomo distant spire
    [0.94, 0.425],
  ];
  beaconImgCoords.forEach(([bx, by]) => {
    const p = plateToWorld(bx, by, CYL_RADIUS - 0.8);
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), beaconMat);
    m.position.set(p.x, p.y, p.z);
    cityGroup.add(m);
  });

  // Reusable math scratch objects (zero per-frame GC!)
  const dummy = new THREE.Object3D();
  const pCur = new THREE.Vector3();
  const pNext = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const binormal = new THREE.Vector3();
  const rotMat = new THREE.Matrix4();
  const tmpCol = new THREE.Color();
  const fogColTmp = new THREE.Color();

  function update(dt, time, dayFactor, twilight, weatherState) {
    plateUniforms.uTime.value = time;
    plateUniforms.uDayFactor.value = dayFactor;
    plateUniforms.uTwilight.value = twilight;
    plateUniforms.uCloudCover.value = weatherState.cloudCover;
    plateUniforms.uFogDensity.value = weatherState.fogDensity;
    plateUniforms.uRainAmt.value = weatherState.rain;
    plateUniforms.uSnowAmt.value = weatherState.snow;
    plateUniforms.uLightning.value = weatherState.lightning;

    const nightVis = Math.max(0.08, 1.0 - dayFactor * 0.88 + twilight * 0.45);
    avPlumeMat.opacity = (0.18 + 0.28 * nightVis) * (1.0 - weatherState.fogDensity * 0.45);
    avSearchMat.opacity = Math.max(0.0, nightVis * (0.075 + weatherState.fogDensity * 0.08 + weatherState.rain * 0.06));
    carHeadMat.opacity = Math.max(0.16, nightVis * 0.92);
    carTailMat.opacity = Math.max(0.22, nightVis * 0.94);

    domeMat.color.setRGB(
      0.03 + 0.48 * dayFactor,
      0.04 + 0.56 * dayFactor,
      0.07 + 0.68 * dayFactor
    );

    const blink = 0.25 + 0.75 * Math.pow(Math.sin(time * 2.0) * 0.5 + 0.5, 5.0);
    beaconMat.color.setRGB(2.6 * blink * nightVis, 0.12 * blink * nightVis, 0.08 * blink * nightVis);

    // Fog tint matching TOKYO_PLATE_FS so sprites dissolve at exact matching Beer-Lambert depth!
    const sigma = 0.0003 + weatherState.fogDensity * 0.0118 + weatherState.rain * 0.0040 + weatherState.snow * 0.0066;
    fogColTmp.setRGB(
      THREE.MathUtils.lerp(0.035, 0.70, dayFactor),
      THREE.MathUtils.lerp(0.046, 0.76, dayFactor),
      THREE.MathUtils.lerp(0.072, 0.84, dayFactor)
    );

    // 1. Update Living Vehicle Sprites along exact cleaned Shinjuku avenues
    const shadeMul = THREE.MathUtils.lerp(0.32, 1.05 - weatherState.cloudCover * 0.22, dayFactor);
    for (let i = 0; i < CAR_COUNT; i++) {
      const car = cars[i];
      car.t = (car.t + car.speed * dt) % 1.0;
      const t = car.t;
      const lane = car.lane;
      const xImg = THREE.MathUtils.lerp(lane.x0, lane.x1, t);
      const yImg = THREE.MathUtils.lerp(lane.y0, lane.y1, t);
      const xImg2 = THREE.MathUtils.lerp(lane.x0, lane.x1, Math.min(1.0, t + 0.02));
      const yImg2 = THREE.MathUtils.lerp(lane.y0, lane.y1, Math.min(1.0, t + 0.02));

      const w0 = plateToWorld(xImg, yImg, CYL_RADIUS - 0.52);
      const w1 = plateToWorld(xImg2, yImg2, CYL_RADIUS - 0.52);
      pCur.set(w0.x, w0.y, w0.z);
      pNext.set(w1.x, w1.y, w1.z);

      // Build tangent frame lying flush on the curved cylinder surface aligned to travel direction!
      tangent.subVectors(pNext, pCur).normalize();
      normal.set(-Math.sin(w0.theta), 0, -Math.cos(w0.theta)).normalize(); // points inward toward room
      binormal.crossVectors(normal, tangent).normalize();
      tangent.crossVectors(binormal, normal).normalize();
      rotMat.makeBasis(tangent, binormal, normal);

      const sc = THREE.MathUtils.lerp(lane.scaleMin, lane.scaleMax, t);
      const fogF = 1.0 - Math.exp(-lane.depthM * sigma);

      // Chassis sprite + soft contact shadow
      dummy.position.copy(pCur);
      dummy.quaternion.setFromRotationMatrix(rotMat);
      dummy.scale.set(sc * car.lenMul, sc, 1);
      dummy.updateMatrix();
      carBodyInst.setMatrixAt(i, dummy.matrix);

      tmpCol.copy(car.baseCol).multiplyScalar(shadeMul).lerp(fogColTmp, fogF * 0.85);
      carBodyInst.setColorAt(i, tmpCol);

      // Front headlights + rear crimson taillights offset along travel tangent
      const lightScale = sc * (1.0 - fogF * 0.65);
      dummy.position.copy(pCur).addScaledVector(tangent, sc * 0.42 * car.lenMul).addScaledVector(normal, 0.05);
      dummy.scale.set(lightScale, lightScale, 1);
      dummy.updateMatrix();
      carHeadInst.setMatrixAt(i, dummy.matrix);

      dummy.position.copy(pCur).addScaledVector(tangent, -sc * 0.42 * car.lenMul).addScaledVector(normal, 0.05);
      dummy.scale.set(lightScale, lightScale, 1);
      dummy.updateMatrix();
      carTailInst.setMatrixAt(i, dummy.matrix);
    }
    carBodyInst.instanceMatrix.needsUpdate = true;
    if (carBodyInst.instanceColor) carBodyInst.instanceColor.needsUpdate = true;
    carHeadInst.instanceMatrix.needsUpdate = true;
    carTailInst.instanceMatrix.needsUpdate = true;

    // 2. Update Walking Pedestrian Silhouettes on sidewalks, plaza & elevated skybridge
    pedMat.opacity = Math.max(0.18, 0.88 * (1.0 - Math.min(0.75, weatherState.fogDensity * 0.65)));
    for (let i = 0; i < PED_COUNT; i++) {
      const ped = peds[i];
      ped.t += ped.speed * ped.dir * dt;
      if (ped.t > 1.0) { ped.t = 1.0; ped.dir = -1; }
      if (ped.t < 0.0) { ped.t = 0.0; ped.dir = 1; }
      const path = ped.path;
      const xImg = THREE.MathUtils.lerp(path.x0, path.x1, ped.t);
      const yImg = THREE.MathUtils.lerp(path.y0, path.y1, ped.t);
      const w0 = plateToWorld(xImg, yImg, CYL_RADIUS - 0.44);
      const sc = THREE.MathUtils.lerp(path.scaleMin, path.scaleMax, ped.t) * ped.stride;
      const bob = Math.abs(Math.sin(time * 5.8 + ped.phase)) * sc * 0.07;

      dummy.position.set(w0.x, w0.y + bob, w0.z);
      // Face inward toward room center
      dummy.rotation.set(0, w0.theta + Math.PI, 0);
      dummy.scale.set(sc * 0.72 * ped.dir, sc, 1);
      dummy.updateMatrix();
      pedInst.setMatrixAt(i, dummy.matrix);
    }
    pedInst.instanceMatrix.needsUpdate = true;

    // 3. Cyberpunk 2077 Executive & Tactical AV Aerodyne Fleet gliding past the Tokyo towers!
    for (let i = 0; i < avFleet.length; i++) {
      const av = avFleet[i];
      av.x += av.speed * dt;
      if (av.x > 21) av.x = -21;
      if (av.x < -21) av.x = 21;

      const bobY = Math.sin(time * 0.85 + av.phase) * 0.14;
      const bankRoll = Math.sin(time * 0.45 + av.phase) * 0.09;
      av.mesh.position.set(av.x, av.y + bobY, av.z);
      // Face travel direction (+X or -X), pitched slightly nose-down (-0.06 rad) into forward VTOL thrust!
      av.mesh.rotation.set(bankRoll, av.dir > 0 ? 0 : Math.PI, -0.065);

      // Asynchronous realistic aviation strobe pulse per AV ship
      const stPulse = Math.pow(Math.sin(time * 3.2 + av.phase) * 0.5 + 0.5, 8.0);
      av.strobeMat.color.setRGB(3.2 * stPulse, 0.22 * stPulse, 0.16 * stPulse);
    }
  }

  return { group: cityGroup, update };
}
