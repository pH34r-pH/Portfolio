import { HOTEI, mountHotei } from './hotei.js';
import { createRoomGPU } from './roomGPU.js';
import { shadeRecess } from './deskOpening.js';
import { sourceBalance } from './sourceBalance.js';
import { createRoomAir } from './roomAir.js';
import { skylineFlux } from './skylineLight.js';
import { shadeOfficeExtras } from './roomSources.js';
import { LAMP, solarPosition, SUN_TARGET } from './roomGeometrySpec.js';
/**
 * Sanctuary. Mesh architecture and interactive subjects share a linear HDR
 * scene with the streamed botanical captures and rigid drawer panels.
 * The camera runs after water, glass, splat updates and the selective mirror.
 */
import { configureLampShadow, createShadowRefresh } from './shadowRefresh.js';
import { createDeskProjector } from './deskProjector.js';
import { allocationPlan, createRenderBudget, renderRatio, hdrAvailable, setRenderProfile,
  createRenderInstrumentation, instrumentShadows } from './renderBudget.js';
import { prepareMaterials } from './prepareMaterials.js';
import { createWeirTray } from './weirTray.js';
import { createHandkerchiefTray } from './handkerchiefTray.js';
import { createMagnetPointer } from './magnetPointer.js';
import { connectWeir } from './weirControl.js';
import { createWindowProbe } from './windowProbe.js';
import { createHandkerchief } from './handkerchief.js';
import { finishTimber } from './timber.js';
import { createDeskMirror } from './deskMirror.js';
import { createDeskSplatCache } from './deskSplatCache.js';
import { createCabinet } from './cabinet.js';
import { DRAWER } from './drawerLayout.js';
import { addDeskProps } from './workspaceProps.js';
import { constrainCamera, createBotanicalDetail, returnFromWalk } from './roomNavigation.js';
import { followWalk, freePose } from './cameraMotion.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { createTextureLibrary, DynamicOfficeIBL, materialBytes } from './pbrTextures.js';
import { buildResoluteSittingDesk, DESK_Y, DESK_Z, WEIR_MIN_X, WEIR_MAX_X, WEIR_Z } from './deskBuilder.js';
import { buildExecutiveOfficeRoom } from './roomBuilder.js';
import { createTreePicker, createInspectionTap } from './inspectionTargets.js';
import { gardenControls, gardenPose } from './gardenView.js';
import { createSplatSanctuary } from './splatRoomLoader.js';
import { createWeirSplashSystem } from './weirSplashPhysics.js';
import { buildDowntownCity } from './cityBuilder.js';
import { CITY } from './cityProjection.js';
import { WeatherSystem } from './weatherSystem.js';
import { cloudShadow } from './shinjukuAir.js';
import { createHeroShowcase, HERO_CENTER } from './heroShowcase.js';
import { buildPhysicalCameraTripod, TRIPOD_LENS_POS } from './cameraTripod.js';
import { buildAcousticProps } from './acousticProps.js';
import { ThreeGeometryVideo } from './geomVideoThree.js';
import { createCameraPostPass } from './cameraPost.js';
import { createCameraFeed, profiles, focusField } from './cameraFeed.js';
import { aimFrame, projectFrame } from './feedLens.js';
import { createPaneReflection } from './paneReflection.js';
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
  const v = projectFrame(worldVec.clone(),camera);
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
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NoToneMapping; // ACES Filmic applied cleanly in cameraPost!
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0b101b, 0.0045);

  const camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.05, CITY.far);

  const isMobileGPU = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') || (navigator.maxTouchPoints > 1 && Math.min(window.innerWidth, window.innerHeight) < 900);

  const plan = allocationPlan(isMobileGPU, { deviceMemory: navigator.deviceMemory,
    maxTextures: renderer.capabilities.maxTextures, maxTextureSize: renderer.capabilities.maxTextureSize,
    materialBytes: materialBytes(isMobileGPU) });
  // Explicit native-raster benchmark. Normal visits retain the phone memory cap.
  const benchmark = setRenderProfile(plan,location.search);
  const instrumentation = createRenderInstrumentation(renderer);
  instrumentShadows(renderer, instrumentation);

  // A single-sample HDR target allows the water to sample scene depth.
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
  if (!hdrAvailable(renderer, sceneRT)) {
    const fallback = document.getElementById('fallback-msg');
    fallback.hidden = false;
    fallback.querySelector('p').textContent = 'This room requires WebGL2 with renderable half-float textures.';
    sceneRT.dispose();
    renderer.dispose();
    return;
  }
  // Copy the scene once before its first transmissive surface. A second
  // full render would sort and shade every room splat twice per frame.
  const refraction = new THREE.FramebufferTexture(1,1);
  refraction.type = THREE.HalfFloatType;
  refraction.minFilter = refraction.magFilter = THREE.LinearFilter;
  let needsSnapshot=false;
  function captureBackground(renderer){
    if(!needsSnapshot || renderer.getRenderTarget()!==sceneRT)return;
    renderer.copyFramebufferToTexture(refraction);
    needsSnapshot=false;
  }

  // Load CC0 photogrammetry PBR textures & build dynamic office/city IBL
  const textures = createTextureLibrary(renderer, isMobileGPU);
  const officeIBL = new DynamicOfficeIBL(renderer);

  officeIBL.instrumentation = instrumentation;
  const initRes = new THREE.Vector2(window.innerWidth, window.innerHeight);

  // Build world: Resolute Sitting Desk + 12x12 Office + 3D Downtown City + Weather + Hero Showcase
  const build = fn => instrumentation.measure('geometryGeneration', fn);
  const desk = build(() => buildResoluteSittingDesk(textures));
  scene.add(desk.group);
  const displayStand=new THREE.Group();
  desk.group.add(displayStand);
  const carvingReady=mountHotei(displayStand,DESK_Y).catch(error=>console.warn('Unable to display Hotei',error));

  const office = build(() => buildExecutiveOfficeRoom(textures, desk.cushionMat, refraction, initRes));
  scene.add(office.room);

  const weirSplash = createWeirSplashSystem(Math.random, desk.brassMat.roughnessMap);
  scene.add(weirSplash.group);

  const splatRoom = createSplatSanctuary(scene, renderer, weirSplash.wetTex, isMobileGPU, office.showFallback);
  scene.add(splatRoom.group);
  let usingSplatRoom = false;

  const detailPlate = !isMobileGPU && renderer.capabilities.maxTextureSize >= 4096 &&
    !navigator.connection?.saveData && (navigator.deviceMemory ?? 8) >= 6;
  const city = build(() => buildDowntownCity(textures, detailPlate));
  scene.add(city.group);
  const windowProbe = createWindowProbe(city.sky);
  office.indirect.attachDesk(desk.graniteMat, windowProbe.texture);
  splatRoom.film.uWindowMap.value = windowProbe.texture;

  const weather = new WeatherSystem();
  scene.add(weather.group);

  const hero = build(() => createHeroShowcase(textures, refraction, initRes));
  hero.ferroUniforms.uWindowMap.value = windowProbe.texture;
  hero.waterUniforms.uWaveTex.value = weirSplash.waveTex;
  hero.waterUniforms.uLandings.value = weirSplash.impacts;
  weirSplash.shareOptics(hero.waterUniforms);
  scene.add(hero.group,hero.incense.light);
  hero.waterMesh.onBeforeRender=captureBackground;
  hero.prismGroup.children[0].onBeforeRender=captureBackground;
  office.windowGlass.onBeforeRender=captureBackground;
  const cloth=createHandkerchief(textures,weirSplash);
  scene.add(cloth.group);
  const props=addDeskProps(desk,weirSplash,textures);
  // Include the carving in the WebGL fallback's static caster and receiver lists.
  await carvingReady;
  office.indirect.attachWorkspace(desk);
  cloth.setProps(desk,props.deskItems);
  const menu=document.getElementById('camera-menu');
  document.addEventListener('pointerdown', event=>{if(!menu.contains(event.target))menu.open=false;});
  document.addEventListener('keydown', event=>{if(event.key==='Escape'){menu.open=false;glassUI.setMobileExpanded(false);}});

  const lastSafePosition=TRIPOD_LENS_POS.clone();
  const cameraCandidate=new THREE.Vector3();


  // V7 Physical 3D Camera-on-Tripod standing at the room's starting viewpoint!
  const tripodTargetPos = new THREE.Vector3(TRIPOD_LENS_POS.x, DESK_Y + 0.05, DESK_Z);
  const tripod = buildPhysicalCameraTripod(tripodTargetPos);
  scene.add(tripod.group,tripod.glow);
  office.indirect.attachProp(tripod.group);

  // V13 Grounded 3D Acoustic Props (Visible Walnut Hi-Fi Monitor Speaker + Recessed Ceiling HVAC Diffuser!)
  const acousticProps = buildAcousticProps(textures);
  scene.add(acousticProps.group);
  office.indirect.attachProp(acousticProps.group);
  const reflectPane = createPaneReflection(office,desk,acousticProps,isMobileGPU);

  const post = createCameraPostPass(sceneRT.texture, sceneRT.depthTexture, window.innerWidth, window.innerHeight);
  post.uniforms.uMobile.value = isMobileGPU ? 1.0 : 0.0;
  const feed = createCameraFeed(post,camera);

  // =========================================================================
  // PHYSICAL OFFICE & EXTERIOR LIGHTING RIG
  // =========================================================================
  // 1. Panoramic Window Daylight / Moonlight Directional Key Light (1024px on mobile / 2048px on desktop!)
  const shadowRes = plan.shadowSize;
  const sunLight = new THREE.DirectionalLight(0xfffaf2, 2.2);
  sunLight.position.set(1.96, 3.42, -5.02);
  sunLight.target.position.fromArray(SUN_TARGET);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(shadowRes, shadowRes);
  sunLight.shadow.camera.near = 1.4;
  sunLight.shadow.camera.far = 13.0;
  sunLight.shadow.camera.left = -1.95;
  sunLight.shadow.camera.right = 1.95;
  sunLight.shadow.camera.top = 2.05;
  sunLight.shadow.camera.bottom = -1.35;
  sunLight.shadow.camera.updateProjectionMatrix();
  sunLight.shadow.bias = -0.00018;
  // Anchor the dial feet on the granite. Filter the sun over the same
  // physical footprint at both shadow resolutions.
  sunLight.shadow.normalBias = 0.003;
  sunLight.shadow.radius = 1.1 * (shadowRes / 1024);
  sunLight.shadow.intensity = 1;
  scene.add(sunLight, sunLight.target);

  // 2. Warm Executive Architect Lamp (aligned 1:1 with the physical Poly Haven lampshade & Cycles bake!)
  const deskLamp = new THREE.SpotLight(0xffb46e, 5.4, LAMP.reach, Math.PI * 0.34, 0.80, 2);
  deskLamp.position.set(-1.24, 1.18, -0.18);
  deskLamp.target.position.set(0.05, 0.36, DESK_Z);
  configureLampShadow(deskLamp, plan);
  deskLamp.shadow.camera.near = LAMP.near;
  deskLamp.shadow.camera.far = LAMP.reach;
  deskLamp.shadow.bias = -0.00018;
  deskLamp.shadow.normalBias = 0.0035;
  scene.add(deskLamp, deskLamp.target);

  // 4. Subtle Ambient Hemisphere Fill (dark charcoal carpet bounce + sky/office ceiling)
  const hemiLight = new THREE.HemisphereLight(0x6e85a8, 0x12141a, 0.42);
  scene.add(hemiLight);
  const roomGPU=createRoomGPU({renderer,scene,desk,office,officeIBL,cloth,hero,feed,post,plan,sun:sunLight,lamp:deskLamp,
    reflections:{sky:city.sky.material.uniforms,slate:textures.slate.map},
    roots:[desk.group,office.room,acousticProps.group,tripod.group,hero.group,cloth.group]});
  const botanicalDetail = createBotanicalDetail(scene, textures, sunLight, deskLamp, renderer, isMobileGPU);
  const mirror = createDeskMirror({desk, cloth, hero, scene, sources:[sunLight, hemiLight, deskLamp], isMobileGPU});

  // 5. Storm Lightning Flash Light outside window
  const lightningLight = new THREE.DirectionalLight(0xc8dcff, 0.0);
  lightningLight.position.set(-2.0, 4.0, -8.0);
  scene.add(lightningLight);

  // 6. V12 Camera-Mounted Studio LED Ring Light (5200K soft beauty-dish SpotLight + close fill!)
  const ringSpotLight = new THREE.SpotLight(0xfff6eb, 0.0, 5.4, Math.PI * 0.36, 0.88, 2);
  const refreshShadows = createShadowRefresh(renderer, sunLight, deskLamp, ringSpotLight, isMobileGPU);
  scene.add(ringSpotLight, ringSpotLight.target);
  const ringFillLight = new THREE.PointLight(0xfff4e6, 0.0, 2.8, 2);
  scene.add(ringFillLight);
  const projectDesk = createDeskProjector(renderer, desk, hero, cloth, deskLamp, ringSpotLight, isMobileGPU);
  Object.assign(splatRoom.film, projectDesk.uniforms);
  Object.assign(hero.waterUniforms, projectDesk.uniforms);

  // Window light, drifting aerosols and the WebGL volume fallback.
  const air = createRoomAir({
    mobile: isMobileGPU,
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2.0),
  });
  scene.add(air.group);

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
  let archiveLoad;
  const glassUI = new GlassPaneController({
    onFabricChange: (finishId) => {
      activeFabricFinish = finishId;
      audio.init();
      audio.playHoverPing();
    },
    onInspectToggle: () => {
      audio.init();
      inspectMode = !inspectMode;
      if(inspectMode && !archiveLoad){
        archiveLoad=geomVideo.load(()=>{}).catch(err=>{
          console.warn('Cloth archive unavailable',err);
          glassUI.pipFrameEl.textContent='Recording unavailable';
          archiveLoad=null;
        });
      }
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
  const weirParamSpring = new Spring1D(DEMOS[0].defaultParam, 140, 20);
  let autoPlayFlow = false;

  // Unified direct touch-and-drag hero interaction state!
  const dragStrengthSpring = new Spring1D(0, 110, 16);
  const dragWorld = HERO_CENTER.clone();
  const dragDelta = new THREE.Vector3();

  const prismRot = new THREE.Euler(0.08, 0.4, 0.04);
  const prismAngVel = { x: 0, y: 0.28 };
  let pixelPhase = 0, presentPixel = false;
  function turnGem(dt) {
    if (dragMode === 'hero') return;
    if (presentPixel) {
      // Sweep through the return angles of the crossed facets. The
      // front normal follows the actual lens as Inspect moves overhead.
      const x = camera.position.x - HERO_CENTER.x;
      const y = camera.position.y - HERO_CENTER.y;
      const z = camera.position.z - HERO_CENTER.z;
      pixelPhase += .83 * dt;
      const yaw = Math.asin(x / Math.max(.001, Math.hypot(x,y,z)));
      prismRot.set(-Math.atan2(y,z) + .065 - .094 * Math.cos(pixelPhase),
        yaw - .028 + .13 * Math.sin(pixelPhase), camera.aspect < .437 ? .025 : 1.595);
      return;
    }
    prismAngVel.y += ((cabinet.cut===2 ? .09 : .22) - prismAngVel.y) * Math.min(1, dt * 1.8);
    prismAngVel.x *= Math.exp(-dt * 3.0);
    prismRot.y += prismAngVel.y * dt;
    prismRot.x += prismAngVel.x * dt;
  }

  // V7 Camera System: Starts aligned directly inside the center-room tripod camera lens,
  // supports FULL 360° orbit/free-look, two-finger pinch-to-zoom, and bottom-center Walk Joystick + WASD!
  const CAMERA_VIEWS = [
    { id: 'desk',   label: 'DESK',   yaw: 0.0,   pitch: 0.247, distD: 1.92, distP: 2.09, focus: 1.92, tgtD: [TRIPOD_LENS_POS.x, DESK_Y + 0.05, DESK_Z], tgtP: [0, DESK_Y + 0.05, DESK_Z] },
    { id: 'bonsai', label: 'BONSAI', yaw: .84, pitch: .103, distD: 1.112, distP: 1.082, focus: 1.045, tgtD: [-1.32,.636,-.78], tgtP: [-1.32,.632,-.78] },
    { id: 'office', label: 'OFFICE', yaw: -0.94, pitch: 0.24,  distD: 2.38, distP: 2.48, focus: 2.42, tgtD: [0.62, 0.72, 0.36],                         tgtP: [0.48, 0.72, 0.36] },
    { id: 'garden', label: 'GARDEN', yaw: 1.04,  pitch: 0.38,  distD: 1.92, distP: 2.10, focus: 1.94, tgtD: [-1.08, 0.28, 0.88],                        tgtP: [-1.08, 0.28, 0.88] },
    { id: 'street', label: 'STREET', yaw: 0.0,   pitch: 0.21,  distD: 0.72, distP: 0.80, focus: 38.0, tgtD: [0.0, 0.56, -2.28],                         tgtP: [0.0, 0.56, -2.28] },
    { id: 'soil', label: 'SOIL', yaw: .84, pitch: .47, distD: .75, distP: .75, focus: .75, tgtD: [-1.272,.357,-.709], tgtP: [-1.272,.357,-.709] },
  ];
  let viewIdx = 0;
  let walkMode = false;
  const bonsaiLens = () => !walkMode && CAMERA_VIEWS[viewIdx].id==='bonsai';
  const soilLens = () => !walkMode && CAMERA_VIEWS[viewIdx].id==='soil';
  const awayFromDesk = () => walkMode || viewIdx !== 0;
  let closeUp=false;
  let weirView = false;
  // Inspecting the water gives the rail continuous travel, independent of
  // cloth playback, gemstone detents and the other drawers' saved settings.
  const waterRail = new Spring1D(0, 140, 20);
  const currentRail = () => weirView ? waterRail : weirParamSpring;
  let hoteiView = false;
  const trayView = new Spring1D(0,53,14);
  const drawerView = new Spring1D(0,82,18);
  const focusButton=document.getElementById('btn-focus');
  const garden = gardenControls(office,canvas,camera,enterGarden,()=>applyCameraView(0));
  function enterGarden(lamp = false) {
    menu.open = false;
    applyCameraView(CAMERA_VIEWS.findIndex(v => v.id === 'garden'),lamp);
  }
  function frameGarden() {
    const pose = gardenPose(vpWidth,vpHeight,garden.lamp);
    camYawSpring.target = pose.yaw;
    camPitchSpring.target = pose.pitch;
    camDistSpring.target = focusDistSpring.target = pose.distance;
    [camTgtX.target,camTgtY.target,camTgtZ.target] = pose.target;
    camZoomSpring.target = pose.fov/deskFov();
  }
  function deskFov(){
    if(!isPortrait) return 45;
    if(viewIdx!==0 || walkMode) return 62;
    return Math.min(88,Math.max(70, 2*Math.atan(.379 / camera.aspect)*180/Math.PI));
  }
  focusButton.addEventListener('click',()=>{
    if (bonsaiLens()) return inspectSoil();
    if (soilLens()) return inspectBonsai();
    if(closeUp){applyCameraView(0);return;}
    closeUp=true;
    frameInspection(activeDemoIdx);
  });
  function inspectHotei() {
    if (!displayStand.children.length) return;
    menu.open=false;
    if (awayFromDesk()) applyCameraView(0);
    closeUp=hoteiView=true;
    weirView=false;
    glassUI.setMobileExpanded(false);
    camTgtX.target=HOTEI.x;
    camTgtY.target=DESK_Y+(HOTEI.height+HOTEI.seat)*.5;
    camTgtZ.target=HOTEI.z;
    camYawSpring.target=HOTEI.yaw-.075;
    camPitchSpring.target=.106;
    camDistSpring.target=isPortrait ? .52 : .45;
    camZoomSpring.target=isPortrait ? .76 : .88;
    focusDistSpring.target=camDistSpring.target-.025;
  }
  function inspectWeir() {
    hoteiView=false;
    menu.open = false;
    if (awayFromDesk()) applyCameraView(0);
    closeUp = true;
    if (!weirView) {
      waterRail.target = waterRail.value = weirParamSpring.value;
      waterRail.velocity = 0;
    }
    weirView = true;
    glassUI.setMobileExpanded(false);
    weirTray.warm();
    camTgtX.target = desk.weirStone.position.x;
    camTgtY.target = DESK_Y - .012;
    camTgtZ.target = WEIR_Z;
    camYawSpring.target = -.18;
    camPitchSpring.target = .92;
    camDistSpring.target = isPortrait ? .49 : .56;
    camZoomSpring.target = isPortrait ? .69 : .78;
    focusDistSpring.target = camDistSpring.target;
  }
  document.getElementById('btn-weir').addEventListener('click', inspectWeir);
  function frameInspection(idx){
    weirView=hoteiView=false;
    // Centre on the actual parcel once, leaving the view steady during a wipe.
    const linen = idx === 0;
    camTgtX.target=linen ? THREE.MathUtils.clamp(cloth.center.x,-.34,.34) : 0;
    camTgtY.target=linen ? .52 : (isPortrait ? .54 : .60);
    camTgtZ.target=isPortrait ? -.568 : -.63;
    camYawSpring.target=.15;
    camPitchSpring.target=isPortrait ? .69 : .62;
    camDistSpring.target=isPortrait ? 1.04 : 1.2;
    camZoomSpring.target=isPortrait ? (linen ? .77 : .70) : 1.04;
    focusDistSpring.target=(isPortrait ? 1.02 : 1.17) + (linen?.085:0);
  }
  const walkPos = TRIPOD_LENS_POS.clone();
  const walkPosTarget = TRIPOD_LENS_POS.clone();
  let walkReturn = 1;
  const freeYawSpring = new Spring1D(0.0, 72, 16);
  const freePitchSpring = new Spring1D(-0.247, 72, 16);

  const camYawSpring = new Spring1D(0.0, 58, 13);
  const camPitchSpring = new Spring1D(0.247, 58, 13);
  const camDistSpring = new Spring1D(1.92, 58, 13);
  const camZoomSpring = new Spring1D(1.0, 64, 15); // Optical zoom, including the soil inspection lens.
  const camTgtX = new Spring1D(TRIPOD_LENS_POS.x, 58, 13);
  const camTgtY = new Spring1D(DESK_Y + 0.05, 58, 13);
  const camTgtZ = new Spring1D(DESK_Z, 58, 13);
  const focusDistSpring = new Spring1D(1.92, 42, 12);
  let lastAppliedFov = 50;

  // The dedicated macro view renders the Unfiltered profile directly.
  // Restore the previous feed on exit unless the visitor chose another.
  let previousFeed=null;
  function inspectionFeed(inspecting) {
    if (inspecting && navigator.gpu && roomGPU.allowed && feed.mode!==2) {
      previousFeed=feed.mode;
      selectFeed(2);
    } else if (!inspecting && previousFeed!==null) {
      selectFeed(previousFeed);
      previousFeed=null;
    }
  }
  const viewBtn = document.getElementById('btn-view');
  function enterWalkModeFromCurrentCamera() {
    if (walkMode) return;
    if (garden.active) {
      garden.show(false);
      camZoomSpring.target = 1;
    }
    inspectionFeed(false);
    walkMode = true;
    // Release the inspection lens before navigating. Otherwise Walk
    // inherits the tighter framing of a drawer or the bonsai portrait.
    if (closeUp || ['bonsai','soil'].includes(CAMERA_VIEWS[viewIdx]?.id)) {
      closeUp = false;
      weirView=hoteiView=false;
      camZoomSpring.target = 1;
    }
    walkPos.copy(camera.position);
    walkPosTarget.copy(camera.position);
    const { yaw, pitch } = freePose(camera, gyro);
    freeYawSpring.velocity = freePitchSpring.velocity = 0;
    freeYawSpring.value = freeYawSpring.target = yaw;
    freePitchSpring.value = freePitchSpring.target = pitch;
    if (viewBtn) {
      viewBtn.textContent = 'VIEW: WALK';
      viewBtn.classList.add('is-active');
    }
  }

  // Start every return from Walk at the live eye and heading. The garden
  // freezes parallax, while the other views will add the gyro offset back.
  function resumeOrbit(fixed) {
    const { yaw, pitch, aim, distance } = freePose(camera, fixed ? null : gyro);
    walkReturn = 0;
    camYawSpring.value = yaw;
    camPitchSpring.value = -pitch;
    camDistSpring.value = distance;
    focusDistSpring.value = post.uniforms.uFocusDist.value;
    [camTgtX.value, camTgtY.value, camTgtZ.value] = aim.toArray();
    for (const s of [camYawSpring,camPitchSpring,camDistSpring,focusDistSpring,camTgtX,camTgtY,camTgtZ]) {
      s.velocity = 0;
    }
  }
  function applyCameraView(idx, lamp = false) {
    const fromFov = deskFov();
    const walking = walkMode;
    closeUp=false;
    weirView=hoteiView=false;
    walkMode = false;
    viewIdx = ((idx % CAMERA_VIEWS.length) + CAMERA_VIEWS.length) % CAMERA_VIEWS.length;
    const v = CAMERA_VIEWS[viewIdx];
    inspectionFeed(v.id==='soil');
    if (walking) resumeOrbit(v.id === 'garden');
    // Preserve the current field of view when changing portrait lenses.
    camZoomSpring.value *= fromFov / deskFov();
    const turn = camYawSpring.value - v.yaw;
    camYawSpring.value = v.yaw + Math.atan2(Math.sin(turn), Math.cos(turn));
    camYawSpring.target = v.yaw;
    camPitchSpring.target = v.pitch;
    camDistSpring.target = isPortrait ? v.distP : v.distD;
    // Framing the tree against the plaster keeps the window mullion
    // out of its silhouette. Approach with a longer inspection lens.
    camZoomSpring.target = v.id==='soil' ? .108 : v.id === 'bonsai' ? (isPortrait ? .923 : .96) : 1.0;
    focusDistSpring.target = v.focus;
    const t = isPortrait ? v.tgtP : v.tgtD;
    camTgtX.target = t[0];
    camTgtY.target = t[1];
    camTgtZ.target = t[2];
    garden.show(v.id === 'garden', lamp);
    if (garden.active) frameGarden();
    if (viewBtn) {
      viewBtn.textContent = `VIEW: ${v.label}`;
      viewBtn.classList.toggle('is-active', viewIdx !== 0);
    }
  }
  function inspectBonsai() {
    menu.open = false;
    applyCameraView(CAMERA_VIEWS.findIndex(v => v.id === 'bonsai'));
  }
  function inspectSoil() {
    menu.open = false;
    applyCameraView(CAMERA_VIEWS.findIndex(v=>v.id==='soil'));
  }
  const treeEdge = document.getElementById('btn-tree-edge');
  const treeCenter = office.bonsai.position.clone().setY(.636);
  treeEdge.addEventListener('click', inspectBonsai);
  function updateInspectionButtons(atDesk) {
    const p = atDesk && !closeUp && !menu.open && projectToScreen(treeCenter,camera,vpWidth,vpHeight);
    treeEdge.hidden = !p || p.x > -0.06 * vpWidth || p.y < 0 || p.y > vpHeight;
    focusButton.hidden = !atDesk && !bonsaiLens() && !soilLens();
    const label = bonsaiLens() ? 'Soil' : soilLens() ? 'Bonsai' : closeUp ? 'Drawers' : 'Inspect';
    if (focusButton.textContent !== label) focusButton.textContent = label;
  }
  document.getElementById('btn-soil').addEventListener('click', inspectSoil);
  document.getElementById('btn-bonsai').addEventListener('click', inspectBonsai);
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
  let sampleBudget;
  let renderDetail = 1;
  let materialScale=1,requestedRatio=1;
  const forcedShading=Number(new URLSearchParams(location.search).get('shading'));
  const overrideScale=forcedShading>=.5 && forcedShading<=1;
  function resizeTargets(dpr) {
    requestedRatio=dpr;
    materialScale=soilLens()?1:roomGPU.scale;
    dpr*=materialScale;
    renderer.setPixelRatio(dpr);
    renderer.setSize(vpWidth, vpHeight, false);
    air.setPixelRatio(dpr);

    const w = Math.max(1, Math.floor(vpWidth * dpr));
    const h = Math.max(1, Math.floor(vpHeight * dpr));
    sceneRT.setSize(w, h);
    if (w!==refraction.image.width || h!==refraction.image.height) {
      refraction.dispose();
      refraction.image.width=w; refraction.image.height=h;
      refraction.needsUpdate=true;
    }
    post.uniforms.uResolution.value.set(w, h);
    hero.prismUniforms.uResolution.value.set(w, h);
    hero.waterUniforms.uResolution.value.set(w, h);
    office.windowGlassUniforms.uResolution.value.set(w, h);
  }

  function applyLayout() {
    vpWidth = window.innerWidth;
    vpHeight = window.innerHeight;
    isPortrait = vpHeight > vpWidth * 1.05;
    const dpr = renderRatio(vpWidth, vpHeight, window.devicePixelRatio || 1, isMobileGPU, plan);
    roomGPU.size(Math.floor(vpWidth*dpr),Math.floor(vpHeight*dpr));
    sampleBudget = createRenderBudget(vpWidth, vpHeight, dpr, plan);
    renderDetail = sampleBudget.detail;
    resizeTargets(dpr);

    camera.aspect = vpWidth / vpHeight;
    camera.fov = deskFov() * camZoomSpring.value;
    lastAppliedFov = camera.fov;
    camera.updateProjectionMatrix();

    // Frame full 3D Resolute desk front, bonsai left, bookcase+frosted hallway right, and city+street!
    if (closeUp && !walkMode) {
      if (hoteiView) inspectHotei();
      else if (weirView) inspectWeir();
      else frameInspection(activeDemoIdx);
    }
    if (!walkMode && !closeUp) {
      const v = CAMERA_VIEWS[viewIdx];
      camDistSpring.target = isPortrait ? v.distP : v.distD;
      camTgtX.target=(isPortrait?v.tgtP:v.tgtD)[0];
    }

    if (garden.active) frameGarden();
    glassUI.setLayoutMode(isPortrait);
    if(gyroHudBtn) gyroHudBtn.hidden=!gyro.supported;
  }
  window.addEventListener('resize', applyLayout);
  applyLayout();
  applyCameraView(0);
  // Start on the chosen lens axis. Tweening in from the desktop origin
  // briefly exposed the rear garden while opening the app on a phone.
  camTgtX.value = camTgtX.target;
  camDistSpring.value = camDistSpring.target;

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
  const cabinet=createCabinet(desk,hero,cloth,selectDemo,i=>audio.playStoneClick(i),()=>roomGPU.native);
  finishTimber(scene, textures.wood.map);
  shadeRecess(desk);
  shadeOfficeExtras(desk.group, tripod.group, acousticProps.group);
  const updateDeskCache=createDeskSplatCache(renderer,scene,splatRoom,desk,cabinet,office.architecture);
  const drawerLabels=cabinet.proxies.map((mesh,i)=>{
    const btn=document.createElement('button');
    btn.className='drawer-label';
    btn.type='button';
    btn.textContent=mesh.userData.label;
    btn.setAttribute('aria-label','Open '+mesh.userData.label+' drawer');
    btn.addEventListener('click',()=>activateDrawer(i));
    labelsContainer.appendChild(btn);
    return btn;
  });
  const weirTray = createWeirTray(desk, weirSplash, () => {
    audio.init();
    audio.playStoneClick(1);
  }, (model, field) => {
    if(roomGPU.native) return;
    renderer.initTexture(field);
    renderer.compileAsync(model,camera,scene)
      .catch(error => console.warn('Weir finish will compile on first draw',error));
  });
  const clothTray = createHandkerchiefTray(cloth, () => { audio.init(); audio.playHoverPing(); });
  const cutButtons=hero.optics.cutNames.map((name,i)=>{
    const button=document.createElement('button');
    button.type='button';
    button.textContent=name;
    button.addEventListener('click',()=>cabinet.select(2,i));
    document.getElementById('gem-tray').appendChild(button);
    return button;
  });
  const walkButton=document.getElementById('btn-walk');
  walkButton.addEventListener('click',()=>{
    if(awayFromDesk()) applyCameraView(0);
    else enterWalkModeFromCurrentCamera();
  });
  let baroAccum=0, instrumentUntil=0, instrumentKind='';
  function instrument(kind){
    instrumentUntil=performance.now()+1700;
    instrumentKind=kind;
    baroAccum=0;
  }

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
    const demo = DEMOS[idx];
    presentPixel = idx===2 && cabinet.cut===2;
    if (presentPixel) {
      pixelPhase = -1.48;
      prismAngVel.x = prismAngVel.y = 0;
    } else if (idx===2) prismRot.z = .04;
    const setting=idx===2 && activeDemoIdx===2 ? weirParamSpring.target : demo.defaultParam;
    activeDemoIdx = idx;
    if(closeUp) frameInspection(idx);
    // Expand hit volume upward over the rising smoke column when Demo 04 (Incense) is active!
    if (idx === 3) {
      hero.heroHitMesh.scale.set(1.28, 2.94, 1.28);
      hero.heroHitMesh.position.set(0, DESK_Y + 0.83, DESK_Z - 0.05);
    } else {
      hero.heroHitMesh.scale.set(1, 1, 1);
      hero.heroHitMesh.position.copy(HERO_CENTER);
    }
    // Automatically hide the Cloth VAT inspector PiP when switching away from Demo 01
    if (idx !== 0 && inspectMode) {
      inspectMode = false;

      glassUI.setInspectVisible(false);
    }
    weirParamSpring.value = weirParamSpring.target = setting;
    weirParamSpring.velocity=0;
    autoPlayFlow=false;
    autoBtn.classList.remove('is-active');
    autoBtn.textContent='FLOW: MANUAL';
    autoBtn.disabled=idx===0;
    document.getElementById('gem-tray').hidden=idx!==2;
    weirTagText.textContent = demo.weirLabel;
    glassUI.presentDemo(demo, setting);
    if (withSound) audio.playStoneClick(idx);
  }

  function activateDrawer(idx) {
    audio.init();
    if (viewIdx!==0 || walkMode) applyCameraView(0);
    cabinet.select(idx);
    glassUI.setMobileExpanded(false);
  }

  // HUD Controls & Keyboard shortcuts
  const feedBtn = document.getElementById('btn-feed');
  const ringBtn = document.getElementById('btn-ring');
  const osdEl = document.getElementById('live-tokyo-osd');
  const autoBtn = document.getElementById('btn-autoplay');
  const paneBtn = document.getElementById('btn-pane');
  const soundBtn = document.getElementById('btn-sound');
  const fpsEl = document.getElementById('hud-fps');

  let ringLightOn = false;
  const ringLightSpring = new Spring1D(0.0, 140, 20); // Fast ~0.12s LED snap-on so AE visibly reacts!

  function selectFeed(index) {
    feed.select(index);
    const live = feed.mode===0;
    audio.setLiveFeedMode(live);
    feedBtn.textContent = 'Feed · '+profiles[feed.mode].name;
    feedBtn.classList.toggle('is-active',live);
    osdEl.classList.toggle('is-hidden',!live);
  }
  selectFeed(benchmark ? 2 : feed.mode);

  function toggleFeedMode() {
    audio.init();
    previousFeed=null;
    selectFeed((feed.mode+1)%profiles.length);
    audio.playHoverPing();
  }

  function toggleRingLight() {
    audio.init();
    ringLightOn = !ringLightOn;
    ringLightSpring.target = ringLightOn ? 1.0 : 0.0;
    if (ringBtn) {
      ringBtn.textContent = ringLightOn ? 'Ring on' : 'Ring off';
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
    if (e.key === '1') activateDrawer(0);
    else if (e.key === '2') activateDrawer(1);
    else if (e.key === '3') activateDrawer(2);
    else if (e.key === '4') activateDrawer(3);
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
    else if (e.key === '5') inspectBonsai();
    else if (e.key === '6') inspectWeir();
    else if (e.key === '7') enterGarden();
    else if (e.key === '8') inspectSoil();
    else if (e.key === '9') inspectHotei();
    else if (e.key === 'Escape' && soilLens()) inspectBonsai();
    else if (e.key === 'Escape' && (closeUp || bonsaiLens())) applyCameraView(0);
    else if (e.key === 'Escape' && garden.active) {
      if (garden.lamp) enterGarden();
      else applyCameraView(0);
    }
    else if (k === 'v') applyCameraView(walkMode ? 0 : viewIdx + 1);
    else if (!awayFromDesk() && !cabinet.paused && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      const step=!weirView && activeDemoIdx===2 ? 1/9 : .08;
      setWeir(currentRail().target+(e.key==='ArrowRight'?1:-1)*step);
      releaseWeir();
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
  const magnetPointer = createMagnetPointer(camera, HERO_CENTER);
  const dragPlaneHero = new THREE.Plane(new THREE.Vector3(0, 0, 1), -HERO_CENTER.z);
  const hitPoint = new THREE.Vector3();

  let lastWaterEvent=0;
  let dragMode = 'none'; // 'none' | 'hero' | 'weir' | 'clock' | 'barometer' | 'orbit' | 'pinch'
  let dragMoved = false, dialTravel = 0;
  let lastPtr = { x: 0, y: 0 };
  let lastTickStep = 0;

  // Multi-touch Pinch-to-Zoom tracking!
  const activeTouches = new Map();
  const pickTree = createTreePicker(office.bonsai);
  const viewTap = createInspectionTap({
    bonsai: inspectBonsai, soil: inspectSoil, inlet: inspectWeir, hotei: inspectHotei,
    lamp: () => enterGarden(true), sand: () => enterGarden(),
  });
  let lastPinchDist = 0;

  function setWeir(x){
    if (weirView) {
      waterRail.target=THREE.MathUtils.clamp(x,0,1);
      return;
    }
    autoPlayFlow=false;
    autoBtn.classList.remove('is-active');
    autoBtn.textContent='FLOW: MANUAL';
    weirParamSpring.target=THREE.MathUtils.clamp(x,0,1);
    if(activeDemoIdx===0) cloth.seek(weirParamSpring.target);
  }
  const syncWeir = connectWeir({seek:setWeir, finish:releaseWeir});
  function releaseWeir(){
    if (weirView) return;
    if(activeDemoIdx===0) cloth.resume();
    if(activeDemoIdx===2) setWeir(Math.round(weirParamSpring.target*9)/9);
  }
  const pickables = [
    ...cabinet.proxies,...cabinet.cuts,...props.deskItems,displayStand,
    cloth.mesh,
    desk.mount,
    desk.weirStone,
    hero.waterMesh,

    desk.clockGroup,
    desk.baroGroup,
    tripod.group,
    hero.heroHitMesh,
  ];

  function raycastScene(clientX, clientY, pointerType = 'mouse') {
    pointerNdc.x = (clientX / vpWidth) * 2 - 1;
    pointerNdc.y = -(clientY / vpHeight) * 2 + 1;
    aimFrame(raycaster,pointerNdc,camera);
    if (hoteiView || garden.active) return null;
    const tree = soilLens() ? null : pickTree(raycaster, bonsaiLens());
    if (awayFromDesk() || cabinet.paused) {
      const cameraHit = tripod.group.visible && raycaster.intersectObject(tripod.group,true)[0];
      if (cameraHit && (!tree || cameraHit.distance < tree.distance)) return {kind:'tripod'};
      return tree;
    }
    return pickDesk(clientX, clientY, pointerType, tree);
  }

  function pickDeskControl(clientX, clientY) {
    for (const [obj,kind] of [[desk.clockGroup,'clock'],[desk.baroGroup,'barometer']]){
      const p=projectToScreen(obj.position,camera,vpWidth,vpHeight);
      if(p && camera.position.z>-.4 && Math.hypot(p.x-clientX,p.y-clientY)<25) return {kind,point:obj.position};
    }
    // The tiny stone stays grabbable with a thumb even at portrait scale.
    const stone=projectToScreen(desk.weirStone.position,camera,vpWidth,vpHeight);
    if(stone && Math.hypot(stone.x-clientX,stone.y-clientY)<(isPortrait?20:13)
        && camera.position.y>DESK_Y && camera.position.z>WEIR_Z){
      return {kind:'weir',point:desk.weirStone.position,data:desk.weirStone.userData};
    }
    return null;
  }
  function pickable(m) {
    if (m === desk.mount) return !weirView;
    if (m === tripod.group) return m.visible;
    if (m === cloth.mesh) return !cabinet.busy && activeDemoIdx === 0;
    if (m === hero.heroHitMesh) return !cabinet.busy && activeDemoIdx !== 0;
    if (m.userData.kind === 'cut') return m.visible && activeDemoIdx === 2 && !cabinet.busy;
    return true;
  }
  function pickSurface(tree) {
    const hits = raycaster.intersectObjects(pickables.filter(pickable), true);
    // The forgiving smoke/magnet target can cover the trough. Direct
    // touches of real desk objects always take priority over empty air.
    let heroHit = null;
    for (const h of hits) {
      if (tree && h.distance > tree.distance) return tree;
      if (h.object === hero.heroHitMesh) {
        heroHit = {kind:'hero',data:h.object.userData,point:h.point};
        continue;
      }
      let obj = h.object;
      while (obj && !obj.userData.kind) obj = obj.parent;
      if (obj) return { kind: obj.userData.kind, data: obj.userData, point: h.point, uv:h.uv };
    }
    return tree || (weirView ? null : heroHit);
  }
  function pickDesk(clientX, clientY, pointerType, tree) {
    const hit = pickDeskControl(clientX, clientY) || pickSurface(tree);
    if (!weirView && activeDemoIdx === 1 && !cabinet.busy && (!hit || hit.kind === 'hero')) {
      return magnetPointer.pick(raycaster.ray, pointerType, vpHeight);
    }
    return hit;
  }

  function sceneTarget(e) {
    const hit = raycastScene(e.clientX, e.clientY, e.pointerType);
    if (walkMode && (!hit || hit.kind === 'bonsai')) {
      const kind = garden.target(e);
      if (kind) return { kind };
    }
    return hit;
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
    if (garden.active) return garden.press(e);
    activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activeTouches.size >= 2) {
      viewTap.cancel();
      if(dragMode==='handkerchief') cloth.release();
      if(dragMode==='weir' && activeDemoIdx===0) cloth.resume();
      dragStrengthSpring.target=0;
      dragMode = 'pinch';
      lastPinchDist = computePinchDistance();
      return;
    }

    lastPtr.x = e.clientX;
    lastPtr.y = e.clientY;
    dragMoved = false;
    dialTravel = 0;
    const hit = sceneTarget(e);

    menu.open=false;
    if (!hit || viewTap.accepts(hit.kind)) {
      viewTap.begin(e, hit?.kind);
      dragMode = 'orbit';
      tryCapture(e.pointerId);
      return;
    }

    if (hit.kind === 'tripod') {
      // Tapping the physical 3D camera-on-tripod smoothly glides you back into its optical lens!
      applyCameraView(0);
      audio.playHoverPing();
    } else if (hit.kind === 'clock' || hit.kind === 'barometer') {
      instrument(hit.kind);
      dragMode = hit.kind;
      audio.playClockTick();
      tryCapture(e.pointerId);
    } else if(hit.kind==='drawer'){
      activateDrawer(hit.data.index);
    } else if(hit.kind==='cut'){
      cabinet.select(2,hit.data.index);
    } else if(hit.kind==='paper'||hit.kind==='pencil'){
      dragMode=hit.kind;
      props.interact(dragMode,raycaster.ray);
      tryCapture(e.pointerId);
    } else if(hit.kind==='handkerchief'){
      dragMode='handkerchief';
      cloth.grab(hit.point,hit.uv);
      tryCapture(e.pointerId);
    } else if(hit.kind==='water'){
      dragMode='water';
      lastWaterEvent=e.timeStamp;
      dragWorld.copy(hit.point);
      weirSplash.injectImpulse(hit.point.x,hit.point.z,0,0,1);
      tryCapture(e.pointerId);
    } else if(hit.kind==='weir' && !cabinet.busy){
      dragMode='weir';
      setWeir(currentRail().value);
      audio.playStoneClick(1);
      tryCapture(e.pointerId);
    } else if (hit.kind === 'hero') {
      // Direct tactile touch-and-drag manipulation of the active 3D sculpture or Incense Smoke whorls!
      dragMode = 'hero';
      dragWorld.copy(hit.point);
      dragDelta.set(0, 0, 0);
      dragStrengthSpring.target = 1.0;
      if (activeDemoIdx === 3) {
        hero.incense.injectRay(raycaster.ray,new THREE.Vector3());
        dragPlaneHero.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()),hero.heroHitMesh.position);
        raycaster.ray.intersectPlane(dragPlaneHero,dragWorld);
      }
      audio.playHoverPing();
      tryCapture(e.pointerId);
    }
  });

  function scaleLens(ratio) {
    const minimum = soilLens() ? .047 : .42;
    camZoomSpring.target = THREE.MathUtils.clamp(camZoomSpring.target * ratio, minimum, 1.28);
  }

  canvas.addEventListener('pointermove', (e) => {
    if (garden.active) return garden.move(e);
    if (viewTap.move(e)) return;
    if (activeTouches.has(e.pointerId)) {
      activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Two-finger Pinch-to-Zoom!
    if (activeTouches.size >= 2 || dragMode === 'pinch') {
      const dist = computePinchDistance();
      if (dist > 10 && lastPinchDist > 10) {
        scaleLens(lastPinchDist / dist);
      }
      lastPinchDist = dist;
      return;
    }

    const dx = e.clientX - lastPtr.x;
    const dy = e.clientY - lastPtr.y;
    lastPtr.x = e.clientX;
    lastPtr.y = e.clientY;
    if (dragMode==='clock' || dragMode==='barometer') {
      dialTravel+=Math.abs(dx)+Math.abs(dy);
      if (dialTravel>4) dragMoved=true;
    } else if(Math.abs(dx)+Math.abs(dy)>2) dragMoved=true;
    if(dragMode==='handkerchief'){
      pointerNdc.set(e.clientX/vpWidth*2-1,1-e.clientY/vpHeight*2);
      aimFrame(raycaster,pointerNdc,camera);
      cloth.drag(raycaster.ray);
      return;
    }

    pointerNdc.x = (e.clientX / vpWidth) * 2 - 1;
    pointerNdc.y = -(e.clientY / vpHeight) * 2 + 1;
    aimFrame(raycaster,pointerNdc,camera);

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

    if (dragMode==='barometer'){
      baroAccum+=dx;
      while(Math.abs(baroAccum)>=24){
        const step=Math.sign(baroAccum);
        baroAccum-=24*step;
        dragMoved=true;
        weather.setPreset(weather.presetIdx+step,false);
        audio.playClockTick();
        updateWeatherBtn();
      }
      return;
    }
    if(dragMode==='pencil'||dragMode==='paper'){
      props.interact(dragMode,raycaster.ray,dx+dy);
      return;
    }
    if(dragMode==='weir'||dragMode==='water'){
      if(raycaster.ray.intersectPlane(dragPlaneY,hitPoint)){
        const cx=THREE.MathUtils.clamp(hitPoint.x,WEIR_MIN_X,WEIR_MAX_X);
        if(dragMode==='weir') setWeir((cx-WEIR_MIN_X)/(WEIR_MAX_X-WEIR_MIN_X));
        else {
          const elapsed=Math.max(.008,Math.min(.08,(e.timeStamp-lastWaterEvent)/1000));
          lastWaterEvent=e.timeStamp;
          dragDelta.copy(hitPoint).sub(dragWorld).multiplyScalar(1/elapsed).clampLength(0,2);
          if(Math.abs(hitPoint.z-WEIR_Z)<.085 && Math.abs(hitPoint.x)<.52){
            weirSplash.injectImpulse(hitPoint.x,hitPoint.z,dragDelta.x,dragDelta.z,Math.min(1,dragDelta.length()*.55));
          }
          dragWorld.copy(hitPoint);
        }
      }
      return;
    }

    if (dragMode === 'hero') {
      if (activeDemoIdx === 2) {
        // Crystal Prism: tactile 3D rotational drag with angular inertia!
        presentPixel = false;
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
          hero.incense.injectRay(raycaster.ray,dragDelta);
          dragWorld.copy(hitPoint);
        }
      } else {
        magnetPointer.move(raycaster.ray,e.pointerType,vpHeight,dragWorld);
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
    const h = sceneTarget(e);
    hoveredHit = h ? { kind: h.kind, index: h.data?.index } : null;
    canvas.style.cursor = h
      ? (h.kind === 'drawer' || h.kind === 'tripod' || viewTap.accepts(h.kind)) ? 'pointer' : 'grab'
      : 'default';
  });

  function finishDeskGesture(e) {
    if (dragMode === 'clock' && !dragMoved && e.type!=='pointercancel') cycleClockPreset();
    if (dragMode === 'barometer' && !dragMoved && e.type!=='pointercancel') {
      weather.cyclePreset();
      audio.playClockTick();
      updateWeatherBtn();
    }
    if(dragMode==='clock'||dragMode==='barometer') instrument(dragMode);
    if(dragMode==='pencil') props.savePencil();
    if(dragMode==='handkerchief') cloth.release();
    if(dragMode==='weir') releaseWeir();
  }
  function onPointerRelease(e) {
    if (garden.active) garden.release(e);
    if(!activeTouches.delete(e.pointerId)) return;
    if (dragMode === 'orbit') viewTap.finish(e, event => sceneTarget(event)?.kind);
    hoveredHit = null;
    if (dragMode === 'pinch') {
      if (activeTouches.size < 2) {
        dragMode = 'none';
        lastPinchDist = 0;
      }
      return;
    }
    finishDeskGesture(e);
    dragMode = 'none';
    dragStrengthSpring.target = 0.0;
    dragDelta.set(0, 0, 0);
  }
  window.addEventListener('pointerup', onPointerRelease);
  window.addEventListener('pointercancel', onPointerRelease);
  canvas.addEventListener('lostpointercapture', () => viewTap.cancel());
  window.addEventListener('blur', () => {
    viewTap.cancel();
    for (const pointerId of activeTouches.keys()) onPointerRelease({pointerId, type:'pointercancel'});
  });

  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (garden.active) return;
      if (soilLens()) {
        scaleLens(Math.exp(e.deltaY*.002));
      } else if (walkMode) {
        camZoomSpring.target = Math.max(0.42, Math.min(1.28, camZoomSpring.target + e.deltaY * 0.0007));
      } else {
        camDistSpring.target = Math.max(0.65, Math.min(2.65, camDistSpring.target + e.deltaY * 0.0011));
        camZoomSpring.target = Math.max(0.55, Math.min(1.22, camZoomSpring.target + e.deltaY * 0.0003));
      }
    },
    { passive: false }
  );

  await roomGPU.ready;
  applyLayout();
  selectDemo(0, false);
  updateWeatherBtn();

  // =========================================================================
  // MAIN RENDER LOOP (120–240Hz Ready!)
  // =========================================================================
  let lastTime = performance.now();
  const fogNight = new THREE.Color(0x0a0f1c);
  const fogDay = new THREE.Color(0x9cb4cc);
  const fogCloud = new THREE.Color(0x7c8a98);
  const fogTwi = new THREE.Color(0x8a5238);
  const deskBounds = new THREE.Box3(new THREE.Vector3(-.8, .4, -1), new THREE.Vector3(.8, .69, -.14));
  const worktopView = new THREE.Frustum(), worktopVP = new THREE.Matrix4();
  function shadowKey(weirX, hour, pressure, second) {
    const roomKey = [office.garden.visible, activeCamId, tripod.group.visible, props.shadowRevision,
      Math.floor(hour * 60), Math.round(pressure), second];
    if (cabinet.parked) return roomKey.join('/');
    if (cabinet.busy || activeDemoIdx === 1) return null;
    if (activeDemoIdx === 3) roomKey.push(hero.incense.shadowRevision);
    if (weirSplash.body.age < .8) return null;
    return [...roomKey, activeDemoIdx, weirSplash.body.index, Math.round(weirX * 2048)].join('/');
  }
  const prepareView = prepareMaterials(renderer, scene, camera, hero, {
    instrumentation, textures, target: sceneRT, postScene: post.postScene, postCam: post.postCam,
    desk: desk.group, cloth: cloth.group, city: city.group, weather: weather.group,
    room: office.room, speaker: acousticProps.group, tripod: tripod.group,
    mirrorView: mirror.view, filters: projectDesk.view, cutSample: cabinet.cuts[0], garden: office.garden,
  });
  let contextLost = false, frameIndex = 0, cameraElapsed=0;
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    contextLost = true;
    if(roomGPU.native) return;
    prepareView.onContextLost();
    botanicalDetail.invalidate();
    roomGPU.hide();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    instrumentShadows(renderer, instrumentation);
    officeIBL.lastKey = '';
    post.temporal.reset();
    feed.select(feed.mode);
    prepareView.invalidate();
    contextLost = false;
  });
  let fpsAccum = 0;
  let fpsFrames = 0, lastExposure = 0;
  const camFwdVec = new THREE.Vector3(0, 0, -1);
  const ringTargetPos = new THREE.Vector3();

  function reportRate(fps) {
    const inspection=botanicalDetail.status();
    const band=document.getElementById('hud-band');
    const gpu=roomGPU.stats;
    band.hidden=!inspection?.active && !gpu.active;
    if(inspection?.active) band.textContent=`WebGPU \u00b7 ${inspection.stepMm} mm`;
    else if(gpu.active) band.textContent=`WebGPU \u00b7 ${gpu.output.join('\u00d7')}`;
    return inspection?.active || (gpu.active && feed.mode!==0) ? fps : fpsFrames / fpsAccum;
  }

  function updateRenderBudget(rate, idle) {
    const professional = roomGPU.native && feed.mode === 1;
    const canReconstruct = professional && !plan.constrained && !closeUp && !soilLens();
    const eligible = idle && usingSplatRoom && fpsAccum < .75 && !(overrideScale && roomGPU.native);
    const ratio = sampleBudget(rate, eligible, instrumentation.gpuPressure(), canReconstruct);
    if (ratio !== null) resizeTargets(ratio);
  }

  function animate(now) {
    requestAnimationFrame(animate);
    if (contextLost && !roomGPU.native) return;
    if(materialScale!==(soilLens()?1:roomGPU.scale)) resizeTargets(requestedRatio);
    const elapsed = Math.max(0,(now-lastTime)*.001);
    const dt = Math.min(elapsed, .05);
    lastTime = now;
    const time = now * 0.001;

    fpsAccum += elapsed;
    fpsFrames++;
    if (fpsAccum >= 0.45) {
      const fps = Math.round((feed.samples-lastExposure)/fpsAccum);
      lastExposure = feed.samples;
      fpsEl.textContent = `${fps} FPS \u00b7 ${sceneRT.width}\u00d7${sceneRT.height}`;
      const idle = !document.hidden && dragMode === 'none' && (!cabinet.busy || cabinet.parked);
      updateRenderBudget(reportRate(fps), idle);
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

    // 2. Update Weather System & Interactive Physical 3D Desk Clock + Brass Barometer
    const solarHour = THREE.MathUtils.clamp(activeHour, 5.5, 20);
    sunLight.position.fromArray(solarPosition(solarHour));
    weather.state.sunDir.subVectors(sunLight.position, sunLight.target.position).normalize();
    const wx = weather.update(dt, time, dayFactor, activeHour);
    if (wx.strikeStart) audio.playThunder(wx.strike, camera.position);
    const second = Math.floor(Date.now() / 1000) % 60;
    desk.updateInstruments(activeHour, wx.pressure, second, weather.target);

    // 3. Update the environment map and switch to the decoded regions once sorted.
    if(!roomGPU.native) scene.environment = officeIBL.update(dayFactor, twilight, wx.cloudCover, wx.lightning);
    const splatReady = splatRoom.isReady();
    usingSplatRoom = splatReady;
    scene.environmentRotation.y = officeIBL.iblReadyCount >= officeIBL.neededCount ? Math.PI / 2 : 0;
    // Cloud hides direct sun long before it extinguishes the sky dome.
    // The garden streaming in must never turn down the room lights.
    const overcast = THREE.MathUtils.smoothstep(wx.cloudCover, .16, .98);
    const lights = sourceBalance(dayFactor,twilight,overcast);
    lights.sun *= cloudShadow(wx, wx.sunDir, time, sunLight.target.position);
    const aperture = skylineFlux(wx.sunDir.toArray());
    office.updateLighting?.(lights);
    const { sky } = lights;
    const sun = lights.sun / 5.655;
    scene.environmentIntensity = lights.environment;
    sunLight.intensity = lights.sun;
    sunLight.color.setRGB(1, .84 - twilight * .36, .65 - twilight * .46);
    deskLamp.intensity = lights.lamp;
    hemiLight.intensity = lights.hemisphere;
    office.hallwaySpot.intensity = lights.hall;
    office.spillLight.intensity = lights.spill;
    office.oil.update(dt,time,lights.oil,dayFactor);
    office.indirect.update(sun * aperture, sky + wx.lightning * .65, lights.lamp, twilight, lights.hall);
    lightningLight.position.copy(wx.strike);
    lightningLight.intensity = wx.lightning * 8.3 / (1 + wx.strike.lengthSq() * 8.9e-7);

    // Update exterior atmospheric fog color & density to match time of day + weather
    scene.fog.color.copy(fogNight).lerp(fogDay, dayFactor)
      .lerp(fogCloud, wx.cloudCover * dayFactor).lerp(fogTwi, twilight * 0.55);
    scene.fog.density = 0.0032 + wx.fogDensity * 0.0155;

    // 4. Update Calm Time-Integrated Water & Consistent Weir Slider
    const away = awayFromDesk();
    if (away && !cabinet.paused) {
      if (dragMode==='handkerchief') cloth.release();
      if (dragMode==='weir' && activeDemoIdx===0) cloth.resume();
      if (dragMode!=='pinch' && dragMode!=='orbit') dragMode='none';
      dragStrengthSpring.target=0;
      instrumentUntil=0;
      hoveredHit=null;
    }
    if (!cabinet.parked || !away) cabinet.park(away,elapsed);
    const paused = cabinet.paused;
    weirSplash.group.visible = desk.weirStone.visible = desk.weirTicks.visible = hero.waterMesh.visible = !paused;
    const gyroOffNow = gyro.step(dt);
    let weirParam = weirParamSpring.value, weirX = desk.weirStone.position.x;
    let railParam = currentRail().value;
    if (paused) {
      audio.pauseWater();
      weirSplash.dryDesk(dt);
      hero.incense.light.intensity=0;
      hero.prismGroup.children[1].visible=false;
    } else {
      cabinet.update(dt,activeFabricFinish);
      props.update(dt);
      if (autoPlayFlow && activeDemoIdx!==0 && dragMode !== 'weir') {
        weirParamSpring.target = 0.5 + 0.44 * Math.sin(time * 0.28);
      }
      const prevWeir = railParam;
      if(activeDemoIdx===0){
        weirParamSpring.value=weirParamSpring.target=cloth.progress;
        weirParamSpring.velocity=0;
      }
      weirParam = Math.max(0, Math.min(1, weirParamSpring.step(dt)));
      railParam = weirView ? THREE.MathUtils.clamp(waterRail.step(dt),0,1) : weirParam;
      const weirVel = (WEIR_MAX_X-WEIR_MIN_X)*(railParam - prevWeir) / Math.max(dt, 0.001);
      weirX = WEIR_MIN_X + railParam * (WEIR_MAX_X - WEIR_MIN_X);
      // Hold the camera while a pointer owns the 3D stone. Tracking the
      // pointer and the camera simultaneously would feed back into picking.
      if (weirView && dragMode !== 'weir') {
        // Leave room for the full rise of the deck-mounted spout.
        const inlet=THREE.MathUtils.smoothstep(-weirX,.24,.435);
        camTgtX.target = weirX * 1.067 - inlet*(isPortrait ? .041 : .025);
        camTgtY.target = DESK_Y - .012 + inlet*.079;
        camPitchSpring.target = .92 - inlet*.465;
        camDistSpring.target = (isPortrait ? .49 : .56) + inlet*(isPortrait ? .165 : .058);
        camYawSpring.target = THREE.MathUtils.lerp(.48*weirX,.615,inlet);
      }
      hero.waterUniforms.uDayFactor.value = dayFactor;
      weirSplash.step(dt,weirX,weirVel,gyroOffNow.yaw*.6,gyroOffNow.pitch*.6,dayFactor,
        cabinet.busy || (!weirView && activeDemoIdx===0 && dragMode!=='weir'));

      weirTray.sync();
      audio.updateWater(
        railParam * 0.55 + weirSplash.getSplashEnergy() * 0.45,
        Math.abs(weirVel) * 0.40 + weirSplash.getSplashEnergy() * 0.55,
        { x: weirX, y: DESK_Y, z: WEIR_Z }
      );
    }

    trayView.target = (isPortrait && !walkMode && !closeUp && viewIdx===0 && activeDemoIdx===2) ? 1 : 0;
    const trayFraming = trayView.step(dt);
    const gyroOff = gyroOffNow;
    // Pull back for a cut or keyboard selection even during Inspect.
    // Keep the returning specimen in view all the way to the tray.
    const taking = cabinet.mode==='taking' && cabinet.lift<.33;
    drawerView.target = closeUp && !away && (taking || cabinet.mode==='returning') ? 1 : 0;
    const reveal = drawerView.step(dt);
    const zoomScale = THREE.MathUtils.lerp(camZoomSpring.step(dt), 1.0, reveal);
    const desiredFov = focusField(deskFov()*zoomScale,post.uniforms.uFocusDist.value,feed.mode);
    if (Math.abs(desiredFov - lastAppliedFov) > 0.001) {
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

      target.copy(walkPosTarget);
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
      }
      constrainCamera(walkPos,walkPosTarget,true,cabinet.drawers,cameraCandidate);
      walkPosTarget.copy(cameraCandidate);
      followWalk(walkPos, target, walkPosTarget, dt);
      camera.position.copy(walkPos);
      target.set(
        camera.position.x - Math.sin(activeYaw) * Math.cos(activePitch),
        camera.position.y + Math.sin(activePitch),
        camera.position.z - Math.cos(activeYaw) * Math.cos(activePitch)
      );
      camera.lookAt(target);
    } else {
      // Uncapped 360° orbit around target (starts aligned with tripod lens, leaves tripod planted when swiping!)
      activeYaw = camYawSpring.step(dt) + (garden.active ? 0 : gyroOff.yaw);
      activePitch = Math.max(-0.80, Math.min(garden.active ? 1.48 : 0.96, camPitchSpring.step(dt) + (garden.active ? 0 : gyroOff.pitch) + .223*trayFraming));
      activePitch = THREE.MathUtils.lerp(activePitch, .39, reveal);
      activeYaw *= 1-reveal;
      const dist = THREE.MathUtils.lerp(camDistSpring.step(dt) + .27*trayFraming, isPortrait?2.13:1.72, reveal);
      target.set(camTgtX.step(dt)+.045*trayFraming, camTgtY.step(dt), camTgtZ.step(dt));
      camera.position.set(
        Math.max(-1.62, Math.min(1.62, target.x + Math.sin(activeYaw) * Math.cos(activePitch) * dist)),
        Math.max(0.24, Math.min(2.68, target.y + Math.sin(activePitch) * dist)),
        Math.max(-1.58, Math.min(1.62, target.z + Math.cos(activeYaw) * Math.cos(activePitch) * dist))
      );
      if (walkReturn < 1) walkReturn = returnFromWalk(camera.position, target, walkPos, walkReturn, dt);
      camera.lookAt(target);
    }

    const camProf = CAMERA_PROFILES[activeCamId] || CAMERA_PROFILES.camcorder;
    const ringVal = Math.max(0, Math.min(1, ringLightSpring.step(dt)));
    feed.setInteraction?.({ dragging: dragMode !== 'none' });
    feed.setResidualAo?.(lights.residualAoStrength);
    feed.configure(camProf.lens,ringVal);

    if (away) office.room.userData.prepareTea?.();
    constrainCamera(lastSafePosition,camera.position,walkMode,cabinet.drawers,cameraCandidate);
    camera.position.copy(cameraCandidate);
    if(walkMode) {
      walkPos.copy(camera.position);
      target.copy(camera.position).add(camera.getWorldDirection(camFwdVec));
    }
    lastSafePosition.copy(camera.position);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    city.update(time, dayFactor, twilight, wx, elapsed, camera);
    const roomDue=!roomGPU.stats.active || (!roomGPU.busy() && feed.ready(now));
    if(roomDue && !roomGPU.native) windowProbe.update(renderer, time, wx.lightning > .1, paused);

    weather.group.visible = city.group.visible;
    renderDetail = THREE.MathUtils.damp(renderDetail, sampleBudget.detail, 5, dt);
    const groveCoverage = botanicalDetail(camera, dayFactor, twilight, wx.lightning, ringVal, renderDetail,
      { native:roomGPU.native, wind: wx.wind, time, sky, prepareView, instrumentation, walkMode,
        mirrorZ:roomGPU.native && office.windowGlass.visible ? office.windowGlass.position.z : undefined,
        rasterHeight:sceneRT.height, height:soilLens() ? sceneRT.height : 0 });
    cloth.setDetail(renderDetail);
    hero.incense.setDetail(renderDetail);
    hero.optics.setDetail(renderDetail);
    hero.waterUniforms.uRing.value=ringVal;
    hero.waterUniforms.uDetail.value = renderDetail;
    hero.waterUniforms.uSunDir.value.copy(wx.sunDir);
    hero.waterUniforms.uSunPower.value = sun;
    camera.getWorldDirection(camFwdVec);

    // V13 True 3D HRTF Spatial Audio Listener synced to camera + Bass-Reactive Speaker Woofer!
    audio.updateSpatialListener(camera.position, camFwdVec, camera.up);
    acousticProps.update(time, audio.muted, audio.getBassPulse());

    // V12 Camera-Mounted LED Ring Light (tracks active camera viewpoint & illuminates desk/bonsai/plaque!)
    ringSpotLight.position.copy(camera.position);
    ringTargetPos.copy(camera.position).addScaledVector(camFwdVec, 2.2);
    ringSpotLight.target.position.copy(ringTargetPos);
    ringSpotLight.target.updateMatrixWorld();
    // Walk can get within 15 cm of a book. Protect the close highlights.
    const ringPower = lights.ring * (walkMode ? .35 : garden.lamp ? .18 : 1);
    ringSpotLight.intensity = ringVal * ringPower;
    ringFillLight.position.copy(camera.position);
    ringFillLight.intensity = ringVal * ringPower * .096;

    air.update({ time, camera, toSun: wx.sunDir, lights, twilight, aperture });

    tripod.setCameraShape(camProf.shapeId);
    tripod.update(time, camera.position);
    // A lens looking down into the open tray is still on its own tripod.
    if (!walkMode && viewIdx===0 && Math.abs(activeYaw)<.22 && camera.position.z>.9) tripod.group.visible=false;
    if (garden.active) tripod.group.visible=false;
    tripod.setRingLight(ringVal);

    office.windowGlassUniforms.uWind.value = wx.wind;
    office.windowGlassUniforms.uFilm.value = wx.film;
    office.windowGlassUniforms.uTime.value = time;
    office.windowGlassUniforms.uNightVis.value = Math.max(0.0, nightFactor + twilight * 0.65);
    office.windowGlassUniforms.uRainAmt.value = wx.rain;
    office.windowGlassUniforms.uSnowAmt.value = wx.snow;
    office.windowGlassUniforms.uFogAmt.value = wx.fogDensity;
    office.windowGlassUniforms.uCameraShape.value = camProf.shapeId;
    office.windowGlassUniforms.uRingLight.value = ringVal;
    if (roomDue && !roomGPU.native && city.group.visible) reflectPane(renderer,camera,lights,wx);

    // 6. Update Hero Demonstrations & Direct Touch-and-Drag Physics

    const fVis=activeDemoIdx===1?1:0;
    const pVis=activeDemoIdx===2?1:0;
    const iVis=activeDemoIdx===3?1:0;
    if (!paused) {
      const dStr = Math.max(0, Math.min(1, dragStrengthSpring.step(dt)));
      if(inspectMode && geomVideo.ready){
        const frame=Math.floor(weirParam*(geomVideo.meta.frames-1));
        geomVideo.drawInspectorCanvas(glassUI.pipCanvas,weirParam);
        glassUI.pipFrameEl.textContent='ARCHIVE  /  '+frame+' OF '+(geomVideo.meta.frames-1);
      }

      // Magnetic surface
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

      // Crystal with independent angular inertia
      hero.prismGroup.visible = pVis > 0.02;
      if (hero.prismGroup.visible) {
        turnGem(dt);
        hero.prismGroup.rotation.copy(prismRot);
        hero.prismGroup.position.y = HERO_CENTER.y + Math.sin(time * 1.2) * 0.012;
        hero.prismGroup.scale.setScalar(pVis);
        hero.prismUniforms.uDispersion.value = weirParam;
        hero.prismUniforms.uAlpha.value = pVis;
        hero.prismUniforms.uDayFactor.value = dayFactor;
        hero.prismUniforms.uTwilight.value = twilight;
      }
    }
    // Update the tray transforms before evaluating lighting and smoke.
    cabinet.apply(Math.round(dayFactor*512)/512,Math.round(ringVal*512)/512,camera);
    if (!paused) {
      hero.ferroUniforms.uSky.value = sky;
      hero.optics.step(dt,camera,ringVal,officeIBL,deskLamp,sunLight);
      hero.incense.update(dt, time, iVis, weirParam, dayFactor, wx.wind, camera.position);
      if (activeDemoIdx === 3) {
        const incSt = hero.incense.getStatus();
        glassUI.updateIncenseStatus(incSt.remainingSec, incSt.isLit, incSt.emberStoke);
      }
    }

    const focus = walkMode ? 0 : focusDistSpring.step(dt) + .94*reveal;
    // Advance both layers together. If either queue is full, keep the
    // last complete pose on screen, including any visible background.
    const nativeFrame=roomDue ? botanicalDetail.present(camera,sceneRT,soilLens() && feed.mode===2 && paused) : 'busy';
    const backdrop=nativeFrame==='composite';
    const drawRoom=!nativeFrame || backdrop;
    if (nativeFrame===true) {
      roomGPU.hide();
      feed.nativeExposure();
    }
    cameraElapsed+=elapsed;
    garden.update(dt,dayFactor);
    if (drawRoom && roomGPU.native) {
      textures.warmBatch({native:true});
      splatRoom.solid(groveCoverage);
      splatRoom.overlay.visible = weirSplash.wet;
      roomGPU.draw(camera,{backdrop,now,time,dayFactor,twilight,sky,focus,aperture,flash:wx.lightning,cloud:overcast,
        detail:sampleBudget.detail,
        ring:ringSpotLight,fill:ringFillLight,hour:activeHour,local:clockMode==='local',
        inspect:closeUp || soilLens() || CAMERA_VIEWS[viewIdx]?.id==='bonsai'});
      cameraElapsed=0;
    } else if (drawRoom) {
      splatRoom.overlay.visible = weirSplash.wet;
      instrumentation.measure('sparkPreparation', () => splatRoom.update(dayFactor, twilight, wx.lightning, ringVal, camera, {
        coverage: groveCoverage,
        weather: {direction: hero.waterUniforms.uSunDir.value, sun, sky, hour: solarHour, lamp: deskLamp.intensity, ring: ringSpotLight.intensity / 6.8}
      }));
      updateDeskCache(camera,sceneRT,splatReady && !cabinet.busy && !walkMode && viewIdx===0
        && Math.abs(activeYaw)<.05 && camera.position.z>.25 && activePitch>.1 && activePitch<.7);
      needsSnapshot=wx.film>.02 || (!paused && (!!pVis || !isMobileGPU || weirView));
      hero.waterUniforms.uHasRefract.value=needsSnapshot?1:0;
      // Keep moving light filters independent of the full-room depth maps.
      const nextPose = splatReady ? shadowKey(weirX, activeHour, wx.pressure, second) : null;
      worktopView.setFromProjectionMatrix(worktopVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      projectDesk(hero.waterUniforms.uSunDir.value, activeDemoIdx, nextPose, cabinet.parked,
        !cabinet.parked || worktopView.intersectsBox(deskBounds));
      refreshShadows(garden.shadowPose(nextPose), Math.round(solarHour * 120));
      renderer.setRenderTarget(sceneRT);
      prepareView(!away && !cabinet.busy && dragMode === 'none', camFwdVec, dt);
      mirror.render(renderer, camera, paused || weirView ? -1 : activeDemoIdx, cabinet.lift, renderDetail);
      instrumentation.measure('frame', () => {
        const inspect=closeUp || soilLens() || CAMERA_VIEWS[viewIdx]?.id==='bonsai';
        const fixed=(!cabinet.busy || cabinet.parked) && !garden.active && !soilLens() && !closeUp && !weirView &&
          (walkMode || CAMERA_VIEWS[viewIdx]?.id!=='street') && !wx.lightning && dragMode!=='clock';
        const light=fixed && {sun:lights.sun,lamp:lights.lamp,ring:ringVal,sky,hour:solarHour,
          environment:scene.environment,key:nextPose,parked:cabinet.parked};
        roomGPU.capture(camera,light,()=>post.capture(renderer,scene,camera,cameraElapsed,focus,inspect));
        cameraElapsed=0;
        roomGPU.display(camera,{now,hour:activeHour,local:clockMode==='local'});
      }, frameIndex++ % 20 === 0);
    }

    // 8. Update Etched Glass Pane & 3D-Projected Diegetic Labels (hover-peek in clean camera mode!)
    const stone = weirView ? weirTray.name : null;
    glassUI.updateContextual(railParam, stone);
    autoBtn.hidden=weirView;
    glassUI.update(dt, isPortrait ? gyroOff.yaw * 3.0 : pointerNdc.x, isPortrait ? gyroOff.pitch * 3.0 : pointerNdc.y);

    const atDesk=!away;
    labelsContainer.hidden=away || hoteiView;
    glassUI.paneEl.hidden=away || hoteiView;
    updateInspectionButtons(atDesk);
    document.body.classList.toggle('walking',walkMode);
    walkButton.textContent=away?'Desk':'Walk';
    const gemTray=document.getElementById('gem-tray');
    gemTray.hidden=activeDemoIdx!==2 || !atDesk || weirView || hoteiView;
    clothTray.hidden=activeDemoIdx!==0 || !atDesk || weirView || hoteiView || glassUI.mobileExpanded;
    weirTray.tray.hidden=!weirView || !atDesk;
    drawerLabels.forEach((button,i)=>{
      const pos=cabinet.drawers[i].group.position;
      const p=projectToScreen(new THREE.Vector3(pos.x,pos.y,pos.z+.047),camera,vpWidth,vpHeight);
      button.hidden=!atDesk || closeUp || camera.position.z<.35 || !p || p.x<-24 || p.x>vpWidth+24;
      if(button.hidden)return;
      // With a top drawer extended the lower pull can be occluded.
      // Keep its touch target outside the tray so all six cuts can be picked.
      const above = i%2 ? cabinet.drawers[i-1].group.position : null;
      const covered = above && above.z > pos.z+.07;
      button.classList.toggle('covered',!!covered);
      if (covered) {
        const corner=new THREE.Vector3(above.x,above.y-DRAWER.faceHeight/2,above.z+DRAWER.pullTip);
        const front=projectToScreen(corner,camera,vpWidth,vpHeight);
        if (front) {
          p.y=Math.max(p.y,front.y+24);
          p.x=front.x;
        }
      }
      button.classList.toggle('active',activeDemoIdx===i);
      button.setAttribute('aria-pressed',String(activeDemoIdx===i));
      const left=Math.max(42,Math.min(vpWidth-42,p.x));
      button.style.transform='translate3d('+left.toFixed(1)+'px,'+p.y.toFixed(1)+'px,0) translate(-50%,-50%)';
    });
    if(activeDemoIdx===2){
      const name=hero.optics.gemNames[Math.round(weirParam*9)];
      if (!weirView) glassUI.weirReadoutEl.textContent=name;
      cutButtons.forEach((b,i)=>b.setAttribute('aria-pressed',String(cabinet.cut===i)));
    }
    const tag=stone || (activeDemoIdx===2 ? glassUI.weirReadoutEl.textContent : DEMOS[activeDemoIdx].weirLabel);
    if(weirTagText.textContent!==tag) weirTagText.textContent=tag;
    syncWeir(railParam, glassUI.weirReadoutEl.textContent, away || hoteiView || cabinet.busy);
    const hint=instrumentUntil>now?instrumentKind:'';
    const cp = projectToScreen(new THREE.Vector3(desk.clockGroup.position.x, desk.clockGroup.position.y + 0.082, desk.clockGroup.position.z), camera, vpWidth, vpHeight);
    if (cp) {
      clockLabelEl.style.display = '';
      clockLabelEl.style.transform = `translate3d(${Math.max(54, Math.min(vpWidth - 54, cp.x)).toFixed(1)}px, ${cp.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      clockReadoutSpan.textContent = formatClock(activeHour);
      clockSubSpan.textContent = clockMode === 'local' ? 'LOCAL · DRAG DIAL' : 'MANUAL · TAP SYNC';
      clockLabelEl.classList.toggle('is-peek', hint==='clock' || hoveredHit?.kind === 'clock' || dragMode === 'clock');
    } else {
      clockLabelEl.style.display = 'none';
    }

    const bp = projectToScreen(new THREE.Vector3(desk.baroGroup.position.x, desk.baroGroup.position.y + 0.082, desk.baroGroup.position.z), camera, vpWidth, vpHeight);
    if (bp) {
      baroLabelEl.style.display = '';
      baroLabelEl.style.transform = `translate3d(${Math.max(58, Math.min(vpWidth - 58, bp.x)).toFixed(1)}px, ${bp.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      baroReadoutSpan.textContent = `${wx.label} · ${Math.round(wx.pressure)}`;
      baroSubSpan.textContent = weather.mode === 'live' ? 'LIVE GEO · DRAG' : 'BAROMETER · TAP';
      baroLabelEl.classList.toggle('is-peek', hint==='barometer' || hoveredHit?.kind === 'barometer' || dragMode === 'barometer');
    } else {
      baroLabelEl.style.display = 'none';
    }

    const wp = projectToScreen(new THREE.Vector3(weirX, DESK_Y - 0.04, WEIR_Z + 0.11), camera, vpWidth, vpHeight);
    if (wp && atDesk) {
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
