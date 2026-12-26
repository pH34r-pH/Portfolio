/**
 * V7 Physical 3D Camera-on-Tripod Model Standing in the Center of the 12x12 ft Sanctuary.
 *
 * Matches the active camera profile (HD Camcorder, Galaxy S26 Ultra, iPhone Pro, Pixel Pro)
 * and the nighttime window reflection silhouette. The user camera starts aligned directly
 * with this tripod's optical lens (hidden while < 0.24m away so it never clips the frame),
 * then leaves the physical tripod standing faithfully in the room center as you swipe or walk away!
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { coating, grip, weave } from './hardwareFinish.js';
import { createBeveledBox } from './geoUtils.js';

export const TRIPOD_LENS_POS = new THREE.Vector3(0.08, 0.94, 1.28);

// Carpet between the garden (x <= -.627) and the left zabuton
// (x >= -.174). World-space pairs shared with the floor contact map.
export const TRIPOD_FEET = [
  [-0.554, 1.28],
  [-0.211, 0.942],
  [-0.211, 1.618],
];
const columnX = -0.34 - TRIPOD_LENS_POS.x;
const spiderY = 0.72;

// The resin fixes the weave in place along each tube, including the
// horizontal boom. Close an integral number of repeats around the seam.
function compositeTube(top, base, length, sides) {
  const tube = new THREE.CylinderGeometry(top, base, length, sides);
  const uv = tube.attributes.uv;
  const repeats = Math.round(Math.PI * (top + base) / 0.014);
  for (let i = 0; i < (sides + 1) * 2; i++) {
    uv.setXY(i, uv.getX(i) * repeats, uv.getY(i) * length / 0.014);
  }
  return tube;
}

function addBase(root, carbon, metal, rubber) {
  const spider = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.042, 0.032, 24), metal);
  spider.position.set(columnX, spiderY, 0);
  root.add(spider);
  const down = new THREE.Vector3(0, -1, 0);
  const feet = new THREE.SphereGeometry(0.013, 14, 10);
  const collarGeo = new THREE.CylinderGeometry(0.0125, 0.0125, 0.022, 16);
  for (const [x, z] of TRIPOD_FEET) {
    const end = new THREE.Vector3(x - root.position.x, 0.01, z - root.position.z);
    const radial = new THREE.Vector3(end.x - columnX, 0, end.z).normalize();
    const start = spider.position.clone().addScaledVector(radial, 0.032);
    start.y -= 0.008;
    const leg = new THREE.Mesh(compositeTube(0.01, 0.0075, start.distanceTo(end), 14), carbon);
    leg.position.lerpVectors(start, end, 0.5);
    leg.quaternion.setFromUnitVectors(down, end.clone().sub(start).normalize());
    root.add(leg);
    for (const t of [0.36, 0.68]) {
      const collar = new THREE.Mesh(collarGeo, metal);
      collar.position.lerpVectors(start, end, t);
      collar.quaternion.copy(leg.quaternion);
      root.add(collar);
    }
    const foot = new THREE.Mesh(feet, rubber);
    foot.scale.y = 0.01 / 0.013;
    foot.position.copy(end);
    root.add(foot);
  }
}

// A counterbalanced horizontal centre column puts the camera over
// the cushion while the three rubber feet stand on the carpet.
function addSlider(root, carbon, metal, rubber, chrome) {
  const railY = 0.82;
  function mount(geometry, material, x, y, rotation = 0) {
    const part = new THREE.Mesh(geometry, material);
    part.position.set(x, y, 0);
    part.rotation.z = rotation;
    root.add(part);
  }
  mount(compositeTube(0.014, 0.014, 0.09, 18), carbon, columnX, 0.776);
  mount(new THREE.CylinderGeometry(0.033, 0.035, 0.048, 24), metal, columnX, railY);
  mount(compositeTube(0.015, 0.015, 0.724, 24), carbon, -0.344, railY, Math.PI / 2);
  mount(new THREE.BoxGeometry(0.054, 0.036, 0.042), metal, 0, railY);
  mount(new THREE.CylinderGeometry(0.046, 0.046, 0.063, 32), metal, -0.659, railY, Math.PI / 2);
  mount(new THREE.CylinderGeometry(0.047, 0.047, 0.009, 32), rubber, -0.689, railY, Math.PI / 2);
  mount(new THREE.CylinderGeometry(0.021, 0.021, 0.008, 20), chrome, -0.62, railY, Math.PI / 2);
}

function rigPart(obj) {
  if (!obj.isMesh) return;
  obj.userData.kind = 'tripod';
  // The lens and display faces sit directly over an opaque housing.
  if (!obj.material.isMeshStandardMaterial) return;
  obj.receiveShadow = true;
  obj.castShadow = !['PlaneGeometry', 'CircleGeometry'].includes(obj.geometry.type);
}

export function buildPhysicalCameraTripod(lookTarget) {
  const root = new THREE.Group();
  root.name = 'physical-camera-tripod';
  root.position.set(TRIPOD_LENS_POS.x, 0, TRIPOD_LENS_POS.z);

  const carbonMat = new THREE.MeshPhysicalMaterial({
    color: 0x191c20,
    roughness: 0.42,
    normalMap: weave,
    normalScale: new THREE.Vector2(0.26, 0.26),
    clearcoat: 0.39,
    clearcoatRoughness: 0.23,
  });
  const anodizedMat = new THREE.MeshStandardMaterial({
    color: 0x34373c,
    roughness: 0.47,
    roughnessMap: coating,
    metalness: 0.71,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xb6c0cc,
    roughness: 0.22,
    metalness: 0.92,
  });
  const rubberMat = grip();
  const glassLensMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a1426,
    roughness: 0.04,
    metalness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    reflectivity: 0.98,
  });
  const recLedMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.16, 0.12) });
  // The unattended viewfinders sleep while recording. A dark, glossy
  // cover glass picks up the room as the viewer moves past the tripod.
  const screenGlass = new THREE.MeshStandardMaterial({ color: 0x080b0e, roughness: .085 });

  addBase(root, carbonMat, anodizedMat, rubberMat);
  addSlider(root, carbonMat, anodizedMat, rubberMat, chromeMat);

  const ballBase = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 0.036, 18), anodizedMat);
  ballBase.position.y = spiderY + 0.145;
  root.add(ballBase);

  const ballSphere = new THREE.Mesh(new THREE.SphereGeometry(0.019, 16, 12), chromeMat);
  ballSphere.position.y = spiderY + 0.172;
  root.add(ballSphere);

  // Locking knob on side of ball head
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.026, 12), anodizedMat);
  knob.rotation.z = Math.PI / 2;
  knob.position.set(0.03, spiderY + 0.15, 0);
  root.add(knob);

  // =========================================================================
  // 2. HEAD PIVOT AT EXACT LENS HEIGHT (Y = 0.94m) AIMED AT THE RESOLUTE DESK
  // =========================================================================
  const headPivot = new THREE.Group();
  headPivot.position.set(0, TRIPOD_LENS_POS.y, 0);
  root.add(headPivot);

  // Aim headPivot cleanly toward the desk target (-Z in local space points at desk!)
  if (lookTarget) {
    const worldHead = TRIPOD_LENS_POS.clone();
    const dummyLook = new THREE.Object3D();
    dummyLook.position.copy(worldHead);
    dummyLook.lookAt(lookTarget);
    // Three.js Object3D.lookAt aligns +Z toward target; we build lenses facing +Z!
    headPivot.quaternion.copy(dummyLook.quaternion);
  }

  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.01, 0.044), anodizedMat);
  plate.position.set(0, -0.044, 0);
  headPivot.add(plate);

  // --- MODEL A: BROADCAST HD CAMCORDER (shapeId = 0) ---
  const camcorderHead = new THREE.Group();
  const shell = new THREE.MeshStandardMaterial({ color: 0x212327, roughness: 0.59, roughnessMap: coating });
  const camBody = new THREE.Mesh(createBeveledBox(0.072, 0.074, 0.148, 0.004), shell);
  camcorderHead.add(camBody);

  // Top carry handle + hot-shoe mic barrel
  const handleTop = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.014, 0.12), anodizedMat);
  handleTop.position.set(0, 0.056, -0.008);
  const handlePostF = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.024, 0.016), anodizedMat);
  handlePostF.position.set(0, 0.042, 0.04);
  const handlePostB = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.024, 0.016), anodizedMat);
  handlePostB.position.set(0, 0.042, -0.056);
  const micBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.072, 12), rubberMat);
  micBarrel.rotation.x = Math.PI / 2;
  micBarrel.position.set(0.026, 0.058, 0.036);
  camcorderHead.add(handleTop, handlePostF, handlePostB, micBarrel);

  // Cinema lens barrel + rectangular matte box hood (+Z facing desk!)
  const lensBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, 0.052, 22), anodizedMat);
  lensBarrel.rotation.x = Math.PI / 2;
  lensBarrel.position.set(0, 0.002, 0.092);
  const focusRing = new THREE.Mesh(new THREE.CylinderGeometry(0.0305, 0.0305, 0.016, 22), rubberMat);
  focusRing.rotation.x = Math.PI / 2;
  focusRing.position.set(0, 0.002, 0.088);
  const lensGlass = new THREE.Mesh(new THREE.CircleGeometry(0.024, 22), glassLensMat);
  lensGlass.position.set(0, 0.002, 0.119);
  const matteHood = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.062, 0.024), rubberMat);
  matteHood.position.set(0, 0.002, 0.11);
  camcorderHead.add(lensBarrel, focusRing, lensGlass, matteHood);

  // Flip-out LCD and recording tally
  const lcdBezel = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.044, 0.006), anodizedMat);
  lcdBezel.position.set(-0.072, 0.002, -0.01);
  lcdBezel.rotation.y = 0.25;
  const lcdScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.036), screenGlass);
  lcdScreen.position.copy(lcdBezel.position);
  lcdScreen.rotation.y = Math.PI + 0.25;
  lcdScreen.translateZ(.0035);
  const recLed = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 8, 6), recLedMat);
  recLed.position.set(0.026, 0.028, 0.076);
  const eyecup = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.03, 14), rubberMat);
  eyecup.rotation.x = Math.PI / 2;
  eyecup.position.set(0, 0.018, -0.086);
  camcorderHead.add(lcdBezel, lcdScreen, recLed, eyecup);
  headPivot.add(camcorderHead);

  // Helper to build a precision vertical/landscape tripod phone clamp + flagship slab
  function buildPhoneMount(bodyColorHex, frameMat, cameraBuilder) {
    const grp = new THREE.Group();
    const clampBase = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.028, 0.028), anodizedMat);
    clampBase.position.set(0, -0.028, 0);
    const clampGrip = new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.024, 0.024), rubberMat);
    clampGrip.position.set(0, -0.014, 0);
    grp.add(clampBase, clampGrip);

    // Flagship titanium phone slab (portrait orientation: 7.8cm wide x 16.2cm tall x 0.85cm thick!)
    const phoneMat = new THREE.MeshPhysicalMaterial({
      color: bodyColorHex,
      roughness: 0.32,
      clearcoat: 0.77,
      clearcoatRoughness: 0.13,
      clearcoatRoughnessMap: coating,
    });
    const slab = new THREE.Mesh(createBeveledBox(0.078, 0.162, 0.0086, 0.0016), phoneMat);
    slab.position.set(0, 0.042, 0);
    grp.add(slab);

    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.072, 0.152), screenGlass);
    screen.position.set(0, 0.042, -0.0046);
    screen.rotation.y = Math.PI;
    grp.add(screen);

    cameraBuilder(grp, frameMat);
    grp.visible = false;
    headPivot.add(grp);
    return grp;
  }

  function addLensRing(parent, x, y, r, ringMat) {
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.004, 16), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, y, 0.0055);
    const glass = new THREE.Mesh(new THREE.CircleGeometry(r * 0.74, 16), glassLensMat);
    glass.position.set(x, y, 0.0078);
    parent.add(ring, glass);
  }

  // --- MODEL B: GALAXY S26 ULTRA (shapeId = 1) ---
  const s26Head = buildPhoneMount(0x2a2f3a, chromeMat, (g, m) => {
    // Iconic floating P-array quad lenses on top-left corner (+Z desk side)
    addLensRing(g, -0.021, 0.1, 0.0082, m);
    addLensRing(g, -0.021, 0.078, 0.0082, m);
    addLensRing(g, -0.021, 0.056, 0.0082, m);
    addLensRing(g, -0.002, 0.078, 0.0056, m);
  });

  // --- MODEL C: IPHONE PRO (shapeId = 2) ---
  const iphoneHead = buildPhoneMount(0x3a3732, chromeMat, (g, m) => {
    const plateau = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.036, 0.004), anodizedMat);
    plateau.position.set(-0.017, 0.098, 0.005);
    g.add(plateau);
    addLensRing(g, -0.025, 0.106, 0.0078, m);
    addLensRing(g, -0.025, 0.089, 0.0078, m);
    addLensRing(g, -0.009, 0.098, 0.0078, m);
  });

  // --- MODEL D: PIXEL PRO (shapeId = 3) ---
  const pixelHead = buildPhoneMount(0x22252b, chromeMat, (g, m) => {
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.02, 0.006), m);
    visor.position.set(0, 0.095, 0.005);
    const pill = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.013, 0.003), rubberMat);
    pill.position.set(0, 0.095, 0.0075);
    g.add(visor, pill);
    addLensRing(g, -0.018, 0.095, 0.0055, anodizedMat);
    addLensRing(g, -0.002, 0.095, 0.0055, anodizedMat);
    addLensRing(g, 0.016, 0.095, 0.0055, anodizedMat);
  });

  // =========================================================================
  // 3. V12 PHYSICAL CAMERA-MOUNTED LED RING LIGHT (5200K Studio Daylight!)
  //    Mounts cleanly around the tripod camera/phone lens & glows physically!
  // =========================================================================
  const ringGroup = new THREE.Group();
  ringGroup.position.set(0, 0.045, 0.042);

  // Dark anodized aluminum outer housing torus + subtle rear cooling rim
  const ringHousing = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.0105, 16, 48), anodizedMat);
  ringHousing.position.z = -0.005;
  ringHousing.castShadow = true;
  ringGroup.add(ringHousing);

  // Frosted milky acrylic LED diffuser ring (faces +Z toward the desk!)
  const ringDiffuserMat = new THREE.MeshStandardMaterial({
    color: 0xe6e8ec,
    roughness: 0.35,
    roughnessMap: coating,
    emissive: new THREE.Color(0xfff5e8),
    emissiveIntensity: 0.0,
  });
  const ringDiffuser = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.0082, 16, 48), ringDiffuserMat);
  ringDiffuser.position.z = 0.003;
  ringGroup.add(ringDiffuser);

  // Precision aluminum gooseneck/bracket arm attaching ring light to the Arca-Swiss plate
  const ringStem = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0065, 0.046, 10), anodizedMat);
  ringStem.position.set(0, -0.106, -0.008);
  const ringFoot = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.012, 0.046), anodizedMat);
  ringFoot.position.set(0, -0.125, -0.026);
  ringGroup.add(ringStem, ringFoot);

  // Localized glowing point light on the physical tripod head (visible when viewing tripod from across the room!)
  const tripodRingGlow = new THREE.PointLight(0xfff6eb, 0.0, 2.2, 1.8);
  tripodRingGlow.position.set(0, 0, 0.06);
  // Keep the light in the scene even when the camera model is hidden.
  // Changing light count recompiles every lit material during a dolly.
  const ringLocal = tripodRingGlow.position.clone();

  headPivot.add(ringGroup);

  // Tag all meshes so clicking the physical tripod glides the user cleanly back into the tripod eyepiece!
  root.traverse(rigPart);

  const headsByShape = [camcorderHead, s26Head, iphoneHead, pixelHead];
  let currentShapeIdx = 0;

  function setCameraShape(shapeId) {
    const idx = Math.max(0, Math.min(headsByShape.length - 1, shapeId | 0));
    currentShapeIdx = idx;
    headsByShape.forEach((h, i) => {
      h.visible = i === idx;
    });
    // Align LED ring around the camcorder matte box (+Z = 0.095) or phone lens array (+Z = 0.036, Y = 0.062)
    if (idx === 0) {
      ringGroup.position.set(0, 0.006, 0.092);
    } else {
      ringGroup.position.set(0, 0.064, 0.036);
    }
  }

  function setRingLight(intensity01) {
    const v = Math.max(0, Math.min(1, intensity01));
    ringDiffuserMat.emissiveIntensity = v * 6.8;
    ringDiffuserMat.color.setHex(v > 0.05 ? 0xfffaf2 : 0xd0d4dc);
    tripodRingGlow.intensity = root.visible ? v * 1.45 : 0.0;
    if (root.visible) ringGroup.localToWorld(tripodRingGlow.position.copy(ringLocal));
  }

  function update(time, cameraPos) {
    // Subtle pulsing REC tally LED on the camcorder
    const pulse = 0.45 + 0.55 * Math.sin(time * 3.0);
    recLedMat.color.setRGB(2.4 * pulse, 0.14 * pulse, 0.1 * pulse);

    // Hide tripod only while user's camera is aligned directly inside the tripod's lens (< 0.24m)!
    // The instant the user swipes/orbits or walks away, the tripod stays planted in the room!
    const d = cameraPos.distanceTo(TRIPOD_LENS_POS);
    root.visible = d >= 0.24;
    if (!root.visible) tripodRingGlow.intensity = 0.0;
  }

  return {
    group: root,
    glow: tripodRingGlow,
    lensPos: TRIPOD_LENS_POS,
    setCameraShape,
    setRingLight,
    update,
  };
}
