/**
 * V4 Real 4K Photographed High-Rise Tokyo Skyline (Nishi-Shinjuku Day & Night CC0 Plates)
 * + Live Subtle Animated AV Traffic, Rooftop Aviation Beacons & Street Traffic Trails!
 *
 * Replaces procedural GTA-style box skyscrapers with matching real 3200x2400 high-rise
 * Tokyo window photographs curved smoothly at true parallax distance (R = 26m) outside
 * the 12x12 ft office curtain wall — giving genuine photographic architectural density,
 * realistic daytime sky exposure bloom, and live nocturnal street/AV motion!
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

const V4_BASE = new URL('../../assets/v4/', import.meta.url).href;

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
uniform float uTime;
uniform float uDayFactor;
uniform float uTwilight;
uniform float uCloudCover;
uniform float uFogDensity;
uniform float uLightning;

out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  // Flip X because we view the inside (BackSide) of the curved panoramic plate!
  vec2 uv = vec2(1.0 - vUv.x, vUv.y);
  // Subtle framing crop so the Shinjuku skyscrapers + lit street canyon align majestically with the window!
  vec2 pUv = vec2(uv.x, clamp(0.06 + uv.y * 0.90, 0.002, 0.998));

  vec3 nightTex = texture(uPlateNight, pUv).rgb;
  vec3 dayTex   = texture(uPlateDay, pUv).rgb;

  // Expand dynamic range of real Tokyo night windows & streetlamps for genuine AgX HDR optical bloom!
  float nLum = dot(nightTex, vec3(0.2126, 0.7152, 0.0722));
  vec3 nightHDR = nightTex * (0.85 + smoothstep(0.32, 0.92, nLum) * 2.45);
  // Deepen nocturnal sky contrast slightly during clear nights
  nightHDR = mix(nightHDR, nightHDR * vec3(0.84, 0.88, 0.96), smoothstep(0.55, 0.95, uv.y) * 0.35);

  // Expand dynamic range of daytime Tokyo sky & sunlit skyscraper facades (+1.6 EV exterior separation!)
  // so the camera exhibits authentic bright-window halation vs. moody interior shadow depth!
  float dLum = dot(dayTex, vec3(0.2126, 0.7152, 0.0722));
  vec3 dayHDR = dayTex * (1.72 + smoothstep(0.50, 0.94, dLum) * 2.85);
  // Darken & cool slightly during heavy overcast / rain / storm
  dayHDR = mix(dayHDR, dayHDR * vec3(0.66, 0.72, 0.84), uCloudCover * 0.62);

  // Golden-hour twilight color grade bridging Night & Day seamlessly!
  vec3 duskCol = mix(nightHDR * 1.15, dayHDR * vec3(1.18, 0.74, 0.46), 0.52);
  duskCol += vec3(0.45, 0.18, 0.07) * smoothstep(0.30, 0.85, uv.y) * (1.0 - uCloudCover * 0.55);

  vec3 col = mix(nightHDR, dayHDR, uDayFactor);
  col = mix(col, duskCol, uTwilight * 0.72);

  // Subtle animated distant traffic pulse shimmer along the lower Shinjuku avenues at night!
  float streetBand = smoothstep(0.34, 0.12, uv.y);
  float shimmer = 0.92 + 0.16 * sin(uv.x * 85.0 - uTime * 3.4) * cos(uv.y * 55.0 + uTime * 1.9);
  col *= mix(1.0, shimmer, streetBand * (1.0 - uDayFactor) * 0.55);

  // Atmospheric rain / fog aerial haze veil across distant Shinjuku towers
  vec3 fogNight = vec3(0.032, 0.042, 0.068);
  vec3 fogDay   = mix(vec3(0.76, 0.82, 0.90), vec3(0.52, 0.57, 0.64), uCloudCover);
  vec3 fogCol   = mix(fogNight, fogDay, uDayFactor);
  fogCol = mix(fogCol, vec3(0.62, 0.38, 0.25), uTwilight * 0.55);
  float hazeAmt = clamp(uFogDensity * 0.78 + uCloudCover * 0.12 * smoothstep(0.25, 0.95, uv.y), 0.0, 0.86);
  col = mix(col, fogCol, hazeAmt);

  // Storm sheet lightning flash illuminating the Tokyo sky & tower facades!
  if (uLightning > 0.01) {
    float skyArea = smoothstep(0.15, 0.85, uv.y);
    col += vec3(0.82, 0.92, 1.25) * uLightning * (0.35 + 1.45 * skyArea);
  }

  fragColor = vec4(col, 1.0);
}
`;

export function buildDowntownCity(textures) {
  const cityGroup = new THREE.Group();
  cityGroup.name = 'v4-tokyo-shinjuku-skyline';

  const loader = new THREE.TextureLoader();
  const plateNight = loader.load(V4_BASE + 'shinjuku_night.webp');
  plateNight.colorSpace = THREE.SRGBColorSpace;
  plateNight.anisotropy = 8;

  const plateDay = loader.load(V4_BASE + 'shinjuku_day.webp');
  plateDay.colorSpace = THREE.SRGBColorSpace;
  plateDay.anisotropy = 8;

  // =========================================================================
  // 1. CURVED 4K PHOTOGRAPHIC NISHI-SHINJUKU WINDOW CYCLORAMA (R = 26m)
  // =========================================================================
  const plateUniforms = {
    uPlateNight: { value: plateNight },
    uPlateDay: { value: plateDay },
    uTime: { value: 0 },
    uDayFactor: { value: 0.0 },
    uTwilight: { value: 0.0 },
    uCloudCover: { value: 0.2 },
    uFogDensity: { value: 0.1 },
    uLightning: { value: 0.0 },
  };

  // Curved cylindrical segment spanning 168° directly outside the panoramic window (-Z)
  // Extended vertically so even steep downward street-gaze angles never expose the cylinder rim!
  const arc = Math.PI * 0.96;
  const cylGeo = new THREE.CylinderGeometry(26, 26, 44, 48, 1, true, Math.PI - arc * 0.5, arc);
  const plateMat = new THREE.ShaderMaterial({
    vertexShader: TOKYO_PLATE_VS,
    fragmentShader: TOKYO_PLATE_FS,
    uniforms: plateUniforms,
    side: THREE.BackSide,
    depthWrite: true,
    glslVersion: THREE.GLSL3,
  });
  const cyclorama = new THREE.Mesh(cylGeo, plateMat);
  cyclorama.position.set(0, -1.6, -1.8);
  cyclorama.renderOrder = -5;
  cityGroup.add(cyclorama);

  // Dark nocturnal sky/ground cap enclosing behind/below cyclorama so zero void ever peeks at extreme pitch
  const domeMat = new THREE.MeshBasicMaterial({ color: 0x090c14, side: THREE.BackSide, depthWrite: false });
  const outerDome = new THREE.Mesh(new THREE.SphereGeometry(80, 16, 12), domeMat);
  outerDome.renderOrder = -10;
  cityGroup.add(outerDome);

  // =========================================================================
  // 2. SUBTLE LIVE ANIMATED HIGH-ALTITUDE AV TRAFFIC & ROOFTOP BEACONS
  // =========================================================================
  let seed = 42077;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const dummy = new THREE.Object3D();

  // Gentle high-altitude AV traffic gliding past the real Tokyo skyscrapers
  const AV_COUNT = 14;
  const avs = [];
  for (let i = 0; i < AV_COUNT; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    avs.push({
      x: (rand() - 0.5) * 34,
      y: 0.5 + rand() * 8.5,
      z: -14 - rand() * 8.5,
      speed: (2.2 + rand() * 3.4) * dir,
      dir,
    });
  }
  const avHeadMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.25, 1.95) });
  const avTrailMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.22, 0.72, 1.85),
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const avHeadInst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.065, 8, 6), avHeadMat, AV_COUNT);
  const avTrailInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.35, 0.025, 0.03), avTrailMat, AV_COUNT);
  cityGroup.add(avHeadInst, avTrailInst);

  // Subtle moving street traffic glints down along the photographed Shinjuku avenue!
  const CAR_COUNT = 26;
  const streetGlints = [];
  for (let i = 0; i < CAR_COUNT; i++) {
    const toward = i % 2 === 0;
    streetGlints.push({
      t: rand(),
      speed: 0.035 + rand() * 0.045,
      toward,
      laneOff: (rand() - 0.5) * 1.4,
    });
  }
  const glintHeadMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.3, 1.65) });
  const glintTailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 0.22, 0.14) });
  const glintHeadInst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 6, 6), glintHeadMat, CAR_COUNT);
  const glintTailInst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 6, 6), glintTailMat, CAR_COUNT);
  cityGroup.add(glintHeadInst, glintTailInst);

  // Blinking red aviation obstruction beacons aligned near upper skyscraper crowns
  const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.14, 0.10) });
  const beaconCoords = [
    [-10.5, 9.8, -22.5],
    [-1.2, 8.6, -23.0],
    [8.2, 9.4, -22.5],
    [13.4, 7.6, -21.0],
  ];
  const beaconMeshes = beaconCoords.map(([x, y, z]) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.095, 8, 6), beaconMat);
    m.position.set(x, y, z);
    cityGroup.add(m);
    return m;
  });

  function update(dt, time, dayFactor, twilight, weatherState) {
    plateUniforms.uTime.value = time;
    plateUniforms.uDayFactor.value = dayFactor;
    plateUniforms.uTwilight.value = twilight;
    plateUniforms.uCloudCover.value = weatherState.cloudCover;
    plateUniforms.uFogDensity.value = weatherState.fogDensity;
    plateUniforms.uLightning.value = weatherState.lightning;

    const nightVis = Math.max(0.08, 1.0 - dayFactor * 0.90 + twilight * 0.45);
    avTrailMat.opacity = 0.42 * nightVis;
    domeMat.color.setRGB(
      0.03 + 0.48 * dayFactor,
      0.04 + 0.56 * dayFactor,
      0.07 + 0.68 * dayFactor
    );

    const blink = 0.25 + 0.75 * Math.pow(Math.sin(time * 2.0) * 0.5 + 0.5, 5.0);
    beaconMat.color.setRGB(2.6 * blink * nightVis, 0.12 * blink * nightVis, 0.08 * blink * nightVis);

    for (let i = 0; i < AV_COUNT; i++) {
      const av = avs[i];
      av.x += av.speed * dt;
      if (av.x > 19) av.x = -19;
      if (av.x < -19) av.x = 19;
      const yy = av.y + Math.sin(time * 0.9 + i) * 0.08;
      dummy.position.set(av.x, yy, av.z);
      dummy.scale.setScalar(1);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      avHeadInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(av.x - av.dir * 0.72, yy, av.z);
      dummy.updateMatrix();
      avTrailInst.setMatrixAt(i, dummy.matrix);
    }
    avHeadInst.instanceMatrix.needsUpdate = true;
    avTrailInst.instanceMatrix.needsUpdate = true;

    // Subtle traffic glints drifting along the lower Shinjuku boulevard perspective line
    for (let i = 0; i < CAR_COUNT; i++) {
      const g = streetGlints[i];
      g.t = (g.t + g.speed * dt) % 1.0;
      const u = g.toward ? g.t : 1.0 - g.t;
      // Perspective sweep matching the Shinjuku boulevard in the lower-right & lower-left of the plate!
      const sx = 2.6 + u * 4.5 + g.laneOff * (0.4 + u * 0.6);
      const sy = -10.8 + (1.0 - u) * 5.2;
      const sz = -23.5 + u * 2.5;
      const sc = nightVis * (0.45 + 0.65 * u);
      dummy.position.set(sx, sy, sz);
      dummy.scale.setScalar(g.toward ? sc : 0.001);
      dummy.updateMatrix();
      glintHeadInst.setMatrixAt(i, dummy.matrix);

      dummy.scale.setScalar(g.toward ? 0.001 : sc);
      dummy.updateMatrix();
      glintTailInst.setMatrixAt(i, dummy.matrix);
    }
    glintHeadInst.instanceMatrix.needsUpdate = true;
    glintTailInst.instanceMatrix.needsUpdate = true;
  }

  return { group: cityGroup, update };
}
