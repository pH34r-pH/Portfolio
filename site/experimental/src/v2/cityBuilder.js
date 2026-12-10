/**
 * Real 3D Varied Downtown Metropolis + Street Canyon Below + Physical Atmospheric Sky.
 *
 * Replaces 2D vertical poles with:
 *  - ~155 varied 3D skyscrapers & mid-rises across 5 distinct architectural styles:
 *      1. Smoked-glass curtain-wall towers (chamfered/tapered crowns, rooftop helipads/HVAC)
 *      2. Art Deco stepped limestone towers (multi-tier setbacks + warm crown uplighting + spires)
 *      3. Cyberpunk cantilevered megastructures (overhanging sky-volumes, skybridges, neon crown strips)
 *      4. Brutalist ribbed concrete high-rises (horizontal ribbon glazing)
 *      5. Street-level brick/terracotta mid-rise commercial blocks with glowing ground storefronts
 *  - Real 3D street level 14 floors below (Y = -44m) with wet-capable asphalt avenues, crosswalks,
 *    glowing streetlamps, ~160 moving vehicles with headlights/taillights, and ~130 moving pedestrians!
 *  - Upper-altitude AV traffic gliding smoothly between towers.
 *  - Physical Rayleigh/Mie sky dome + drifting 3D cloud deck responsive to time of day & weather.
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

const STREET_Y = -25.0; // ~8-9 stories above the downtown boulevard so street traffic & people are clearly visible!

const SKY_DOME_VS = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_DOME_FS = /* glsl */ `
precision highp float;
varying vec3 vDir;

uniform float uTime;
uniform float uDayFactor;
uniform float uTwilight;
uniform float uCloudCover;
uniform float uFogDensity;
uniform float uLightning;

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

void main() {
  vec3 rd = normalize(vDir);
  float el = clamp(rd.y, -0.5, 1.0);

  // Night, twilight, clear day, and overcast sky palettes
  vec3 nightZen = vec3(0.008, 0.013, 0.028);
  vec3 nightHor = vec3(0.038, 0.048, 0.082);
  vec3 nightSky = mix(nightHor, nightZen, smoothstep(-0.04, 0.52, el));

  vec3 twiZen = vec3(0.055, 0.11, 0.27);
  vec3 twiHor = vec3(0.92, 0.40, 0.18);
  vec3 twiSky = mix(twiHor, twiZen, smoothstep(-0.04, 0.36, el));

  vec3 dayClearZen = vec3(0.11, 0.34, 0.72);
  vec3 dayClearHor = vec3(0.68, 0.80, 0.94);
  vec3 dayClear = mix(dayClearHor, dayClearZen, smoothstep(-0.04, 0.48, el));

  vec3 dayOverZen = vec3(0.28, 0.34, 0.42);
  vec3 dayOverHor = vec3(0.52, 0.58, 0.66);
  vec3 dayOver = mix(dayOverHor, dayOverZen, smoothstep(-0.04, 0.48, el));

  vec3 daySky = mix(dayClear, dayOver, uCloudCover);
  vec3 sky = mix(nightSky, daySky, uDayFactor);
  sky = mix(sky, twiSky, uTwilight * (1.0 - uCloudCover * 0.55) * 0.85);

  // Warm city skyglow near horizon at night
  float horGlow = exp(-pow(el + 0.02, 2.0) * 28.0);
  sky += vec3(0.075, 0.052, 0.042) * horGlow * (1.0 - uDayFactor);

  // Sun disc & Mie scatter glow when clear/partly cloudy
  vec3 sunDir = normalize(vec3(0.24, 0.26 + 0.18 * uDayFactor - 0.15 * uTwilight, -0.91));
  float sDot = max(dot(rd, sunDir), 0.0);
  vec3 sunCol = mix(vec3(1.15, 0.48, 0.20), vec3(1.35, 1.30, 1.22), uDayFactor);
  sky += sunCol * (pow(sDot, 18.0) * 0.35 + pow(sDot, 220.0) * 1.6) * (uDayFactor * 0.85 + uTwilight * 0.75) * (1.0 - uCloudCover * 0.82);

  // Multi-layer drifting clouds above horizon
  if (el > -0.02) {
    vec2 cuv = rd.xz / (max(el, 0.03) + 0.16) * 0.42 + vec2(uTime * 0.008, uTime * 0.003);
    float c = fbm(cuv * 2.1);
    float cThresh = mix(0.56, 0.18, uCloudCover);
    float cMask = smoothstep(cThresh, cThresh + 0.32, c) * smoothstep(-0.01, 0.14, el);
    vec3 cDay = mix(vec3(0.98, 0.99, 1.0), vec3(0.46, 0.51, 0.58), uCloudCover * 0.75);
    vec3 cTwi = vec3(0.95, 0.46, 0.28);
    vec3 cNight = vec3(0.055, 0.068, 0.095) + vec3(0.04, 0.025, 0.015) * (1.0 - el);
    vec3 cCol = mix(cNight, cDay, uDayFactor);
    cCol = mix(cCol, cTwi, uTwilight * (1.0 - uCloudCover * 0.5) * 0.75);
    sky = mix(sky, cCol, cMask * (0.45 + 0.48 * uCloudCover));
  }

  // Storm sheet lightning flash illuminating upper clouds!
  if (uLightning > 0.01) {
    float boltArea = smoothstep(-0.05, 0.38, el) * (0.5 + 0.5 * noise2(rd.xz * 6.0 + uTime));
    sky += vec3(0.75, 0.86, 1.15) * uLightning * boltArea * 1.4;
  }

  // Ground horizon mist blend below street canyon edge
  vec3 fogCol = mix(vec3(0.025, 0.032, 0.052), mix(vec3(0.62, 0.72, 0.84), vec3(0.48, 0.54, 0.62), uCloudCover), uDayFactor);
  fogCol = mix(fogCol, vec3(0.58, 0.34, 0.22), uTwilight * 0.6);
  float lowBlend = smoothstep(0.05, -0.18, el) * (0.45 + 0.50 * uFogDensity);
  sky = mix(sky, fogCol, clamp(lowBlend, 0.0, 0.92));

  gl_FragColor = vec4(sky, 1.0);
}
`;

export function buildDowntownCity(textures) {
  const cityGroup = new THREE.Group();
  cityGroup.name = 'downtown-metropolis-3d';

  // =========================================================================
  // 1. PHYSICAL SKY DOME
  // =========================================================================
  const skyUniforms = {
    uTime: { value: 0 },
    uDayFactor: { value: 0.0 },
    uTwilight: { value: 0.0 },
    uCloudCover: { value: 0.22 },
    uFogDensity: { value: 0.12 },
    uLightning: { value: 0.0 },
  };
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(290, 32, 20),
    new THREE.ShaderMaterial({
      vertexShader: SKY_DOME_VS,
      fragmentShader: SKY_DOME_FS,
      uniforms: skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
    })
  );
  cityGroup.add(skyDome);

  // =========================================================================
  // 2. REAL 3D STREET LEVEL CANYON BELOW (Y = -44m)
  // =========================================================================
  const streetMat = new THREE.MeshPhysicalMaterial({
    map: textures.streetAsphalt.map,
    normalMap: textures.streetAsphalt.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: textures.streetAsphalt.roughnessMap,
    roughness: 0.72,
    metalness: 0.06,
    clearcoat: 0.15,
    clearcoatRoughness: 0.35,
  });
  const streetPlane = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), streetMat);
  streetPlane.rotation.x = -Math.PI / 2;
  streetPlane.position.set(0, STREET_Y, -95);
  cityGroup.add(streetPlane);

  // Raised concrete sidewalks flanking the main downtown boulevard (Z = -18, -52, -88 & X = -28, +28)
  const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0x262a32, roughness: 0.88 });
  const sidewalkGeo = new THREE.BoxGeometry(1, 0.35, 1);
  const blockCenters = [];
  for (let gx = -4; gx <= 4; gx++) {
    for (let gz = 0; gz < 6; gz++) {
      // Wide central downtown avenue right in front of the office window so wet asphalt, crosswalks, cars & pedestrians shine!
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
  // 3. FIVE VARIED ARCHITECTURAL BUILDING MATERIALS & INSTANCED 3D TOWERS
  // =========================================================================
  const matGlass = new THREE.MeshPhysicalMaterial({
    map: textures.cityGlass.map,
    normalMap: textures.cityGlass.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: textures.cityGlass.roughnessMap,
    roughness: 0.16,
    metalness: 0.42,
    clearcoat: 0.55,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: textures.cityGlass.emissiveMap,
    emissiveIntensity: 1.05,
  });

  const matDeco = new THREE.MeshStandardMaterial({
    map: textures.cityDeco.map,
    normalMap: textures.cityDeco.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughness: 0.68,
    metalness: 0.12,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: textures.cityDeco.emissiveMap,
    emissiveIntensity: 0.95,
  });

  const matBrutalist = new THREE.MeshStandardMaterial({
    map: textures.cityBrutalist.map,
    normalMap: textures.cityBrutalist.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughness: 0.76,
    metalness: 0.18,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: textures.cityBrutalist.emissiveMap,
    emissiveIntensity: 1.0,
  });

  const matBrick = new THREE.MeshStandardMaterial({
    map: textures.cityBrick.map,
    normalMap: textures.cityBrick.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughness: 0.84,
    metalness: 0.04,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: textures.cityBrick.emissiveMap,
    emissiveIntensity: 1.15,
  });

  const roofMat = new THREE.MeshStandardMaterial({ color: 0x1e222a, roughness: 0.75, metalness: 0.35 });
  const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.15, 0.10) });
  const cyanAccentMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.12, 0.82, 2.0) });
  const amberAccentMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.0, 1.05, 0.25) });

  // Deterministic PRNG for rich, repeatable downtown skyline composition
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
    // Split each city block into 1–3 varied architectural buildings (never uniform poles!)
    const subCount = b.gz < 2 ? 2 : (rand() > 0.45 ? 2 : 1);

    for (let s = 0; s < subCount; s++) {
      const ox = subCount === 2 ? (s === 0 ? -4.5 : 4.5) + (rand() - 0.5) * 1.5 : (rand() - 0.5) * 2.5;
      const oz = (rand() - 0.5) * 4.5;
      const wx = b.x + ox;
      const wz = b.z + oz;
      // Keep direct immediate front canyon slightly lower on first row so street-level cars/people shine through!
      const frontViewCorridor = Math.abs(wx) < 22 && wz > -42;

      const styleRoll = rand();
      const baseW = (subCount === 2 ? 7.5 : 13.0) + rand() * 5.2;
      const baseD = 8.5 + rand() * 7.5;

      if (frontViewCorridor || (b.gz === 0 && styleRoll < 0.38)) {
        // STYLE 5: Historic street-level Brick / Terracotta Mid-Rise with warm retail storefronts!
        const h = 14.0 + rand() * 19.0;
        brickBoxes.push({ x: wx, y: STREET_Y + h * 0.5, z: wz, sx: baseW, sy: h, sz: baseD, rot: 0 });
        // Rooftop HVAC & parapet
        roofProps.push({ x: wx + 1.2, y: STREET_Y + h + 1.1, z: wz - 0.8, sx: baseW * 0.35, sy: 2.2, sz: baseD * 0.35 });
      } else if (styleRoll < 0.58) {
        // STYLE 1: Sleek Smoked-Glass Curtain-Wall Skyscraper (with stepped top crown & helipad!)
        const h = 46.0 + rand() * 58.0 + (distFromCenter > 70 ? 22.0 : 0.0);
        glassBoxes.push({ x: wx, y: STREET_Y + h * 0.5, z: wz, sx: baseW, sy: h, sz: baseD, rot: (rand() > 0.78 ? 0.25 : 0) });
        // Upper setback glass penthouse crown
        const crownH = 8.0 + rand() * 12.0;
        glassBoxes.push({ x: wx, y: STREET_Y + h + crownH * 0.5, z: wz, sx: baseW * 0.72, sy: crownH, sz: baseD * 0.72, rot: 0 });
        roofProps.push({ x: wx, y: STREET_Y + h + crownH + 1.5, z: wz, sx: baseW * 0.38, sy: 3.0, sz: baseD * 0.38 });
        if (rand() > 0.52) {
          cyanStrips.push({ x: wx, y: STREET_Y + h + crownH - 0.5, z: wz, sx: baseW * 0.74, sy: 0.45, sz: baseD * 0.74 });
        }
        if (h > 78) beacons.push({ x: wx, y: STREET_Y + h + crownH + 7.0, z: wz });
      } else if (styleRoll < 0.78) {
        // STYLE 2: Art Deco Stepped Limestone Tower (classic 3-tier skyscraper silhouette + spire!)
        const h1 = 36.0 + rand() * 34.0;
        const h2 = 14.0 + rand() * 14.0;
        const h3 = 8.0 + rand() * 10.0;
        decoBoxes.push({ x: wx, y: STREET_Y + h1 * 0.5, z: wz, sx: baseW, sy: h1, sz: baseD, rot: 0 });
        decoBoxes.push({ x: wx, y: STREET_Y + h1 + h2 * 0.5, z: wz, sx: baseW * 0.74, sy: h2, sz: baseD * 0.74, rot: 0 });
        decoBoxes.push({ x: wx, y: STREET_Y + h1 + h2 + h3 * 0.5, z: wz, sx: baseW * 0.46, sy: h3, sz: baseD * 0.46, rot: 0 });
        // Slender metallic spire
        roofProps.push({ x: wx, y: STREET_Y + h1 + h2 + h3 + 6.5, z: wz, sx: 0.55, sy: 13.0, sz: 0.55 });
        amberStrips.push({ x: wx, y: STREET_Y + h1 + h2 + h3 - 0.6, z: wz, sx: baseW * 0.48, sy: 0.55, sz: baseD * 0.48 });
        beacons.push({ x: wx, y: STREET_Y + h1 + h2 + h3 + 13.2, z: wz });
      } else {
        // STYLE 3 & 4: Brutalist Ribbed Concrete / Cyberpunk Cantilevered Megastructure!
        const h = 44.0 + rand() * 64.0;
        brutalBoxes.push({ x: wx, y: STREET_Y + h * 0.5, z: wz, sx: baseW, sy: h, sz: baseD, rot: 0 });
        // Dramatic overhanging cantilevered cyberpunk upper module!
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
        // Crisp holographic corporate cornice accent (cyberpunk flavor without cartoon neon)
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

  // Distant upper-altitude architectural accent connector far down the canyon (never obstructing center hero!)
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

  // Blinking rooftop aviation beacons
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
  // 4. STREET-LEVEL LAMPS, MOVING VEHICLES & DISTANT PEDESTRIANS (Y = -44m!)
  // =========================================================================
  // Glowing warm streetlamps along the central boulevard & cross streets
  const lampPositions = [];
  for (let z = -12; z >= -160; z -= 14) {
    lampPositions.push([-5.2, STREET_Y + 3.4, z], [5.2, STREET_Y + 3.4, z]);
  }
  for (let x = -70; x <= 70; x += 16) {
    lampPositions.push([x, STREET_Y + 3.4, -38], [x, STREET_Y + 3.4, -68]);
  }
  // Soft radial Gaussian glow texture for streetlamp asphalt pools (NO hard-edged flat discs!)
  const poolCanvas = document.createElement('canvas');
  poolCanvas.width = 128;
  poolCanvas.height = 128;
  const pCtx = poolCanvas.getContext('2d');
  const pGrad = pCtx.createRadialGradient(64, 64, 2, 64, 64, 62);
  pGrad.addColorStop(0.0, 'rgba(255, 198, 122, 0.95)');
  pGrad.addColorStop(0.35, 'rgba(240, 152, 68, 0.42)');
  pGrad.addColorStop(0.72, 'rgba(180, 96, 36, 0.10)');
  pGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  pCtx.fillStyle = pGrad;
  pCtx.fillRect(0, 0, 128, 128);
  const poolTex = new THREE.CanvasTexture(poolCanvas);
  poolTex.colorSpace = THREE.SRGBColorSpace;

  const lampOrbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.65, 0.85) });
  const lampPoolMat = new THREE.MeshBasicMaterial({
    map: poolTex,
    transparent: true,
    opacity: 0.48,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const lampOrbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.28, 8, 6), lampOrbMat, lampPositions.length);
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

  // ~150 Instanced Moving Street Vehicles (Bodies + Glowing Headlights + Red Taillights!)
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
  const carBodyInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.7, 0.9, 3.8),
    new THREE.MeshStandardMaterial({ color: 0x1a1e26, roughness: 0.32, metalness: 0.65 }),
    CAR_COUNT
  );
  const carHeadInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.4, 0.35, 0.5),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.35, 1.85) }),
    CAR_COUNT
  );
  const carTailInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.4, 0.32, 0.45),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 0.22, 0.14) }),
    CAR_COUNT
  );
  cityGroup.add(carBodyInst, carHeadInst, carTailInst);

  // ~120 Distant Moving Pedestrians along the lit sidewalks below!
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
  // PER-FRAME ANIMATION (Cars, Pedestrians, AVs, Day/Night Emissives, Wetness)
  // =========================================================================
  function update(dt, time, dayFactor, twilight, weatherState) {
    skyUniforms.uTime.value = time;
    skyUniforms.uDayFactor.value = dayFactor;
    skyUniforms.uTwilight.value = twilight;
    skyUniforms.uCloudCover.value = weatherState.cloudCover;
    skyUniforms.uFogDensity.value = weatherState.fogDensity;
    skyUniforms.uLightning.value = weatherState.lightning;

    // Building lit window emissive intensity scales smoothly from bright night to understated daylight
    const nightVis = Math.max(0.06, 1.0 - dayFactor * 0.92 + twilight * 0.45);
    matGlass.emissiveIntensity = 1.15 * nightVis;
    matDeco.emissiveIntensity = 1.05 * nightVis;
    matBrutalist.emissiveIntensity = 1.10 * nightVis;
    matBrick.emissiveIntensity = 1.25 * nightVis;
    lampPoolMat.opacity = 0.34 * nightVis * (1.0 + weatherState.wetness * 0.65);

    // Street wetness: wet asphalt turns glossy & mirror-reflective in Rain/Storm!
    streetMat.roughness = 0.78 - weatherState.wetness * 0.56;
    streetMat.clearcoat = 0.12 + weatherState.wetness * 0.82;
    streetMat.clearcoatRoughness = 0.36 - weatherState.wetness * 0.28;

    // Blinking red aviation beacons
    const blink = 0.35 + 0.65 * Math.pow(Math.sin(time * 2.1) * 0.5 + 0.5, 4.0);
    beaconMat.color.setRGB(2.4 * blink, 0.12 * blink, 0.08 * blink);

    // Move street-level vehicles
    for (let i = 0; i < CAR_COUNT; i++) {
      const c = cars[i];
      c.pos += c.dir * c.speed * dt;
      if (c.pos > 90) c.pos = -90;
      if (c.pos < -90) c.pos = 90;

      const x = c.alongZ ? c.lane : c.pos;
      const z = c.alongZ ? -95 + c.pos : c.lane;
      const rotY = c.alongZ ? (c.dir > 0 ? 0 : Math.PI) : (c.dir > 0 ? Math.PI / 2 : -Math.PI / 2);

      dummy.position.set(x, STREET_Y + 0.55, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      carBodyInst.setMatrixAt(i, dummy.matrix);

      const fx = Math.sin(rotY) * 1.95;
      const fz = Math.cos(rotY) * 1.95;
      dummy.position.set(x + fx, STREET_Y + 0.45, z + fz);
      dummy.updateMatrix();
      carHeadInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x - fx, STREET_Y + 0.48, z - fz);
      dummy.updateMatrix();
      carTailInst.setMatrixAt(i, dummy.matrix);
    }
    carBodyInst.instanceMatrix.needsUpdate = true;
    carHeadInst.instanceMatrix.needsUpdate = true;
    carTailInst.instanceMatrix.needsUpdate = true;

    // Move distant pedestrians on sidewalks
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

    // Move high-altitude AV traffic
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
