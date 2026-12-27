/** The desk, its instruments and the weir use metres throughout. */

import { createZabutonMesh } from './zabuton.js';
export { createZabutonMesh };
import { RX, RY, RZ, CENTRE, stoneRadius } from './weirStone.js';
import { readingStack } from './readingStack.js';
import { weirBed } from './weirBed.js';
import { createSlab, polishedStone, softenStoneNormals } from './stoneSlab.js';
import { installInstruments } from './marineInstruments.js';
import { brushedFinish, makeSlabWear } from './surfaceWear.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { createBeveledBox } from './geoUtils.js';
import { dielectric } from './surfaceOptics.js';
import { weirMount, graduationPins } from './weirJoinery.js';
import { pedestalJoinery } from './casework.js';

export const DESK_Y = 0.42;
export const DESK_Z = -0.58;
export const WEIR_MIN_X = -0.44;
export const WEIR_MAX_X = 0.44;
export const WEIR_Z = DESK_Z + 0.285;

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

  darkGraniteCarvedMat.name = 'Carved Resolute panel';
  woodTrimMat.name = 'Oiled walnut moulding';
  graniteMat.name = 'Honed slate';
  const brassMat = brushedFinish('brass');
  const titaniumMat = brushedFinish('titanium');
  brassMat.name = 'Brushed brass';
  titaniumMat.name = 'Brushed titanium';

  // =========================================================================
  // 1. FULL 3D RESOLUTE-STYLED BASE (Japanese Sitting Height: 0.42m total!)
  // =========================================================================
  const deskGroup = new THREE.Group();
  deskGroup.position.set(0, 0, DESK_Z);
  group.add(deskGroup);

  const pedestals = pedestalJoinery(woodTrimMat);
  deskGroup.add(pedestals);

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
  brassFrieze.name = 'Window-side brass edge band';
  brassFrieze.castShadow = brassFrieze.receiveShadow = true;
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
  riverbedMat.name = 'Wet river gravel';
  const riverbed = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.016, 0.170), riverbedMat);
  riverbed.position.set(0, DESK_Y - 0.048, 0.285);
  riverbed.castShadow = riverbed.receiveShadow = true;
  deskGroup.add(riverbed);

  const mount = weirMount(titaniumMat, brassMat);
  mount.userData.kind = 'inlet';
  mount.position.set(0, DESK_Y, .285);
  deskGroup.add(mount);
  const weirTicks = graduationPins(brassMat, WEIR_MIN_X, WEIR_MAX_X);
  weirTicks.position.set(0, DESK_Y, WEIR_Z);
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
  weirStoneMat.name = 'Wet weir stone';
  weirStoneMat.userData.runoff = runoff;
  weirStoneMat.onBeforeCompile = (shader) => {
    shader.uniforms.uRunoff = runoff;
    // Use the same worn groove in the moving pebble's view-space normal.
    softenStoneNormals(shader, `
      vec3 riverDx = -dFdx(vViewPosition), riverDy = -dFdy(vViewPosition);
      vec3 ridgeA = cross(riverDy, normal), ridgeB = cross(normal, riverDx);
      float ridgeDet = dot(riverDx, ridgeA);
      vec3 ridgeGrad = dFdx(veinDepth)*ridgeA + dFdy(veinDepth)*ridgeB;
      normal = normalize(normal - sign(ridgeDet)*ridgeGrad / max(1e-11, abs(ridgeDet)));
    `);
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
       calcite *= max(0., .56 + .41 * sin(p.z * 104. - p.x * 119.) + .16 * sin(p.y * 1140.));
       calcite *= min(1., .0006/width);
       float veinDepth = -.000023*calcite*(1.-.84*film);
       roughnessFactor = mix(.34-.072*calcite,.13,film) + min(.06, mottling * .32);
       diffuseColor.rgb *= mix(1.34, .65, film) * (.96 + mottling);
       diffuseColor.rgb += vec3(.19,.17,.14) * calcite;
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
  // 5–6. Fixed marine instruments with independently moving hands.
  const { clockGroup, baroGroup, updateInstruments } = installInstruments(group, DESK_Y);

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
  cushionMat.name = 'Woven zabuton';
  const zabuton = createZabutonMesh(0.56, 0.075, 0.52, cushionMat);
  zabuton.position.set(0, 0.036, DESK_Z + 0.72);
  zabuton.rotation.y = 0.04;
  group.add(zabuton, readingStack(textures));

  // Live vectors keep the slab shadows attached under the cradles and movable pencil.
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
    pedestals,
    brassMat,
    titaniumMat,
    deskGroup,
    mount,
    zabuton,
    weirStone,
    weirTicks,
    clockGroup,
    baroGroup,
    cushionMat,
    setStaticVisible,
    updateInstruments,
  };
}
