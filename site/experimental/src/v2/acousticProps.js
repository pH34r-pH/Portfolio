/**
 * V13 Grounded 3D Acoustic Architectural Props (Always Visible Above Cycles Room!):
 *  1. Minimalist Japanese Audiophile Hi-Fi Monitor Speaker on a Walnut & Brushed-Steel Stand
 *     standing along the left acoustic wall (-1.58, 0, +0.209), angled toward the desk & lounge,
 *     with a live bass-reactive woven woofer cone, silk dome tweeter, and warm amber power LED.
 *  2. Architectural Recessed 4-Way Louvered Ceiling HVAC Supply Diffuser mounted flush on the
 *     ceiling at (+0.36, 2.94, +0.22) so the overhead air vent is physically visible when looking up.
 *
 * Exports exact world-space 3D audio anchor coordinates so Web Audio HRTF PannerNodes stay
 * millimeter-locked to the physical geometry as you walk around or spin 360 degrees.
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { createBeveledBox } from './geoUtils.js';
import { ROOM_H } from './roomBuilder.js';
import { coating, grip, weave } from './hardwareFinish.js';
import { brushedFinish } from './surfaceWear.js';

export const SPEAKER_POS = new THREE.Vector3(-1.58, 0.0, 0.209);
export const SPEAKER_AUDIO_POS = new THREE.Vector3(-1.46, 0.72, 0.20);
export const HVAC_VENT_POS = new THREE.Vector3(0.36, ROOM_H - 0.03, 0.22);
export const HALLWAY_DOOR_AUDIO_POS = new THREE.Vector3(1.96, 1.52, 0.92);

const wooferOffset = -0.048;

// The moving diaphragm sits behind both front faces. Replace their flat
// triangles with a matching aperture hidden just under the rubber roll.
// Preserve the outer bevels, the rear panel and the original UV scale.
function boredPanel(w, h, d, bevel, segments) {
  const box = createBeveledBox(w, h, d, bevel, segments);
  const x = w / 2 - bevel, y = h / 2 - bevel;
  const outline = new THREE.Shape();
  outline.moveTo(-x, -y).lineTo(x, -y).lineTo(x, y).lineTo(-x, y);
  const bore = new THREE.Path();
  bore.absarc(0, wooferOffset, 0.052, 0, Math.PI * 2, true);
  outline.holes.push(bore);
  const plate = new THREE.ShapeGeometry(outline, 24).translate(0, 0, d / 2);
  const { normal } = box.attributes;
  const { uv, position } = plate.attributes;
  const scale = 1 / Math.max(0.35, h);
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, (position.getX(i) + w / 2) * scale, (position.getY(i) + h / 2) * scale);
  }
  const index = [];
  for (let i = 0; i < normal.count; i += 3) {
    if (normal.getZ(i) < 0.9999) index.push(i, i + 1, i + 2);
  }
  for (const i of plate.index.array) index.push(normal.count + i);
  box.clearGroups();
  box.setIndex(index);
  for (const [key, attribute] of Object.entries(plate.attributes)) {
    const merged = [...box.attributes[key].array, ...attribute.array];
    box.setAttribute(key, new THREE.Float32BufferAttribute(merged, attribute.itemSize));
  }
  plate.dispose();
  return box;
}

function diaphragm() {
  const geometry = new THREE.ConeGeometry(0.054, 0.018, 48, 1, true);
  const { position, uv } = geometry.attributes;
  // Project across the whole blank so the yarn doesn't fan out radially.
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, position.getX(i) * 125, position.getZ(i) * 125);
  }
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    side: THREE.BackSide,
    color: 0x302a2b,
    roughness: 0.61,
    normalMap: weave,
    normalScale: new THREE.Vector2(0.39, 0.39),
  }));
}

export function buildAcousticProps(textures) {
  const group = new THREE.Group();
  group.name = 'v13-grounded-acoustic-props';

  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x23252a,
    roughness: 0.61,
    roughnessMap: coating,
    metalness: 0.12,
  });
  const brushedAlumMat = brushedFinish('aluminium');
  const brassMat = brushedFinish('brass');
  const walnutMat = new THREE.MeshPhysicalMaterial({
    map: textures?.wood?.map || null,
    normalMap: textures?.wood?.normalMap || null,
    normalScale: new THREE.Vector2(0.24, 0.24),
    roughnessMap: textures?.wood?.roughnessMap || null,
    color: 0x4b3324,
    roughness: 0.46,
    metalness: 0.02,
    clearcoat: 0.16,
    clearcoatRoughness: 0.36,
  });
  const baffleMat = new THREE.MeshStandardMaterial({
    color: 0x14161a,
    roughness: 0.81,
    roughnessMap: coating,
  });
  const domeMat = new THREE.MeshPhysicalMaterial({
    color: 0x12151b,
    roughness: 0.38,
    roughnessMap: coating,
    sheen: 0.32,
    sheenColor: 0x878387,
    sheenRoughness: 0.52,
  });
  const ledMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.85, 1.10, 0.42),
  });

  // =========================================================================
  // 1. MINIMALIST JAPANESE HI-FI STUDIO MONITOR ON FLOOR STAND (Jazz Source!)
  // =========================================================================
  const speakerRoot = new THREE.Group();
  speakerRoot.position.copy(SPEAKER_POS);
  // Angled inward toward the desk & kotatsu seating zone
  speakerRoot.rotation.y = Math.PI * 0.44;
  group.add(speakerRoot);

  // Weighted floor plinth + 4 machined brass isolation spikes
  const basePlate = new THREE.Mesh(createBeveledBox(0.26, 0.016, 0.28, 0.003, 2), darkMetalMat);
  basePlate.position.y = 0.018;
  basePlate.castShadow = true;
  basePlate.receiveShadow = true;
  speakerRoot.add(basePlate);

  for (const sx of [-0.105, 0.105]) {
    for (const sz of [-0.115, 0.115]) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.009, 0.014, 10), brassMat);
      spike.rotation.x = Math.PI;
      spike.position.set(sx, 0.007, sz);
      speakerRoot.add(spike);
    }
  }

  // Twin acoustic-damped dark steel stand pillars + top isolation plate
  for (const px of [-0.048, 0.048]) {
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.016, 0.48, 16), darkMetalMat);
    pillar.position.set(px, 0.264, -0.01);
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    speakerRoot.add(pillar);
  }
  const topPlate = new THREE.Mesh(createBeveledBox(0.21, 0.012, 0.23, 0.002, 1), darkMetalMat);
  topPlate.position.set(0, 0.508, 0);
  topPlate.castShadow = true;
  speakerRoot.add(topPlate);

  // Hand-finished walnut monitor cabinet (0.22m W x 0.36m H x 0.24m D, bottom at Y = 0.514m)
  const cabCenterY = 0.696;
  const cabinet = new THREE.Mesh(boredPanel(0.22, 0.36, 0.24, 0.008, 3), walnutMat);
  cabinet.position.set(0, cabCenterY, 0);
  cabinet.castShadow = true;
  cabinet.receiveShadow = true;
  speakerRoot.add(cabinet);

  // Recessed matte charcoal front acoustic baffle (+Z face)
  const baffle = new THREE.Mesh(boredPanel(0.194, 0.332, 0.012, 0.003, 1), baffleMat);
  baffle.position.set(0, cabCenterY, 0.116);
  speakerRoot.add(baffle);

  // 5.25" Mid-Woofer assembly (with live bass-excursion cone!)
  const wooferY = cabCenterY + wooferOffset;
  const wooferTrim = new THREE.Mesh(new THREE.TorusGeometry(0.064, 0.0055, 14, 36), brushedAlumMat);
  wooferTrim.position.set(0, wooferY, 0.123);
  speakerRoot.add(wooferTrim);

  const wooferSurround = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.0075, 12, 48), grip());
  wooferSurround.position.set(0, wooferY, 0.122);
  speakerRoot.add(wooferSurround);

  // Inverted concave woven woofer cone + dust cap
  const wooferCone = new THREE.Group();
  wooferCone.position.set(0, wooferY, 0.121);
  const coneMesh = diaphragm();
  coneMesh.rotation.x = -Math.PI / 2;
  coneMesh.position.z = -0.006;
  const dustCap = new THREE.Mesh(new THREE.SphereGeometry(0.018, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), domeMat);
  dustCap.rotation.x = Math.PI / 2;
  dustCap.position.z = -0.008;
  wooferCone.add(coneMesh, dustCap);
  speakerRoot.add(wooferCone);

  // 1" Silk-dome Tweeter + recessed waveguide
  const tweeterY = cabCenterY + 0.088;
  const tweeterRing = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.004, 12, 28), brushedAlumMat);
  tweeterRing.position.set(0, tweeterY, 0.123);
  const tweeterDome = new THREE.Mesh(new THREE.SphereGeometry(0.014, 16, 12), domeMat);
  tweeterDome.scale.set(1, 1, 0.55);
  tweeterDome.position.set(0, tweeterY, 0.122);
  speakerRoot.add(tweeterRing, tweeterDome);

  // Slotted front bass-reflex acoustic port + tiny warm amber power indicator LED + brass badge
  const bassPort = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.014, 0.012), new THREE.MeshBasicMaterial({ color: 0x050608 }));
  bassPort.position.set(0, cabCenterY - 0.138, 0.118);
  const powerLed = new THREE.Mesh(new THREE.SphereGeometry(0.0032, 8, 6), ledMat);
  powerLed.position.set(0.072, cabCenterY - 0.138, 0.124);
  const badge = new THREE.Mesh(createBeveledBox(0.034, 0.008, 0.003, 0.0005), brassMat);
  badge.position.set(-0.074, cabCenterY - 0.138, 0.1235);
  speakerRoot.add(bassPort, powerLed, badge);

  // =========================================================================
  // 2. ARCHITECTURAL RECESSED CEILING HVAC SUPPLY DIFFUSER (Overhead Air Vent!)
  // =========================================================================
  const ventRoot = new THREE.Group();
  ventRoot.position.set(HVAC_VENT_POS.x, ROOM_H - 0.008, HVAC_VENT_POS.z);
  group.add(ventRoot);

  // Dark plenum recess backing behind louvers
  const plenumMat = new THREE.MeshBasicMaterial({ color: 0x07090d });
  const plenum = new THREE.Mesh(new THREE.PlaneGeometry(0.50, 0.50), plenumMat);
  plenum.rotation.x = Math.PI / 2;
  plenum.position.y = 0.004;
  ventRoot.add(plenum);

  // Outer flush beveled anodized aluminum ceiling trim frame (0.56m x 0.56m)
  const ventFrameMat = new THREE.MeshStandardMaterial({
    color: 0x262b33,
    roughness: 0.44,
    metalness: 0.72,
  });
  const borderT = 0.032;
  const frameN = new THREE.Mesh(createBeveledBox(0.56, 0.014, borderT, 0.002, 1), ventFrameMat);
  frameN.position.set(0, -0.004, -0.264);
  const frameS = frameN.clone();
  frameS.position.set(0, -0.004, 0.264);
  const frameW = new THREE.Mesh(createBeveledBox(borderT, 0.014, 0.50, 0.002, 1), ventFrameMat);
  frameW.position.set(-0.264, -0.004, 0);
  const frameE = frameW.clone();
  frameE.position.set(0.264, -0.004, 0);
  ventRoot.add(frameN, frameS, frameW, frameE);

  // Concentric 3-tier angled architectural supply diffuser louvers (4-way commercial office style!)
  for (const tierSize of [0.42, 0.29, 0.16]) {
    const tBar = 0.016;
    const lN = new THREE.Mesh(new THREE.BoxGeometry(tierSize, 0.010, tBar), ventFrameMat);
    lN.position.set(0, -0.007, -tierSize * 0.5 + tBar * 0.5);
    lN.rotation.x = 0.32;
    const lS = new THREE.Mesh(new THREE.BoxGeometry(tierSize, 0.010, tBar), ventFrameMat);
    lS.position.set(0, -0.007, tierSize * 0.5 - tBar * 0.5);
    lS.rotation.x = -0.32;
    const lW = new THREE.Mesh(new THREE.BoxGeometry(tBar, 0.010, tierSize - tBar * 1.5), ventFrameMat);
    lW.position.set(-tierSize * 0.5 + tBar * 0.5, -0.007, 0);
    lW.rotation.z = -0.32;
    const lE = new THREE.Mesh(new THREE.BoxGeometry(tBar, 0.010, tierSize - tBar * 1.5), ventFrameMat);
    lE.position.set(tierSize * 0.5 - tBar * 0.5, -0.007, 0);
    lE.rotation.z = 0.32;
    ventRoot.add(lN, lS, lW, lE);
  }
  const centerCap = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.009, 0.068), ventFrameMat);
  centerCap.position.y = -0.009;
  ventRoot.add(centerCap);

  // Subtle live woofer excursion pulse driven by the playing jazz rhythm!
  function update(time, isMuted, bassPulse = 0) {
    const exc = isMuted ? 0 : (Math.sin(time * 9.5) * 0.0005 + bassPulse * 0.0024);
    wooferCone.position.z = 0.121 + exc;
    const glow = isMuted ? 0.18 : (0.88 + 0.12 * Math.sin(time * 2.2));
    ledMat.color.setRGB(1.85 * glow, 1.10 * glow, 0.42 * glow);
  }

  return {
    group,
    speakerRoot,
    ventRoot,
    speakerAudioPos: SPEAKER_AUDIO_POS,
    hvacVentPos: HVAC_VENT_POS,
    hallwayDoorAudioPos: HALLWAY_DOOR_AUDIO_POS,
    update,
  };
}
