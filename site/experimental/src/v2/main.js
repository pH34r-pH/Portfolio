/**
 * High-Rise Japanese-Modern Executive Sanctuary — V2 Photorealistic Three.js Engine.
 *
 * Unifies:
 *  - Complete 10x10 ft enclosed office (black corporate carpet, solid wood door, full-height
 *    1/3-width permanently illuminated frosted hallway window, real-title bookcase, bonsai on
 *    stone table, corner zen sand garden with stainless grate/rocks/lantern, kotatsu + cushions)
 *  - Full 3D Resolute-styled granite sitting desk (Japanese height) + zabuton cushion
 *  - Real 3D varied downtown city (5 architectural styles) + street canyon with cars & people
 *  - Real weather engine (6 regimes, window raindrops, 3D rain/snow, storm lightning, live
 *    Open-Meteo geolocation sync) + interactive 3D Desk Barometer & 3D Desk Clock
 *  - Unified direct touch-and-drag hero controls + consistent weir slider + slow time-integrated water
 *  - Auto-detected phone + 4-camera swap (HD Camcorder, S26 Ultra, iPhone Pro, Pixel Pro)
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { createTextureLibrary, DynamicOfficeIBL } from './pbrTextures.js';
import { buildResoluteSittingDesk, DESK_Y, DESK_Z, WEIR_MIN_X, WEIR_MAX_X, WEIR_Z } from './deskBuilder.js';
import { buildExecutiveOfficeRoom } from './roomBuilder.js';
import { createV4CyclesRoom } from './v4RoomLoader.js';
import { createSplatSanctuary } from './splatRoomLoader.js';
import { createWeirSplashSystem } from './weirSplashPhysics.js';
import { buildDowntownCity } from './cityBuilder.js';
import { WeatherSystem } from './weatherSystem.js';
import { createHeroShowcase, HERO_CENTER } from './heroShowcase.js';
import { buildPhysicalCameraTripod, TRIPOD_LENS_POS } from './cameraTripod.js';
import { buildAcousticProps } from './acousticProps.js';
import { ThreeGeometryVideo } from './geomVideoThree.js';
import { createCameraPostPass } from './cameraPost.js';
import { Spring1D } from '../sim/springPhysics.js';
import { CAMERA_PROFILES, CAMERA_ORDER, detectUserCameraProfile } from '../sim/cameraProfiles.js';
import { OrientationParallax } from '../sim/orientationParallax.js';
import { GlassPaneController } from '../ui/glassPanes.js';
import { DEMOS } from '../ui/demos.js';
import { ZenAudioEngine } from '../audio/zenAudio.js';

const CLOCK_PRESETS = [
  { id: 'local', label: 'LOCAL', hour: null },
  { id: 'dawn', label: 'DAWN', hour: 6.4 },
  { id: 'day', label: 'DAY', hour: 13.0 },
  { id: 'dusk', label: 'DUSK', hour: 18.4 },
  { id: 'night', label: 'NIGHT', hour: 22.5 },
];

function computeSolarFactors(hourFloat) {
  const h = ((hourFloat % 24) + 24) % 24;
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const smooth = (e0, e1, x) => {
    const t = clamp01((x - e0) / (e1 - e0));
    return t * t * (3 - 2 * t);
  };
  const morning = smooth(5.5, 8.2, h);
  const evening = 1.0 - smooth(17.2, 20.0, h);
  const dayFactor = morning * evening;
  const dawnBell = Math.exp(-Math.pow((h - 6.5) / 1.15, 2));
  const duskBell = Math.exp(-Math.pow((h - 18.4) / 1.15, 2));
  const twilight = clamp01(Math.max(dawnBell, duskBell));
  const nightFactor = clamp01(1.0 - dayFactor - twilight * 0.45);
  return { dayFactor, twilight, nightFactor };
}

function formatClock(hourFloat) {
  const norm = ((hourFloat % 24) + 24) % 24;
  const h = Math.floor(norm);
  const m = Math.floor((norm - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function getLocalHour() {
  const now = new Date();
  return now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
}

function projectToScreen(worldVec, camera, width, height) {
  const v = worldVec.clone().project(camera);
  if (v.z > 1.0 || v.z < -1.0) return null;
  return {
    x: (v.x * 0.5 + 0.5) * width,
    y: (-v.y * 0.5 + 0.5) * height,
  };
}

async function bootstrap() {
  const canvas = document.getElementById('sanctuary-canvas');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      alpha: false,
    });
  } catch {
    document.getElementById('fallback-msg').hidden = false;
    return;
  }

  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NoToneMapping; // ACES Filmic applied cleanly in cameraPost!
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0b101b, 0.0045);

  const camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.05, 420);

  const isMobileGPU = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') || (navigator.maxTouchPoints > 1 && Math.min(window.innerWidth, window.innerHeight) < 900);

  // V14 S26-Ultra-Smooth HDR RenderTarget Setup:
  // - On mobile (and in 3DGS Splat mode), samples=0 + direct DepthTexture eliminates 4x MSAA VRAM & Pass A overhead!
  // - On desktop mesh fallback, samples=2 MSAA keeps fine edges clean.
  const rtParams = {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
  };
  const sceneDepthTex = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  let sceneRT = new THREE.WebGLRenderTarget(1, 1, {
    ...rtParams,
    samples: 0,
    depthTexture: sceneDepthTex,
  });
  let refractRT = new THREE.WebGLRenderTarget(1, 1, {
    ...rtParams,
  });
  // Planar Mirror Reflection buffer (only used if falling back to V4 mesh room — skipped completely in 3DGS mode!)
  const reflSize = isMobileGPU ? 256 : 512;
  const deskReflectRT = new THREE.WebGLRenderTarget(reflSize, reflSize, rtParams);
  const dummyReflectTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  dummyReflectTex.needsUpdate = true;
  const reflectCamera = new THREE.PerspectiveCamera(44, 1, 0.05, 420);
  const reflectVP = new THREE.Matrix4();
  const deskClipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(DESK_Y - 0.006));

  // Load CC0 photogrammetry PBR textures & build dynamic office/city IBL
  const textures = createTextureLibrary(renderer, isMobileGPU);
  const officeIBL = new DynamicOfficeIBL(renderer);

  const initRes = new THREE.Vector2(window.innerWidth, window.innerHeight);

  // Build world: Resolute Sitting Desk + 12x12 Office + 3D Downtown City + Weather + Hero Showcase
  const desk = buildResoluteSittingDesk(textures);
  scene.add(desk.group);

  const office = buildExecutiveOfficeRoom(textures, desk.cushionMat, refractRT.texture, initRes);
  scene.add(office.room);

  // V14 High-Density 96x20 Shallow-Water Slosh, 280 Glass-Clear 3D Splash Droplets & Dynamic Drying Wetness Map!
  const weirSplash = createWeirSplashSystem();
  scene.add(weirSplash.group);

  // V14 PRIMARY: Hybrid Cycles-to-3DGS Gaussian Splat Sanctuary (Night + Day .spz, ~15 MB, ~90 MB VRAM, 60-120 FPS on S26 Ultra!)
  // Only falls back to heavy V4 Cycles Mesh Room if `.spz` fails to load!
  let v4Room = null;
  const splatRoom = createSplatSanctuary(scene, renderer, weirSplash.wetTex, isMobileGPU);
  scene.add(splatRoom.group);
  splatRoom.loadPromise
    .then(() => {
      if (splatRoom.isReady()) {
        // Turn static desk & room shell into zero-cost depth-only occluder proxies for exact GTAO/DoF & 3D occlusion!
        desk.setDepthOnlyProxy();
        office.setDepthOnlyProxy();
        office.hallwaySpot.castShadow = false;
      } else {
        throw new Error('Night splat unavailable');
      }
    })
    .catch(() => {
      v4Room = createV4CyclesRoom(textures, deskReflectRT.texture, weirSplash.wetTex, renderer, isMobileGPU);
      scene.add(v4Room.group);
      v4Room.loadPromise.then(() => {
        desk.setStaticVisible(false);
        office.setStaticVisible(false);
        office.hallwaySpot.castShadow = false;
      }).catch(() => {});
    });

  const city = buildDowntownCity(textures);
  scene.add(city.group);

  const weather = new WeatherSystem();
  scene.add(weather.group);

  const hero = createHeroShowcase(textures, refractRT.texture, initRes);
  hero.waterUniforms.uWaveTex.value = weirSplash.waveTex;
  scene.add(hero.group);

  // V7 Physical 3D Camera-on-Tripod standing at the room's starting viewpoint!
  const tripodTargetPos = new THREE.Vector3(TRIPOD_LENS_POS.x, DESK_Y + 0.05, DESK_Z);
  const tripod = buildPhysicalCameraTripod(tripodTargetPos);
  scene.add(tripod.group);

  // V13 Grounded 3D Acoustic Props (Visible Walnut Hi-Fi Monitor Speaker + Recessed Ceiling HVAC Diffuser!)
  const acousticProps = buildAcousticProps(textures);
  scene.add(acousticProps.group);

  const post = createCameraPostPass(sceneRT.texture, sceneRT.depthTexture, window.innerWidth, window.innerHeight);
  post.uniforms.uMobile.value = isMobileGPU ? 1.0 : 0.0;

  // =========================================================================
  // PHYSICAL OFFICE & EXTERIOR LIGHTING RIG
  // =========================================================================
  // 1. Panoramic Window Daylight / Moonlight Directional Key Light (1024px on mobile / 2048px on desktop!)
  const shadowRes = isMobileGPU ? 1024 : 2048;
  const sunLight = new THREE.DirectionalLight(0xfffaf2, 2.2);
  sunLight.position.set(1.5, 4.0, -5.0);
  sunLight.target.position.set(-0.15, 0.35, -0.35);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(shadowRes, shadowRes);
  sunLight.shadow.camera.near = 1.4;
  sunLight.shadow.camera.far = 13.0;
  sunLight.shadow.camera.left = -1.95;
  sunLight.shadow.camera.right = 1.95;
  sunLight.shadow.camera.top = 2.05;
  sunLight.shadow.camera.bottom = -1.35;
  sunLight.shadow.bias = -0.00018;
  sunLight.shadow.normalBias = 0.012;
  scene.add(sunLight, sunLight.target);

  // 2. Warm Executive Architect Lamp (aligned 1:1 with the physical Poly Haven lampshade & Cycles bake!)
  const deskLamp = new THREE.SpotLight(0xffb46e, 5.4, 6.2, Math.PI * 0.44, 0.72, 1.38);
  deskLamp.position.set(-1.24, 1.18, -0.18);
  deskLamp.target.position.set(0.05, 0.36, DESK_Z);
  deskLamp.castShadow = !isMobileGPU;
  deskLamp.shadow.mapSize.set(shadowRes, shadowRes);
  deskLamp.shadow.camera.near = 0.22;
  deskLamp.shadow.camera.far = 4.2;
  deskLamp.shadow.bias = -0.00018;
  deskLamp.shadow.normalBias = 0.010;
  scene.add(deskLamp, deskLamp.target);
  office.hallwaySpot.shadow.normalBias = 0.016;

  // 3. Restrained Electric-Blue Dais Accent Glow (gentle decay=1.0 prevents inverse-square cyan hotspot on cloth!)
  const daisLight = new THREE.PointLight(0x1888f0, 0.12, 1.25, 1.0);
  daisLight.position.set(0, DESK_Y + 0.09, DESK_Z - 0.05);
  scene.add(daisLight);

  // 4. Subtle Ambient Hemisphere Fill (dark charcoal carpet bounce + sky/office ceiling)
  const hemiLight = new THREE.HemisphereLight(0x6e85a8, 0x12141a, 0.42);
  scene.add(hemiLight);

  // 5. Storm Lightning Flash Light outside window
  const lightningLight = new THREE.DirectionalLight(0xc8dcff, 0.0);
  lightningLight.position.set(-2.0, 4.0, -8.0);
  scene.add(lightningLight);

  // 6. Warm Stone Lantern Firebox Point Light in Corner Zen Sand Garden (casts golden specular on sand/rocks/grate)
  const lanternFireLight = new THREE.PointLight(0xffb45c, 1.05, 1.65, 1.75);
  lanternFireLight.position.set(-1.42, 0.36, 0.72);
  scene.add(lanternFireLight);

  // 7. V12 Camera-Mounted Studio LED Ring Light (5200K soft beauty-dish SpotLight + close fill!)
  const ringSpotLight = new THREE.SpotLight(0xfff6eb, 0.0, 5.4, Math.PI * 0.36, 0.88, 1.42);
  ringSpotLight.castShadow = false;
  scene.add(ringSpotLight, ringSpotLight.target);
  const ringFillLight = new THREE.PointLight(0xfff4e6, 0.0, 2.8, 1.6);
  scene.add(ringFillLight);

  // 8. V12 Airborne Sunlit & Lamp-Lit Office Dust Motes (140 soft bokeh motes drifting lazily in 3D!)
  const dustCount = 140;
  const dustPos = new Float32Array(dustCount * 3);
  const dustSeed = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3 + 0] = (Math.random() - 0.5) * 3.1;
    dustPos[i * 3 + 1] = 0.18 + Math.random() * 2.15;
    dustPos[i * 3 + 2] = -1.55 + Math.random() * 2.85;
    dustSeed[i * 3 + 0] = Math.random() * Math.PI * 2;
    dustSeed[i * 3 + 1] = 0.4 + Math.random() * 0.9;
    dustSeed[i * 3 + 2] = 0.6 + Math.random() * 1.1;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(dustSeed, 3));
  const dustUniforms = {
    uTime: { value: 0 },
    uDayFactor: { value: 0 },
    uTwilight: { value: 0 },
    uRingLight: { value: 0 },
    uCamPos: { value: new THREE.Vector3() },
    uCamFwd: { value: new THREE.Vector3(0, 0, -1) },
    uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2.0) },
  };
  const dustMat = new THREE.ShaderMaterial({
    uniforms: dustUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uDayFactor;
      uniform float uTwilight;
      uniform float uRingLight;
      uniform vec3 uCamPos;
      uniform vec3 uCamFwd;
      uniform float uPixelRatio;
      varying float vAlpha;
      varying vec3 vTint;
      void main() {
        vec3 p = position;
        float t = uTime * 0.14 * aSeed.y;
        p.x += sin(t + aSeed.x) * 0.14 + cos(t * 0.6 + aSeed.z * 4.0) * 0.06;
        p.y += sin(t * 0.75 + aSeed.x * 1.7) * 0.09;
        p.z += cos(t * 0.85 + aSeed.x * 0.9) * 0.12;

        // Motes catch light ONLY inside the daytime/golden window beam, warm architect lamp cone, or active Ring Light!
        float winBeam = smoothstep(0.45, -1.45, p.z) * (uDayFactor * 0.78 + uTwilight * 0.95);
        float lampDist = length(p - vec3(-0.62, 0.72, -0.34));
        float lampBeam = exp(-lampDist * lampDist * 1.45) * (0.95 - uDayFactor * 0.45);
        vec3 toMote = p - uCamPos;
        float camD = length(toMote);
        float ringCone = smoothstep(0.68, 0.96, dot(normalize(toMote + 1e-5), uCamFwd)) * exp(-camD * 0.85) * uRingLight * 1.15;

        float sparkle = 0.55 + 0.45 * sin(uTime * 1.8 * aSeed.y + aSeed.x * 5.0);
        float lit = clamp(winBeam + lampBeam + ringCone, 0.0, 1.35);
        vAlpha = lit * sparkle * 0.24 * smoothstep(0.22, 0.65, camD);
        vec3 dayCol = mix(vec3(0.95, 0.97, 1.0), vec3(1.0, 0.78, 0.50), uTwilight * 0.85);
        vec3 lampCol = vec3(1.0, 0.82, 0.58);
        vTint = mix(lampCol, dayCol, clamp(winBeam / max(lit, 0.01), 0.0, 1.0));
        vTint = mix(vTint, vec3(1.0, 0.97, 0.93), clamp(ringCone * 0.75, 0.0, 1.0));

        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = clamp((2.6 * aSeed.z * uPixelRatio) / max(-mvPos.z, 0.35), 1.2, 6.5);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying float vAlpha;
      varying vec3 vTint;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.06, d) * vAlpha;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vTint, a);
      }
    `,
  });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  dustPoints.frustumCulled = false;
  dustPoints.renderOrder = 8;
  scene.add(dustPoints);

  // =========================================================================
  // AUDIO, GYRO, GLASS PANE, GEOMETRY VIDEO & CAMERA PROFILE CONTROLLERS
  // =========================================================================
  const audio = new ZenAudioEngine();
  audio.setSourcePositions({
    speaker: acousticProps.speakerAudioPos,
    hallway: acousticProps.hallwayDoorAudioPos,
    hvacVent: acousticProps.hvacVentPos,
    water: { x: 0, y: DESK_Y, z: WEIR_Z },
    desk: HERO_CENTER,
  });
  const gyro = new OrientationParallax();
  const geomVideo = new ThreeGeometryVideo();

  let activeFabricFinish = 0;
  let inspectMode = false;
  const inspectSpring = new Spring1D(0, 180, 24);
  const glassUI = new GlassPaneController({
    onFabricChange: (finishId) => {
      activeFabricFinish = finishId;
      audio.init();
      audio.playHoverPing();
    },
    onInspectToggle: () => {
      audio.init();
      inspectMode = !inspectMode;
      inspectSpring.target = inspectMode ? 1 : 0;
      glassUI.setInspectVisible(inspectMode);
      audio.playStoneClick(0);
    },
    onRelightIncense: () => {
      audio.init();
      hero.incense.relight();
      audio.playStoneClick(3);
    },
  });

  // Auto-detect phone as default, while ALWAYS allowing swap across all 4 models!
  let detectedCamInfo = { detectedId: 'camcorder', isPhone: false, detectedModelLabel: 'HD CAMCORDER' };
  let activeCamId = 'camcorder';
  const camBtn = document.getElementById('btn-camera');
  function updateCamButton() {
    const prof = CAMERA_PROFILES[activeCamId] || CAMERA_PROFILES.camcorder;
    const isDet = detectedCamInfo.isPhone && activeCamId === detectedCamInfo.detectedId;
    camBtn.textContent = isDet ? `CAM: ${detectedCamInfo.detectedModelLabel}` : `CAM: ${prof.shortLabel}`;
    camBtn.title = `${prof.label} — ${prof.desc}. Click or press C to swap across all 4 camera models.`;
    camBtn.classList.toggle('is-active', activeCamId !== 'camcorder');
  }

  detectUserCameraProfile().then((info) => {
    detectedCamInfo = info;
    activeCamId = info.detectedId;
    updateCamButton();
  });

  camBtn.addEventListener('click', () => {
    audio.init();
    const idx = CAMERA_ORDER.indexOf(activeCamId);
    activeCamId = CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length];
    updateCamButton();
    audio.playHoverPing();
  });

  // Geolocation live weather button in HUD + Barometer label
  const wxBtn = document.getElementById('btn-weather');
  function updateWeatherBtn() {
    if (!wxBtn) return;
    const st = weather.target;
    wxBtn.textContent = weather.mode === 'live' ? `WX: ${st.label} (LIVE)` : `WX: ${st.label}`;
    wxBtn.classList.toggle('is-active', weather.mode === 'live' || st.id !== 'clear');
  }
  if (wxBtn) {
    wxBtn.addEventListener('click', async () => {
      audio.init();
      wxBtn.textContent = 'WX: LOCATING…';
      try {
        await weather.syncFromGeolocation();
        audio.playStoneClick(2);
      } catch {
        weather.cyclePreset();
        audio.playClockTick();
      }
      updateWeatherBtn();
    });
  }

  // Motion Parallax prompt & HUD toggle
  const motionPromptEl = document.getElementById('motion-prompt');
  const motionEnableBtn = document.getElementById('btn-motion-enable');
  const motionDismissBtn = document.getElementById('btn-motion-dismiss');
  const gyroHudBtn = document.getElementById('btn-gyro');
  async function toggleGyro() {
    audio.init();
    if (gyro.active) {
      gyro.disable();
      if (gyroHudBtn) {
        gyroHudBtn.textContent = 'GYRO: OFF';
        gyroHudBtn.classList.remove('is-active');
      }
    } else {
      const ok = await gyro.enable();
      if (gyroHudBtn) {
        gyroHudBtn.textContent = ok ? 'GYRO: ON' : 'GYRO: N/A';
        gyroHudBtn.classList.toggle('is-active', ok);
      }
    }
  }
  if (motionEnableBtn) {
    motionEnableBtn.addEventListener('click', async () => {
      audio.init();
      const ok = await gyro.enable();
      if (motionPromptEl) motionPromptEl.hidden = true;
      if (gyroHudBtn) {
        gyroHudBtn.hidden = false;
        gyroHudBtn.textContent = ok ? 'GYRO: ON' : 'GYRO: OFF';
        gyroHudBtn.classList.toggle('is-active', ok);
      }
    });
  }
  if (motionDismissBtn) {
    motionDismissBtn.addEventListener('click', () => {
      if (motionPromptEl) motionPromptEl.hidden = true;
      if (gyroHudBtn && gyro.supported) gyroHudBtn.hidden = false;
    });
  }
  if (gyroHudBtn) gyroHudBtn.addEventListener('click', toggleGyro);

  // =========================================================================
  // INTERACTIVE STATE & SPRINGS
  // =========================================================================
  let clockMode = 'local';
  let clockPresetIdx = 0;
  let manualHour = getLocalHour();
  const clockHourSpring = new Spring1D(manualHour, 65, 16);
  let lastClockDrawMinute = -1;
  let lastBaroDrawKey = '';

  const daySpring = new Spring1D(0, 35, 11);
  const twilightSpring = new Spring1D(0, 35, 11);
  const nightSpring = new Spring1D(1, 35, 11);
  {
    const s = computeSolarFactors(manualHour);
    daySpring.value = daySpring.target = s.dayFactor;
    twilightSpring.value = twilightSpring.target = s.twilight;
    nightSpring.value = nightSpring.target = s.nightFactor;
  }

  let activeDemoIdx = 0;
  const clothPresence = new Spring1D(1, 180, 24);
  const ferroPresence = new Spring1D(0, 180, 24);
  const prismPresence = new Spring1D(0, 180, 24);
  const incensePresence = new Spring1D(0, 180, 24);

  const weirParamSpring = new Spring1D(DEMOS[0].defaultParam, 140, 20);
  let autoPlayFlow = false;
  let waterPhase = 0.0; // Properly time-integrated water phase (ZERO speed jump!)

  // Unified direct touch-and-drag hero interaction state!
  const dragStrengthSpring = new Spring1D(0, 110, 16);
  const dragWorld = HERO_CENTER.clone();
  const dragDelta = new THREE.Vector3();
  const dragDeltaSmoothed = new THREE.Vector3();
  // V14 Elastic spring-damped cloth grab-pull & propagating release whip-wave!
  const clothPullOffset = new THREE.Vector3();
  const clothPullTarget = new THREE.Vector3();
  const clothPullVel = new THREE.Vector3();
  let clothWaveAge = 9.0;
  let frameCounter = 0;
  const prismRot = new THREE.Euler(0.08, 0.4, 0.04);
  const prismAngVel = { x: 0, y: 0.28 };

  // V7 Camera System: Starts aligned directly inside the center-room tripod camera lens,
  // supports FULL 360° orbit/free-look, two-finger pinch-to-zoom, and bottom-center Walk Joystick + WASD!
  const CAMERA_VIEWS = [
    { id: 'desk',   label: 'DESK',   yaw: 0.0,   pitch: 0.247, distD: 1.92, distP: 1.92, focus: 1.92, tgtD: [TRIPOD_LENS_POS.x, DESK_Y + 0.05, DESK_Z], tgtP: [TRIPOD_LENS_POS.x, DESK_Y + 0.05, DESK_Z] },
    { id: 'office', label: 'OFFICE', yaw: -0.94, pitch: 0.24,  distD: 2.38, distP: 2.48, focus: 2.42, tgtD: [0.62, 0.72, 0.36],                         tgtP: [0.48, 0.72, 0.36] },
    { id: 'garden', label: 'GARDEN', yaw: 1.04,  pitch: 0.38,  distD: 1.92, distP: 2.10, focus: 1.94, tgtD: [-1.08, 0.28, 0.88],                        tgtP: [-1.08, 0.28, 0.88] },
    { id: 'street', label: 'STREET', yaw: 0.0,   pitch: 0.21,  distD: 0.72, distP: 0.80, focus: 38.0, tgtD: [0.0, 0.56, -2.28],                         tgtP: [0.0, 0.56, -2.28] },
  ];
  let viewIdx = 0;
  let walkMode = false;
  const walkPos = TRIPOD_LENS_POS.clone();
  const walkPosTarget = TRIPOD_LENS_POS.clone();
  const freeYawSpring = new Spring1D(0.0, 72, 16);
  const freePitchSpring = new Spring1D(-0.247, 72, 16);

  const camYawSpring = new Spring1D(0.0, 58, 13);
  const camPitchSpring = new Spring1D(0.247, 58, 13);
  const camDistSpring = new Spring1D(1.92, 58, 13);
  const camZoomSpring = new Spring1D(1.0, 64, 15); // Pinch-to-zoom / wheel optical zoom factor (0.44..1.28)
  const camTgtX = new Spring1D(TRIPOD_LENS_POS.x, 58, 13);
  const camTgtY = new Spring1D(DESK_Y + 0.05, 58, 13);
  const camTgtZ = new Spring1D(DESK_Z, 58, 13);
  const focusDistSpring = new Spring1D(1.92, 42, 12);
  let lastAppliedFov = 50;

  const viewBtn = document.getElementById('btn-view');
  function enterWalkModeFromCurrentCamera() {
    if (walkMode) return;
    walkMode = true;
    walkPos.copy(camera.position);
    walkPosTarget.copy(camera.position);
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    const yaw = Math.atan2(-fwd.x, -fwd.z);
    const pitch = Math.asin(Math.max(-0.92, Math.min(0.92, fwd.y)));
    freeYawSpring.value = freeYawSpring.target = yaw;
    freePitchSpring.value = freePitchSpring.target = pitch;
    if (viewBtn) {
      viewBtn.textContent = 'VIEW: WALK';
      viewBtn.classList.add('is-active');
    }
  }

  function applyCameraView(idx) {
    walkMode = false;
    viewIdx = ((idx % CAMERA_VIEWS.length) + CAMERA_VIEWS.length) % CAMERA_VIEWS.length;
    const v = CAMERA_VIEWS[viewIdx];
    // Normalize current yaw to nearest equivalent angle so returning from 360° spin takes the shortest path!
    const twoPi = Math.PI * 2;
    const curMod = ((camYawSpring.value % twoPi) + twoPi) % twoPi;
    camYawSpring.value = curMod > Math.PI ? curMod - twoPi : curMod;
    camYawSpring.target = v.yaw;
    camPitchSpring.target = v.pitch;
    camDistSpring.target = isPortrait ? v.distP : v.distD;
    camZoomSpring.target = 1.0;
    focusDistSpring.target = v.focus;
    const t = isPortrait ? v.tgtP : v.tgtD;
    camTgtX.target = t[0];
    camTgtY.target = t[1];
    camTgtZ.target = t[2];
    if (viewBtn) {
      viewBtn.textContent = `VIEW: ${v.label}`;
      viewBtn.classList.toggle('is-active', viewIdx !== 0);
    }
  }
  if (viewBtn) {
    viewBtn.addEventListener('click', () => {
      audio.init();
      applyCameraView(walkMode ? 0 : viewIdx + 1);
      audio.playHoverPing();
    });
  }

  let vpWidth = window.innerWidth;
  let vpHeight = window.innerHeight;
  let isPortrait = vpHeight > vpWidth * 1.05;
  let dpr = Math.min(window.devicePixelRatio || 1, isMobileGPU ? 1.5 : 2.0);

  function applyLayout() {
    vpWidth = window.innerWidth;
    vpHeight = window.innerHeight;
    isPortrait = vpHeight > vpWidth * 1.05;
    dpr = Math.min(window.devicePixelRatio || 1, isMobileGPU ? 1.5 : 2.0);
    renderer.setPixelRatio(dpr);
    renderer.setSize(vpWidth, vpHeight, false);
    dustUniforms.uPixelRatio.value = dpr;

    const w = Math.max(1, Math.floor(vpWidth * dpr));
    const h = Math.max(1, Math.floor(vpHeight * dpr));
    sceneRT.setSize(w, h);
    refractRT.setSize(w, h);
    post.uniforms.uResolution.value.set(w, h);
    hero.prismUniforms.uResolution.value.set(w, h);
    hero.waterUniforms.uResolution.value.set(w, h);
    office.windowGlassUniforms.uResolution.value.set(w, h);

    camera.aspect = vpWidth / vpHeight;
    camera.fov = (isPortrait ? 58 : 50) * camZoomSpring.value;
    lastAppliedFov = camera.fov;
    camera.updateProjectionMatrix();

    // Frame full 3D Resolute desk front, bonsai left, bookcase+frosted hallway right, and city+street!
    if (!walkMode) {
      const v = CAMERA_VIEWS[viewIdx];
      camDistSpring.target = isPortrait ? v.distP : v.distD;
    }

    glassUI.setLayoutMode(isPortrait);
    if (isPortrait && gyro.supported && !gyro.active && motionPromptEl && !sessionStorage.getItem('gyroPromptShown')) {
      sessionStorage.setItem('gyroPromptShown', '1');
      motionPromptEl.hidden = false;
    } else if (gyro.supported && gyroHudBtn) {
      gyroHudBtn.hidden = false;
    }
  }
  window.addEventListener('resize', applyLayout);
  applyLayout();
  applyCameraView(0);

  // =========================================================================
  // DIEGETIC 3D-PROJECTED LABELS (Hover-only by default for clean photographic look!)
  // =========================================================================
  const labelsContainer = document.getElementById('stone-labels');
  let showAllLabels = false;
  let hoveredHit = null;
  labelsContainer.classList.add('is-hover-only');
  const labelsBtn = document.getElementById('btn-labels');
  function toggleLabelsMode() {
    showAllLabels = !showAllLabels;
    labelsContainer.classList.toggle('is-hover-only', !showAllLabels);
    if (labelsBtn) {
      labelsBtn.textContent = showAllLabels ? 'LABELS: ALL' : 'LABELS: HOVER';
      labelsBtn.classList.toggle('is-active', showAllLabels);
    }
  }
  if (labelsBtn) {
    labelsBtn.addEventListener('click', () => {
      audio.init();
      toggleLabelsMode();
      audio.playHoverPing();
    });
  }
  const stoneLabelEls = desk.stoneMeshes.map((mesh, idx) => {
    const s = mesh.userData;
    const btn = document.createElement('button');
    btn.className = 'stone-label';
    btn.type = 'button';
    btn.innerHTML = `<span class="sl-main">${s.label}</span><span class="sl-sub">${s.sublabel}</span>`;
    btn.addEventListener('click', () => activateStone(idx));
    labelsContainer.appendChild(btn);
    return btn;
  });

  const clockLabelEl = document.createElement('button');
  clockLabelEl.className = 'stone-label clock-label';
  clockLabelEl.type = 'button';
  clockLabelEl.innerHTML = `<span class="sl-main" id="clock-readout">22:00</span><span class="sl-sub" id="clock-sub">CLOCK · DRAG DIAL</span>`;
  clockLabelEl.addEventListener('click', () => cycleClockPreset());
  labelsContainer.appendChild(clockLabelEl);
  const clockReadoutSpan = clockLabelEl.querySelector('#clock-readout');
  const clockSubSpan = clockLabelEl.querySelector('#clock-sub');

  const baroLabelEl = document.createElement('button');
  baroLabelEl.className = 'stone-label baro-label';
  baroLabelEl.type = 'button';
  baroLabelEl.innerHTML = `<span class="sl-main" id="baro-readout">CLEAR · 1024</span><span class="sl-sub" id="baro-sub">BAROMETER · TAP/DRAG</span>`;
  baroLabelEl.addEventListener('click', () => {
    audio.init();
    weather.cyclePreset();
    audio.playClockTick();
    updateWeatherBtn();
  });
  labelsContainer.appendChild(baroLabelEl);
  const baroReadoutSpan = baroLabelEl.querySelector('#baro-readout');
  const baroSubSpan = baroLabelEl.querySelector('#baro-sub');

  const weirTag = document.createElement('div');
  weirTag.className = 'weir-tag';
  weirTag.innerHTML = `<span id="weir-tag-text">SLIDER: VEIL PHASE</span>`;
  labelsContainer.appendChild(weirTag);
  const weirTagText = weirTag.querySelector('#weir-tag-text');

  function cycleClockPreset() {
    audio.init();
    clockPresetIdx = (clockPresetIdx + 1) % CLOCK_PRESETS.length;
    const p = CLOCK_PRESETS[clockPresetIdx];
    if (p.hour === null) {
      clockMode = 'local';
      manualHour = getLocalHour();
    } else {
      clockMode = 'manual';
      manualHour = p.hour;
    }
    clockHourSpring.target = manualHour;
    audio.playClockTick();
  }

  function selectDemo(idx, withSound = true) {
    activeDemoIdx = idx;
    const demo = DEMOS[idx];
    desk.stonePadRings.forEach((ring, i) => {
      ring.material.opacity = i === idx ? 0.95 : 0.22;
    });
    clothPresence.target = idx === 0 ? 1 : 0;
    ferroPresence.target = idx === 1 ? 1 : 0;
    prismPresence.target = idx === 2 ? 1 : 0;
    incensePresence.target = idx === 3 ? 1 : 0;
    // Expand hit volume upward over the rising smoke column when Demo 04 (Incense) is active!
    if (idx === 3) {
      hero.heroHitMesh.scale.set(1.45, 1.85, 1.45);
      hero.heroHitMesh.position.set(0, DESK_Y + 0.36, DESK_Z - 0.05);
    } else {
      hero.heroHitMesh.scale.set(1, 1, 1);
      hero.heroHitMesh.position.copy(HERO_CENTER);
    }
    // Automatically hide the Cloth VAT inspector PiP when switching away from Demo 01
    if (idx !== 0 && inspectMode) {
      inspectMode = false;
      inspectSpring.target = 0;
      glassUI.setInspectVisible(false);
    }
    weirParamSpring.target = demo.defaultParam;
    weirTagText.textContent = `SLIDER: ${demo.weirLabel}`;
    glassUI.presentDemo(demo, demo.defaultParam);
    if (withSound) audio.playStoneClick(idx);
  }

  function activateStone(idx) {
    audio.init();
    vibImpulse = 0.48;
    afHuntPulse = 0.45;
    selectDemo(idx, true);
  }

  // Load Geometry Video MP4 in background
  const vatPill = document.getElementById('hud-vat-status');
  geomVideo
    .load((loaded, total) => {
      if (geomVideo.meta) {
        hero.clothUniforms.uGeomFrames.value = geomVideo.texture;
        hero.clothUniforms.uBoundsMin.value.set(...geomVideo.meta.boundsMin);
        hero.clothUniforms.uBoundsMax.value.set(...geomVideo.meta.boundsMax);
        hero.clothUniforms.uGridSize.value.set(geomVideo.meta.width, geomVideo.meta.height);
      }
      if (vatPill) {
        vatPill.textContent = loaded >= total ? 'VAT: 80 KB (54×)' : `UNPACKING ${loaded}/${total}`;
      }
    })
    .then(() => {
      if (geomVideo.meta) {
        hero.clothUniforms.uGeomFrames.value = geomVideo.texture;
        hero.clothUniforms.uBoundsMin.value.set(...geomVideo.meta.boundsMin);
        hero.clothUniforms.uBoundsMax.value.set(...geomVideo.meta.boundsMax);
        hero.clothUniforms.uGridSize.value.set(geomVideo.meta.width, geomVideo.meta.height);
      }
      if (vatPill) vatPill.textContent = 'VAT: 80 KB (54×)';
    })
    .catch((err) => {
      console.warn(err);
      if (vatPill) vatPill.textContent = 'VAT: FALLBACK';
    });

  // HUD Controls & Keyboard shortcuts
  const feedBtn = document.getElementById('btn-feed');
  const ringBtn = document.getElementById('btn-ring');
  const osdEl = document.getElementById('live-tokyo-osd');
  const osdJstEl = document.getElementById('osd-jst');
  const osdAeEl = document.getElementById('osd-ae');
  const autoBtn = document.getElementById('btn-autoplay');
  const paneBtn = document.getElementById('btn-pane');
  const soundBtn = document.getElementById('btn-sound');
  const fpsEl = document.getElementById('hud-fps');

  // V12 Default to FEED: LIVE TOKYO with FEED: HD HYPERREAL toggle + Camera Ring Light + Dynamic AE!
  let liveFeedMode = true;
  const liveFeedSpring = new Spring1D(1.0, 95, 18);
  let ringLightOn = false;
  const ringLightSpring = new Spring1D(0.0, 140, 20); // Fast ~0.12s LED snap-on so AE visibly reacts!
  const aeSpring = new Spring1D(1.0, 22, 8.8);         // Realistic ~0.65s physical iris breathing!
  const isoSpring = new Spring1D(0.55, 20, 8.5);
  let afHuntPulse = 0.0;
  let vibImpulse = 0.0;

  function toggleFeedMode() {
    audio.init();
    liveFeedMode = !liveFeedMode;
    liveFeedSpring.target = liveFeedMode ? 1.0 : 0.0;
    audio.setLiveFeedMode(liveFeedMode);
    if (feedBtn) {
      feedBtn.textContent = liveFeedMode ? 'FEED: LIVE TOKYO' : 'FEED: HD HYPERREAL';
      feedBtn.classList.toggle('is-active', liveFeedMode);
    }
    if (osdEl) osdEl.classList.toggle('is-hidden', !liveFeedMode);
    audio.playHoverPing();
  }

  function toggleRingLight() {
    audio.init();
    ringLightOn = !ringLightOn;
    ringLightSpring.target = ringLightOn ? 1.0 : 0.0;
    afHuntPulse = 1.0; // Camera AF briefly verifies focus when illumination shifts!
    vibImpulse = 0.65; // Tiny tactile switch micro-impulse on tripod
    if (ringBtn) {
      ringBtn.textContent = ringLightOn ? 'RING: ON' : 'RING: OFF';
      ringBtn.classList.toggle('is-active', ringLightOn);
    }
    audio.playRingSwitch(ringLightOn);
  }

  if (feedBtn) feedBtn.addEventListener('click', toggleFeedMode);
  if (ringBtn) ringBtn.addEventListener('click', toggleRingLight);

  // Unlock quiet 45th-floor Tokyo jazz & muffled hallway audio seamlessly on the very first user gesture
  const unlockAmbientOnce = () => {
    audio.init();
    window.removeEventListener('pointerdown', unlockAmbientOnce);
    window.removeEventListener('keydown', unlockAmbientOnce);
  };
  window.addEventListener('pointerdown', unlockAmbientOnce, { passive: true });
  window.addEventListener('keydown', unlockAmbientOnce, { passive: true });

  autoBtn.addEventListener('click', () => {
    audio.init();
    autoPlayFlow = !autoPlayFlow;
    autoBtn.textContent = autoPlayFlow ? 'FLOW: AUTO' : 'FLOW: MANUAL';
    autoBtn.classList.toggle('is-active', autoPlayFlow);
  });
  paneBtn.addEventListener('click', () => {
    const open = !glassUI.visible;
    glassUI.setVisible(open);
    paneBtn.textContent = open ? 'GLASS: OPEN' : 'GLASS: HIDDEN';
    paneBtn.classList.toggle('is-active', open);
  });
  soundBtn.addEventListener('click', () => {
    audio.init();
    const muted = audio.toggleMute();
    soundBtn.textContent = muted ? 'SOUND: OFF' : 'SOUND: ON';
    soundBtn.classList.toggle('is-active', !muted);
  });

  // Keyboard Walk (WASD) + Hotkeys
  const heldKeys = new Set();
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'w' || k === 'a' || k === 's' || k === 'd') {
      heldKeys.add(k);
      enterWalkModeFromCurrentCamera();
      return;
    }
    if (e.key === '1') activateStone(0);
    else if (e.key === '2') activateStone(1);
    else if (e.key === '3') activateStone(2);
    else if (e.key === '4') activateStone(3);
    else if (k === 'g') paneBtn.click();
    else if (k === 't') cycleClockPreset();
    else if (k === 'b') {
      audio.init();
      weather.cyclePreset();
      audio.playClockTick();
      updateWeatherBtn();
    } else if (k === 'c') camBtn.click();
    else if (k === 'f') toggleFeedMode();
    else if (k === 'r') toggleRingLight();
    else if (k === 'l') toggleLabelsMode();
    else if (k === 'v') applyCameraView(walkMode ? 0 : viewIdx + 1);
    else if (e.key === 'ArrowLeft') {
      autoPlayFlow = false;
      weirParamSpring.target = Math.max(0, weirParamSpring.target - 0.08);
    } else if (e.key === 'ArrowRight') {
      autoPlayFlow = false;
      weirParamSpring.target = Math.min(1, weirParamSpring.target + 0.08);
    }
  });
  window.addEventListener('keyup', (e) => {
    heldKeys.delete(e.key.toLowerCase());
  });

  // =========================================================================
  // BOTTOM-CENTER TRANSLUCENT VIRTUAL WALK JOYSTICK (Mobile & Desktop!)
  // =========================================================================
  const joyEl = document.getElementById('walk-joystick');
  const joyKnob = document.getElementById('walk-joystick-knob');
  const joyVec = { x: 0, y: 0 };
  let joyPointerId = null;
  const JOY_MAX_R = 22;

  function updateJoystickFromClient(clientX, clientY) {
    if (!joyEl || !joyKnob) return;
    const rect = joyEl.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const len = Math.hypot(dx, dy);
    if (len > JOY_MAX_R) {
      dx = (dx / len) * JOY_MAX_R;
      dy = (dy / len) * JOY_MAX_R;
    }
    joyVec.x = dx / JOY_MAX_R;
    joyVec.y = dy / JOY_MAX_R;
    joyKnob.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
  }

  function resetJoystick() {
    joyPointerId = null;
    joyVec.x = 0;
    joyVec.y = 0;
    if (joyEl) joyEl.classList.remove('is-active');
    if (joyKnob) joyKnob.style.transform = 'translate3d(0px, 0px, 0)';
  }

  if (joyEl) {
    joyEl.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      audio.init();
      joyPointerId = e.pointerId;
      joyEl.classList.add('is-active');
      try { joyEl.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
      enterWalkModeFromCurrentCamera();
      updateJoystickFromClient(e.clientX, e.clientY);
    });
    joyEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== joyPointerId) return;
      e.stopPropagation();
      updateJoystickFromClient(e.clientX, e.clientY);
    });
    joyEl.addEventListener('pointerup', (e) => {
      if (e.pointerId !== joyPointerId) return;
      e.stopPropagation();
      resetJoystick();
    });
    joyEl.addEventListener('pointercancel', (e) => {
      if (e.pointerId !== joyPointerId) return;
      resetJoystick();
    });
  }

  // =========================================================================
  // UNIFIED TOUCH-AND-DRAG + PINCH-TO-ZOOM + 360° FREE-LOOK INTERACTION!
  // =========================================================================
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const dragPlaneY = new THREE.Plane(new THREE.Vector3(0, 1, 0), -DESK_Y);
  const dragPlaneHero = new THREE.Plane(new THREE.Vector3(0, 0, 1), -HERO_CENTER.z);
  const hitPoint = new THREE.Vector3();

  let dragMode = 'none'; // 'none' | 'hero' | 'weir' | 'clock' | 'barometer' | 'orbit' | 'pinch'
  let dragMoved = false;
  let lastPtr = { x: 0, y: 0 };
  let lastTickStep = 0;

  // Multi-touch Pinch-to-Zoom tracking!
  const activeTouches = new Map();
  let lastPinchDist = 0;

  const pickables = [
    desk.weirStone,
    hero.waterMesh,
    ...desk.stoneMeshes,
    desk.clockGroup,
    desk.baroGroup,
    tripod.group,
    hero.heroHitMesh,
  ];

  function raycastScene(clientX, clientY) {
    pointerNdc.x = (clientX / vpWidth) * 2 - 1;
    pointerNdc.y = -(clientY / vpHeight) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(pickables, true);
    for (const h of hits) {
      let obj = h.object;
      while (obj && !obj.userData?.kind) obj = obj.parent;
      if (obj?.userData?.kind === 'tripod' && !tripod.group.visible) continue;
      if (obj?.userData?.kind) return { kind: obj.userData.kind, data: obj.userData, point: h.point };
    }
    return null;
  }

  function tryCapture(pid) {
    try { canvas.setPointerCapture(pid); } catch { /* synthetic events */ }
  }

  function computePinchDistance() {
    const pts = Array.from(activeTouches.values());
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  canvas.addEventListener('pointerdown', (e) => {
    audio.init();
    activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activeTouches.size >= 2) {
      dragMode = 'pinch';
      lastPinchDist = computePinchDistance();
      return;
    }

    lastPtr.x = e.clientX;
    lastPtr.y = e.clientY;
    dragMoved = false;
    const hit = raycastScene(e.clientX, e.clientY);

    if (!hit) {
      dragMode = 'orbit';
      tryCapture(e.pointerId);
      return;
    }

    if (hit.kind === 'tripod') {
      // Tapping the physical 3D camera-on-tripod smoothly glides you back into its optical lens!
      applyCameraView(0);
      audio.playHoverPing();
    } else if (hit.kind === 'clock') {
      dragMode = 'clock';
      audio.playClockTick();
      tryCapture(e.pointerId);
    } else if (hit.kind === 'barometer') {
      dragMode = 'barometer';
      audio.playClockTick();
      tryCapture(e.pointerId);
    } else if (hit.kind === 'weir' || hit.kind === 'water') {
      dragMode = 'weir';
      autoPlayFlow = false;
      autoBtn.textContent = 'FLOW: MANUAL';
      autoBtn.classList.remove('is-active');
      if (hit.kind === 'water') {
        const clampedX = Math.max(WEIR_MIN_X, Math.min(WEIR_MAX_X, hit.point.x));
        weirParamSpring.target = (clampedX - WEIR_MIN_X) / (WEIR_MAX_X - WEIR_MIN_X);
        // V10: Tapping directly into the desk water trough splashes immediately!
        weirSplash.injectImpulse(hit.point.x, hit.point.z, 0, 0, 1.0);
      }
      audio.playStoneClick(1);
      tryCapture(e.pointerId);
    } else if (hit.kind === 'stone') {
      activateStone(hit.data.index);
    } else if (hit.kind === 'hero') {
      // Direct tactile touch-and-drag manipulation of the active 3D sculpture or Incense Smoke whorls!
      dragMode = 'hero';
      dragWorld.copy(hit.point);
      dragDelta.set(0, 0, 0);
      dragStrengthSpring.target = 1.0;
      if (activeDemoIdx === 3) {
        // Tapping/puffing near the incense ember stokes oxygen onto the coal (or relights an extinguished stick!)
        hero.incense.injectSwipe(
          hit.point,
          new THREE.Vector3(0.014, 0.018, 0),
          camera.getWorldDirection(new THREE.Vector3())
        );
      }
      audio.playHoverPing();
      tryCapture(e.pointerId);
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (activeTouches.has(e.pointerId)) {
      activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Two-finger Pinch-to-Zoom!
    if (activeTouches.size >= 2 || dragMode === 'pinch') {
      const dist = computePinchDistance();
      if (dist > 10 && lastPinchDist > 10) {
        const ratio = lastPinchDist / dist;
        camZoomSpring.target = Math.max(0.42, Math.min(1.28, camZoomSpring.target * ratio));
      }
      lastPinchDist = dist;
      return;
    }

    const dx = e.clientX - lastPtr.x;
    const dy = e.clientY - lastPtr.y;
    lastPtr.x = e.clientX;
    lastPtr.y = e.clientY;
    if (Math.abs(dx) + Math.abs(dy) > 2) dragMoved = true;

    pointerNdc.x = (e.clientX / vpWidth) * 2 - 1;
    pointerNdc.y = -(e.clientY / vpHeight) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);

    if (dragMode === 'clock') {
      clockMode = 'manual';
      manualHour = (((manualHour + (dx - dy * 0.4) * 0.045) % 24) + 24) % 24;
      clockHourSpring.target = manualHour;
      const stepQ = Math.floor(manualHour * 4);
      if (stepQ !== lastTickStep) {
        lastTickStep = stepQ;
        audio.playClockTick();
      }
      return;
    }

    if (dragMode === 'barometer') {
      if (Math.abs(dx) > 14) {
        weather.setPreset(weather.presetIdx + (dx > 0 ? 1 : -1), false);
        audio.playClockTick();
        updateWeatherBtn();
      }
      return;
    }

    if (dragMode === 'weir') {
      if (raycaster.ray.intersectPlane(dragPlaneY, hitPoint)) {
        const cx = Math.max(WEIR_MIN_X, Math.min(WEIR_MAX_X, hitPoint.x));
        weirParamSpring.target = (cx - WEIR_MIN_X) / (WEIR_MAX_X - WEIR_MIN_X);
        // V10: Fast pointer swiping across the trough kicks up responsive water slosh & droplets!
        if (Math.abs(dx) + Math.abs(dy) > 7) {
          weirSplash.injectImpulse(
            cx,
            Math.max(WEIR_Z - 0.068, Math.min(WEIR_Z + 0.068, hitPoint.z)),
            dx * 0.04,
            dy * 0.04,
            Math.min(1.2, (Math.abs(dx) + Math.abs(dy)) * 0.025)
          );
        }
      }
      return;
    }

    if (dragMode === 'hero') {
      if (activeDemoIdx === 2) {
        // Crystal Prism: tactile 3D rotational drag with angular inertia!
        prismAngVel.y = dx * 0.045;
        prismAngVel.x = dy * 0.032;
        prismRot.y += dx * 0.012;
        prismRot.x = Math.max(-0.9, Math.min(0.9, prismRot.x + dy * 0.010));
      } else if (activeDemoIdx === 3) {
        // Demo 04 Incense Smoke: inject real-time 3D swirling vortex whorls along pointer swipe!
        const camFwd = camera.getWorldDirection(new THREE.Vector3());
        dragPlaneHero.setFromNormalAndCoplanarPoint(camFwd.clone().negate(), hero.heroHitMesh.position);
        if (raycaster.ray.intersectPlane(dragPlaneHero, hitPoint)) {
          dragDelta.copy(hitPoint).sub(dragWorld);
          hero.incense.injectSwipe(hitPoint, dragDelta, camFwd);
          dragWorld.copy(hitPoint);
        }
      } else {
        // Cloth & Ferrofluid: project finger/cursor onto hero interaction plane
        dragPlaneHero.setFromNormalAndCoplanarPoint(
          camera.getWorldDirection(new THREE.Vector3()).negate(),
          HERO_CENTER
        );
        if (raycaster.ray.intersectPlane(dragPlaneHero, hitPoint)) {
          dragDelta.copy(hitPoint).sub(dragWorld).clampLength(0, 0.24);
          dragWorld.lerp(hitPoint, 0.48);
          if (activeDemoIdx === 0) {
            // Accumulate elastic cloth stretch toward finger/cursor!
            clothPullTarget.addScaledVector(dragDelta, 1.35).clampLength(0, 0.22);
          }
        }
      }
      return;
    }

    if (dragMode === 'orbit') {
      if (walkMode) {
        // FULL 360° first-person free-look around the entire 12x12 ft office!
        freeYawSpring.target += dx * 0.0052;
        freePitchSpring.target = Math.max(-0.92, Math.min(0.75, freePitchSpring.target - dy * 0.0042));
      } else {
        // FULL 360° uncapped orbit around the room (leaves physical tripod planted in center!)
        camYawSpring.target -= dx * 0.0055;
        camPitchSpring.target = Math.max(-0.34, Math.min(0.96, camPitchSpring.target + dy * 0.0044));
      }
      return;
    }

    // Hover cursor & diegetic label peek feedback
    const h = raycastScene(e.clientX, e.clientY);
    hoveredHit = h ? { kind: h.kind, index: h.data?.index } : null;
    canvas.style.cursor = h
      ? (h.kind === 'stone' || h.kind === 'tripod') ? 'pointer' : 'grab'
      : 'default';
  });

  function onPointerRelease(e) {
    activeTouches.delete(e.pointerId);
    if (dragMode === 'pinch') {
      if (activeTouches.size < 2) {
        dragMode = 'none';
        lastPinchDist = 0;
      }
      return;
    }
    if (dragMode === 'clock' && !dragMoved) cycleClockPreset();
    if (dragMode === 'barometer' && !dragMoved) {
      weather.cyclePreset();
      audio.playClockTick();
      updateWeatherBtn();
    }
    if (dragMode === 'hero' && activeDemoIdx === 0 && clothPullTarget.lengthSq() > 0.0002) {
      // Release flick launches an elastic propagating whip-ripple across the entire fabric!
      clothWaveAge = 0.0;
    }
    clothPullTarget.set(0, 0, 0);
    dragMode = 'none';
    dragStrengthSpring.target = 0.0;
    dragDelta.set(0, 0, 0);
  }
  window.addEventListener('pointerup', onPointerRelease);
  window.addEventListener('pointercancel', onPointerRelease);

  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (walkMode) {
        camZoomSpring.target = Math.max(0.42, Math.min(1.28, camZoomSpring.target + e.deltaY * 0.0007));
      } else {
        camDistSpring.target = Math.max(0.65, Math.min(2.65, camDistSpring.target + e.deltaY * 0.0011));
        camZoomSpring.target = Math.max(0.55, Math.min(1.22, camZoomSpring.target + e.deltaY * 0.0003));
      }
    },
    { passive: false }
  );

  selectDemo(0, false);
  updateWeatherBtn();

  // =========================================================================
  // MAIN RENDER LOOP (120–240Hz Ready!)
  // =========================================================================
  let lastTime = performance.now();
  let fpsAccum = 0;
  let fpsFrames = 0;
  let osdAccum = 0;
  const camFwdVec = new THREE.Vector3(0, 0, -1);
  const ringTargetPos = new THREE.Vector3();

  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min((now - lastTime) * 0.001, 0.05);
    lastTime = now;
    const time = now * 0.001;

    fpsAccum += dt;
    fpsFrames++;
    if (fpsAccum >= 0.45) {
      fpsEl.textContent = `${Math.round(fpsFrames / fpsAccum)} FPS`;
      fpsAccum = 0;
      fpsFrames = 0;
    }

    // 1. Update Solar Time & Interactive Desk Clock
    if (clockMode === 'local') {
      manualHour = getLocalHour();
      clockHourSpring.target = manualHour;
    }
    let diffH = clockHourSpring.target - clockHourSpring.value;
    if (diffH > 12) clockHourSpring.value += 24;
    if (diffH < -12) clockHourSpring.value -= 24;
    const activeHour = ((clockHourSpring.step(dt) % 24) + 24) % 24;

    const solar = computeSolarFactors(activeHour);
    daySpring.target = solar.dayFactor;
    twilightSpring.target = solar.twilight;
    nightSpring.target = solar.nightFactor;
    const dayFactor = Math.max(0, Math.min(1, daySpring.step(dt)));
    const twilight = Math.max(0, Math.min(1, twilightSpring.step(dt)));
    const nightFactor = Math.max(0, Math.min(1, nightSpring.step(dt)));

    const minuteBucket = Math.floor(activeHour * 60);
    if (minuteBucket !== lastClockDrawMinute) {
      lastClockDrawMinute = minuteBucket;
      desk.clockDial.redraw(activeHour, dayFactor, dragMode === 'clock' ? 1 : 0);
    }

    // 2. Update Weather System & Interactive Physical 3D Desk Clock + Brass Barometer
    const wx = weather.update(dt, time, dayFactor);
    desk.updateInstruments(activeHour, wx.pressure, time);
    const baroKey = `${Math.round(wx.pressure)}_${wx.label}_${dragMode === 'barometer' ? 1 : 0}`;
    if (baroKey !== lastBaroDrawKey) {
      lastBaroDrawKey = baroKey;
      desk.baroDial.redraw(wx.pressure, wx.label, dragMode === 'barometer' ? 1 : 0);
    }

    // 3. Update Dynamic Office/City PMREM IBL, V14 Hybrid 3DGS Splat Room (or V4 Mesh Fallback) & Physical Lighting
    scene.environment = officeIBL.update(dayFactor, twilight, wx.cloudCover, wx.lightning);
    const splatReady = splatRoom.isReady();
    const v4Ready = !!(v4Room && v4Room.isReady());
    const baked = splatReady || v4Ready;
    scene.environmentIntensity = baked ? (0.58 + 0.25 * dayFactor) : (0.72 + 0.35 * dayFactor);
    if (v4Room) v4Room.update(dayFactor, twilight, wx.lightning, null, null, wx.cloudCover);

    // When Cycles 3DGS splats or lightmaps are active, dial down redundant direct lights so Cycles GI
    // owns the room's diffuse radiosity while live lights drive specular highlights & moving hero shadows!
    const sunStrength = ((0.30 + 2.45 * dayFactor) * (1.0 - wx.cloudCover * 0.58) + twilight * 1.0) * (baked ? 0.55 : 1.0);
    sunLight.intensity = sunStrength;
    sunLight.color.setRGB(
      1.0,
      0.98 - twilight * 0.36 - wx.cloudCover * 0.04,
      0.94 - twilight * 0.58 + (1.0 - dayFactor) * 0.06
    );
    deskLamp.position.set(-1.24, 1.18, -0.18);
    deskLamp.intensity = (5.4 - 3.4 * dayFactor) * (baked ? 0.42 : 1.0);
    hemiLight.intensity = baked ? 0.04 : 0.42;
    office.hallwaySpot.intensity = baked ? 0.85 : 4.8;
    office.spillLight.intensity = baked ? 0.25 : 1.75;
    office.lanternLight.intensity = (0.85 + 0.15 * Math.sin(time * 4.2) + (1.0 - dayFactor) * 0.45) * (baked ? 0.30 : 1.0);
    lightningLight.intensity = wx.lightning * 6.5;

    // Update exterior atmospheric fog color & density to match time of day + weather
    const fogNight = new THREE.Color(0x0a0f1c);
    const fogDay = new THREE.Color(0x9cb4cc).lerp(new THREE.Color(0x7c8a98), wx.cloudCover);
    const fogTwi = new THREE.Color(0x8a5238);
    scene.fog.color.copy(fogNight).lerp(fogDay, dayFactor).lerp(fogTwi, twilight * 0.55);
    scene.fog.density = 0.0032 + wx.fogDensity * 0.0155;

    // 4. Update Calm Time-Integrated Water & Consistent Weir Slider
    if (autoPlayFlow && dragMode !== 'weir') {
      weirParamSpring.target = 0.5 + 0.44 * Math.sin(time * 0.28);
    }
    const prevWeir = weirParamSpring.value;
    const weirParam = Math.max(0, Math.min(1, weirParamSpring.step(dt)));
    const weirVel = (weirParam - prevWeir) / Math.max(dt, 0.001);
    const weirX = WEIR_MIN_X + weirParam * (WEIR_MAX_X - WEIR_MIN_X);
    desk.weirStone.position.x = weirX;
    desk.weirStone.rotation.z = Math.max(-0.14, Math.min(0.14, -weirVel * 0.04));

    // Properly time-integrated water phase + V14 high-density 96x20 shallow-water sloshing & crystal droplets!
    waterPhase += dt * (0.14 + 0.07 * weirParam);
    hero.waterUniforms.uWaterPhase.value = waterPhase;
    hero.waterUniforms.uWeirX.value = weirX;
    hero.waterUniforms.uDayFactor.value = dayFactor;
    const gyroOffNow = gyro.step(dt);
    weirSplash.step(dt, weirX, weirVel, gyroOffNow.yaw * 0.6, gyroOffNow.pitch * 0.6, dayFactor);
    desk.applySplashWetness(weirSplash.sampleWetness);
    audio.updateWater(
      weirParam * 0.55 + weirSplash.getSplashEnergy() * 0.45,
      Math.abs(weirVel) * 0.40 + weirSplash.getSplashEnergy() * 0.55,
      { x: weirX, y: DESK_Y, z: WEIR_Z }
    );

    // 5. Update City Canyon (Cars, Pedestrians, 3 High-Detail AVs, Sky) + Spatialized AV Sub-Bass Flyby Rumble!
    const avInfo = city.update(dt, time, dayFactor, twilight, wx);
    if (avInfo) {
      audio.updateAvRumble(avInfo.closestAvPos, avInfo.closestAvVelX, avInfo.avProximity);
    }

    const gyroOff = gyroOffNow;
    const zoomScale = camZoomSpring.step(dt);
    const desiredFov = (isPortrait ? 58 : 50) * zoomScale;
    if (Math.abs(desiredFov - lastAppliedFov) > 0.04) {
      lastAppliedFov = desiredFov;
      camera.fov = desiredFov;
      camera.updateProjectionMatrix();
    }

    const target = new THREE.Vector3();
    let activeYaw = 0;
    let activePitch = 0;

    if (walkMode) {
      // Smooth 360° Free-Walk across the 12x12 ft office via bottom-center Joystick or WASD!
      activeYaw = freeYawSpring.step(dt) + gyroOff.yaw;
      activePitch = Math.max(-0.95, Math.min(0.78, freePitchSpring.step(dt) - gyroOff.pitch));

      let moveFwd = -joyVec.y;
      let moveRight = joyVec.x;
      if (heldKeys.has('w')) moveFwd += 1;
      if (heldKeys.has('s')) moveFwd -= 1;
      if (heldKeys.has('d')) moveRight += 1;
      if (heldKeys.has('a')) moveRight -= 1;
      const mLen = Math.hypot(moveFwd, moveRight);
      if (mLen > 0.04) {
        const s = Math.min(1, mLen) * 1.28 * dt;
        const nf = moveFwd / mLen;
        const nr = moveRight / mLen;
        const fwdX = -Math.sin(activeYaw);
        const fwdZ = -Math.cos(activeYaw);
        const rightX = Math.cos(activeYaw);
        const rightZ = -Math.sin(activeYaw);
        walkPosTarget.x += (fwdX * nf + rightX * nr) * s;
        walkPosTarget.z += (fwdZ * nf + rightZ * nr) * s;
        // Clamp cleanly inside 12x12 ft walls
        walkPosTarget.x = Math.max(-1.52, Math.min(1.52, walkPosTarget.x));
        walkPosTarget.z = Math.max(-1.42, Math.min(1.54, walkPosTarget.z));
        // Soft collision push-out around the Resolute granite sitting desk!
        const dxD = walkPosTarget.x;
        const dzD = walkPosTarget.z - DESK_Z;
        if (Math.abs(dxD) < 0.88 && Math.abs(dzD) < 0.50) {
          const penX = 0.88 - Math.abs(dxD);
          const penZ = 0.50 - Math.abs(dzD);
          if (penX < penZ) walkPosTarget.x = Math.sign(dxD || 1) * 0.88;
          else walkPosTarget.z = DESK_Z + Math.sign(dzD || 1) * 0.50;
        }
      }
      walkPos.lerp(walkPosTarget, Math.min(1, dt * 10));
      camera.position.set(walkPos.x, Math.max(0.55, Math.min(1.65, walkPos.y)), walkPos.z);
      target.set(
        camera.position.x - Math.sin(activeYaw) * Math.cos(activePitch),
        camera.position.y + Math.sin(activePitch),
        camera.position.z - Math.cos(activeYaw) * Math.cos(activePitch)
      );
      camera.lookAt(target);
    } else {
      // Uncapped 360° orbit around target (starts aligned with tripod lens, leaves tripod planted when swiping!)
      activeYaw = camYawSpring.step(dt) + gyroOff.yaw;
      activePitch = Math.max(-0.36, Math.min(0.96, camPitchSpring.step(dt) + gyroOff.pitch));
      const dist = camDistSpring.step(dt);
      target.set(camTgtX.step(dt), camTgtY.step(dt), camTgtZ.step(dt));
      camera.position.set(
        Math.max(-1.62, Math.min(1.62, target.x + Math.sin(activeYaw) * Math.cos(activePitch) * dist)),
        Math.max(0.24, Math.min(2.68, target.y + Math.sin(activePitch) * dist)),
        Math.max(-1.58, Math.min(1.62, target.z + Math.cos(activeYaw) * Math.cos(activePitch) * dist))
      );
      camera.lookAt(target);
    }

    const camProf = CAMERA_PROFILES[activeCamId] || CAMERA_PROFILES.camcorder;
    const liveVal = Math.max(0, Math.min(1, liveFeedSpring.step(dt)));
    const ringVal = Math.max(0, Math.min(1, ringLightSpring.step(dt)));

    // V12 Subtle 45th-Floor High-Rise Micro-Vibration & Tactile Tripod Impulse (LIVE TOKYO mode!)
    vibImpulse *= Math.exp(-dt * 9.0);
    if (liveVal > 0.01) {
      const microX = (Math.sin(time * 1.15) * 0.00042 + Math.sin(time * 2.85) * 0.00018) * liveVal;
      const microY = (Math.cos(time * 1.65) * 0.00036 + Math.sin(time * 18.0) * 0.0014 * vibImpulse) * liveVal;
      camera.position.x += microX;
      camera.position.y += microY;
      camera.lookAt(target);
    }

    camera.getWorldDirection(camFwdVec);

    // V13 True 3D HRTF Spatial Audio Listener synced to camera + Bass-Reactive Speaker Woofer!
    audio.updateSpatialListener(camera.position, camFwdVec, camera.up);
    acousticProps.update(time, audio.muted, audio.getBassPulse());

    // V12 Camera-Mounted LED Ring Light (tracks active camera viewpoint & illuminates desk/bonsai/plaque!)
    ringSpotLight.position.copy(camera.position);
    ringTargetPos.copy(camera.position).addScaledVector(camFwdVec, 2.2);
    ringSpotLight.target.position.copy(ringTargetPos);
    ringSpotLight.target.updateMatrixWorld();
    ringSpotLight.intensity = ringVal * (baked ? 6.8 : 9.2);
    ringFillLight.position.copy(camera.position);
    ringFillLight.intensity = ringVal * (baked ? 0.65 : 1.05);

    // Update 140 Airborne Sunlit / Lamp-Lit / Ring-Lit Dust Motes!
    dustUniforms.uTime.value = time;
    dustUniforms.uDayFactor.value = dayFactor;
    dustUniforms.uTwilight.value = twilight;
    dustUniforms.uRingLight.value = ringVal;
    dustUniforms.uCamPos.value.copy(camera.position);
    dustUniforms.uCamFwd.value.copy(camFwdVec);

    tripod.setCameraShape(camProf.shapeId);
    tripod.update(time, camera.position);
    tripod.setRingLight(ringVal);

    office.windowGlassUniforms.uTime.value = time;
    office.windowGlassUniforms.uNightVis.value = Math.max(0.0, nightFactor + twilight * 0.65);
    office.windowGlassUniforms.uRainAmt.value = wx.rain;
    office.windowGlassUniforms.uSnowAmt.value = wx.snow;
    office.windowGlassUniforms.uFogAmt.value = wx.fogDensity;
    office.windowGlassUniforms.uCameraShape.value = camProf.shapeId;
    office.windowGlassUniforms.uRingLight.value = ringVal;
    office.windowGlassUniforms.uReflShift.value.set(
      (camera.position.x - TRIPOD_LENS_POS.x) * 0.35 + Math.sin(activeYaw) * 0.22,
      (camera.position.y - TRIPOD_LENS_POS.y) * 0.35
    );

    // 6. Update Hero Demonstrations & Direct Touch-and-Drag Physics
    inspectSpring.step(dt);
    const cVis = Math.max(0, Math.min(1, clothPresence.step(dt)));
    const fVis = Math.max(0, Math.min(1, ferroPresence.step(dt)));
    const pVis = Math.max(0, Math.min(1, prismPresence.step(dt)));
    const iVis = Math.max(0, Math.min(1, incensePresence.step(dt)));
    const dStr = Math.max(0, Math.min(1, dragStrengthSpring.step(dt)));
    dragDeltaSmoothed.lerp(dragDelta, Math.min(1, dt * 12));

    // V14 Elastic spring-damped cloth pull & propagating release whip-wave!
    clothWaveAge = Math.min(9.0, clothWaveAge + dt);
    const pullK = dragMode === 'hero' ? 110.0 : 145.0;
    const pullD = dragMode === 'hero' ? 16.0 : 9.5; // Lively underdamped elastic snap-back on release!
    clothPullVel.x += ((clothPullTarget.x - clothPullOffset.x) * pullK - clothPullVel.x * pullD) * dt;
    clothPullVel.y += ((clothPullTarget.y - clothPullOffset.y) * pullK - clothPullVel.y * pullD) * dt;
    clothPullVel.z += ((clothPullTarget.z - clothPullOffset.z) * pullK - clothPullVel.z * pullD) * dt;
    clothPullOffset.addScaledVector(clothPullVel, dt);

    // Demo 01: Geometry Video Cloth (V14 Dramatic Helical Twist + Elastic Drag + VAT!)
    hero.clothMesh.visible = cVis > 0.02;
    if (hero.clothMesh.visible && geomVideo.meta) {
      const totalF = geomVideo.meta.frames;
      const exactF = weirParam * (totalF - 1);
      const fA = Math.floor(exactF);
      const fB = Math.min(totalF - 1, fA + 1);
      hero.clothUniforms.uFrameA.value = fA;
      hero.clothUniforms.uFrameB.value = fB;
      hero.clothUniforms.uFrameBlend.value = exactF - fA;
      hero.clothUniforms.uTime.value = time;
      hero.clothUniforms.uOpacity.value = cVis;
      hero.clothMat.opacity = cVis;
      hero.applyFabricFinish(activeFabricFinish);
      hero.clothUniforms.uInspectMode.value = inspectSpring.value;
      hero.clothUniforms.uDayFactor.value = dayFactor;
      hero.clothUniforms.uTwilight.value = twilight;
      hero.clothUniforms.uCloudCover.value = wx.cloudCover;
      hero.clothUniforms.uFabricFinish.value = activeFabricFinish;
      hero.clothUniforms.uDragWorld.value.copy(dragWorld);
      hero.clothUniforms.uDragDelta.value.copy(dragDeltaSmoothed);
      hero.clothUniforms.uDragStrength.value = dStr;
      hero.clothUniforms.uWeirPhase.value = weirParam;
      hero.clothUniforms.uPullOffset.value.copy(clothPullOffset);
      hero.clothUniforms.uWaveAge.value = clothWaveAge;
      if (inspectMode) {
        geomVideo.drawInspectorCanvas(glassUI.pipCanvas, weirParam);
        glassUI.pipFrameEl.textContent = `FRAME ${String(fA).padStart(2, '0')} / ${totalF - 1}`;
      }
    } else if (inspectMode && geomVideo.ready) {
      const fA = Math.floor(weirParam * (geomVideo.meta.frames - 1));
      geomVideo.drawInspectorCanvas(glassUI.pipCanvas, weirParam);
      glassUI.pipFrameEl.textContent = `FRAME ${String(fA).padStart(2, '0')} / ${geomVideo.meta.frames - 1}`;
    }

    // Demo 02: Deep Inky-Black Raymarched Ferrofluid
    hero.ferroMesh.visible = fVis > 0.02;
    if (hero.ferroMesh.visible) {
      hero.ferroUniforms.uTime.value = time;
      hero.ferroUniforms.uFlux.value = weirParam;
      hero.ferroUniforms.uAlpha.value = fVis;
      hero.ferroUniforms.uDayFactor.value = dayFactor;
      hero.ferroUniforms.uTwilight.value = twilight;
      hero.ferroUniforms.uCloudCover.value = wx.cloudCover;
      hero.ferroUniforms.uMagnetWorld.value.copy(dragWorld);
      hero.ferroUniforms.uMagnetStrength.value = dStr;
    }

    // Demo 03: Dual-Pass Refractive Crystal Prism (with tactile rotational inertia!)
    hero.prismGroup.visible = pVis > 0.02;
    if (hero.prismGroup.visible) {
      if (dragMode !== 'hero') {
        prismAngVel.y += (0.28 + 0.35 * weirParam - prismAngVel.y) * Math.min(1, dt * 1.8);
        prismAngVel.x *= Math.exp(-dt * 3.0);
        prismRot.y += prismAngVel.y * dt;
        prismRot.x += prismAngVel.x * dt;
      }
      hero.prismGroup.rotation.copy(prismRot);
      hero.prismGroup.position.y = HERO_CENTER.y + Math.sin(time * 1.2) * 0.012;
      hero.prismGroup.scale.setScalar(pVis);
      hero.prismUniforms.uDispersion.value = weirParam;
      hero.prismUniforms.uAlpha.value = pVis;
      hero.prismUniforms.uDayFactor.value = dayFactor;
      hero.prismUniforms.uTwilight.value = twilight;
    }

    // Demo 04: Burning Sandalwood Incense (15-min live burn + laminar silk ribbons + oxygen ember stoking!)
    hero.incense.update(dt, time, iVis, weirParam, dayFactor, twilight, camera.position);
    if (activeDemoIdx === 3) {
      const incSt = hero.incense.getStatus();
      glassUI.updateIncenseStatus(incSt.remainingSec, incSt.isLit, incSt.emberStoke);
    }

    // 7. V14 ULTRA-FAST HYBRID 3DGS / HDR RENDERING PIPELINE (S26 ULTRA 60-120 FPS READY!)
    frameCounter++;
    const prismWasVis = hero.prismGroup.visible;
    const heroShadowStrength = Math.max(cVis * 0.92, fVis * 0.96, pVis * 0.42, iVis * 0.36);
    const heroShadowRadius = cVis > 0.5 ? 0.27 : (fVis > 0.5 ? 0.21 : (iVis > 0.5 ? 0.20 : 0.16));
    const heroShadowInfo = {
      pos: HERO_CENTER,
      strength: heroShadowStrength,
      radius: heroShadowRadius,
    };

    if (splatReady) {
      // 3DGS Splat Sanctuary handles room reflections & lighting natively in 1 SparkJS draw call!
      splatRoom.update(dayFactor, twilight, wx.lightning, ringVal, heroShadowInfo);
    } else if (v4Ready && camera.position.y > DESK_Y + 0.04) {
      // Fallback V4 Mesh Room: update planar desk reflection (every 2nd frame on mobile; skip 80k needles/moss!)
      const shouldUpdateRefl = !isMobileGPU || (frameCounter % 2 === 0);
      if (shouldUpdateRefl) {
        reflectCamera.fov = camera.fov;
        reflectCamera.aspect = camera.aspect;
        reflectCamera.near = camera.near;
        reflectCamera.far = camera.far;
        reflectCamera.updateProjectionMatrix();
        reflectCamera.position.set(camera.position.x, 2.0 * DESK_Y - camera.position.y, camera.position.z);
        reflectCamera.lookAt(target.x, 2.0 * DESK_Y - target.y, target.z);
        reflectCamera.updateMatrixWorld(true);
        reflectVP.multiplyMatrices(reflectCamera.projectionMatrix, reflectCamera.matrixWorldInverse);

        v4Room.sharedUniforms.uReflectEnabled.value = 0.0;
        v4Room.sharedUniforms.uDeskReflectTex.value = dummyReflectTex;
        v4Room.setDetailFoliageVisible(false);
        hero.waterMesh.visible = false;
        office.windowGlass.visible = false;
        renderer.clippingPlanes = [deskClipPlane];
        renderer.setRenderTarget(deskReflectRT);
        renderer.render(scene, reflectCamera);
        renderer.clippingPlanes = [];
        v4Room.setDetailFoliageVisible(true);
        v4Room.sharedUniforms.uDeskReflectTex.value = deskReflectRT.texture;
      }
      v4Room.update(dayFactor, twilight, wx.lightning, reflectVP, heroShadowInfo);
    }

    // Pass A (Refraction): ONLY render when Crystal Prism or Raindrops need live background refraction!
    // Skipping Pass A during normal Cloth/Ferro/Incense + Clear weather cuts S26 Ultra GPU load in HALF!
    const needRefract = prismWasVis || wx.rain > 0.02 || !isMobileGPU;
    hero.waterUniforms.uHasRefract.value = needRefract ? 1.0 : 0.0;
    if (needRefract) {
      hero.prismGroup.visible = false;
      hero.waterMesh.visible = false;
      office.windowGlass.visible = false;
      renderer.setRenderTarget(refractRT);
      renderer.render(scene, camera);
    }

    // Pass B: Render complete hybrid scene (3DGS Splat Room + Live Hero + Crystal Water + Skyline + AVs!)
    hero.prismGroup.visible = prismWasVis;
    hero.waterMesh.visible = true;
    office.windowGlass.visible = true;
    renderer.setRenderTarget(sceneRT);
    renderer.render(scene, camera);

    // Pass C: V12 Remote Tokyo Live Feed + Physical AE Iris + AgX Filmic Post-Processing -> Screen
    // Meter real scene brightness from view direction (window -Z, frosted hallway +X), solar phase & Ring Light!
    const winLook = Math.max(0, -camFwdVec.z);
    const hallLook = Math.max(0, camFwdVec.x);
    const nearDeskBoost = Math.max(0, 1.0 - camera.position.distanceTo(HERO_CENTER) / 3.2);
    const meteredLum =
      winLook * (dayFactor * 0.56 + twilight * 0.24) * (1.0 - wx.cloudCover * 0.35) +
      hallLook * 0.32 +
      ringVal * (0.48 + 0.34 * nearDeskBoost) +
      wx.lightning * 0.85;
    aeSpring.target = Math.max(0.58, Math.min(1.22, 1.06 / (1.0 + meteredLum * 0.68)));
    const aeVal = aeSpring.step(dt);

    // Night CMOS ISO noise lifts naturally in darkness and cleans up cleanly when Ring Light is ON or in daylight!
    isoSpring.target = Math.max(
      0.12,
      Math.min(1.0, (1.0 - dayFactor * 0.78 - twilight * 0.35) * (1.0 - ringVal * 0.68) - hallLook * 0.22)
    );
    const isoVal = isoSpring.step(dt);

    // Subtle AF micro-hunt when lighting shifts (e.g. Ring Light toggled) in LIVE TOKYO mode
    afHuntPulse *= Math.exp(-dt * 4.5);
    const afOffset = liveVal * afHuntPulse * Math.sin(time * 17.0) * 0.14;

    const L = camProf.lens;
    post.uniforms.uTime.value = time;
    post.uniforms.uNear.value = camera.near;
    post.uniforms.uFar.value = camera.far;
    post.uniforms.uFocusDist.value = Math.max(0.35, focusDistSpring.step(dt) + afOffset);
    post.uniforms.uLensCA.value = L.ca;
    post.uniforms.uLensBloom.value = L.bloom;
    post.uniforms.uAnamorphic.value = L.anamorphic;
    post.uniforms.uLensGrain.value = L.grain;
    post.uniforms.uLensSharpen.value = L.sharpen;
    // In 3DGS Splat mode, splats intentionally skip depthWrite so depth-buffer DoF would read sky distance (100m)
    // and blur the splatted desk/bonsai/bookcase — disable depth-buffer DoF in splat mode for razor-sharp 120FPS clarity!
    post.uniforms.uLensDof.value = splatReady ? 0.0 : L.dof;
    post.uniforms.uLensVig.value = L.vig;
    post.uniforms.uLensWarmth.value = L.warmth;
    post.uniforms.uLiveFeed.value = liveVal;
    post.uniforms.uAutoExposure.value = aeVal;
    post.uniforms.uIsoNoise.value = isoVal;
    post.uniforms.uRingGlare.value = ringVal;
    // Physical AgX base exposure paired with dynamic real-time AE iris multiplier!
    post.uniforms.uLensExposure.value = L.exposure * (1.22 - 0.34 * dayFactor);

    // Refresh live Tokyo Shinjuku JST clock & live AE EV readout on remote camera OSD (~4 Hz)
    osdAccum += dt;
    if (osdAccum >= 0.25 && osdJstEl && osdAeEl) {
      osdAccum = 0;
      const nowUtc = Date.now();
      const jst = new Date(nowUtc + 9 * 3600 * 1000);
      const hh = String(jst.getUTCHours()).padStart(2, '0');
      const mm = String(jst.getUTCMinutes()).padStart(2, '0');
      const ss = String(jst.getUTCSeconds()).padStart(2, '0');
      osdJstEl.textContent = `${hh}:${mm}:${ss} JST`;
      const ev = Math.log2(Math.max(0.25, aeVal));
      osdAeEl.textContent = `AE ${ev >= 0 ? '+' : ''}${ev.toFixed(1)} EV`;
    }

    renderer.setRenderTarget(null);
    renderer.render(post.postScene, post.postCam);

    // 8. Update Etched Glass Pane & 3D-Projected Diegetic Labels (hover-peek in clean camera mode!)
    glassUI.updateContextual(weirParam);
    glassUI.update(dt, isPortrait ? gyroOff.yaw * 3.0 : pointerNdc.x, isPortrait ? gyroOff.pitch * 3.0 : pointerNdc.y);

    desk.stoneMeshes.forEach((m, i) => {
      const p = projectToScreen(new THREE.Vector3(m.position.x, m.position.y + 0.055, m.position.z), camera, vpWidth, vpHeight);
      const el = stoneLabelEls[i];
      if (p) {
        el.style.display = '';
        const cx = Math.max(46, Math.min(vpWidth - 46, p.x));
        el.style.transform = `translate3d(${cx.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
        el.classList.toggle('is-active', i === activeDemoIdx);
        el.classList.toggle('is-peek', hoveredHit?.kind === 'stone' && hoveredHit.index === i);
      } else {
        el.style.display = 'none';
      }
    });

    const cp = projectToScreen(new THREE.Vector3(desk.clockGroup.position.x, desk.clockGroup.position.y + 0.095, desk.clockGroup.position.z), camera, vpWidth, vpHeight);
    if (cp) {
      clockLabelEl.style.display = '';
      clockLabelEl.style.transform = `translate3d(${Math.max(54, Math.min(vpWidth - 54, cp.x)).toFixed(1)}px, ${cp.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      clockReadoutSpan.textContent = formatClock(activeHour);
      clockSubSpan.textContent = clockMode === 'local' ? 'LOCAL · DRAG DIAL' : 'MANUAL · TAP SYNC';
      clockLabelEl.classList.toggle('is-peek', hoveredHit?.kind === 'clock' || dragMode === 'clock');
    } else {
      clockLabelEl.style.display = 'none';
    }

    const bp = projectToScreen(new THREE.Vector3(desk.baroGroup.position.x, desk.baroGroup.position.y + 0.095, desk.baroGroup.position.z), camera, vpWidth, vpHeight);
    if (bp) {
      baroLabelEl.style.display = '';
      baroLabelEl.style.transform = `translate3d(${Math.max(58, Math.min(vpWidth - 58, bp.x)).toFixed(1)}px, ${bp.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      baroReadoutSpan.textContent = `${wx.label} · ${Math.round(wx.pressure)}`;
      baroSubSpan.textContent = weather.mode === 'live' ? 'LIVE GEO · DRAG' : 'BAROMETER · TAP';
      baroLabelEl.classList.toggle('is-peek', hoveredHit?.kind === 'barometer' || dragMode === 'barometer');
    } else {
      baroLabelEl.style.display = 'none';
    }

    const wp = projectToScreen(new THREE.Vector3(weirX, DESK_Y - 0.04, WEIR_Z + 0.11), camera, vpWidth, vpHeight);
    if (wp) {
      weirTag.style.display = '';
      const wy = Math.min(vpHeight - (isPortrait ? 92 : 24), wp.y);
      weirTag.style.transform = `translate3d(${Math.max(76, Math.min(vpWidth - 76, wp.x)).toFixed(1)}px, ${wy.toFixed(1)}px, 0) translate(-50%, 0)`;
      weirTag.classList.toggle('is-dragging', dragMode === 'weir');
      weirTag.classList.toggle('is-peek', hoveredHit?.kind === 'weir' || hoveredHit?.kind === 'water' || dragMode === 'weir');
    } else {
      weirTag.style.display = 'none';
    }
  }

  requestAnimationFrame(animate);
}

bootstrap();
