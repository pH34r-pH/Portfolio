import { WATER_VS, WATER_FS } from './weirWater.js';
import { TROUGH_W, TROUGH_D } from './weirHydraulics.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { DESK_Y, DESK_Z, WEIR_Z } from './deskBuilder.js';
import { weirBed } from './weirBed.js';
import { createDeskOptics } from './deskOptics.js';
import { createIncenseDemo } from './incense.js';

export const HERO_CENTER = new THREE.Vector3(0, DESK_Y + 0.25, DESK_Z - 0.05);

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
    uLandings: { value: new THREE.Vector4() },
    uResolution: { value: initialResolution.clone() },
    uWaterPhase: { value: 0.0 },
    uDayFactor: { value: 0.0 },
    uHasRefract: { value: 1.0 },
    uLamp: ferroUniforms.uLamp,
    uProbe: ferroUniforms.uProbe,
    uHasProbe: ferroUniforms.uHasProbe,
    uBedTex: { value: weirBed() },
    uWindowMap: ferroUniforms.uWindowMap,
    uDetail: { value: 1 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunPower: { value: 1 },
    uRing: { value: 0.0 },
  };
  const { uSunDir, uSunPower, uLamp, uRing } = waterUniforms;
  Object.assign(incenseSystem.smokeLight, { uSunDir, uSunPower, uLamp, uRing });
  const waterGeo = new THREE.PlaneGeometry(TROUGH_W, TROUGH_D, 224, 40);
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
