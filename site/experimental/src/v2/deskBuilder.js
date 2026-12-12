/** The desk, its instruments and the weir use metres throughout. */

import { createZabutonMesh } from './zabuton.js';
export { createZabutonMesh };
import { RX, RY, RZ, CENTRE, stoneRadius } from './weirStone.js';
import { readingStack } from './readingStack.js';
import { weirBed } from './weirBed.js';
import { createSlab, polishedStone, softenStoneNormals } from './stoneSlab.js';
import { createClockDialCanvas, createBarometerDialCanvas, pressureAngle } from './deskDials.js';
import { brushedFinish, makeSlabWear } from './surfaceWear.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { createBeveledBox } from './geoUtils.js';
import { dielectric } from './surfaceOptics.js';

export const DESK_Y = 0.42;
export const DESK_Z = -0.58;
export const WEIR_MIN_X = -0.44;
export const WEIR_MAX_X = 0.44;
export const WEIR_Z = DESK_Z + 0.285;

// Keep the foot seated on the stone even though the face tilts back.
function addInstrumentFoot(group, finish, trim) {
  const foot = new THREE.Group();
  foot.quaternion.copy(group.quaternion).invert();
  foot.position.set(0,-.078,0).applyQuaternion(foot.quaternion);
  foot.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),group.rotation.y));
  for (const [width,height,depth,y,mat] of [
    [.086,.005,.062,.0025,trim], [.078,.017,.056,.0135,finish]
  ]) {
    const part = new THREE.Mesh(createBeveledBox(width,height,depth,.0015,2),mat);
    part.position.y = y;
    part.castShadow = part.receiveShadow = true;
    foot.add(part);
  }
  group.add(foot);
}

// A single turned case includes the back cover seam, stepped bezel and
// retaining lip. Radii and axial distances are in millimetres.
function addDialCase(group, material, kind) {
  const profile = [
    [0, -16], [68, -16], [70.5, -15.7], [71.8, -14.4], [72, -13],
    [72, -11.4], [71.6, -11], [70.7, -10.9], [70.7, -10], [71.6, -9.8],
    [71.8, -9], [69.6, 10.5], [69, 12], [67.6, 12.6], [67.6, 13.5],
    [68.4, 13.9], [68.4, 16.9], [68, 18.1], [65, 21.1], [63.4, 21.8],
    [60, 21.8], [58.6, 21.2], [57.8, 19.8], [57.8, 16], [0, 16],
  ].map(([r, z]) => new THREE.Vector2(r / 1000, z / 1000));
  const housing = new THREE.Mesh(new THREE.LatheGeometry(profile, 64), material);
  housing.rotation.x = Math.PI / 2;
  housing.castShadow = housing.receiveShadow = true;
  housing.userData.kind = kind;
  group.add(housing);
}

// Cut the two carcasses from different strips of veneer. On the exposed
// ends of the uprights the grain runs vertically, along the stile.
function addPedestals(group, material) {
  for (const side of [-1, 1]) {
    const px = side * 0.53;
    // Keep the back, uprights, shelves and cornice flush at each joint.
    for (const [x, y, z, w, h, d, bevel] of [
      [px, 0.194, -0.36, 0.44, 0.316, 0.02, 0.002],
      [px - 0.204, 0.194, 0.01, 0.032, 0.316, 0.72, 0.002],
      [px + 0.204, 0.194, 0.01, 0.032, 0.316, 0.72, 0.002],
      [px, 0.044, 0.01, 0.376, 0.016, 0.72, 0.002],
      [px, 0.192, 0.01, 0.376, 0.014, 0.72, 0.002],
      [px, 0.342, 0.01, 0.376, 0.016, 0.72, 0.002],
      [px, 0.018, 0, 0.48, 0.036, 0.78, 0.004],
      [px + side * 0.0075, 0.362, 0, 0.455, 0.02, 0.77, 0.003],
      [px + side * 0.229, 0.19, 0, 0.018, 0.25, 0.62, 0.003],
    ]) {
      const geometry = createBeveledBox(w, h, d, bevel);
      const { uv, normal } = geometry.attributes;
      for (let i = 0; i < uv.count; i++) {
        const stile = h > w && Math.abs(normal.getZ(i)) > 0.7;
        const u = stile ? uv.getY(i) : uv.getX(i);
        const v = stile ? -uv.getX(i) : uv.getY(i);
        uv.setXY(i, u + 1.71 * x, v * 0.76 + 3.02 * y + x);
      }
      const plank = new THREE.Mesh(geometry, material);
      plank.position.set(x, y, z);
      plank.castShadow = plank.receiveShadow = true;
      group.add(plank);
    }
  }
}

function createOrganicStoneGeometry() {
  const geo = new THREE.SphereGeometry(1, 80, 52);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const scale = stoneRadius(x, z);
    x *= RX * scale;
    y *= RY * scale;
    z *= RZ * scale;
    // The centre is 36 mm above the gravel. Flatten the foot at that
    // depth without changing the contour where it pierces the surface.
    y = Math.max(-.036, y);
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

export function buildResoluteSittingDesk(textures) {
  const group = new THREE.Group();
  group.name = 'resolute-sitting-desk';

  const graniteMat = polishedStone(textures.slate, makeSlabWear());

  const darkGraniteCarvedMat = new THREE.MeshPhysicalMaterial({
    map: textures.resolutePanel.map,
    normalMap: textures.resolutePanel.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: textures.resolutePanel.roughnessMap,
    roughness: 0.56,
    metalness: 0,
  });
  darkGraniteCarvedMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = dielectric(shader.fragmentShader,
      'mix(.039,.021,smoothstep(.44,.61,texelRoughness.g))');
  };

  const woodTrimMat = new THREE.MeshPhysicalMaterial({
    map: textures.wood.map,
    normalMap: textures.wood.normalMap,
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughnessMap: textures.wood.roughnessMap,
    color: 0x957762,
    roughness: 0.46,
    metalness: 0.02,
    clearcoat: 0.11,
    clearcoatRoughness: 0.42,
  });

  const brassMat = brushedFinish('brass');
  const titaniumMat = brushedFinish('titanium');

  // =========================================================================
  // 1. FULL 3D RESOLUTE-STYLED BASE (Japanese Sitting Height: 0.42m total!)
  // =========================================================================
  const deskGroup = new THREE.Group();
  deskGroup.position.set(0, 0, DESK_Z);
  group.add(deskGroup);

  addPedestals(deskGroup, woodTrimMat);

  // The sitter faces -Z. Recess the relief just inside the rear uprights.
  const centerPanel = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.284, 0.038), darkGraniteCarvedMat);
  centerPanel.name = 'Window-facing relief';
  centerPanel.position.set(0, 0.20, -0.331);
  centerPanel.rotation.y = Math.PI;
  // The sitter sees the uncarved back of the panel.
  centerPanel.material = [woodTrimMat, woodTrimMat, woodTrimMat, woodTrimMat, darkGraniteCarvedMat, woodTrimMat];
  centerPanel.castShadow = true;
  centerPanel.receiveShadow = true;
  deskGroup.add(centerPanel);

  // Dark walnut architectural frame molding framing the central Resolute carved shield panel
  const frameTop = new THREE.Mesh(createBeveledBox(0.62, 0.03, 0.055, 0.003), woodTrimMat);
  frameTop.position.set(0, 0.357, -0.337);
  frameTop.castShadow = frameTop.receiveShadow = true;
  deskGroup.add(frameTop);
  const frameBot = new THREE.Mesh(createBeveledBox(0.62, 0.022, 0.055, 0.003), woodTrimMat);
  frameBot.position.set(0, 0.047, -0.337);
  frameBot.castShadow = frameBot.receiveShadow = true;
  deskGroup.add(frameBot);
  // Subtle recessed brass hairline accent across the Resolute center frieze
  const brassFrieze = new THREE.Mesh(createBeveledBox(1.52, 0.008, 0.012, 0.001), brassMat);
  brassFrieze.position.set(0, 0.368, -0.391);
  deskGroup.add(brassFrieze);

  // =========================================================================
  // 2. MITERED HONED GRANITE DESKTOP SLAB WITH RECESSED WATER TROUGH (Y = 0.42m)
  // =========================================================================
  const slab = new THREE.Mesh(createSlab(), graniteMat);
  slab.name = 'Honed slate worktop';
  slab.position.y = DESK_Y - 0.024;
  slab.castShadow = slab.receiveShadow = true;
  deskGroup.add(slab);

  // The recessed bed and the water shader use matching metre-scale UVs.
  const riverbedMat = new THREE.MeshStandardMaterial({
    map: weirBed(),
    normalMap: textures.sand.normalMap,
    normalScale: new THREE.Vector2(.28, .28),
    roughness: .82,
  });
  const riverbed = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.016, 0.170), riverbedMat);
  riverbed.position.set(0, DESK_Y - 0.048, 0.285);
  riverbed.receiveShadow = true;
  deskGroup.add(riverbed);

  // Brushed titanium trim framing the recessed water channel
  const rimThick = 0.008;
  const rimBack = new THREE.Mesh(createBeveledBox(1.052, 0.045, rimThick, 0.001), titaniumMat);
  rimBack.position.set(0, DESK_Y - 0.0175, 0.205);
  const rimFront = new THREE.Mesh(createBeveledBox(1.052, 0.045, rimThick, 0.001), titaniumMat);
  rimFront.position.set(0, DESK_Y - 0.0175, 0.365);
  const rimL = new THREE.Mesh(createBeveledBox(rimThick, 0.045, 0.152, 0.001), titaniumMat);
  rimL.position.set(-0.522, DESK_Y - 0.0175, 0.285);
  const rimR = new THREE.Mesh(createBeveledBox(rimThick, 0.045, 0.152, 0.001), titaniumMat);
  rimR.position.set(0.522, DESK_Y - 0.0175, 0.285);
  deskGroup.add(rimBack, rimFront, rimL, rimR);

  // Inset the graduations in the front lip in a single draw call.
  const weirTicks = new THREE.InstancedMesh(new THREE.BoxGeometry(.0015, .001, 1), brassMat, 51);
  const tick = new THREE.Matrix4();
  for (let i = 0; i <= 50; i++) {
    const x = THREE.MathUtils.lerp(WEIR_MIN_X, WEIR_MAX_X, i / 50);
    const major = i % 5 === 0;
    const length = i % 25 === 0 ? .016 : major ? .011 : .005;
    tick.makeScale(major ? 1.4 : .67, 1, length);
    weirTicks.setMatrixAt(i, tick.setPosition(x, DESK_Y + .00024, DESK_Z + .374 + length * .5));
  }
  group.add(weirTicks);

  // =========================================================================
  // Draggable Weir River Stone seated directly inside the calm recessed water channel!
  const weirStoneMat = new THREE.MeshPhysicalMaterial({
    map: textures.slate.map,
    normalMap: textures.slate.normalMap,
    normalScale: new THREE.Vector2(0.09, 0.09),
    color: 0x90959a,
    roughness: 0.22,
    metalness: 0,
    clearcoat: 0.47,
    clearcoatRoughness: 0.155,
  });
  const runoff = { value: null };
  weirStoneMat.userData.runoff = runoff;
  weirStoneMat.onBeforeCompile = (shader) => {
    shader.uniforms.uRunoff = runoff;
    softenStoneNormals(shader);
    const local = 'varying vec3 vRiverLocal;\n';
    shader.vertexShader = local + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vRiverLocal = position;');
    shader.fragmentShader = 'uniform sampler2D uRunoff;\n' + local + shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
       vec3 riverPoint = cameraPosition - vec3(vec4(vViewPosition,0.) * viewMatrix);
       vec2 wetUV = vMapUv * vec2(11., 7.);
       float mottling = texture2D(map, wetUV).g;
       float film = 1. - smoothstep(.408, .432, riverPoint.y + .006 * mottling);
       vec3 p = vRiverLocal;
       float runoff = texture2D(uRunoff, .5 + p.xz / .132).r;
       film = max(film, smoothstep(.02, .87, runoff + .025 * mottling));
       float chip = sin(614. * p.x + 5. * sin(p.z * 90.)) * .00048 +
                    sin(1222. * p.z - 1513. * p.x) * .00016;
       float seam = chip + p.y + .36 * p.x - .26 * p.z + .0018 * sin(p.x * 106.)
                    + .0007 * sin(p.z * 157. + p.x * 44.) + mottling * .005;
       float width = max(fwidth(seam), .00014);
       float calcite = 1. - smoothstep(.00018,.00056 + width, abs(seam - .022));
       float vein = seam - .023 + .0022 * sin(p.x * 61. + p.z * 35.);
       calcite += .38 * (1. - smoothstep(.00007,.00021 + width, abs(vein)))
                 * smoothstep(-.03,.02,p.x);
       calcite *= .56 + .41 * sin(p.z * 104. - p.x * 119.) + .16 * sin(p.y * 1140.);
       roughnessFactor = mix(.34-.072*calcite,.13,film) + min(.06, mottling * .32);
       diffuseColor.rgb *= mix(1.34, .65, film) * (.96 + mottling);
       diffuseColor.rgb += vec3(.19,.17,.14) * calcite * min(1., .0006/width);
      `
    );
    // The rolling water is a separate interface. Once flooded the stone
    // beneath it returns less light, including along the calcite seam.
    shader.fragmentShader = dielectric(shader.fragmentShader,
      'mix(.029+.014*saturate(calcite),.007,film)', `
        material.clearcoat = mix(.08,1.,film);
        material.clearcoatF0 = vec3(mix(.039,.0204,film));
        material.clearcoatRoughness = max(geometryRoughness,mix(.31,.10,film));
      `);
  };
  const weirStone = new THREE.Mesh(createOrganicStoneGeometry(), weirStoneMat);
  weirStone.position.set(0, DESK_Y + CENTRE, WEIR_Z);
  weirStone.castShadow = true;
  weirStone.receiveShadow = true;
  weirStone.userData = { kind: 'weir' };
  group.add(weirStone);

  // =========================================================================
  // 5. INTERACTIVE 3D EXECUTIVE DESK CLOCK (Right-Rear of Desk)
  // =========================================================================
  const clockDial = createClockDialCanvas();
  clockDial.redraw(22.0, 0.0, 0.0);

  const clockGroup = new THREE.Group();
  clockGroup.position.set(0.456, DESK_Y + 0.078, DESK_Z - 0.27);
  clockGroup.rotation.set(-0.22, -0.34, 0);
  group.add(clockGroup);

  addDialCase(clockGroup, titaniumMat, 'clock');
  addInstrumentFoot(clockGroup, titaniumMat, woodTrimMat);

  const clockFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.060, 40),
    new THREE.MeshStandardMaterial({
      map: clockDial.texture,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: clockDial.texture,
      emissiveIntensity: 0.18,
      roughness: 0.62,
      metalness: 0,
    })
  );
  clockFace.position.z = 0.0163;
  clockFace.receiveShadow = true;
  clockFace.userData = { kind: 'clock' };
  clockGroup.add(clockFace);

  // Physical 3D metallic horological hands hovering 3mm above the dial face!
  const steelHandMat = new THREE.MeshStandardMaterial({ color: 0xe6edf6, metalness: 0.92, roughness: 0.18 });
  const blueHandMat = new THREE.MeshStandardMaterial({
    color: 0x45b8ff,
    emissive: new THREE.Color(0x1b78d6),
    emissiveIntensity: 0.55,
    metalness: 0.65,
    roughness: 0.22,
  });
  const clockHourPivot = new THREE.Group();
  clockHourPivot.position.z = 0.0172;
  const clockHourBlade = new THREE.Mesh(new THREE.BoxGeometry(0.0036, 0.032, 0.0012), steelHandMat);
  clockHourBlade.position.y = 0.011;
  clockHourPivot.add(clockHourBlade);
  clockGroup.add(clockHourPivot);

  const clockMinPivot = new THREE.Group();
  clockMinPivot.position.z = 0.0184;
  const clockMinBlade = new THREE.Mesh(new THREE.BoxGeometry(0.0024, 0.046, 0.0011), blueHandMat);
  clockMinBlade.position.y = 0.017;
  clockMinPivot.add(clockMinBlade);
  clockGroup.add(clockMinPivot);

  const clockSecPivot = new THREE.Group();
  clockSecPivot.position.z = 0.0193;
  const clockSecBlade = new THREE.Mesh(new THREE.BoxGeometry(0.0011, 0.050, 0.0008), steelHandMat);
  clockSecBlade.position.y = 0.016;
  clockSecPivot.add(clockSecBlade);
  clockGroup.add(clockSecPivot);

  const clockCap = new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0044, 0.0048, 16), steelHandMat);
  clockCap.rotation.x = Math.PI / 2;
  clockCap.position.z = 0.0185;
  clockGroup.add(clockCap);

  // Curved domed sapphire crystal lens catching authentic specular highlights!
  const sapphireMat = new THREE.MeshPhysicalMaterial({
    color: 0x455567,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    roughness: 0.025,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    ior: 1.77,
  });
  const domeGeo = new THREE.SphereGeometry(0.115, 48, 10, 0, Math.PI * 2, 0, 0.56);
  domeGeo.rotateX(Math.PI / 2);
  const clockGlass = new THREE.Mesh(domeGeo, sapphireMat);
  clockGlass.position.z = -0.079;
  clockGroup.add(clockGlass);

  // =========================================================================
  // 6. INTERACTIVE 3D BRASS & GUNMETAL DESK BAROMETER (Left-Rear of Desk!)
  // =========================================================================
  const baroDial = createBarometerDialCanvas();
  baroDial.redraw(1018, 'CLEAR', 0.0);

  const baroGroup = new THREE.Group();
  baroGroup.position.set(-0.456, DESK_Y + 0.078, DESK_Z - 0.27);
  baroGroup.rotation.set(-0.22, 0.34, 0);
  group.add(baroGroup);

  addDialCase(baroGroup, brassMat, 'barometer');
  addInstrumentFoot(baroGroup, woodTrimMat, brassMat);

  const baroFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.060, 40),
    new THREE.MeshStandardMaterial({
      map: baroDial.texture,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: baroDial.texture,
      emissiveIntensity: 0.18,
      roughness: 0.62,
      metalness: 0,
    })
  );
  baroFace.position.z = 0.0163;
  baroFace.receiveShadow = true;
  baroFace.userData = { kind: 'barometer' };
  baroGroup.add(baroFace);

  // Physical 3D tapered antique-bronze barometer needle + cap
  const baroNeedlePivot = new THREE.Group();
  baroNeedlePivot.position.z = 0.0180;
  const baroNeedleBlade = new THREE.Mesh(new THREE.BoxGeometry(0.0024, 0.048, 0.0012), brassMat);
  baroNeedleBlade.position.y = 0.015;
  baroNeedlePivot.add(baroNeedleBlade);
  baroGroup.add(baroNeedlePivot);

  const baroCap = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0048, 0.0048, 16), brassMat);
  baroCap.rotation.x = Math.PI / 2;
  baroCap.position.z = 0.0185;
  baroGroup.add(baroCap);

  const baroGlass = new THREE.Mesh(domeGeo, sapphireMat);
  baroGlass.position.z = -0.079;
  baroGroup.add(baroGlass);

  function updateInstruments(hourFloat, pressureHpa, timeSec) {
    const norm = ((hourFloat % 24) + 24) % 24;
    const hAngle = -((norm % 12) / 12) * Math.PI * 2;
    const mAngle = -(norm - Math.floor(norm)) * Math.PI * 2;
    const sAngle = -((timeSec % 60) / 60) * Math.PI * 2;
    clockHourPivot.rotation.z = hAngle;
    clockMinPivot.rotation.z = mAngle;
    clockSecPivot.rotation.z = sAngle;

    baroNeedlePivot.rotation.z = -pressureAngle(pressureHpa);
  }

  // =========================================================================
  // 7. TAILORED DARK ZABUTON SITTING CUSHION IN FRONT OF THE DESK
  // =========================================================================
  const cushionMat = new THREE.MeshPhysicalMaterial({
    map: textures.cushion.map,
    normalMap: textures.cushion.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: textures.cushion.roughnessMap,
    color: 0x363b46,
    roughness: 0.88,
    sheen: 0.35,
    sheenRoughness: 0.75,
    sheenColor: new THREE.Color(0x3a4a66),
  });
  const zabuton = createZabutonMesh(0.56, 0.075, 0.52, cushionMat);
  zabuton.position.set(0, 0.036, DESK_Z + 0.72);
  zabuton.rotation.y = 0.04;
  group.add(zabuton, readingStack(textures));

  // Live vectors keep the slab shadows attached while the dials or pencil move.
  graniteMat.userData.contacts = {
    clockBase: { value: clockGroup.position },
    barometerBase: { value: baroGroup.position },
    pencilBase: { value: new THREE.Vector3() },
  };

  function setStaticVisible(visible) {
    deskGroup.visible = visible;
    zabuton.visible = visible;
  }

  return {
    group,
    graniteMat,
    woodTrimMat,
    brassMat,
    titaniumMat,
    deskGroup,
    zabuton,
    weirStone,
    weirTicks,
    clockGroup,
    clockDial,
    baroGroup,
    baroDial,
    cushionMat,
    setStaticVisible,
    updateInstruments,
  };
}
