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
import { veneer } from './casework.js';
import { fixedParts } from './fixedParts.js';

export const SPEAKER_POS = new THREE.Vector3(-1.58, 0.0, 0.209);
export const SPEAKER_AUDIO_POS = new THREE.Vector3(-1.46, 0.72, 0.2);
export const HVAC_VENT_POS = new THREE.Vector3(0.36, ROOM_H - 0.03, 0.22);
export const HALLWAY_DOOR_AUDIO_POS = new THREE.Vector3(1.96, 1.52, 0.92);

const wooferOffset = -0.048;
const cabCenterY = 0.696;
const portOffset = -0.138;
const vec = (x, y, z) => new THREE.Vector3(x, y, z);
const forward = vec(0, 0, 1);

// The moving diaphragm sits behind both front faces. Replace their flat
// triangles with a matching aperture hidden just under the rubber roll.
// Preserve the outer bevels, the rear panel and the original UV scale.
function boredPanel(w, h, d, bevel, segments) {
  const box = createBeveledBox(w, h, d, bevel, segments);
  const x = w / 2 - bevel,
    y = h / 2 - bevel;
  const outline = new THREE.Shape();
  outline.moveTo(-x, -y).lineTo(x, -y).lineTo(x, y).lineTo(-x, y);
  const bore = new THREE.Path();
  bore.absarc(0, wooferOffset, 0.052, 0, Math.PI * 2, true);
  const port = new THREE.Path();
  port
    .moveTo(-0.055, portOffset - 0.007)
    .lineTo(-0.055, portOffset + 0.007)
    .lineTo(0.055, portOffset + 0.007)
    .lineTo(0.055, portOffset - 0.007)
    .closePath();
  outline.holes.push(bore, port);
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
  return new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      side: THREE.BackSide,
      color: 0x302a2b,
      roughness: 0.61,
      normalMap: weave,
      normalScale: new THREE.Vector2(0.39, 0.39),
    })
  );
}

function speakerFinishes(textures) {
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x23252a,
    roughness: 0.61,
    roughnessMap: coating,
    metalness: 0.12,
  });
  const brushedAlumMat = brushedFinish('aluminium');
  brushedAlumMat.color.multiplyScalar(0.56);
  const brassMat = brushedFinish('brass');
  const walnutMat = new THREE.MeshPhysicalMaterial({
    map: textures?.wood?.map || null,
    normalMap: textures?.wood?.normalMap || null,
    normalScale: new THREE.Vector2(0.24, 0.24),
    roughnessMap: textures?.wood?.roughnessMap || null,
    color: 0x6b4932,
    vertexColors: true,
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
    color: new THREE.Color(1.85, 1.1, 0.42),
  });

  return {
    steel: darkMetalMat,
    trim: brushedAlumMat,
    brass: brassMat,
    cabinet: walnutMat,
    baffle: baffleMat,
    dome: domeMat,
    led: ledMat,
    rubber: grip(),
  };
}

function speakerStand(add) {
  add('steel', createBeveledBox(0.26, 0.016, 0.28, 0.003, 2), vec(0, 0.018, 0));
  for (const x of [-0.105, 0.105]) {
    for (const z of [-0.115, 0.115]) {
      add('brass', new THREE.ConeGeometry(0.009, 0.014, 10).rotateX(Math.PI), vec(x, 0.007, z));
    }
  }
  for (const x of [-0.048, 0.048]) {
    add('steel', new THREE.CylinderGeometry(0.015, 0.016, 0.48, 20), vec(x, 0.264, -0.01));
    for (const y of [0.031, 0.497]) {
      add('steel', new THREE.CylinderGeometry(0.022, 0.022, 0.01, 24), vec(x, y, -0.01));
      add('trim', new THREE.CylinderGeometry(0.0223, 0.0223, 0.0012, 24), vec(x, y, -0.01));
    }
  }
  add('steel', createBeveledBox(0.21, 0.012, 0.23, 0.002, 1), vec(0, 0.508, 0));
  add('rubber', new THREE.BoxGeometry(0.194, 0.002, 0.214), vec(0, 0.515, 0));
  // The signal cable bends down to feed into the hollow rear of the stand.
  const cable = new THREE.CatmullRomCurve3([
    vec(-0.048, 0.588, -0.12),
    vec(-0.048, 0.588, -0.144),
    vec(-0.046, 0.557, -0.157),
    vec(-0.042, 0.504, -0.151),
    vec(-0.041, 0.471, -0.115),
    vec(-0.048, 0.465, -0.024),
  ]);
  add('rubber', new THREE.TubeGeometry(cable, 20, 0.0032, 7, false));
  add('steel', new THREE.CylinderGeometry(0.006, 0.007, 0.016, 12), vec(-0.048, 0.588, -0.128), forward);
}

// Face the turned parts outwards along +Z. Profiles proceed from the rim
// inward, with the lip of each flange just above the matte front plate.
function flange(add, y, profile) {
  const curve = profile.map(([r, z]) => new THREE.Vector2(r, z));
  add('steel', new THREE.LatheGeometry(curve, 52), vec(0, y, 0), forward);
}

function driverBolts(add, y, radius, count) {
  for (let i = 0; i < count; i++) {
    const a = ((i + 0.5) * 2 * Math.PI) / count;
    const x = radius * Math.cos(a),
      h = y + radius * Math.sin(a);
    add('trim', new THREE.CylinderGeometry(0.0029, 0.0033, 0.0009, 12), vec(x, h, 0.12545), forward);
    add('rubber', new THREE.CylinderGeometry(0.00165, 0.00165, 0.0003, 6), vec(x, h, 0.126), forward);
  }
}

function drivers(add) {
  const y = cabCenterY + wooferOffset;
  flange(add, y, [
    [0.078, 0.122],
    [0.077, 0.125],
    [0.066, 0.125],
    [0.061, 0.123],
  ]);
  driverBolts(add, y, 0.071, 6);
  add('trim', new THREE.TorusGeometry(0.064, 0.0016, 8, 56), vec(0, y, 0.125));
  add('rubber', new THREE.TorusGeometry(0.056, 0.0075, 12, 48), vec(0, y, 0.122));

  const t = cabCenterY + 0.088;
  flange(add, t, [
    [0.048, 0.122],
    [0.047, 0.125],
    [0.037, 0.125],
    [0.033, 0.129],
    [0.029, 0.129],
    [0.025, 0.126],
    [0.021, 0.124],
    [0.013, 0.123],
  ]);
  driverBolts(add, t, 0.041, 4);
  add('trim', new THREE.TorusGeometry(0.032, 0.00125, 8, 40), vec(0, t, 0.129));
  add('dome', new THREE.SphereGeometry(0.014, 24, 14).scale(1, 1, 0.55), vec(0, t, 0.123));
}

function speakerCase(add) {
  const shell = boredPanel(0.22, 0.36, 0.24, 0.008, 3);
  add('cabinet', veneer(shell, 'upright', 9), vec(0, cabCenterY, 0));
  add('baffle', boredPanel(0.194, 0.332, 0.012, 0.003, 1), vec(0, cabCenterY, 0.116));
  // A lined slot behind both apertures stays dark from oblique angles.
  const y = cabCenterY + portOffset;
  for (const s of [-1, 1]) {
    add('baffle', new THREE.BoxGeometry(0.11, 0.002, 0.0279), vec(0, y + s * 0.008, 0.10795));
    add('baffle', new THREE.BoxGeometry(0.002, 0.014, 0.0279), vec(s * 0.056, y, 0.10795));
  }
  add('rubber', new THREE.BoxGeometry(0.11, 0.014, 0.002), vec(0, y, 0.093));
  add('led', new THREE.SphereGeometry(0.0032, 8, 6), vec(0.072, y, 0.124));
  add('brass', createBeveledBox(0.034, 0.008, 0.003, 0.0005), vec(-0.074, y, 0.1235));
}

function movingCone(domeMat) {
  const wooferY = cabCenterY + wooferOffset;

  // Inverted concave woven woofer cone + dust cap
  const wooferCone = new THREE.Group();
  wooferCone.position.set(0, wooferY, 0.121);
  const coneMesh = diaphragm();
  coneMesh.rotation.x = -Math.PI / 2;
  coneMesh.position.z = -0.006;
  const dustCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.018, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
    domeMat
  );
  dustCap.rotation.x = Math.PI / 2;
  dustCap.position.z = -0.008;
  // The stationary surround stands proud of the moving diaphragm. It casts
  // the silhouette without invalidating the room caches on every bass pulse.
  coneMesh.receiveShadow = dustCap.receiveShadow = true;
  wooferCone.add(coneMesh, dustCap);
  return wooferCone;
}

function ceilingDiffuser() {
  const trim = new THREE.MeshStandardMaterial({ color: 0x262b33, roughness: 0.44, metalness: 0.72 });
  const plenum = new THREE.MeshBasicMaterial({ color: 0x07090d });
  const { add, finish } = fixedParts({ trim, plenum }, 'Ceiling diffuser');
  add('plenum', new THREE.PlaneGeometry(0.5, 0.5).rotateX(Math.PI / 2), vec(0, 0.004, 0));
  for (const s of [-1, 1]) {
    add('trim', createBeveledBox(0.56, 0.014, 0.032, 0.002, 1), vec(0, -0.004, 0.264 * s));
    add('trim', createBeveledBox(0.032, 0.014, 0.496, 0.002, 1), vec(0.264 * s, -0.004, 0));
    for (const width of [0.42, 0.29, 0.16]) {
      const edge = s * (width - 0.016) * 0.5;
      const ns = createBeveledBox(width, 0.01, 0.016, 0.001, 1).rotateX(-s * 0.32);
      const we = createBeveledBox(width - 0.034, 0.01, 0.016, 0.001, 1)
        .rotateY(Math.PI / 2)
        .rotateZ(s * 0.32);
      add('trim', ns, vec(0, -0.007, edge));
      add('trim', we, vec(edge, -0.007, 0));
    }
  }
  add('trim', createBeveledBox(0.068, 0.009, 0.068, 0.002, 1), vec(0, -0.009, 0));
  const vent = finish();
  vent.position.set(HVAC_VENT_POS.x, ROOM_H - 0.008, HVAC_VENT_POS.z);
  return vent;
}

export function buildAcousticProps(textures) {
  const group = new THREE.Group();
  group.name = 'v13-grounded-acoustic-props';
  const materials = speakerFinishes(textures);
  const { add, finish } = fixedParts(materials, 'Studio monitor');
  speakerStand(add);
  speakerCase(add);
  drivers(add);
  const speakerRoot = finish();
  speakerRoot.position.copy(SPEAKER_POS);
  speakerRoot.rotation.y = Math.PI * 0.44;
  const wooferCone = movingCone(materials.dome);
  speakerRoot.add(wooferCone);
  const ledMat = materials.led;
  const ventRoot = ceilingDiffuser();
  group.add(speakerRoot, ventRoot);

  // Subtle live woofer excursion pulse driven by the playing jazz rhythm!
  function update(time, isMuted, bassPulse = 0) {
    const exc = isMuted ? 0 : Math.sin(time * 9.5) * 0.0005 + bassPulse * 0.0024;
    wooferCone.position.z = 0.121 + exc;
    const glow = isMuted ? 0.18 : 0.88 + 0.12 * Math.sin(time * 2.2);
    ledMat.color.setRGB(1.85 * glow, 1.1 * glow, 0.42 * glow);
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
