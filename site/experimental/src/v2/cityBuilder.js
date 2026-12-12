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

export const AV_SPECS = [
  { type: 'exec', x: -12.0, y: 2.35, z: -10.6, speed:  1.95, dir:  1, scale: 0.70 },
  { type: 'tact', x:  24.0, y: 4.55, z: -13.4, speed: -1.65, dir: -1, scale: 0.76 },
  { type: 'exec', x: -28.0, y: 6.20, z: -18.2, speed:  2.25, dir:  1, scale: 0.80 },
];

// Bound the union of window rays for all reachable eyes. Include the
// distant wing and exhaust in the bound even during a near-window pan.
export const routeLimit = z => 1.83 + 3.66 * (Math.abs(z) + 2) / .23 + 6;
// Wall time keeps the craft moving at the same world-space speed even
// when a heavy interaction drops frames. Wrap only beyond the full window.
export function flightX(x, speed, elapsed, limit) {
  const next = x + speed*elapsed;
  return next - Math.floor((next+limit)/(2*limit))*2*limit;
}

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
    // The skyline is a backdrop. Its 26 m cylinder must never slice an
    // aircraft in half as it recedes past the side of the window.
    depthWrite: false,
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
  // 4. V14 CYBERPUNK 2077-STYLE HIGH-DETAIL CORPO & TACTICAL AERODYNES (AVs)
  //    1/3 traffic volume (3 infrequent stately ships)
  //    with sculpted beveled hulls, weathered aerospace panel/livery textures,
  //    animated Mach-diamond volumetric "flame jet" thrusters, and live closest-AV
  //    3D telemetry for spatialized 45F window-muffled sub-bass flyby rumble!
  // =========================================================================
  function createAVHullTextures(baseHex, stripeHex, accentHex, codeText) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d');
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle brushed aerospace composite streaking & grime weathering
    for (let i = 0; i < 900; i++) {
      const y = (i * 197) % 512;
      const x = (i * 313) % 512;
      const w = 24 + (i % 72);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.032)' : 'rgba(0,0,0,0.055)';
      ctx.fillRect(x, y, w, 2);
    }

    // Precision machined armor panel seams + darkened exhaust soot near aft edges
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.lineWidth = 2;
    for (const px of [64, 148, 256, 364, 448]) {
      ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, 512); ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.beginPath(); ctx.moveTo(px + 2, 0); ctx.lineTo(px + 2, 512); ctx.stroke();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    }
    for (const py of [84, 196, 312, 424]) {
      ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(512, py); ctx.stroke();
    }

    // Corporate racing/tactical livery stripe + caution hazard chevrons
    ctx.fillStyle = stripeHex;
    ctx.fillRect(0, 228, 512, 34);
    ctx.fillStyle = accentHex;
    ctx.fillRect(0, 262, 512, 7);
    for (let hx = 16; hx < 112; hx += 18) {
      ctx.beginPath();
      ctx.moveTo(hx, 316); ctx.lineTo(hx + 9, 316);
      ctx.lineTo(hx + 2, 332); ctx.lineTo(hx - 7, 332);
      ctx.closePath();
      ctx.fill();
    }

    // Stenciled aviation intake vents & corporate hull serial
    ctx.fillStyle = 'rgba(10, 12, 16, 0.72)';
    for (let vy = 104; vy < 176; vy += 12) {
      ctx.fillRect(274, vy, 72, 6);
    }
    ctx.fillStyle = 'rgba(230, 238, 248, 0.72)';
    ctx.font = 'bold 20px monospace';
    ctx.fillText(codeText, 164, 252);

    // Subtle rivets along primary seams
    ctx.fillStyle = 'rgba(200, 215, 232, 0.24)';
    for (const px of [68, 152, 260, 368]) {
      for (let ry = 16; ry < 500; ry += 28) {
        ctx.fillRect(px, ry, 2, 2);
      }
    }

    const albedo = new THREE.CanvasTexture(c);
    albedo.colorSpace = THREE.SRGBColorSpace;
    albedo.wrapS = THREE.RepeatWrapping;
    albedo.wrapT = THREE.RepeatWrapping;

    // Matching roughness / bump canvas (scratched matte panels + glossy livery stripe)
    const rc = document.createElement('canvas');
    rc.width = 256;
    rc.height = 256;
    const rctx = rc.getContext('2d');
    rctx.fillStyle = '#787878';
    rctx.fillRect(0, 0, 256, 256);
    rctx.fillStyle = '#404040';
    rctx.fillRect(0, 114, 256, 20);
    rctx.strokeStyle = '#c8c8c8';
    rctx.lineWidth = 2;
    for (const px of [32, 74, 128, 182, 224]) {
      rctx.beginPath(); rctx.moveTo(px, 0); rctx.lineTo(px, 256); rctx.stroke();
    }
    const roughTex = new THREE.CanvasTexture(rc);
    roughTex.wrapS = THREE.RepeatWrapping;
    roughTex.wrapT = THREE.RepeatWrapping;
    return { albedo, roughTex };
  }

  const execTex = createAVHullTextures('#1c222d', '#b8c4d4', '#2694f0', 'KOTO-04 // AV');
  const tactTex = createAVHullTextures('#2c333d', '#cfd6de', '#e04828', 'TT-MED 77');

  const avHullExecMat = new THREE.MeshStandardMaterial({
    map: execTex.albedo,
    roughnessMap: execTex.roughTex,
    bumpMap: execTex.roughTex,
    bumpScale: 0.018,
    metalness: 0.78,
    roughness: 0.42,
  });
  const avHullTactMat = new THREE.MeshStandardMaterial({
    map: tactTex.albedo,
    roughnessMap: tactTex.roughTex,
    bumpMap: tactTex.roughTex,
    bumpScale: 0.022,
    metalness: 0.68,
    roughness: 0.48,
  });
  const avTrimDarkMat = new THREE.MeshStandardMaterial({
    color: 0x13171e,
    metalness: 0.86,
    roughness: 0.32,
  });
  const avCanopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x07101c,
    metalness: 0.20,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    emissive: new THREE.Color(0x0d365c),
    emissiveIntensity: 0.72,
  });
  const avHeadLightMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 3.2, 2.5) });
  const avTailBarMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 0.16, 0.10) });
  const avNavGreenMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.20, 2.8, 0.85) });
  const avNavRedMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 0.18, 0.12) });
  const avTurbineGlowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 2.2, 3.8) });

  // Volumetric Animated Mach-Diamond Afterburner "Flame Jet" ShaderMaterial!
  const avFlameUniforms = {
    uTime: { value: 0 },
    uNightVis: { value: 1.0 },
  };
  const avFlameMat = new THREE.ShaderMaterial({
    uniforms: avFlameUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uNightVis;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        // vUv.y = 1.0 at nozzle exit -> 0.0 at exhaust plume tip
        float axial = clamp(vUv.y, 0.0, 1.0);
        float edgeSoft = pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 0.85);
        // Fast supersonic jet flicker + turbulent plasma shear
        float flick = 0.82 + 0.18 * sin(uTime * 46.0 + axial * 12.0) * cos(uTime * 31.0 - vUv.x * 18.0);
        // Crisp luminous Mach-diamond shockwave nodes down the jet core!
        float mach = pow(0.5 + 0.5 * sin(axial * 24.0 + uTime * 38.0), 4.0) * smoothstep(0.08, 0.72, axial);
        float core = smoothstep(0.05, 0.96, axial) * edgeSoft;
        float hotBase = smoothstep(0.68, 1.0, axial);

        // Realistic jet palette: white-hot plasma throat -> electric blue Mach core -> incandescent amber-orange tail!
        vec3 amberTail = vec3(1.85, 0.62, 0.12);
        vec3 blueCore  = vec3(0.32, 0.85, 2.80);
        vec3 whiteHot  = vec3(2.80, 2.95, 3.20);
        vec3 col = mix(amberTail, blueCore, smoothstep(0.18, 0.74, axial));
        col = mix(col, whiteHot, clamp(hotBase * 0.85 + mach * 0.75, 0.0, 1.0));
        float alpha = clamp((core * 0.78 + mach * 0.32 + hotBase * 0.35) * flick * (0.55 + 0.65 * uNightVis), 0.0, 1.0);
        alpha *= smoothstep(0.0, 0.16, axial) * smoothstep(1.0, 0.92, axial);
        gl_FragColor = vec4(col * alpha * 1.45, alpha);
      }
    `,
  });

  const avSearchMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.85, 0.94, 1.15),
    transparent: true,
    opacity: 0.08,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  function createBeveledProfileGeo(pts, depth, bevel = 0.045) {
    const shape = new THREE.Shape();
    shape.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: bevel,
      bevelThickness: bevel,
    });
    geo.translate(0, 0, -depth * 0.5);
    return geo;
  }

  function addVectoredJetPod(parent, px, py, pz, sx, sy, sz, hullMat, flameScale = 1.0) {
    const podGrp = new THREE.Group();
    podGrp.position.set(px, py, pz);

    // Sculpted chamfered thruster cowling + front intake scoop
    const cowlGeo = createBeveledProfileGeo([
      [-sx * 0.52, -sy * 0.36], [sx * 0.44, -sy * 0.42], [sx * 0.56, 0.0],
      [sx * 0.42, sy * 0.44], [-sx * 0.46, sy * 0.40], [-sx * 0.56, 0.08],
    ], sz * 0.78, 0.025);
    const cowl = new THREE.Mesh(cowlGeo, hullMat);
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.05, sy * 0.52, sz * 0.62), avTrimDarkMat);
    intake.position.set(sx * 0.50, 0, 0);

    // Machined dark-titanium vectored exhaust nozzle + glowing turbine core
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.095 * flameScale, 0.115 * flameScale, 0.12, 14), avTrimDarkMat);
    nozzle.position.set(-0.04, -sy * 0.52, 0);
    nozzle.rotation.z = 0.28;
    const throat = new THREE.Mesh(new THREE.CircleGeometry(0.082 * flameScale, 12), avTurbineGlowMat);
    throat.rotation.x = Math.PI / 2;
    throat.position.set(-0.055, -sy * 0.56, 0);

    // Dual-layer volumetric animated Mach-diamond flame jet (inner hot spear + wider outer exhaust plume!)
    const flameOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.092 * flameScale, 0.012 * flameScale, 0.78 * flameScale, 12, 1, true), avFlameMat);
    flameOuter.position.set(-0.15 * flameScale, -sy * 0.52 - 0.38 * flameScale, 0);
    flameOuter.rotation.z = 0.28;
    const flameInner = new THREE.Mesh(new THREE.CylinderGeometry(0.055 * flameScale, 0.006 * flameScale, 0.52 * flameScale, 10, 1, true), avFlameMat);
    flameInner.position.set(-0.11 * flameScale, -sy * 0.52 - 0.26 * flameScale, 0);
    flameInner.rotation.z = 0.28;

    podGrp.add(cowl, intake, nozzle, throat, flameOuter, flameInner);
    parent.add(podGrp);
  }

  function buildExecutiveAV(strobeMat) {
    // Sleek sculpted Rayfield Excalibur / Arasaka Executive Aerodyne Spinner (facing +X!)
    const ship = new THREE.Group();

    const hullGeo = createBeveledProfileGeo([
      [-1.38, -0.10], [-0.92, -0.22], [0.85, -0.20], [1.56, -0.08],
      [1.42, 0.08], [0.78, 0.20], [-0.62, 0.22], [-1.34, 0.12],
    ], 0.82, 0.055);
    const hull = new THREE.Mesh(hullGeo, avHullExecMat);

    // Sculpted wrap-around tinted panoramic canopy
    const canopyGeo = createBeveledProfileGeo([
      [-0.45, 0.14], [0.95, 0.08], [1.18, 0.14], [0.58, 0.34], [-0.36, 0.31],
    ], 0.64, 0.03);
    const canopy = new THREE.Mesh(canopyGeo, avCanopyMat);

    // Swept chin air-splitter, twin dorsal aero-fins & landing skids
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.05, 0.88), avTrimDarkMat);
    splitter.position.set(1.24, -0.20, 0);
    for (const fz of [-0.36, 0.36]) {
      const fin = new THREE.Mesh(createBeveledProfileGeo([[-0.42, 0], [0.22, 0], [-0.12, 0.28], [-0.46, 0.26]], 0.03, 0.008), avHullExecMat);
      fin.position.set(-0.98, 0.16, fz);
      const skid = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.035, 0.045), avTrimDarkMat);
      skid.position.set(0.05, -0.29, fz * 0.92);
      ship.add(fin, skid);
    }
    ship.add(hull, canopy, splitter);

    // 4 Sculpted Vectored VTOL Jet Nacelles with Mach-diamond flame plumes!
    addVectoredJetPod(ship,  0.64, -0.06,  0.58, 0.56, 0.26, 0.28, avHullExecMat, 0.95);
    addVectoredJetPod(ship,  0.64, -0.06, -0.58, 0.56, 0.26, 0.28, avHullExecMat, 0.95);
    addVectoredJetPod(ship, -0.78, -0.02,  0.68, 0.72, 0.30, 0.32, avHullExecMat, 1.15);
    addVectoredJetPod(ship, -0.78, -0.02, -0.68, 0.72, 0.30, 0.32, avHullExecMat, 1.15);

    // Forward laser headlights, full-width crimson tailbar, wingtip green/red nav lights & strobe
    for (const lz of [-0.26, 0.26]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.055, 0.16), avHeadLightMat);
      hl.position.set(1.56, -0.06, lz);
      ship.add(hl);
    }
    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.065, 0.86), avTailBarMat);
    tailBar.position.set(-1.42, 0.04, 0);
    const navR = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 6), avNavRedMat);
    navR.position.set(0.68, 0.02, -0.74);
    const navG = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 6), avNavGreenMat);
    navG.position.set(0.68, 0.02, 0.74);
    const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.058, 8, 6), strobeMat);
    strobe.position.set(-1.05, 0.28, 0);
    ship.add(tailBar, navR, navG, strobe);

    return ship;
  }

  function buildTacticalAV(strobeMat) {
    // Heavy Armored Trauma-Team / Militech Manticore Dual-Pod AV (facing +X!)
    const ship = new THREE.Group();

    const hullGeo = createBeveledProfileGeo([
      [-1.32, -0.24], [1.05, -0.28], [1.62, -0.14], [1.46, 0.14],
      [0.82, 0.34], [-0.95, 0.36], [-1.36, 0.18],
    ], 0.96, 0.065);
    const hull = new THREE.Mesh(hullGeo, avHullTactMat);

    // Armored ballistic cockpit visor + dorsal sensor radome + under-chin FLIR turret
    const visorGeo = createBeveledProfileGeo([
      [0.68, 0.06], [1.46, -0.04], [1.32, 0.14], [0.84, 0.28],
    ], 0.82, 0.02);
    const visor = new THREE.Mesh(visorGeo, avCanopyMat);
    const radome = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.30, 0.12, 12), avTrimDarkMat);
    radome.position.set(-0.22, 0.44, 0);
    const flir = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), avTrimDarkMat);
    flir.position.set(1.22, -0.32, 0);

    // Heavy outrigger wing pylons connecting 4 large vectored-thrust VTOL pods
    const strutF = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.11, 1.66), avTrimDarkMat);
    strutF.position.set(0.58, 0.04, 0);
    const strutR = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.13, 1.78), avTrimDarkMat);
    strutR.position.set(-0.74, 0.06, 0);
    ship.add(hull, visor, radome, flir, strutF, strutR);

    addVectoredJetPod(ship,  0.58, -0.02,  0.82, 0.68, 0.34, 0.36, avHullTactMat, 1.20);
    addVectoredJetPod(ship,  0.58, -0.02, -0.82, 0.68, 0.34, 0.36, avHullTactMat, 1.20);
    addVectoredJetPod(ship, -0.74,  0.00,  0.88, 0.76, 0.36, 0.38, avHullTactMat, 1.32);
    addVectoredJetPod(ship, -0.74,  0.00, -0.88, 0.76, 0.36, 0.38, avHullTactMat, 1.32);

    // Twin nose floodlights, crimson tailbars, nav lights, beacon & subtle volumetric searchlight!
    for (const lz of [-0.30, 0.30]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.075, 0.18), avHeadLightMat);
      hl.position.set(1.62, -0.14, lz);
      ship.add(hl);
    }
    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.11, 0.90), avTailBarMat);
    tailBar.position.set(-1.38, 0.08, 0);
    const navR = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 6), avNavRedMat);
    navR.position.set(0.58, 0.06, -1.02);
    const navG = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 6), avNavGreenMat);
    navG.position.set(0.58, 0.06, 1.02);
    const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.068, 8, 6), strobeMat);
    strobe.position.set(-0.22, 0.54, 0);
    const searchCone = new THREE.Mesh(new THREE.ConeGeometry(0.88, 4.8, 14, 1, true), avSearchMat);
    searchCone.position.set(1.68, -2.35, 0);
    searchCone.rotation.z = 0.34;
    ship.add(tailBar, navR, navG, strobe, searchCone);

    return ship;
  }

  // 1/3 the previous AV volume: ONLY 3 infrequent, high-detail stately AVs!
  const avFleet = AV_SPECS.map((spec, idx) => {
    const strobeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 0.16, 0.12) });
    const mesh = spec.type === 'tact' ? buildTacticalAV(strobeMat) : buildExecutiveAV(strobeMat);
    mesh.scale.setScalar(spec.scale);
    cityGroup.add(mesh);
    return {
      ...spec,
      span: routeLimit(spec.z),
      mesh,
      strobeMat,
      phase: idx * 2.13,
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

  function update(dt, time, dayFactor, twilight, weatherState, elapsed = dt) {
    plateUniforms.uTime.value = time;
    plateUniforms.uDayFactor.value = dayFactor;
    plateUniforms.uTwilight.value = twilight;
    plateUniforms.uCloudCover.value = weatherState.cloudCover;
    plateUniforms.uFogDensity.value = weatherState.fogDensity;
    plateUniforms.uRainAmt.value = weatherState.rain;
    plateUniforms.uSnowAmt.value = weatherState.snow;
    plateUniforms.uLightning.value = weatherState.lightning;

    const nightVis = Math.max(0.08, 1.0 - dayFactor * 0.88 + twilight * 0.45);
    avFlameUniforms.uTime.value = time;
    avFlameUniforms.uNightVis.value = nightVis;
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

    // 3. Infrequent High-Detail Cyberpunk 2077 AV Fleet + Closest-AV Telemetry for Spatial Sub-Bass Rumble!
    let closestAv = null;
    let closestDist = 1e9;
    for (let i = 0; i < avFleet.length; i++) {
      const av = avFleet[i];
      av.x = flightX(av.x, av.speed, elapsed, av.span);
      av.mesh.position.set(av.x, av.y, av.z);
      av.mesh.rotation.set(0, av.dir > 0 ? 0 : Math.PI, -0.065);

      const stPulse = Math.pow(Math.sin(time * 3.2 + av.phase) * 0.5 + 0.5, 8.0);
      av.strobeMat.color.setRGB(3.2 * stPulse, 0.22 * stPulse, 0.16 * stPulse);

      const dWin = Math.hypot(av.x * 1.15, (av.y - 1.5) * 0.8, av.z + 1.83);
      if (dWin < closestDist) {
        closestDist = dWin;
        closestAv = av;
      }
    }

    // Compute smooth 0..1 proximity envelope for muffled window-pane sub-bass AV flyby rumble
    const avProximity = closestAv ? Math.max(0, Math.min(1, Math.exp(-Math.pow((closestDist - 8.5) / 6.2, 2)))) : 0.0;
    return {
      closestAvPos: closestAv ? closestAv.mesh.position : null,
      closestAvVelX: closestAv ? closestAv.speed : 0,
      avProximity,
    };
  }

  return { group: cityGroup, update };
}
