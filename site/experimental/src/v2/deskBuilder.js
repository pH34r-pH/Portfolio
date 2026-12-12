/** The desk, its instruments and the weir use metres throughout. */

import { createZabutonMesh } from './zabuton.js';
export { createZabutonMesh };
import { RX, RY, RZ, CENTRE, stoneRadius } from './weirStone.js';
import { weirBed } from './weirBed.js';
import { createSlab, polishedStone, softenStoneNormals } from './stoneSlab.js';
import { createClockDialCanvas, createBarometerDialCanvas, pressureAngle } from './deskDials.js';
import { brushedFinish, makeSlabWear } from './surfaceWear.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { createBeveledBox } from './geoUtils.js';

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
    metalness: 0.06,
  });

  const woodTrimMat = new THREE.MeshPhysicalMaterial({
    map: textures.wood.map,
    normalMap: textures.wood.normalMap,
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughnessMap: textures.wood.roughnessMap,
    color: 0x957762,
    roughness: 0.46,
    metalness: 0.02,
    clearcoat: 0.14,
    clearcoatRoughness: 0.36,
  });

  const brushed = brushedFinish();
  const brassMat = new THREE.MeshStandardMaterial({
    roughnessMap: brushed,
    color: 0xc39951,
    metalness: 0.91,
    roughness: 0.395,
  });

  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0x666970,
    roughnessMap: brushed,
    metalness: 0.9,
    roughness: 0.335,
  });

  // Soft radial ambient-occlusion contact-shadow texture grounding every desk object onto the basalt slab!
  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = 128;
  aoCanvas.height = 128;
  const aoCtx = aoCanvas.getContext('2d');
  const aoGrad = aoCtx.createRadialGradient(64, 64, 14, 64, 64, 62);
  aoGrad.addColorStop(0.0, 'rgba(0, 0, 0, 0.78)');
  aoGrad.addColorStop(0.52, 'rgba(0, 0, 0, 0.36)');
  aoGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  aoCtx.fillStyle = aoGrad;
  aoCtx.fillRect(0, 0, 128, 128);
  const deskContactAoTex = new THREE.CanvasTexture(aoCanvas);
  const deskContactAoMat = new THREE.MeshBasicMaterial({
    map: deskContactAoTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.65,
  });
  function addDeskContactAO(x, z, sx, sz) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz), deskContactAoMat);
    m.rotation.x = -Math.PI / 2;
    // renderOrder = 2 draws grounded contact shadows cleanly ON TOP of the 3DGS splatted desk (renderOrder = 1)!
    m.position.set(x, DESK_Y + 0.0022, z);
    m.renderOrder = 2;
    group.add(m);
  }

  // =========================================================================
  // 1. FULL 3D RESOLUTE-STYLED BASE (Japanese Sitting Height: 0.42m total!)
  // =========================================================================
  const deskGroup = new THREE.Group();
  deskGroup.position.set(0, 0, DESK_Z);
  group.add(deskGroup);

  // Left & Right Carved Pedestal Cabinets (facing camera cleanly!)
  const pedW = 0.44, pedH = 0.34, pedD = 0.74;
  for (const side of [-1, 1]) {
    const px = side * 0.53;
    // Open bays. All parts stay visible when the room splat is ready.
    for (const [x,y,z,w,h,d] of [
      [px,.189,-.36,pedW,.326,.02],
      [px-.204,.189,0,.032,.326,pedD],[px+.204,.189,0,.032,.326,pedD],
      [px,.044,0,.38,.016,pedD],[px,.192,0,.38,.014,pedD],[px,.342,0,.38,.016,pedD]
    ]) {
      const timber = new THREE.Mesh(createBeveledBox(w,h,d,.002),woodTrimMat);
      timber.position.set(x,y,z);
      timber.castShadow=timber.receiveShadow=true;
      deskGroup.add(timber);
    }

    // Stepped Resolute plinth base resting solidly on the black corporate carpet
    const plinth = new THREE.Mesh(createBeveledBox(pedW + 0.04, 0.036, pedD + 0.04, 0.004), woodTrimMat);
    plinth.position.set(px, 0.018, 0);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    deskGroup.add(plinth);

    // Upper cornice molding directly under the mitered granite slab
    const cornice = new THREE.Mesh(createBeveledBox(pedW + 0.03, 0.024, pedD + 0.03, 0.003), woodTrimMat);
    cornice.position.set(px, pedH + 0.028, 0);
    deskGroup.add(cornice);

    // Side recessed architectural panels on outer flanks (-X and +X)
    const sidePanel = new THREE.Mesh(createBeveledBox(0.018, 0.25, pedD - 0.12, 0.003), woodTrimMat);
    sidePanel.position.set(px + side * (pedW * 0.5 + 0.004), 0.19, 0);
    deskGroup.add(sidePanel);
  }

  // Central Resolute-Styled Carved Modesty / Shield Panel spanning between the two pedestals!
  // Slightly recessed under the front overhang so sitting knees tuck comfortably, yet clearly visible to camera!
  const centerPanel = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.30, 0.038), darkGraniteCarvedMat);
  centerPanel.position.set(0, 0.20, 0.24);
  centerPanel.castShadow = true;
  centerPanel.receiveShadow = true;
  deskGroup.add(centerPanel);

  // Dark walnut architectural frame molding framing the central Resolute carved shield panel
  const frameTop = new THREE.Mesh(createBeveledBox(0.68, 0.026, 0.055, 0.003), woodTrimMat);
  frameTop.position.set(0, 0.355, 0.245);
  deskGroup.add(frameTop);
  const frameBot = new THREE.Mesh(createBeveledBox(0.68, 0.026, 0.055, 0.003), woodTrimMat);
  frameBot.position.set(0, 0.045, 0.245);
  deskGroup.add(frameBot);
  // Subtle recessed brass hairline accent across the Resolute center frieze
  const brassFrieze = new THREE.Mesh(createBeveledBox(1.52, 0.008, 0.012, 0.001), brassMat);
  brassFrieze.position.set(0, 0.368, 0.391);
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
  const rimBack = new THREE.Mesh(createBeveledBox(1.052, 0.006, rimThick, 0.001), titaniumMat);
  rimBack.position.set(0, DESK_Y + 0.002, 0.205);
  const rimFront = new THREE.Mesh(createBeveledBox(1.052, 0.006, rimThick, 0.001), titaniumMat);
  rimFront.position.set(0, DESK_Y + 0.002, 0.365);
  const rimL = new THREE.Mesh(createBeveledBox(rimThick, 0.006, 0.152, 0.001), titaniumMat);
  rimL.position.set(-0.522, DESK_Y + 0.002, 0.285);
  const rimR = new THREE.Mesh(createBeveledBox(rimThick, 0.006, 0.152, 0.001), titaniumMat);
  rimR.position.set(0.522, DESK_Y + 0.002, 0.285);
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
    metalness: 0.06,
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
       roughnessFactor = mix(.34,.12,film) + min(.06, mottling * .32);
       diffuseColor.rgb *= mix(1.34, .65, film) * (.96 + mottling);
       diffuseColor.rgb += vec3(.19,.17,.14) * calcite * min(1., .0006/width);
      `
    );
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
  addDeskContactAO(0.456, DESK_Z - 0.27, 0.145, 0.085);

  const clockHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.072, 0.032, 40), titaniumMat);
  clockHousing.rotation.x = Math.PI / 2;
  clockHousing.castShadow = true;
  clockHousing.receiveShadow = true;
  clockHousing.userData = { kind: 'clock' };
  clockGroup.add(clockHousing);

  addInstrumentFoot(clockGroup, titaniumMat, woodTrimMat);

  const clockFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.060, 40),
    new THREE.MeshStandardMaterial({
      map: clockDial.texture,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: clockDial.texture,
      emissiveIntensity: 0.78,
      roughness: 0.46,
      metalness: 0.08,
    })
  );
  clockFace.position.z = 0.0163;
  clockFace.receiveShadow = true;
  clockFace.userData = { kind: 'clock' };
  clockGroup.add(clockFace);

  // Machined 3D stepped titanium bezel ring framing the recessed enamel dial
  const clockBezelRing = new THREE.Mesh(new THREE.TorusGeometry(0.063, 0.0052, 14, 44), titaniumMat);
  clockBezelRing.position.z = 0.0175;
  clockGroup.add(clockBezelRing);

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
    color: 0xf4f9ff,
    transparent: true,
    opacity: 0.10,
    roughness: 0.025,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    ior: 1.77,
    reflectivity: 0.96,
  });
  const domeGeo = new THREE.SphereGeometry(0.115, 28, 12, 0, Math.PI * 2, 0, 0.56);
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
  addDeskContactAO(-0.456, DESK_Z - 0.27, 0.145, 0.085);

  const baroBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.072, 0.032, 40), brassMat);
  baroBezel.rotation.x = Math.PI / 2;
  baroBezel.castShadow = true;
  baroBezel.receiveShadow = true;
  baroBezel.userData = { kind: 'barometer' };
  baroGroup.add(baroBezel);

  addInstrumentFoot(baroGroup, woodTrimMat, brassMat);

  const baroFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.060, 40),
    new THREE.MeshStandardMaterial({
      map: baroDial.texture,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: baroDial.texture,
      emissiveIntensity: 0.78,
      roughness: 0.48,
      metalness: 0.08,
    })
  );
  baroFace.position.z = 0.0163;
  baroFace.receiveShadow = true;
  baroFace.userData = { kind: 'barometer' };
  baroGroup.add(baroFace);

  const baroBezelRing = new THREE.Mesh(new THREE.TorusGeometry(0.063, 0.0054, 14, 44), brassMat);
  baroBezelRing.position.z = 0.0175;
  baroGroup.add(baroBezelRing);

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
  group.add(zabuton);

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
    deskContactAoMat,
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
