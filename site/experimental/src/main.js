/**
 * High-Rise Executive Zen Sanctuary — Mobile-First (Galaxy S26 Ultra) & Desktop WebGL2 Engine.
 *
 * Features:
 *  - 3-Pass Linear HDR + True Screen-Space Refraction + Device-Matched Optical Camera Post-Processing
 *  - Panoramic High-Rise City Skyline + Street Traffic + AV Lanes + Nighttime Window Glare &
 *    Camera/Phone-on-Tripod Self-Reflection (auto-detects user phone or toggles HD Camcorder)
 *  - Interactive 3D Executive Desk Clock (drag dial to scrub 24h solar lighting; tap to cycle/sync)
 *  - Subtle Phone Orientation Parallax (DeviceOrientationEvent + permission prompt + auto-calibration)
 */

import {
  createProgram,
  createMeshVAO,
  createRenderPipelineTargets,
  createFullscreenVAO,
  mat4,
  screenToWorldRay,
  intersectRayPlaneY,
  intersectRaySphere,
  projectToScreen,
} from './webgl/glUtils.js';
import {
  createClothGrid,
  createBasaltDeck,
  createWaterChannelMesh,
  createRiverStone,
  createMonolithCore,
  createCrystalPrism,
  createProxyBox,
  createDeskClock,
} from './webgl/meshes.js';
import {
  CITY_SKY_VS,
  CITY_SKY_FS,
  CLOTH_VAT_VS,
  CLOTH_VAT_FS,
  BASALT_VS,
  BASALT_FS,
  WATER_VS,
  WATER_FS,
  STONE_VS,
  STONE_FS,
  MONOLITH_FS,
  FERRO_VS,
  FERRO_FS,
  PRISM_FS,
  MOTES_VS,
  MOTES_FS,
  CLOCK_BODY_FS,
  CLOCK_FACE_FS,
  POST_VS,
  POST_FS,
} from './webgl/shaders.js';
import { GeometryVideoAsset } from './webgl/geomVideo.js';
import { WaterChannelSim } from './sim/waterSim.js';
import { InteractiveStone, Spring1D } from './sim/springPhysics.js';
import { CAMERA_PROFILES, CAMERA_ORDER, detectUserCameraProfile } from './sim/cameraProfiles.js';
import { OrientationParallax } from './sim/orientationParallax.js';
import { GlassPaneController } from './ui/glassPanes.js';
import { DEMOS } from './ui/demos.js';
import { ZenAudioEngine } from './audio/zenAudio.js';

const WEIR_MIN_X = -1.34;
const WEIR_MAX_X = 1.34;
const WEIR_Z = 1.26;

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

async function bootstrap() {
  const canvas = document.getElementById('sanctuary-canvas');
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    alpha: false,
    powerPreference: 'high-performance',
  });
  if (!gl) {
    document.getElementById('fallback-msg').hidden = false;
    return;
  }

  // Compile shader programs
  const progCity = createProgram(gl, CITY_SKY_VS, CITY_SKY_FS);
  const progBasalt = createProgram(gl, BASALT_VS, BASALT_FS);
  const progWater = createProgram(gl, WATER_VS, WATER_FS);
  const progStone = createProgram(gl, STONE_VS, STONE_FS);
  const progCloth = createProgram(gl, CLOTH_VAT_VS, CLOTH_VAT_FS);
  const progMonolith = createProgram(gl, STONE_VS, MONOLITH_FS);
  const progFerro = createProgram(gl, FERRO_VS, FERRO_FS);
  const progPrism = createProgram(gl, STONE_VS, PRISM_FS);
  const progMotes = createProgram(gl, MOTES_VS, MOTES_FS);
  const progClockBody = createProgram(gl, STONE_VS, CLOCK_BODY_FS);
  const progClockFace = createProgram(gl, STONE_VS, CLOCK_FACE_FS);
  const progPost = createProgram(gl, POST_VS, POST_FS);

  // Build procedural meshes
  const fsQuad = createFullscreenVAO(gl);
  const basaltVao = createMeshVAO(gl, createBasaltDeck());
  const waterData = createWaterChannelMesh(96, 24);
  const waterVao = createMeshVAO(gl, waterData);
  const clothVao = createMeshVAO(gl, createClothGrid(64, 64));
  const monolithVao = createMeshVAO(gl, createMonolithCore(0.36, 0.78, 8));
  const prismVao = createMeshVAO(gl, createCrystalPrism(0.34, 1.05, 6));
  const ferroVao = createMeshVAO(gl, createProxyBox(1.85));
  const clockMeshes = createDeskClock(0.20, 0.095, 44);
  const clockBodyVao = createMeshVAO(gl, clockMeshes.body);
  const clockFaceVao = createMeshVAO(gl, clockMeshes.face);

  const MOTE_COUNT = 650;
  const moteSeeds = new Float32Array(MOTE_COUNT * 3);
  for (let i = 0; i < MOTE_COUNT * 3; i++) moteSeeds[i] = Math.random();
  const moteVao = createMeshVAO(gl, { positions: moteSeeds });

  const DESKTOP_STONE_POS = [
    [-1.76, 0.055, -0.84],
    [-2.04, 0.055, -0.16],
    [-1.74, 0.055, 0.52],
    [0.98, 0.055, 0.54],
  ];
  const PORTRAIT_STONE_POS = [
    [-0.90, 0.055, 0.60],
    [-0.30, 0.055, 0.76],
    [0.30, 0.055, 0.76],
    [0.90, 0.055, 0.60],
  ];
  const DESKTOP_CLOCK_POS = [0.92, 0.21, -1.04];
  const PORTRAIT_CLOCK_POS = [0.86, 0.20, -0.78];

  const stones = [
    new InteractiveStone({
      id: 'cloth',
      label: '01 · HEMP VEIL',
      sublabel: 'GEOM VIDEO',
      basePos: [...DESKTOP_STONE_POS[0]],
      radius: 0.23,
      seed: 1.4,
    }),
    new InteractiveStone({
      id: 'ferro',
      label: '02 · FERROFLUID',
      sublabel: 'INKY SDF',
      basePos: [...DESKTOP_STONE_POS[1]],
      radius: 0.23,
      seed: 3.1,
    }),
    new InteractiveStone({
      id: 'prism',
      label: '03 · PRISM',
      sublabel: 'REFRACT',
      basePos: [...DESKTOP_STONE_POS[2]],
      radius: 0.23,
      seed: 5.2,
    }),
    new InteractiveStone({
      id: 'inspect',
      label: '04 · VAT',
      sublabel: '3W×H LUMA',
      basePos: [...DESKTOP_STONE_POS[3]],
      radius: 0.21,
      seed: 7.7,
      isToggle: true,
    }),
  ];

  const stoneVaos = stones.map((s) =>
    createMeshVAO(gl, createRiverStone(s.seed, s.radius, 0.105, s.radius * 0.86))
  );
  const weirStoneVao = createMeshVAO(gl, createRiverStone(9.4, 0.17, 0.105, 0.15));

  // Real-time simulations & UI controllers
  const waterSim = new WaterChannelSim(gl, 128, 32);
  const geomVideo = new GeometryVideoAsset(
    gl,
    new URL('../assets/cloth_geom.mp4', import.meta.url).href,
    new URL('../assets/cloth_geom.json', import.meta.url).href
  );
  const audio = new ZenAudioEngine();
  const gyro = new OrientationParallax();

  let activeFabricFinish = 0;
  const glassUI = new GlassPaneController({
    onFabricChange: (finishId) => {
      activeFabricFinish = finishId;
      audio.init();
      audio.playHoverPing();
    },
  });

  // Device-aware camera profile (auto-detects user phone or defaults to HD Camcorder)
  let detectedCamInfo = { detectedId: 'camcorder', isPhone: false, detectedModelLabel: 'HD CAMCORDER' };
  let activeCamId = 'camcorder';
  const camBtn = document.getElementById('btn-camera');

  function updateCamButton() {
    const prof = CAMERA_PROFILES[activeCamId] || CAMERA_PROFILES.camcorder;
    const isDetectedPhone = detectedCamInfo.isPhone && activeCamId === detectedCamInfo.detectedId;
    camBtn.textContent = isDetectedPhone ? `CAM: ${detectedCamInfo.detectedModelLabel}` : `CAM: ${prof.shortLabel}`;
    camBtn.title = `${prof.label} — ${prof.desc}. Click to switch camera/camcorder.`;
    camBtn.classList.toggle('is-active', activeCamId !== 'camcorder');
  }

  detectUserCameraProfile().then((info) => {
    detectedCamInfo = info;
    activeCamId = info.detectedId;
    updateCamButton();
    // Show subtle motion parallax permission prompt on mobile phones
    if (info.isPhone && gyro.supported) {
      const promptEl = document.getElementById('motion-prompt');
      if (promptEl) promptEl.hidden = false;
    }
  });
  updateCamButton();

  camBtn.addEventListener('click', () => {
    audio.init();
    // Always allow cycling across all 3 phone models + HD Camcorder (default initialized to detected device!)
    const idx = CAMERA_ORDER.indexOf(activeCamId);
    activeCamId = CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length];
    updateCamButton();
    audio.playHoverPing();
  });

  // Motion Parallax permission modal & HUD toggle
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
  if (gyroHudBtn) {
    gyroHudBtn.addEventListener('click', toggleGyro);
  }

  // Interactive 3D Desk Clock state (replaces abstract HUD time button!)
  let clockPos = [...DESKTOP_CLOCK_POS];
  let clockMode = 'local'; // 'local' | 'manual'
  let clockPresetIdx = 0;
  let manualHour = getLocalHour();
  const clockHourSpring = new Spring1D(manualHour, 60, 15);
  const clockHoverSpring = new Spring1D(0, 140, 18);
  let clockHovered = false;
  let clockDragging = false;
  let clockDragMoved = false;
  let lastTickHourStep = Math.floor(manualHour * 4);

  const daySpring = new Spring1D(0, 35, 11);
  const twilightSpring = new Spring1D(0, 35, 11);
  const nightSpring = new Spring1D(1, 35, 11);

  {
    const initSolar = computeSolarFactors(manualHour);
    daySpring.value = daySpring.target = initSolar.dayFactor;
    twilightSpring.value = twilightSpring.target = initSolar.twilight;
    nightSpring.value = nightSpring.target = initSolar.nightFactor;
  }

  // Demo & Weir state
  let activeDemoIdx = 0;
  let inspectMode = false;
  const inspectSpring = new Spring1D(0, 120, 18);
  const clothPresence = new Spring1D(1, 90, 16);
  const ferroPresence = new Spring1D(0, 90, 16);
  const prismPresence = new Spring1D(0, 90, 16);
  let pulseTime = 2.0;

  const weirParamSpring = new Spring1D(DEMOS[0].defaultParam, 150, 20);
  const weirHoverSpring = new Spring1D(0, 140, 18);
  let weirDragging = false;
  let weirHovered = false;
  let autoPlayFlow = false;

  // Camera state
  const camYawSpring = new Spring1D(0.0, 65, 14);
  const camPitchSpring = new Spring1D(0.38, 65, 14);
  const camDistSpring = new Spring1D(4.95, 65, 14);
  let orbiting = false;
  let lastPointer = { x: 0, y: 0 };
  let pointerNdc = { x: 0, y: 0 };
  let cursorWorld = [0, 0.78, 0];
  const cursorInfluence = new Spring1D(0, 90, 14);

  // Diegetic 3D-projected labels
  const labelsContainer = document.getElementById('stone-labels');
  const labelEls = stones.map((st, idx) => {
    const btn = document.createElement('button');
    btn.className = 'stone-label';
    btn.type = 'button';
    btn.innerHTML = `<span class="sl-main">${st.label}</span><span class="sl-sub">${st.sublabel}</span>`;
    btn.setAttribute('aria-label', `${st.label} (${st.sublabel})`);
    btn.addEventListener('click', () => activateStone(idx));
    labelsContainer.appendChild(btn);
    return btn;
  });

  // Diegetic Desk Clock label (shows live HH:MM + click to cycle / drag dial hint)
  const clockLabelEl = document.createElement('button');
  clockLabelEl.className = 'stone-label clock-label';
  clockLabelEl.type = 'button';
  clockLabelEl.innerHTML = `<span class="sl-main" id="clock-readout">22:00</span><span class="sl-sub" id="clock-sub">LOCAL · DRAG DIAL</span>`;
  clockLabelEl.setAttribute('aria-label', 'Desk clock — click to cycle time of day or drag 3D clock dial');
  clockLabelEl.addEventListener('click', () => cycleClockPreset());
  labelsContainer.appendChild(clockLabelEl);
  const clockReadoutSpan = clockLabelEl.querySelector('#clock-readout');
  const clockSubSpan = clockLabelEl.querySelector('#clock-sub');

  const weirTag = document.createElement('div');
  weirTag.className = 'weir-tag';
  weirTag.innerHTML = `<span>DRAG STONE WEIR</span>`;
  labelsContainer.appendChild(weirTag);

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
    if (navigator.vibrate) navigator.vibrate(6);
  }

  // HUD controls
  const fpsEl = document.getElementById('hud-fps');
  const vatStatusEl = document.getElementById('hud-vat-status');
  const soundBtn = document.getElementById('btn-sound');
  const paneBtn = document.getElementById('btn-pane');
  const autoBtn = document.getElementById('btn-autoplay');

  soundBtn.addEventListener('click', () => {
    audio.init();
    audio.setMuted(!audio.muted);
    soundBtn.textContent = audio.muted ? 'SOUND: OFF' : 'SOUND: ON';
    soundBtn.classList.toggle('is-active', !audio.muted);
  });

  paneBtn.addEventListener('click', () => {
    audio.init();
    if (isPortrait) {
      glassUI.setMobileExpanded(!glassUI.mobileExpanded);
    } else {
      glassUI.setVisible(!glassUI.visible);
      paneBtn.textContent = glassUI.visible ? 'GLASS: OPEN' : 'GLASS: STOWED';
      paneBtn.classList.toggle('is-active', glassUI.visible);
    }
    audio.playGlassSlide();
  });

  autoBtn.addEventListener('click', () => {
    audio.init();
    autoPlayFlow = !autoPlayFlow;
    autoBtn.textContent = autoPlayFlow ? 'FLOW: AUTO' : 'FLOW: MANUAL';
    autoBtn.classList.toggle('is-active', autoPlayFlow);
  });

  function selectDemo(idx, withAudio = true) {
    activeDemoIdx = idx;
    const demo = DEMOS[idx];
    stones.forEach((s, i) => {
      if (!s.isToggle) s.active = i === idx;
    });
    clothPresence.target = idx === 0 ? 1.0 : 0.0;
    ferroPresence.target = idx === 1 ? 1.0 : 0.0;
    prismPresence.target = idx === 2 ? 1.0 : 0.0;
    weirParamSpring.target = demo.defaultParam;
    pulseTime = 0.0;

    waterSim.addRipple(0.5, 0.5, 0.36, 4.2);
    glassUI.presentDemo(demo, demo.defaultParam);

    if (withAudio) {
      if (navigator.vibrate) navigator.vibrate(8);
      audio.playStoneClick(idx);
      audio.playGlassSlide();
    }
  }

  function activateStone(idx) {
    audio.init();
    const stone = stones[idx];
    stone.press();
    if (stone.isToggle) {
      inspectMode = !inspectMode;
      stone.active = inspectMode;
      inspectSpring.target = inspectMode ? 1.0 : 0.0;
      glassUI.setInspectVisible(inspectMode);
      if (navigator.vibrate) navigator.vibrate(6);
      audio.playStoneClick(3);
      waterSim.addRipple(0.75, 0.45, 0.28, 3.6);
    } else {
      selectDemo(idx, true);
    }
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === '1') activateStone(0);
    else if (e.key === '2') activateStone(1);
    else if (e.key === '3') activateStone(2);
    else if (e.key === '4') activateStone(3);
    else if (e.key === 'ArrowRight') {
      autoPlayFlow = false;
      weirParamSpring.target = Math.min(1, weirParamSpring.target + 0.06);
    } else if (e.key === 'ArrowLeft') {
      autoPlayFlow = false;
      weirParamSpring.target = Math.max(0, weirParamSpring.target - 0.06);
    } else if (e.key.toLowerCase() === 't') {
      cycleClockPreset();
    } else if (e.key.toLowerCase() === 'c') {
      camBtn.click();
    } else if (e.key.toLowerCase() === 'g') {
      paneBtn.click();
    }
  });

  geomVideo
    .load((loaded, total) => {
      vatStatusEl.textContent =
        loaded >= total ? `VAT: 80 KB MP4 · ${total}/${total}` : `VAT: ${loaded}/${total}`;
    })
    .then(() => {
      if (geomVideo.meta) {
        const kb = (geomVideo.meta.compressedBytes / 1024).toFixed(1);
        vatStatusEl.textContent = `VAT: ${kb} KB MP4 (${geomVideo.meta.compressionRatio}×)`;
      }
    });

  // Responsive viewport + HDR offscreen pipeline targets (up to DPR 2.5 for Galaxy S26 Ultra!)
  let vpWidth = 1, vpHeight = 1, dpr = 1;
  let isPortrait = false;
  let targets = null;

  function applyResponsiveLayout() {
    isPortrait = vpHeight > vpWidth || vpWidth <= 860;
    glassUI.setLayoutMode(isPortrait);

    const layoutPos = isPortrait ? PORTRAIT_STONE_POS : DESKTOP_STONE_POS;
    stones.forEach((s, i) => {
      s.basePos[0] = layoutPos[i][0];
      s.basePos[1] = layoutPos[i][1];
      s.basePos[2] = layoutPos[i][2];
    });
    clockPos = isPortrait ? [...PORTRAIT_CLOCK_POS] : [...DESKTOP_CLOCK_POS];

    if (isPortrait) {
      camYawSpring.target = 0.0;
      camPitchSpring.target = 0.34;
      camDistSpring.target = 6.15;
    } else {
      camYawSpring.target = 0.04;
      camPitchSpring.target = 0.37;
      camDistSpring.target = 4.68;
    }
  }

  function resize() {
    // Crisp high-DPI up to 2.0x on desktop and 2.5x on high-DPI mobile screens
    dpr = Math.min(window.devicePixelRatio || 1, window.innerWidth <= 860 ? 2.5 : 2.0);
    vpWidth = window.innerWidth;
    vpHeight = window.innerHeight;
    const w = Math.max(1, Math.floor(vpWidth * dpr));
    const h = Math.max(1, Math.floor(vpHeight * dpr));
    canvas.width = w;
    canvas.height = h;
    if (targets) targets.dispose();
    targets = createRenderPipelineTargets(gl, w, h);
    applyResponsiveLayout();
  }
  window.addEventListener('resize', resize);
  resize();

  selectDemo(0, false);

  const projMat = mat4.create();
  const viewMat = mat4.create();
  const viewProj = mat4.create();
  const invViewProj = mat4.create();
  const modelMat = mat4.create();
  let eyePos = [0, 2.2, 4.8];

  function getWeirWorldPos() {
    const x = WEIR_MIN_X + weirParamSpring.value * (WEIR_MAX_X - WEIR_MIN_X);
    const u = (x - waterData.bounds.minX) / (waterData.bounds.maxX - waterData.bounds.minX);
    const waveH = waterSim.sampleHeightAt(u, 0.5) * 0.024;
    return [x, -0.025 + waveH + weirHoverSpring.value * 0.030, WEIR_Z];
  }

  function updatePicking(clientX, clientY) {
    pointerNdc.x = (clientX / vpWidth) * 2 - 1;
    pointerNdc.y = -(clientY / vpHeight) * 2 + 1;
    const ray = screenToWorldRay(pointerNdc.x, pointerNdc.y, invViewProj, eyePos);

    const planeHit = intersectRayPlaneY(ray, 0.78);
    if (planeHit) {
      cursorWorld[0] += (planeHit[0] - cursorWorld[0]) * 0.35;
      cursorWorld[1] = 0.78;
      cursorWorld[2] += (planeHit[2] - cursorWorld[2]) * 0.35;
      cursorInfluence.target = 1.0;
    }

    const hitPad = isPortrait ? 1.35 : 1.15;
    const wPos = getWeirWorldPos();
    const hitWeir = !clockDragging && intersectRaySphere(ray, wPos, 0.25 * hitPad) >= 0;
    weirHovered = hitWeir;

    const hitClock = !weirDragging && intersectRaySphere(ray, clockPos, 0.26 * hitPad) >= 0;
    if (hitClock && !clockHovered) audio.playHoverPing();
    clockHovered = hitClock;

    let anyStoneHover = false;
    for (let i = 0; i < stones.length; i++) {
      const s = stones[i];
      const wasHover = s.hover;
      const hit =
        !weirDragging &&
        !clockDragging &&
        !hitClock &&
        intersectRaySphere(ray, s.getWorldPos(), s.radius * hitPad) >= 0;
      s.hover = hit;
      if (hit) anyStoneHover = true;
      if (hit && !wasHover) audio.playHoverPing();
    }

    canvas.style.cursor =
      weirDragging || clockDragging
        ? 'grabbing'
        : hitWeir || hitClock
          ? 'grab'
          : anyStoneHover
            ? 'pointer'
            : orbiting
              ? 'grabbing'
              : 'default';
    return ray;
  }

  canvas.addEventListener('pointerdown', (e) => {
    audio.init();
    lastPointer.x = e.clientX;
    lastPointer.y = e.clientY;
    const ray = updatePicking(e.clientX, e.clientY);

    // 1. Grab / tap interactive 3D Desk Clock?
    if (clockHovered) {
      clockDragging = true;
      clockDragMoved = false;
      canvas.setPointerCapture(e.pointerId);
      audio.playClockTick();
      return;
    }

    // 2. Grab Weir Stone?
    if (weirHovered) {
      weirDragging = true;
      autoPlayFlow = false;
      autoBtn.textContent = 'FLOW: MANUAL';
      autoBtn.classList.remove('is-active');
      canvas.setPointerCapture(e.pointerId);
      audio.playStoneClick(1);
      return;
    }

    // 3. Tap any of the 4 River Stones?
    for (let i = 0; i < stones.length; i++) {
      if (stones[i].hover) {
        activateStone(i);
        return;
      }
    }

    // 4. Tap inside water channel?
    const waterHit = intersectRayPlaneY(ray, -0.045);
    if (
      waterHit &&
      waterHit[0] >= waterData.bounds.minX &&
      waterHit[0] <= waterData.bounds.maxX &&
      waterHit[2] >= waterData.bounds.minZ - 0.08 &&
      waterHit[2] <= waterData.bounds.maxZ + 0.08
    ) {
      const u = (waterHit[0] - waterData.bounds.minX) / (waterData.bounds.maxX - waterData.bounds.minX);
      const v = Math.max(0.05, Math.min(0.95, (waterHit[2] - waterData.bounds.minZ) / (waterData.bounds.maxZ - waterData.bounds.minZ)));
      waterSim.addRipple(u, v, 0.45, 3.8);
      weirDragging = true;
      autoPlayFlow = false;
      autoBtn.textContent = 'FLOW: MANUAL';
      autoBtn.classList.remove('is-active');
      const clampedX = Math.max(WEIR_MIN_X, Math.min(WEIR_MAX_X, waterHit[0]));
      weirParamSpring.target = (clampedX - WEIR_MIN_X) / (WEIR_MAX_X - WEIR_MIN_X);
      canvas.setPointerCapture(e.pointerId);
      return;
    }

    // 5. Orbit camera gently
    orbiting = true;
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener('pointermove', (e) => {
    const dx = e.clientX - lastPointer.x;
    const dy = e.clientY - lastPointer.y;
    lastPointer.x = e.clientX;
    lastPointer.y = e.clientY;
    const ray = updatePicking(e.clientX, e.clientY);

    if (clockDragging) {
      if (Math.abs(dx) + Math.abs(dy) > 2) {
        clockDragMoved = true;
        clockMode = 'manual';
        // Scrub 24-hour sun/moon cycle smoothly by dragging across the clock dial
        manualHour = (((manualHour + (dx - dy * 0.4) * 0.045) % 24) + 24) % 24;
        clockHourSpring.target = manualHour;
        const stepQuarter = Math.floor(manualHour * 4);
        if (stepQuarter !== lastTickHourStep) {
          lastTickHourStep = stepQuarter;
          audio.playClockTick();
        }
      }
      return;
    }

    if (weirDragging) {
      const hit = intersectRayPlaneY(ray, -0.04);
      if (hit) {
        const clampedX = Math.max(WEIR_MIN_X, Math.min(WEIR_MAX_X, hit[0]));
        weirParamSpring.target = (clampedX - WEIR_MIN_X) / (WEIR_MAX_X - WEIR_MIN_X);
      }
      return;
    }

    if (orbiting) {
      camYawSpring.target = Math.max(-0.55, Math.min(0.55, camYawSpring.target - dx * 0.0045));
      camPitchSpring.target = Math.max(0.18, Math.min(0.78, camPitchSpring.target + dy * 0.0038));
    } else {
      const waterHit = intersectRayPlaneY(ray, -0.045);
      if (
        waterHit &&
        waterHit[0] >= waterData.bounds.minX &&
        waterHit[0] <= waterData.bounds.maxX &&
        waterHit[2] >= waterData.bounds.minZ &&
        waterHit[2] <= waterData.bounds.maxZ
      ) {
        const u = (waterHit[0] - waterData.bounds.minX) / (waterData.bounds.maxX - waterData.bounds.minX);
        const v = (waterHit[2] - waterData.bounds.minZ) / (waterData.bounds.maxZ - waterData.bounds.minZ);
        waterSim.addRipple(u, v, 0.12, 2.6);
      }
    }
  });

  window.addEventListener('pointerup', () => {
    if (clockDragging && !clockDragMoved) {
      cycleClockPreset();
    }
    clockDragging = false;
    weirDragging = false;
    orbiting = false;
  });

  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      camDistSpring.target = Math.max(3.5, Math.min(6.4, camDistSpring.target + e.deltaY * 0.0022));
    },
    { passive: false }
  );

  let lastTime = performance.now();
  let fpsAccum = 0, fpsFrames = 0;

  function drawMesh(mesh) {
    gl.bindVertexArray(mesh.vao);
    if (mesh.indexType !== null) {
      gl.drawElements(gl.TRIANGLES, mesh.count, mesh.indexType, 0);
    } else {
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    }
  }

  function frame(now) {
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

    // Update interactive desk clock & live solar lighting springs
    if (clockMode === 'local') {
      manualHour = getLocalHour();
      clockHourSpring.target = manualHour;
    }
    // Shortest-arc wrap when scrubbing across midnight
    let diffH = clockHourSpring.target - clockHourSpring.value;
    if (diffH > 12) clockHourSpring.value += 24;
    if (diffH < -12) clockHourSpring.value -= 24;
    const activeHour = ((clockHourSpring.step(dt) % 24) + 24) % 24;

    clockHoverSpring.target = clockHovered || clockDragging ? 1.0 : 0.0;
    clockHoverSpring.step(dt);

    const solar = computeSolarFactors(activeHour);
    daySpring.target = solar.dayFactor;
    twilightSpring.target = solar.twilight;
    nightSpring.target = solar.nightFactor;
    const dayFactor = Math.max(0, Math.min(1, daySpring.step(dt)));
    const twilight = Math.max(0, Math.min(1, twilightSpring.step(dt)));
    const nightFactor = Math.max(0, Math.min(1, nightSpring.step(dt)));

    if (autoPlayFlow && !weirDragging) {
      weirParamSpring.target = 0.5 + 0.46 * Math.sin(time * 0.32);
    }

    const prevWeir = weirParamSpring.value;
    const weirParam = Math.max(0, Math.min(1, weirParamSpring.step(dt)));
    const weirVel = (weirParam - prevWeir) / Math.max(dt, 0.001);
    weirHoverSpring.target = weirHovered || weirDragging ? 1.0 : 0.0;
    weirHoverSpring.step(dt);

    const weirX = WEIR_MIN_X + weirParam * (WEIR_MAX_X - WEIR_MIN_X);
    const weirU = (weirX - waterData.bounds.minX) / (waterData.bounds.maxX - waterData.bounds.minX);
    waterSim.step(weirU, weirVel, time, dt);
    audio.updateWater(weirParam * 0.65, Math.abs(weirVel) * 0.5);

    stones.forEach((s) => s.update(dt, time));
    inspectSpring.step(dt);
    clothPresence.step(dt);
    ferroPresence.step(dt);
    prismPresence.step(dt);
    cursorInfluence.step(dt);
    pulseTime += dt;

    // Subtle phone orientation parallax
    const gyroOffset = gyro.step(dt);

    glassUI.updateContextual(weirParam);
    glassUI.update(
      dt,
      isPortrait ? gyroOffset.yaw * 3.0 : pointerNdc.x,
      isPortrait ? gyroOffset.pitch * 3.0 : pointerNdc.y
    );

    const yaw = camYawSpring.step(dt) + gyroOffset.yaw + (isPortrait ? 0 : pointerNdc.x * 0.04);
    const pitch = Math.max(0.16, Math.min(0.82, camPitchSpring.step(dt) + gyroOffset.pitch - (isPortrait ? 0 : pointerNdc.y * 0.025)));
    const dist = camDistSpring.step(dt);
    const target = isPortrait ? [0.0, 0.56, -0.20] : [0.34, 0.52, 0.08];
    const fovDeg = isPortrait ? 50 : 38;

    eyePos = [
      target[0] + Math.sin(yaw) * Math.cos(pitch) * dist,
      target[1] + Math.sin(pitch) * dist,
      target[2] + Math.cos(yaw) * Math.cos(pitch) * dist,
    ];

    mat4.perspective(projMat, (fovDeg * Math.PI) / 180, vpWidth / vpHeight, 0.1, 60.0);
    mat4.lookAt(viewMat, eyePos, target, [0, 1, 0]);
    mat4.multiply(viewProj, projMat, viewMat);
    mat4.invert(invViewProj, viewProj);

    const demo = DEMOS[activeDemoIdx];
    const activeStonePos = stones[activeDemoIdx].basePos;
    const camProf = CAMERA_PROFILES[activeCamId] || CAMERA_PROFILES.camcorder;

    /* ========================================================================
     * PASS 1: OPAQUE SCENE -> HDR OFFSCREEN FBO (Early-Z Order: Desk/Objects FIRST, City Sky LAST!)
     * ======================================================================== */
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets.sceneFbo);
    gl.viewport(0, 0, targets.width, targets.height);
    gl.clearColor(0.01, 0.012, 0.018, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    // 1A. Executive Charcoal Basalt Desk (fills depth buffer for Early-Z sky rejection!)
    gl.useProgram(progBasalt.program);
    gl.uniformMatrix4fv(progBasalt.uniforms.uViewProj, false, viewProj);
    gl.uniform3fv(progBasalt.uniforms.uEyePos, eyePos);
    gl.uniform1f(progBasalt.uniforms.uTime, time);
    gl.uniform1f(progBasalt.uniforms.uDayFactor, dayFactor);
    gl.uniform1f(progBasalt.uniforms.uTwilight, twilight);
    gl.uniform1f(progBasalt.uniforms.uWeirX, weirX);
    gl.uniform1f(progBasalt.uniforms.uWeirParam, weirParam);
    gl.uniform3fv(progBasalt.uniforms.uActiveStonePos, activeStonePos);
    gl.uniform1f(progBasalt.uniforms.uPulseTime, pulseTime);
    gl.uniform1f(progBasalt.uniforms.uCenterShadowRadius, demo.shadowRadius);
    const flatStonePos = new Float32Array(12);
    stones.forEach((s, i) => {
      flatStonePos[i * 3] = s.basePos[0];
      flatStonePos[i * 3 + 1] = s.basePos[1];
      flatStonePos[i * 3 + 2] = s.basePos[2];
    });
    gl.uniform3fv(progBasalt.uniforms.uStonePositions, flatStonePos);
    gl.uniform3fv(progBasalt.uniforms.uClockPos, clockPos);
    drawMesh(basaltVao);

    // 1C. Natural Dark River Stones + Weir Stone
    gl.useProgram(progStone.program);
    gl.uniformMatrix4fv(progStone.uniforms.uViewProj, false, viewProj);
    gl.uniform3fv(progStone.uniforms.uEyePos, eyePos);
    gl.uniform1f(progStone.uniforms.uDayFactor, dayFactor);
    gl.uniform1f(progStone.uniforms.uTwilight, twilight);
    gl.uniform1f(progStone.uniforms.uTime, time);

    stones.forEach((s, i) => {
      const wp = s.getWorldPos();
      mat4.fromTranslationRotationScale(modelMat, wp, [s.tiltX.value, s.spin, s.tiltZ.value], [1, 1, 1]);
      gl.uniformMatrix4fv(progStone.uniforms.uModel, false, modelMat);
      gl.uniform1f(progStone.uniforms.uHover, s.hoverGlow.value);
      gl.uniform1f(progStone.uniforms.uActive, s.activeGlow.value);
      gl.uniform1f(progStone.uniforms.uWetLine, -0.05);
      drawMesh(stoneVaos[i]);
    });

    const weirPos = getWeirWorldPos();
    const weirRoll = Math.max(-0.18, Math.min(0.18, -weirVel * 0.06));
    mat4.fromTranslationRotationScale(modelMat, weirPos, [0.04, 0.35, weirRoll], [1, 1, 1]);
    gl.uniformMatrix4fv(progStone.uniforms.uModel, false, modelMat);
    gl.uniform1f(progStone.uniforms.uHover, weirHoverSpring.value);
    gl.uniform1f(progStone.uniforms.uActive, weirDragging ? 1.0 : 0.40);
    gl.uniform1f(progStone.uniforms.uWetLine, 0.02);
    drawMesh(weirStoneVao);

    // 1D. Interactive 3D Executive Desk Clock (angled ergonomically toward camera!)
    const clockYaw = isPortrait ? -0.28 : -0.34;
    const clockTilt = -0.34; // Tilted slightly upward for clean dial readability
    mat4.fromTranslationRotationScale(
      modelMat,
      [clockPos[0], clockPos[1] + clockHoverSpring.value * 0.018, clockPos[2]],
      [clockTilt, clockYaw, 0],
      [1, 1, 1]
    );
    gl.useProgram(progClockBody.program);
    gl.uniformMatrix4fv(progClockBody.uniforms.uViewProj, false, viewProj);
    gl.uniformMatrix4fv(progClockBody.uniforms.uModel, false, modelMat);
    gl.uniform3fv(progClockBody.uniforms.uEyePos, eyePos);
    gl.uniform1f(progClockBody.uniforms.uHover, clockHoverSpring.value);
    gl.uniform1f(progClockBody.uniforms.uDragging, clockDragging ? 1.0 : 0.0);
    gl.uniform1f(progClockBody.uniforms.uDayFactor, dayFactor);
    gl.uniform1f(progClockBody.uniforms.uTwilight, twilight);
    drawMesh(clockBodyVao);

    gl.useProgram(progClockFace.program);
    gl.uniformMatrix4fv(progClockFace.uniforms.uViewProj, false, viewProj);
    gl.uniformMatrix4fv(progClockFace.uniforms.uModel, false, modelMat);
    gl.uniform3fv(progClockFace.uniforms.uEyePos, eyePos);
    gl.uniform1f(progClockFace.uniforms.uClockHour, activeHour);
    gl.uniform1f(progClockFace.uniforms.uHover, clockHoverSpring.value);
    gl.uniform1f(progClockFace.uniforms.uDragging, clockDragging ? 1.0 : 0.0);
    gl.uniform1f(progClockFace.uniforms.uDayFactor, dayFactor);
    gl.uniform1f(progClockFace.uniforms.uTwilight, twilight);
    drawMesh(clockFaceVao);

    // 1E. High-Rise City Vista + Nighttime Window Glare + Tripod Self-Reflection
    // Drawn AFTER opaque desk/stones/clock so hardware Early-Z skips ~60% of skyline pixels,
    // and BEFORE blended cloth/ferrofluid so demo crossfades blend cleanly over the skyline!
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.disable(gl.BLEND);
    gl.useProgram(progCity.program);
    gl.uniformMatrix4fv(progCity.uniforms.uInvViewProj, false, invViewProj);
    gl.uniform3fv(progCity.uniforms.uEyePos, eyePos);
    gl.uniform1f(progCity.uniforms.uTime, time);
    gl.uniform1f(progCity.uniforms.uDayFactor, dayFactor);
    gl.uniform1f(progCity.uniforms.uTwilight, twilight);
    gl.uniform1f(progCity.uniforms.uNightFactor, nightFactor);
    gl.uniform1i(progCity.uniforms.uCameraShape, camProf.shapeId);
    gl.uniform2f(progCity.uniforms.uReflOffset, yaw, pitch - 0.36);
    gl.bindVertexArray(fsQuad.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);

    // 1E. Demo I — Obsidian Monolith + Geometry Video Fabric
    if (clothPresence.value > 0.02) {
      const reveal = Math.max(0, Math.min(1, (weirParam - 0.35) / 0.65));
      gl.useProgram(progMonolith.program);
      const mScale = clothPresence.value * 0.68;
      mat4.fromTranslationRotationScale(
        modelMat,
        [0.0, 0.05 + Math.sin(time * 1.1) * 0.010, -0.18],
        [0, time * 0.20, 0],
        [mScale, clothPresence.value * 0.74, mScale]
      );
      gl.uniformMatrix4fv(progMonolith.uniforms.uViewProj, false, viewProj);
      gl.uniformMatrix4fv(progMonolith.uniforms.uModel, false, modelMat);
      gl.uniform3fv(progMonolith.uniforms.uEyePos, eyePos);
      gl.uniform1f(progMonolith.uniforms.uTime, time);
      gl.uniform1f(progMonolith.uniforms.uReveal, reveal);
      gl.uniform1f(progMonolith.uniforms.uDayFactor, dayFactor);
      gl.uniform1f(progMonolith.uniforms.uTwilight, twilight);
      drawMesh(monolithVao);

      if (geomVideo.ready && geomVideo.meta) {
        const totalF = geomVideo.meta.frames;
        const exactF = weirParam * (totalF - 1);
        const fA = Math.floor(exactF);
        const fB = Math.min(totalF - 1, fA + 1);
        const blend = exactF - fA;

        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.useProgram(progCloth.program);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, geomVideo.texture);
        gl.uniform1i(progCloth.uniforms.uGeomFrames, 0);
        gl.uniformMatrix4fv(progCloth.uniforms.uViewProj, false, viewProj);
        gl.uniform1f(progCloth.uniforms.uFrameA, fA);
        gl.uniform1f(progCloth.uniforms.uFrameB, fB);
        gl.uniform1f(progCloth.uniforms.uFrameBlend, blend);
        gl.uniform3fv(progCloth.uniforms.uBoundsMin, geomVideo.meta.boundsMin);
        gl.uniform3fv(progCloth.uniforms.uBoundsMax, geomVideo.meta.boundsMax);
        gl.uniform2f(progCloth.uniforms.uGridSize, geomVideo.meta.width, geomVideo.meta.height);
        gl.uniform1f(progCloth.uniforms.uTime, time);
        gl.uniform3fv(progCloth.uniforms.uCursorWorld, cursorWorld);
        gl.uniform1f(progCloth.uniforms.uCursorInfluence, cursorInfluence.value);
        gl.uniform1f(progCloth.uniforms.uClothScale, 0.72);
        gl.uniform3f(progCloth.uniforms.uClothOffset, 0.0, 0.095, -0.18);
        gl.uniform3fv(progCloth.uniforms.uEyePos, eyePos);
        gl.uniform1f(progCloth.uniforms.uOpacity, clothPresence.value);
        gl.uniform1f(progCloth.uniforms.uInspectMode, inspectSpring.value);
        gl.uniform1f(progCloth.uniforms.uDayFactor, dayFactor);
        gl.uniform1f(progCloth.uniforms.uTwilight, twilight);
        gl.uniform1i(progCloth.uniforms.uFabricFinish, activeFabricFinish);
        drawMesh(clothVao);
        gl.disable(gl.BLEND);

        if (inspectMode) {
          geomVideo.drawInspectorCanvas(glassUI.pipCanvas, weirParam);
          glassUI.pipFrameEl.textContent = `FRAME ${String(fA).padStart(2, '0')} / ${totalF - 1}`;
        }
      }
    } else if (inspectMode && geomVideo.ready) {
      geomVideo.drawInspectorCanvas(glassUI.pipCanvas, weirParam);
      const fA = Math.floor(weirParam * (geomVideo.meta.frames - 1));
      glassUI.pipFrameEl.textContent = `FRAME ${String(fA).padStart(2, '0')} / ${geomVideo.meta.frames - 1}`;
    }

    // 1F. Demo II — Deep Inky-Black Raymarched Ferrofluid
    if (ferroPresence.value > 0.02) {
      gl.enable(gl.BLEND);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(progFerro.program);
      gl.uniformMatrix4fv(progFerro.uniforms.uViewProj, false, viewProj);
      gl.uniform3fv(progFerro.uniforms.uEyePos, eyePos);
      gl.uniform3f(progFerro.uniforms.uCenter, 0.0, 0.84 + Math.sin(time * 1.2) * 0.025, -0.18);
      gl.uniform1f(progFerro.uniforms.uTime, time);
      gl.uniform1f(progFerro.uniforms.uParam, weirParam);
      gl.uniform3fv(progFerro.uniforms.uCursorWorld, cursorWorld);
      gl.uniform1f(progFerro.uniforms.uAlpha, ferroPresence.value);
      gl.uniform1f(progFerro.uniforms.uDayFactor, dayFactor);
      gl.uniform1f(progFerro.uniforms.uTwilight, twilight);
      drawMesh(ferroVao);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
    }

    /* ========================================================================
     * GPU BLIT -> refractTex for True Prism & Water Refraction
     * ======================================================================== */
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, targets.sceneFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, targets.refractFbo);
    gl.blitFramebuffer(
      0, 0, targets.width, targets.height,
      0, 0, targets.width, targets.height,
      gl.COLOR_BUFFER_BIT, gl.NEAREST
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets.sceneFbo);

    /* ========================================================================
     * PASS 2: TRUE REFRACTIVE TRANSPARENTS (Crystal Prism + Calm Water + Motes)
     * ======================================================================== */
    if (prismPresence.value > 0.02) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.CULL_FACE);
      gl.depthMask(false);
      gl.useProgram(progPrism.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, targets.refractTex);
      gl.uniform1i(progPrism.uniforms.uRefractTex, 0);
      mat4.fromTranslationRotationScale(
        modelMat,
        [0.0, 0.90 + Math.sin(time * 1.2) * 0.035, -0.18],
        [0.12 * Math.sin(time * 0.7), time * (0.28 + 0.55 * weirParam), 0.08 * Math.cos(time * 0.6)],
        [prismPresence.value, prismPresence.value, prismPresence.value]
      );
      gl.uniformMatrix4fv(progPrism.uniforms.uViewProj, false, viewProj);
      gl.uniformMatrix4fv(progPrism.uniforms.uModel, false, modelMat);
      gl.uniform3fv(progPrism.uniforms.uEyePos, eyePos);
      gl.uniform1f(progPrism.uniforms.uTime, time);
      gl.uniform1f(progPrism.uniforms.uParam, weirParam);
      gl.uniform1f(progPrism.uniforms.uAlpha, prismPresence.value);
      gl.uniform1f(progPrism.uniforms.uDayFactor, dayFactor);
      gl.uniform1f(progPrism.uniforms.uTwilight, twilight);
      gl.uniform2f(progPrism.uniforms.uResolution, targets.width, targets.height);
      // Pass 2A: Back crystal facets (internal refraction), then Pass 2B: Front facets (exterior dispersion)
      gl.cullFace(gl.FRONT);
      drawMesh(prismVao);
      gl.cullFace(gl.BACK);
      drawMesh(prismVao);
      gl.depthMask(true);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
    }

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.useProgram(progWater.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, waterSim.texture);
    gl.uniform1i(progWater.uniforms.uWaterTex, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, targets.refractTex);
    gl.uniform1i(progWater.uniforms.uRefractTex, 1);
    gl.uniformMatrix4fv(progWater.uniforms.uViewProj, false, viewProj);
    gl.uniform3fv(progWater.uniforms.uEyePos, eyePos);
    gl.uniform1f(progWater.uniforms.uTime, time);
    gl.uniform1f(progWater.uniforms.uDayFactor, dayFactor);
    gl.uniform1f(progWater.uniforms.uTwilight, twilight);
    gl.uniform1f(progWater.uniforms.uWeirX, weirX);
    gl.uniform1f(progWater.uniforms.uWeirParam, weirParam);
    gl.uniform2f(progWater.uniforms.uResolution, targets.width, targets.height);
    drawMesh(waterVao);

    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.useProgram(progMotes.program);
    gl.uniformMatrix4fv(progMotes.uniforms.uViewProj, false, viewProj);
    gl.uniform1f(progMotes.uniforms.uTime, time);
    gl.uniform3fv(progMotes.uniforms.uCursorWorld, cursorWorld);
    gl.uniform1f(progMotes.uniforms.uDpr, dpr);
    gl.uniform1f(progMotes.uniforms.uDayFactor, dayFactor);
    gl.bindVertexArray(moteVao.vao);
    gl.drawArrays(gl.POINTS, 0, MOTE_COUNT);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    /* ========================================================================
     * PASS 3: DEVICE-MATCHED CAMERA POST-PROCESSING -> SCREEN
     * ======================================================================== */
    const L = camProf.lens;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(progPost.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, targets.sceneTex);
    gl.uniform1i(progPost.uniforms.uSceneTex, 0);
    gl.uniform2f(progPost.uniforms.uResolution, canvas.width, canvas.height);
    gl.uniform1f(progPost.uniforms.uTime, time);
    gl.uniform1f(progPost.uniforms.uLensCA, L.ca);
    gl.uniform1f(progPost.uniforms.uLensBloom, L.bloom);
    gl.uniform1f(progPost.uniforms.uAnamorphic, L.anamorphic);
    gl.uniform1f(progPost.uniforms.uLensGrain, L.grain);
    gl.uniform1f(progPost.uniforms.uLensSharpen, L.sharpen);
    gl.uniform1f(progPost.uniforms.uLensDof, L.dof);
    gl.uniform1f(progPost.uniforms.uLensVig, L.vig);
    // Physical camera Auto-Exposure: stops down aperture in bright daylight so dark basalt & glass stay rich!
    const autoExposure = L.exposure * (1.06 - 0.34 * dayFactor);
    gl.uniform1f(progPost.uniforms.uLensExposure, autoExposure);
    gl.uniform1f(progPost.uniforms.uLensWarmth, L.warmth);
    gl.bindVertexArray(fsQuad.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    /* ---------- Update 3D-Projected Diegetic Labels (Stones + Desk Clock + Weir) ---------- */
    stones.forEach((s, i) => {
      const wp = s.getWorldPos();
      const yOff = isPortrait ? 0.16 : 0.19;
      const proj = projectToScreen([wp[0], wp[1] + yOff, wp[2]], viewProj, vpWidth, vpHeight);
      const el = labelEls[i];
      if (proj) {
        const clampedX = Math.max(46, Math.min(vpWidth - 46, proj.x));
        el.style.transform = `translate3d(${clampedX.toFixed(1)}px, ${proj.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
        el.classList.toggle('is-active', s.active);
        el.classList.toggle('is-hover', s.hover);
      }
    });

    const cProj = projectToScreen([clockPos[0], clockPos[1] + 0.25, clockPos[2]], viewProj, vpWidth, vpHeight);
    if (cProj) {
      const cx = Math.max(54, Math.min(vpWidth - 54, cProj.x));
      clockLabelEl.style.transform = `translate3d(${cx.toFixed(1)}px, ${cProj.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      clockLabelEl.classList.toggle('is-active', clockDragging);
      clockLabelEl.classList.toggle('is-hover', clockHovered);
      clockReadoutSpan.textContent = formatClock(activeHour);
      clockSubSpan.textContent = clockMode === 'local' ? 'LOCAL · DRAG DIAL' : 'MANUAL · TAP SYNC';
    }

    const wProj = projectToScreen([weirPos[0], weirPos[1] - 0.10, weirPos[2] + 0.25], viewProj, vpWidth, vpHeight);
    if (wProj) {
      const bottomMargin = isPortrait ? 92 : 28;
      const wy = Math.min(vpHeight - bottomMargin, wProj.y);
      const wx = Math.max(70, Math.min(vpWidth - 70, wProj.x));
      weirTag.style.transform = `translate3d(${wx.toFixed(1)}px, ${wy.toFixed(1)}px, 0) translate(-50%, 0)`;
      weirTag.classList.toggle('is-dragging', weirDragging || weirHovered);
    }

    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

bootstrap();
