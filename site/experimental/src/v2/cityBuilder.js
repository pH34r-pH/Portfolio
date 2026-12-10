/**
 * V3 Real 3D Varied Downtown Metropolis + 4K Photographed City/Sky Panoramas
 * + 3D Interior-Mapping Glass Skyscrapers + Wet Street Canyon with Headlight Cones.
 *
 * Combines:
 *  - Real 4K/2K CC0 equirectangular city & sky panoramas (Shanghai Bund night skyline,
 *    sunset twilight sky, clear day sky, overcast sky) blended smoothly with weather & lightning
 *  - ~155 varied 3D foreground skyscrapers across 5 distinct architectural styles, with
 *    TRUE 3D INTERIOR-MAPPING PARALLAX OFFICES inside the smoked-glass curtain-wall towers
 *  - Real 3D wet asphalt street boulevard below (Y = -25m) with curved-cabin vehicles,
 *    projected conical headlight beams, wet-asphalt vertical taillight streaks, cycling
 *    intersection traffic signals, soft radial streetlamp pools, and moving pedestrians
 *  - High-altitude AV traffic gliding smoothly between upper towers
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

const STREET_Y = -25.0;

const SKY_DOME_VS = /* glsl */ `
out vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_DOME_FS = /* glsl */ `
precision highp float;
in vec3 vDir;

uniform sampler2D uPanoNight;
uniform sampler2D uPanoDusk;
uniform sampler2D uPanoDayClear;
uniform sampler2D uPanoDayOver;
uniform float uTime;
uniform float uDayFactor;
uniform float uTwilight;
uniform float uCloudCover;
uniform float uFogDensity;
uniform float uLightning;

out vec4 fragColor;

const float PI = 3.14159265;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p = rot * p * 2.04 + vec2(13.7, 29.1);
    a *= 0.5;
  }
  return v;
}

vec2 dirToEquirect(vec3 d, float yawOffset) {
  float lon = atan(d.x, -d.z) + yawOffset;
  float lat = asin(clamp(d.y, -1.0, 1.0));
  return vec2(fract(lon / (2.0 * PI) + 0.5), clamp(lat / PI + 0.5, 0.002, 0.998));
}

void main() {
  vec3 rd = normalize(vDir);
  float el = clamp(rd.y, -0.5, 1.0);

  // Align real 4K Shanghai Bund illuminated downtown skyline (Pudong towers) straight out the office window (-Z)!
  // Pitch horizon slightly down & mask lower promenade so ONLY tall Pudong skyscrapers & night sky show (ZERO giant Bund tourists!).
  vec3 skyRd = normalize(vec3(rd.x, rd.y + 0.055, rd.z));
  vec2 uvNight = dirToEquirect(skyRd, 0.88);
  vec2 uvSky = dirToEquirect(rd, 0.35);

  vec3 pNight = texture(uPanoNight, uvNight).rgb;
  // Boost dynamic range of real city lights in the 4K night panorama for AgX HDR bloom!
  float nLum = dot(pNight, vec3(0.2126, 0.7152, 0.0722));
  vec3 nightSky = pNight * (0.88 + smoothstep(0.32, 0.92, nLum) * 2.1);
  // Smoothly transition below horizon (el < 0.015) into deep nocturnal distant city haze (completely hiding Bund walkway!)
  vec3 deepCityFog = vec3(0.018, 0.025, 0.044) + vec3(0.032, 0.024, 0.018) * exp(-pow(el + 0.02, 2.0) * 60.0);
  nightSky = mix(deepCityFog, nightSky, smoothstep(-0.02, 0.055, el));
  // Subtle overcast darkening of night sky zenith during heavy clouds/rain
  nightSky = mix(nightSky, nightSky * vec3(0.68, 0.74, 0.86) + vec3(0.014, 0.018, 0.028), uCloudCover * smoothstep(0.04, 0.45, el) * 0.65);

  vec3 pDayClear = texture(uPanoDayClear, uvSky).rgb * 1.18;
  vec3 pDayOver  = texture(uPanoDayOver, uvSky).rgb * 0.96;
  vec3 daySky = mix(pDayClear, pDayOver, uCloudCover);

  vec3 pDusk = texture(uPanoDusk, uvSky).rgb * 1.15;

  // Blend real photographic panoramas by solar time of day
  vec3 sky = mix(nightSky, daySky, uDayFactor);
  sky = mix(sky, pDusk, uTwilight * (1.0 - uCloudCover * 0.45) * 0.82);

  // Preserve subtle distant photographed skyline silhouette glow during dusk/day horizon
  float skylineBand = smoothstep(0.22, 0.02, el) * smoothstep(-0.02, 0.04, el);
  sky += pNight * skylineBand * (uTwilight * 0.35 + (1.0 - uDayFactor) * 0.12);

  // Animated drifting high-altitude weather clouds layered over the photographic sky dome
  if (el > 0.0 && uCloudCover > 0.15) {
    vec2 cuv = rd.xz / (max(el, 0.04) + 0.18) * 0.44 + vec2(uTime * 0.007, uTime * 0.0025);
    float c = fbm(cuv * 2.0);
    float cThresh = mix(0.58, 0.22, uCloudCover);
    float cMask = smoothstep(cThresh, cThresh + 0.30, c) * smoothstep(0.01, 0.16, el);
    vec3 cDay = mix(vec3(0.95, 0.96, 0.98), vec3(0.42, 0.46, 0.52), uCloudCover * 0.78);
    vec3 cNight = vec3(0.048, 0.058, 0.082) + vec3(0.035, 0.022, 0.014) * (1.0 - el);
    vec3 cCol = mix(cNight, cDay, uDayFactor);
    cCol = mix(cCol, vec3(0.88, 0.44, 0.26), uTwilight * 0.55);
    sky = mix(sky, cCol, cMask * uCloudCover * 0.52);
  }

  // Storm sheet lightning illuminating upper cloud deck
  if (uLightning > 0.01) {
    float boltArea = smoothstep(-0.04, 0.40, el) * (0.5 + 0.5 * noise2(rd.xz * 6.0 + uTime));
    sky += vec3(0.75, 0.86, 1.18) * uLightning * boltArea * 1.45;
  }

  // Atmospheric mist veil near/below street canyon horizon
  vec3 fogCol = mix(vec3(0.022, 0.028, 0.046), mix(vec3(0.58, 0.68, 0.80), vec3(0.44, 0.50, 0.58), uCloudCover), uDayFactor);
  fogCol = mix(fogCol, vec3(0.54, 0.32, 0.20), uTwilight * 0.55);
  float lowBlend = smoothstep(0.02, -0.22, el) * (0.48 + 0.48 * uFogDensity);
  sky = mix(sky, fogCol, clamp(lowBlend, 0.0, 0.90));

  fragColor = vec4(sky, 1.0);
}
`;

// ===========================================================================
// V3 TRUE 3D INTERIOR-MAPPING PARALLAX GLASS SKYSCRAPER SHADER!
// Ray-casts into recessed 3D corporate offices (ceilings, back walls, fluorescent
// light strips, warm/cool color temperatures) behind reflective smoked curtain glass.
// ===========================================================================
const INTERIOR_GLASS_VS = /* glsl */ `
out vec3 vWorldPos;
out vec3 vWorldNorm;

void main() {
  vec4 localPos = vec4(position, 1.0);
  vec3 localNorm = normal;
  #ifdef USE_INSTANCING
    localPos = instanceMatrix * localPos;
    localNorm = mat3(instanceMatrix) * localNorm;
  #endif
  vec4 wp = modelMatrix * localPos;
  vWorldPos = wp.xyz;
  vWorldNorm = normalize(mat3(modelMatrix) * localNorm);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const INTERIOR_GLASS_FS = /* glsl */ `
precision highp float;
in vec3 vWorldPos;
in vec3 vWorldNorm;

uniform float uDayFactor;
uniform float uTwilight;
uniform float uCloudCover;
uniform float uNightVis;
uniform float uTime;

out vec4 fragColor;

float hash31(vec3 p) {
  p = fract(p * vec3(443.897, 441.423, 437.195));
  p += dot(p, p.yzx + 19.19);
  return fract((p.x + p.y) * p.z);
}

void main() {
  vec3 N = normalize(vWorldNorm);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 I = -V; // View ray entering the building interior

  // Rooftop horizontal face: dark architectural gravel/metal membrane
  if (abs(N.y) > 0.72) {
    vec3 roof = mix(vec3(0.025, 0.028, 0.036), vec3(0.14, 0.15, 0.18), uDayFactor);
    fragColor = vec4(roof, 1.0);
    return;
  }

  // World-space architectural curtain-wall module grid (3.8m bay width, 3.4m floor height, 4.8m room depth)
  vec3 roomSize = vec3(3.8, 3.4, 3.8);
  vec3 cellPos = vWorldPos / roomSize;
  vec3 cellId = floor(cellPos + N * 0.02);
  vec3 f = fract(cellPos);

  // Determine facade tangent u & vertical v for mullions & spandrel glass
  float faceU = abs(N.x) > 0.5 ? f.z : f.x;
  float faceV = f.y;

  // Brushed dark aluminum mullions + floor slab spandrel band
  float mullionX = step(faceU, 0.055) + step(0.945, faceU);
  float spandrel = step(faceV, 0.22) + step(0.93, faceV);
  float frameMask = clamp(mullionX + spandrel, 0.0, 1.0);

  // Per-office occupancy & lighting personality
  float rnd = hash31(cellId);
  float rnd2 = hash31(cellId + vec3(17.3, 4.1, 9.7));
  float litProb = step(0.36, rnd); // ~64% of corporate suites active at night!

  // True 3D ray-box intersection inside the unit office room!
  vec3 rd = normalize(I / roomSize);
  vec3 invRd = 1.0 / (rd + sign(rd) * 1e-4);
  vec3 stepSign = step(0.0, rd);
  vec3 tDist = (stepSign - f) * invRd;
  // Ignore the entry wall plane itself so ray marches strictly into the room interior
  if (abs(N.x) > 0.5) tDist.x = 1e4;
  if (abs(N.z) > 0.5) tDist.z = 1e4;
  float tHit = min(min(tDist.x, tDist.y), tDist.z);
  vec3 hitP = clamp(f + rd * tHit, 0.0, 1.0);

  // Shade the 3D interior room surfaces (ceiling troffer lights, painted back walls, dark carpet floor)
  vec3 warmOffice = vec3(1.18, 0.84, 0.52);
  vec3 coolOffice = vec3(0.76, 0.90, 1.16);
  vec3 execOffice = vec3(1.05, 0.94, 0.78);
  vec3 roomTint = rnd2 < 0.38 ? warmOffice : (rnd2 < 0.76 ? coolOffice : execOffice);

  vec3 interior = vec3(0.012, 0.015, 0.022);
  if (litProb > 0.5) {
    float lumScale = (0.45 + 0.78 * rnd2) * uNightVis;
    // Ceiling hit: bright recessed LED troffer strips!
    if (hitP.y > 0.96) {
      float troffer = smoothstep(0.18, 0.24, hitP.x) * smoothstep(0.82, 0.76, hitP.x)
                    * smoothstep(0.22, 0.30, hitP.z) * smoothstep(0.78, 0.70, hitP.z);
      interior = roomTint * (0.42 + troffer * 1.45) * lumScale;
    } else if (hitP.y < 0.04) {
      // Dark carpeted office floor with subtle desk shadow
      interior = roomTint * 0.16 * lumScale;
    } else {
      // Back & side partition walls with vertical ceiling-down light falloff + subtle monitor/furniture silhouette
      float wallGrad = 0.26 + 0.68 * smoothstep(0.10, 0.92, hitP.y);
      float furnSil = smoothstep(0.26, 0.32, hitP.y) * 0.75 + 0.25;
      interior = roomTint * wallGrad * furnSil * 0.85 * lumScale;
    }
    // Occasional Venetian blinds on upper window half
    if (rnd > 0.80 && faceV > 0.58) {
      interior *= 0.38 + 0.25 * sin(faceV * 95.0);
    }
  } else {
    // Unlit office: faint blue-grey twilight depth
    interior = vec3(0.016, 0.022, 0.032) * (0.5 + uDayFactor * 1.4);
  }

  // Outer smoked architectural curtain-wall glass Fresnel reflection of sky & city!
  float NdotV = max(dot(N, V), 0.001);
  float F = 0.08 + 0.92 * pow(1.0 - NdotV, 4.2);
  vec3 R = reflect(-V, N);
  vec3 skyReflNight = mix(vec3(0.03, 0.045, 0.08), vec3(0.09, 0.12, 0.18), smoothstep(-0.2, 0.5, R.y));
  vec3 skyReflDay = mix(vec3(0.32, 0.44, 0.62), vec3(0.58, 0.72, 0.90), smoothstep(-0.1, 0.6, R.y));
  skyReflDay = mix(skyReflDay, vec3(0.36, 0.40, 0.46), uCloudCover * 0.7);
  vec3 skyRefl = mix(skyReflNight, skyReflDay, uDayFactor);
  skyRefl = mix(skyRefl, vec3(0.68, 0.38, 0.22), uTwilight * 0.65);

  vec3 glassCol = mix(interior, skyRefl, clamp(F * 0.78 + 0.10 * uDayFactor, 0.08, 0.88));

  // Brushed dark aluminum curtain-wall mullion & spandrel band shading
  vec3 sunDir = normalize(vec3(0.28, 0.65, -0.70));
  float nDotL = max(dot(N, sunDir), 0.0);
  vec3 frameCol = vec3(0.035, 0.042, 0.054) * (0.45 + 1.85 * uDayFactor * (0.35 + nDotL));
  vec3 col = mix(glassCol, frameCol, frameMask);

  // Subtle exponential city atmospheric distance haze matching scene fog
  float dist = length(cameraPosition - vWorldPos);
  float haze = 1.0 - exp(-pow(dist * (0.0038 + uCloudCover * 0.0035), 2.0));
  vec3 fogCol = mix(vec3(0.025, 0.034, 0.056), mix(vec3(0.55, 0.66, 0.80), vec3(0.45, 0.50, 0.58), uCloudCover), uDayFactor);
  fogCol = mix(fogCol, vec3(0.52, 0.30, 0.20), uTwilight * 0.55);
  col = mix(col, fogCol, clamp(haze, 0.0, 0.82));

  fragColor = vec4(col, 1.0);
}
`;

function createHeadlightConeTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  // Twin overlapping headlight beams projecting forward (+Y -> -Y)
  for (const bx of [44, 84]) {
    const g = ctx.createRadialGradient(bx, 240, 2, bx, 128, 125);
    g.addColorStop(0.0, 'rgba(255, 244, 214, 0.92)');
    g.addColorStop(0.32, 'rgba(255, 234, 190, 0.36)');
    g.addColorStop(0.72, 'rgba(220, 210, 180, 0.08)');
    g.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(bx - 6, 246);
    ctx.lineTo(bx - 42, 10);
    ctx.lineTo(bx + 42, 10);
    ctx.lineTo(bx + 6, 246);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWetStreakTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext('2d');
  for (const bx of [20, 44]) {
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0.0, 'rgba(255, 42, 26, 0.88)');
    g.addColorStop(0.35, 'rgba(240, 28, 18, 0.38)');
    g.addColorStop(0.75, 'rgba(180, 16, 12, 0.08)');
    g.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(bx - 5, 0, 10, 256);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildDowntownCity(textures) {
  const cityGroup = new THREE.Group();
  cityGroup.name = 'downtown-metropolis-3d';

  // =========================================================================
  // 1. REAL 4K/2K PHOTOGRAPHED CITY & SKY PANORAMA DOME
  // =========================================================================
  const skyUniforms = {
    uPanoNight: { value: textures.panos.cityNight },
    uPanoDusk: { value: textures.panos.dusk },
    uPanoDayClear: { value: textures.panos.dayClear },
    uPanoDayOver: { value: textures.panos.dayOvercast },
    uTime: { value: 0 },
    uDayFactor: { value: 0.0 },
    uTwilight: { value: 0.0 },
    uCloudCover: { value: 0.22 },
    uFogDensity: { value: 0.12 },
    uLightning: { value: 0.0 },
  };
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(290, 40, 24),
    new THREE.ShaderMaterial({
      vertexShader: SKY_DOME_VS,
      fragmentShader: SKY_DOME_FS,
      uniforms: skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      glslVersion: THREE.GLSL3,
    })
  );
  cityGroup.add(skyDome);

  // =========================================================================
  // 2. REAL 3D STREET LEVEL CANYON BELOW (Y = -25m, REAL CC0 DARK WET ASPHALT + CROSSWALKS!)
  // =========================================================================
  const streetMat = new THREE.MeshPhysicalMaterial({
    map: textures.streetAsphalt.map,
    normalMap: textures.streetAsphalt.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: textures.streetAsphalt.roughnessMap,
    color: 0x1a1e26,
    roughness: 0.68,
    metalness: 0.08,
    clearcoat: 0.28,
    clearcoatRoughness: 0.28,
  });
  const streetPlane = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), streetMat);
  streetPlane.rotation.x = -Math.PI / 2;
  streetPlane.position.set(0, STREET_Y, -95);
  cityGroup.add(streetPlane);

  // Crisp painted road lane dividers & zebra crosswalks along the main downtown avenue!
  const yellowLineMat = new THREE.MeshBasicMaterial({ color: 0xb0842a });
  const whiteLineMat = new THREE.MeshBasicMaterial({ color: 0x9aa4b2 });
  for (const dx of [-0.14, 0.14]) {
    const centerLine = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 220), yellowLineMat);
    centerLine.rotation.x = -Math.PI / 2;
    centerLine.position.set(dx, STREET_Y + 0.03, -105);
    cityGroup.add(centerLine);
  }
  const cwGeo = new THREE.PlaneGeometry(0.55, 2.2);
  cwGeo.rotateX(-Math.PI / 2);
  const cwPositions = [];
  for (const cz of [-33, -43, -63, -73]) {
    for (let cx = -4.2; cx <= 4.21; cx += 1.2) {
      cwPositions.push([cx, STREET_Y + 0.035, cz]);
    }
  }
  const cwInst = new THREE.InstancedMesh(cwGeo, whiteLineMat, cwPositions.length);
  const cwDummy = new THREE.Object3D();
  cwPositions.forEach((p, i) => {
    cwDummy.position.set(p[0], p[1], p[2]);
    cwDummy.updateMatrix();
    cwInst.setMatrixAt(i, cwDummy.matrix);
  });
  cityGroup.add(cwInst);

  // Raised dark-concrete sidewalks flanking the main downtown boulevard
  const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0x1b1e24, roughness: 0.88 });
  const sidewalkGeo = new THREE.BoxGeometry(1, 0.35, 1);
  const blockCenters = [];
  for (let gx = -4; gx <= 4; gx++) {
    for (let gz = 0; gz < 6; gz++) {
      const bx = gx * 28.0 + (gx >= 0 ? 18.0 : -18.0);
      const bz = -34.0 - gz * 30.0;
      blockCenters.push({ x: bx, z: bz, gx, gz });
    }
  }
  const sidewalkInst = new THREE.InstancedMesh(sidewalkGeo, sidewalkMat, blockCenters.length);
  const dummy = new THREE.Object3D();
  blockCenters.forEach((b, i) => {
    dummy.position.set(b.x, STREET_Y + 0.18, b.z);
    dummy.scale.set(20.5, 1, 21.5);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    sidewalkInst.setMatrixAt(i, dummy.matrix);
  });
  cityGroup.add(sidewalkInst);

  // =========================================================================
  // 3. FIVE VARIED ARCHITECTURAL BUILDING MATERIALS (WITH 3D INTERIOR MAPPING!)
  // =========================================================================
  const glassUniforms = {
    uDayFactor: { value: 0.0 },
    uTwilight: { value: 0.0 },
    uCloudCover: { value: 0.2 },
    uNightVis: { value: 1.0 },
    uTime: { value: 0.0 },
  };
  const matGlass = new THREE.ShaderMaterial({
    vertexShader: INTERIOR_GLASS_VS,
    fragmentShader: INTERIOR_GLASS_FS,
    uniforms: glassUniforms,
    glslVersion: THREE.GLSL3,
  });

  const matDeco = new THREE.MeshStandardMaterial({
    map: textures.cityDeco.map,
    normalMap: textures.cityDeco.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.70,
    metalness: 0.10,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: textures.cityDeco.emissiveMap,
    emissiveIntensity: 0.95,
  });

  const matBrutalist = new THREE.MeshStandardMaterial({
    map: textures.cityBrutalist.map,
    normalMap: textures.cityBrutalist.normalMap,
    normalScale: new THREE.Vector2(0.90, 0.90),
    roughness: 0.78,
    metalness: 0.16,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: textures.cityBrutalist.emissiveMap,
    emissiveIntensity: 1.0,
  });

  const matBrick = new THREE.MeshStandardMaterial({
    map: textures.cityBrick.map,
    normalMap: textures.cityBrick.normalMap,
    normalScale: new THREE.Vector2(0.90, 0.90),
    roughness: 0.84,
    metalness: 0.04,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: textures.cityBrick.emissiveMap,
    emissiveIntensity: 1.15,
  });

  const roofMat = new THREE.MeshStandardMaterial({ color: 0x1e222a, roughness: 0.75, metalness: 0.35 });
  const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.15, 0.10) });
  const cyanAccentMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.12, 0.82, 1.85) });
  const amberAccentMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 1.02, 0.25) });

  let seed = 42077;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const glassBoxes = [];
  const decoBoxes = [];
  const brutalBoxes = [];
  const brickBoxes = [];
  const roofProps = [];
  const cyanStrips = [];
  const amberStrips = [];
  const beacons = [];

  for (const b of blockCenters) {
    const distFromCenter = Math.hypot(b.x, b.z + 20);
    // Keep a dramatic open boulevard vista down the center so the real 4K Shanghai skyline shines past foreground 3D towers!
    if (Math.abs(b.x) < 22 && b.gz >= 3) continue;

    const subCount = b.gz < 2 ? 2 : (rand() > 0.45 ? 2 : 1);

    for (let s = 0; s < subCount; s++) {
      const ox = subCount === 2 ? (s === 0 ? -4.5 : 4.5) + (rand() - 0.5) * 1.5 : (rand() - 0.5) * 2.5;
      const oz = (rand() - 0.5) * 4.5;
      const wx = b.x + ox;
      const wz = b.z + oz;
      const frontViewCorridor = Math.abs(wx) < 22 && wz > -42;

      const styleRoll = rand();
      const baseW = (subCount === 2 ? 7.5 : 13.0) + rand() * 5.2;
      const baseD = 8.5 + rand() * 7.5;

      if (frontViewCorridor || (b.gz === 0 && styleRoll < 0.34)) {
        const h = 14.0 + rand() * 19.0;
        brickBoxes.push({ x: wx, y: STREET_Y + h * 0.5, z: wz, sx: baseW, sy: h, sz: baseD, rot: 0 });
        roofProps.push({ x: wx + 1.2, y: STREET_Y + h + 1.1, z: wz - 0.8, sx: baseW * 0.35, sy: 2.2, sz: baseD * 0.35 });
      } else if (styleRoll < 0.62) {
        // STYLE 1: Smoked-Glass Curtain-Wall Skyscraper with 3D Interior-Mapping Parallax Rooms!
        const h = 46.0 + rand() * 56.0 + (distFromCenter > 70 ? 20.0 : 0.0);
        glassBoxes.push({ x: wx, y: STREET_Y + h * 0.5, z: wz, sx: baseW, sy: h, sz: baseD, rot: (rand() > 0.78 ? 0.25 : 0) });
        const crownH = 8.0 + rand() * 12.0;
        glassBoxes.push({ x: wx, y: STREET_Y + h + crownH * 0.5, z: wz, sx: baseW * 0.72, sy: crownH, sz: baseD * 0.72, rot: 0 });
        roofProps.push({ x: wx, y: STREET_Y + h + crownH + 1.5, z: wz, sx: baseW * 0.38, sy: 3.0, sz: baseD * 0.38 });
        if (rand() > 0.52) {
          cyanStrips.push({ x: wx, y: STREET_Y + h + crownH - 0.5, z: wz, sx: baseW * 0.74, sy: 0.45, sz: baseD * 0.74 });
        }
        if (h > 78) beacons.push({ x: wx, y: STREET_Y + h + crownH + 7.0, z: wz });
      } else if (styleRoll < 0.80) {
        // STYLE 2: Art Deco Stepped Limestone Tower
        const h1 = 36.0 + rand() * 34.0;
        const h2 = 14.0 + rand() * 14.0;
        const h3 = 8.0 + rand() * 10.0;
        decoBoxes.push({ x: wx, y: STREET_Y + h1 * 0.5, z: wz, sx: baseW, sy: h1, sz: baseD, rot: 0 });
        decoBoxes.push({ x: wx, y: STREET_Y + h1 + h2 * 0.5, z: wz, sx: baseW * 0.74, sy: h2, sz: baseD * 0.74, rot: 0 });
        decoBoxes.push({ x: wx, y: STREET_Y + h1 + h2 + h3 * 0.5, z: wz, sx: baseW * 0.46, sy: h3, sz: baseD * 0.46, rot: 0 });
        roofProps.push({ x: wx, y: STREET_Y + h1 + h2 + h3 + 6.5, z: wz, sx: 0.55, sy: 13.0, sz: 0.55 });
        amberStrips.push({ x: wx, y: STREET_Y + h1 + h2 + h3 - 0.6, z: wz, sx: baseW * 0.48, sy: 0.55, sz: baseD * 0.48 });
        beacons.push({ x: wx, y: STREET_Y + h1 + h2 + h3 + 13.2, z: wz });
      } else {
        // STYLE 3 & 4: Brutalist Ribbed Concrete / Cyberpunk Cantilevered Megastructure
        const h = 44.0 + rand() * 62.0;
        brutalBoxes.push({ x: wx, y: STREET_Y + h * 0.5, z: wz, sx: baseW, sy: h, sz: baseD, rot: 0 });
        const cantY = STREET_Y + h * (0.58 + rand() * 0.24);
        const cantSide = rand() > 0.5 ? 1 : -1;
        brutalBoxes.push({
          x: wx + cantSide * baseW * 0.34,
          y: cantY,
          z: wz,
          sx: baseW * 0.78,
          sy: 11.0 + rand() * 8.0,
          sz: baseD * 0.85,
          rot: 0,
        });
        const stripList = rand() > 0.38 ? cyanStrips : amberStrips;
        stripList.push({
          x: wx + cantSide * baseW * 0.34,
          y: cantY + 5.8,
          z: wz,
          sx: baseW * 0.80,
          sy: 0.48,
          sz: baseD * 0.87,
        });
        if (h > 72) beacons.push({ x: wx, y: STREET_Y + h + 5.5, z: wz });
      }
    }
  }

  glassBoxes.push({ x: -34, y: 12, z: -124, sx: 26, sy: 3.2, sz: 4.0, rot: 0 });
  cyanStrips.push({ x: -34, y: 10.2, z: -124, sx: 26, sy: 0.25, sz: 4.1 });

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  function addInstancedBoxes(list, mat) {
    if (!list.length) return null;
    const inst = new THREE.InstancedMesh(unitBox, mat, list.length);
    list.forEach((item, i) => {
      dummy.position.set(item.x, item.y, item.z);
      dummy.scale.set(item.sx, item.sy, item.sz);
      dummy.rotation.set(0, item.rot || 0, 0);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    cityGroup.add(inst);
    return inst;
  }

  addInstancedBoxes(glassBoxes, matGlass);
  addInstancedBoxes(decoBoxes, matDeco);
  addInstancedBoxes(brutalBoxes, matBrutalist);
  addInstancedBoxes(brickBoxes, matBrick);
  addInstancedBoxes(roofProps, roofMat);
  addInstancedBoxes(cyanStrips, cyanAccentMat);
  addInstancedBoxes(amberStrips, amberAccentMat);

  const beaconMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.42, 8, 6), beaconMat, Math.max(1, beacons.length));
  beacons.forEach((b, i) => {
    dummy.position.set(b.x, b.y, b.z);
    dummy.scale.set(1, 1, 1);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    beaconMesh.setMatrixAt(i, dummy.matrix);
  });
  cityGroup.add(beaconMesh);

  // =========================================================================
  // 4. STREET-LEVEL LAMPS, TRAFFIC SIGNALS, CURVED VEHICLES + HEADLIGHT CONES & PEDESTRIANS
  // =========================================================================
  const lampPositions = [];
  for (let z = -12; z >= -160; z -= 14) {
    lampPositions.push([-5.2, STREET_Y + 3.4, z], [5.2, STREET_Y + 3.4, z]);
  }
  for (let x = -70; x <= 70; x += 16) {
    lampPositions.push([x, STREET_Y + 3.4, -38], [x, STREET_Y + 3.4, -68]);
  }

  const poolCanvas = document.createElement('canvas');
  poolCanvas.width = 128;
  poolCanvas.height = 128;
  const pCtx = poolCanvas.getContext('2d');
  const pGrad = pCtx.createRadialGradient(64, 64, 2, 64, 64, 62);
  pGrad.addColorStop(0.0, 'rgba(255, 198, 122, 0.92)');
  pGrad.addColorStop(0.35, 'rgba(240, 152, 68, 0.40)');
  pGrad.addColorStop(0.72, 'rgba(180, 96, 36, 0.08)');
  pGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  pCtx.fillStyle = pGrad;
  pCtx.fillRect(0, 0, 128, 128);
  const poolTex = new THREE.CanvasTexture(poolCanvas);
  poolTex.colorSpace = THREE.SRGBColorSpace;

  const lampOrbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.55, 0.80) });
  const lampPoolMat = new THREE.MeshBasicMaterial({
    map: poolTex,
    transparent: true,
    opacity: 0.44,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const lampOrbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.26, 8, 6), lampOrbMat, lampPositions.length);
  const lampPools = new THREE.InstancedMesh(new THREE.PlaneGeometry(8.5, 8.5), lampPoolMat, lampPositions.length);
  lampPositions.forEach((p, i) => {
    dummy.position.set(p[0], p[1], p[2]);
    dummy.scale.set(1, 1, 1);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    lampOrbs.setMatrixAt(i, dummy.matrix);

    dummy.position.set(p[0], STREET_Y + 0.06, p[2]);
    dummy.rotation.set(-Math.PI / 2, 0, 0);
    dummy.updateMatrix();
    lampPools.setMatrixAt(i, dummy.matrix);
  });
  cityGroup.add(lampOrbs, lampPools);

  // Cycling downtown intersection traffic signals (warm green / crisp crimson LED heads)
  const trafficSigMatA = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.20, 2.1, 0.65) });
  const trafficSigMatB = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.22, 0.14) });
  const sigPositions = [
    [-5.8, STREET_Y + 4.4, -34], [5.8, STREET_Y + 4.4, -42],
    [-5.8, STREET_Y + 4.4, -64], [5.8, STREET_Y + 4.4, -72],
  ];
  sigPositions.forEach((sp, i) => {
    const sOrb = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 6), i % 2 === 0 ? trafficSigMatA : trafficSigMatB);
    sOrb.position.set(sp[0], sp[1], sp[2]);
    cityGroup.add(sOrb);
  });

  // ~150 Instanced Moving Street Vehicles: Lower Body + Curved Cabin + Headlight Cones + Wet Taillight Streaks!
  const CAR_COUNT = 150;
  const cars = [];
  for (let i = 0; i < CAR_COUNT; i++) {
    const alongZ = i < 85;
    const dir = rand() > 0.5 ? 1 : -1;
    const lane = alongZ
      ? (dir > 0 ? 1.8 + Math.floor(rand() * 2) * 2.0 : -1.8 - Math.floor(rand() * 2) * 2.0)
      : (dir > 0 ? -39.5 : -36.5) - Math.floor(rand() * 3) * 30.0;
    cars.push({
      alongZ,
      dir,
      lane,
      pos: (rand() - 0.5) * 160,
      speed: 5.5 + rand() * 7.5,
    });
  }

  const carPaintMat = new THREE.MeshStandardMaterial({ color: 0x1e232c, roughness: 0.26, metalness: 0.72 });
  const carCabinMat = new THREE.MeshStandardMaterial({ color: 0x10141c, roughness: 0.14, metalness: 0.55 });
  const carBodyInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.72, 0.62, 3.85), carPaintMat, CAR_COUNT);
  const carCabinInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.48, 0.50, 2.05), carCabinMat, CAR_COUNT);
  const carHeadInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.42, 0.28, 0.42),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.2, 1.75) }),
    CAR_COUNT
  );
  const carTailInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.42, 0.26, 0.38),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 0.20, 0.12) }),
    CAR_COUNT
  );

  // Projected warm-white conical headlight beams on the asphalt!
  const beamMat = new THREE.MeshBasicMaterial({
    map: createHeadlightConeTexture(),
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const carBeamGeo = new THREE.PlaneGeometry(3.2, 7.6);
  carBeamGeo.rotateX(-Math.PI / 2);
  const carBeamInst = new THREE.InstancedMesh(carBeamGeo, beamMat, CAR_COUNT);

  // Soft vertical wet-asphalt crimson taillight reflection streaks!
  const tailStreakMat = new THREE.MeshBasicMaterial({
    map: createWetStreakTexture(),
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const tailStreakGeo = new THREE.PlaneGeometry(1.7, 5.2);
  tailStreakGeo.rotateX(-Math.PI / 2);
  const carTailStreakInst = new THREE.InstancedMesh(tailStreakGeo, tailStreakMat, CAR_COUNT);

  cityGroup.add(carBodyInst, carCabinInst, carHeadInst, carTailInst, carBeamInst, carTailStreakInst);

  // ~120 Distant Moving Pedestrians along the lit sidewalks below
  const PED_COUNT = 120;
  const peds = [];
  for (let i = 0; i < PED_COUNT; i++) {
    const alongZ = i < 75;
    const side = rand() > 0.5 ? 1 : -1;
    peds.push({
      alongZ,
      dir: rand() > 0.5 ? 1 : -1,
      fixed: alongZ ? side * (6.2 + rand() * 2.2) : -34.2 + side * 0.8 - Math.floor(rand() * 2) * 30.0,
      pos: -14 - rand() * 115,
      speed: 0.85 + rand() * 0.75,
      phase: rand() * Math.PI * 2,
    });
  }
  const pedInst = new THREE.InstancedMesh(
    new THREE.CapsuleGeometry(0.24, 0.95, 4, 6),
    new THREE.MeshStandardMaterial({ color: 0x3b4452, roughness: 0.85 }),
    PED_COUNT
  );
  cityGroup.add(pedInst);

  // =========================================================================
  // 5. HIGH-ALTITUDE AV TRAFFIC GLIDING BETWEEN UPPER MEGATOWERS
  // =========================================================================
  const AV_COUNT = 26;
  const avs = [];
  for (let i = 0; i < AV_COUNT; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    avs.push({
      x: (rand() - 0.5) * 190,
      y: -14 + rand() * 36,
      z: -36 - rand() * 125,
      speed: (9.0 + rand() * 12.0) * dir,
      dir,
    });
  }
  const avHeadInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.6, 0.32, 0.65),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.4, 2.2) }),
    AV_COUNT
  );
  const avTrailInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(6.5, 0.14, 0.22),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.75, 1.8), transparent: true, opacity: 0.55 }),
    AV_COUNT
  );
  cityGroup.add(avHeadInst, avTrailInst);

  // =========================================================================
  // PER-FRAME ANIMATION
  // =========================================================================
  function update(dt, time, dayFactor, twilight, weatherState) {
    skyUniforms.uTime.value = time;
    skyUniforms.uDayFactor.value = dayFactor;
    skyUniforms.uTwilight.value = twilight;
    skyUniforms.uCloudCover.value = weatherState.cloudCover;
    skyUniforms.uFogDensity.value = weatherState.fogDensity;
    skyUniforms.uLightning.value = weatherState.lightning;

    const nightVis = Math.max(0.06, 1.0 - dayFactor * 0.92 + twilight * 0.45);
    glassUniforms.uDayFactor.value = dayFactor;
    glassUniforms.uTwilight.value = twilight;
    glassUniforms.uCloudCover.value = weatherState.cloudCover;
    glassUniforms.uNightVis.value = nightVis;
    glassUniforms.uTime.value = time;

    matDeco.emissiveIntensity = 0.72 * nightVis;
    matBrutalist.emissiveIntensity = 0.78 * nightVis;
    matBrick.emissiveIntensity = 0.85 * nightVis;

    // Street wetness & specular light streaks scale up dramatically in Rain / Storm!
    const wet = weatherState.wetness;
    lampPoolMat.opacity = 0.34 * nightVis * (1.0 + wet * 0.65);
    beamMat.opacity = 0.28 * nightVis * (1.0 + wet * 0.55);
    tailStreakMat.opacity = (0.14 + wet * 0.48) * nightVis;

    streetMat.roughness = 0.78 - wet * 0.58;
    streetMat.clearcoat = 0.14 + wet * 0.84;
    streetMat.clearcoatRoughness = 0.34 - wet * 0.26;

    const blink = 0.35 + 0.65 * Math.pow(Math.sin(time * 2.1) * 0.5 + 0.5, 4.0);
    beaconMat.color.setRGB(2.4 * blink, 0.12 * blink, 0.08 * blink);

    // Gentle traffic signal cycle every ~14 seconds
    const greenA = Math.sin(time * 0.45) > 0;
    trafficSigMatA.color.setRGB(greenA ? 0.18 : 2.1, greenA ? 2.0 : 0.20, greenA ? 0.62 : 0.12);
    trafficSigMatB.color.setRGB(greenA ? 2.1 : 0.18, greenA ? 0.20 : 2.0, greenA ? 0.12 : 0.62);

    const streakLenScale = 0.75 + wet * 0.95;

    for (let i = 0; i < CAR_COUNT; i++) {
      const c = cars[i];
      c.pos += c.dir * c.speed * dt;
      if (c.pos > 90) c.pos = -90;
      if (c.pos < -90) c.pos = 90;

      const x = c.alongZ ? c.lane : c.pos;
      const z = c.alongZ ? -95 + c.pos : c.lane;
      const rotY = c.alongZ ? (c.dir > 0 ? 0 : Math.PI) : (c.dir > 0 ? Math.PI / 2 : -Math.PI / 2);
      const fwdX = Math.sin(rotY);
      const fwdZ = Math.cos(rotY);

      dummy.position.set(x, STREET_Y + 0.44, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      carBodyInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x - fwdX * 0.18, STREET_Y + 0.95, z - fwdZ * 0.18);
      dummy.updateMatrix();
      carCabinInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x + fwdX * 1.92, STREET_Y + 0.44, z + fwdZ * 1.92);
      dummy.updateMatrix();
      carHeadInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x - fwdX * 1.92, STREET_Y + 0.46, z - fwdZ * 1.92);
      dummy.updateMatrix();
      carTailInst.setMatrixAt(i, dummy.matrix);

      // Projected headlight cone decal lying right ahead on the asphalt
      dummy.position.set(x + fwdX * 5.6, STREET_Y + 0.08, z + fwdZ * 5.6);
      dummy.rotation.set(0, rotY + Math.PI, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      carBeamInst.setMatrixAt(i, dummy.matrix);

      // Wet crimson taillight streak behind vehicle
      dummy.position.set(x - fwdX * (2.2 + 2.1 * streakLenScale), STREET_Y + 0.07, z - fwdZ * (2.2 + 2.1 * streakLenScale));
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(1, 1, streakLenScale);
      dummy.updateMatrix();
      carTailStreakInst.setMatrixAt(i, dummy.matrix);
    }
    carBodyInst.instanceMatrix.needsUpdate = true;
    carCabinInst.instanceMatrix.needsUpdate = true;
    carHeadInst.instanceMatrix.needsUpdate = true;
    carTailInst.instanceMatrix.needsUpdate = true;
    carBeamInst.instanceMatrix.needsUpdate = true;
    carTailStreakInst.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < PED_COUNT; i++) {
      const p = peds[i];
      p.pos += p.dir * p.speed * dt;
      if (p.pos > -12) p.pos = -132;
      if (p.pos < -132) p.pos = -12;
      const bob = Math.abs(Math.sin(time * 5.2 + p.phase)) * 0.08;
      const x = p.alongZ ? p.fixed : p.pos + 70;
      const z = p.alongZ ? p.pos : p.fixed;
      dummy.position.set(x, STREET_Y + 1.05 + bob, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pedInst.setMatrixAt(i, dummy.matrix);
    }
    pedInst.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < AV_COUNT; i++) {
      const av = avs[i];
      av.x += av.speed * dt;
      if (av.x > 110) av.x = -110;
      if (av.x < -110) av.x = 110;

      dummy.position.set(av.x, av.y + Math.sin(time * 0.9 + i) * 0.35, av.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      avHeadInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(av.x - av.dir * 3.8, av.y + Math.sin(time * 0.9 + i) * 0.35, av.z);
      dummy.updateMatrix();
      avTrailInst.setMatrixAt(i, dummy.matrix);
    }
    avHeadInst.instanceMatrix.needsUpdate = true;
    avTrailInst.instanceMatrix.needsUpdate = true;
  }

  return { group: cityGroup, update };
}
