import { carveGranite, stoneFinish, drainGrille, mineralFinish, sandFinish } from './gardenStone.js';
import { coating } from './hardwareFinish.js';
import { brushedFinish } from './surfaceWear.js';
import { createOilLamp } from './oilLamp.js';
import { fillBooks } from './bookshelf.js';
import { lightLibrary } from './bookLight.js';
/**
 * Complete 10x10 ft (3.05m x 3.05m x 2.85m) Japanese-Modern Executive Office Builder.
 *
 * Includes every architectural element:
 *  - Black medium-low-pile corporate carpet floor & dark acoustic walls/ceiling
 *  - Panoramic floor-to-ceiling front window with refractive exterior raindrop + nighttime tripod reflection shader
 *  - Right wall: Real-title executive bookcase + full-height 1/3-width frosted hallway glass with
 *    permanent bright 4800K hallway illumination & light spill + solid wood door (no door window)
 *  - Left side: Domoto coast redwood bonsai on a low honed slate display table
 *  - Rear-left corner: Zen sand garden with stainless steel perimeter grate, raked sand, two rocks & glowing stone lantern
 *  - Rear lounge: Low dark-wood kotatsu with quilted futon blanket & sitting cushions
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { WINDOW_GLASS_VS, WINDOW_GLASS_FS } from './windowPane.js';
import { addKotatsuTop } from './kotatsu.js';
import { addArchitectLamp } from './architectLamp.js';
import { interimRedwood } from './domotoProxy.js';
import { addGallery, addNameplate } from './gallery.js';
import { finishConcrete } from './concrete.js';
import { applyRoomLighting } from './roomLighting.js';
import { attachRoomSources } from './roomSources.js';
import { addKotatsuQuilt } from './kotatsuQuilt.js';
import { finishCarpet } from './textileFinish.js';
import { createBeveledBox } from './geoUtils.js';
import { BOOKCASE, STAND, HALL, hallRadiance } from './roomGeometrySpec.js';
import { PHOTOMETRY, RESIDUAL_AO_STRENGTH } from './sourceBalance.js';

// ---------------------------------------------------------------------------
// Tactile response. Each finish chains the material's existing
// onBeforeCompile and extends its program cache key, so hook order and the
// composed keys of every earlier finish are preserved. All variation is
// procedural in world space: no texture, sampler or material permutation.
const tactileNoise = /* glsl */ `
#ifndef TACTILE_NOISE
#define TACTILE_NOISE
  float tactileHash(vec3 p) {
    p = fract(p * .1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
  float tactileNoise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3. - 2. * f);
    return mix(mix(mix(tactileHash(i), tactileHash(i + vec3(1,0,0)), f.x),
                   mix(tactileHash(i + vec3(0,1,0)), tactileHash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(tactileHash(i + vec3(0,0,1)), tactileHash(i + vec3(1,0,1)), f.x),
                   mix(tactileHash(i + vec3(0,1,1)), tactileHash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
#endif
`;
const tactilePoint = 'vec3 tactileP = cameraPosition - vViewPosition * mat3(viewMatrix);';

// Insert after the metalness chunk, where diffuseColor, roughnessFactor and
// metalnessFactor all exist. Leave a shader without the anchor untouched.
export function addTactile(material, key, body) {
  if (!material || material.userData.tactile) return material;
  material.userData.tactile = key;
  const prior = material.onBeforeCompile;
  const priorKey = material.customProgramCacheKey();
  const anchor = '#include <metalnessmap_fragment>';
  material.onBeforeCompile = function (shader, renderer) {
    prior.call(this, shader, renderer);
    if (!shader.fragmentShader.includes(anchor)) return;
    shader.fragmentShader =
      tactileNoise +
      shader.fragmentShader.replace(anchor, `${anchor}
      {
        ${tactilePoint}
        ${body}
        roughnessFactor = clamp(roughnessFactor, .04, 1.);
        metalnessFactor = clamp(metalnessFactor, 0., 1.);
      }`);
  };
  material.customProgramCacheKey = () => priorKey + '-tactile-' + key;
  material.needsUpdate = true;
  return material;
}

// Walnut: per-board oil uptake, burnished arrises and a grain-aligned
// sheen. Boards are ~14 cm wide; edges show as a change of the normal.
export const walnutTactile = /* glsl */ `
  float boardOil = tactileNoise(tactileP * vec3(7.,1.3,7.));
  float pores = tactileNoise(tactileP * vec3(160.,9.,160.));
  // The shading normal is not built yet at this chunk; the interpolated
  // vertex normal turns across the bevels.
  #ifdef FLAT_SHADED
    float arris = 0.;
  #else
    float arris = clamp(length(fwidth(vNormal)) * 6., 0., 1.);
  #endif
  diffuseColor.rgb *= .94 + .1 * boardOil - .035 * pores;
  roughnessFactor += .07 * (boardOil - .5) + .05 * pores - .1 * arris;
`;
// Honed slate: polish where the tray and hands rest, sparse fine scratches.
export const stoneTactile = /* glsl */ `
  vec2 rel = tactileP.xz - vec2(${STAND.x}, ${STAND.z});
  float polish = 1. - smoothstep(.06, .2, length(rel * vec2(1., 1.35)));
  vec2 scratchAxis = vec2(.83, .56);
  float track = abs(fract(dot(tactileP.xz, scratchAxis) * 230. + 7. * tactileNoise(tactileP * 23.)) - .5);
  float scratch = (1. - smoothstep(.0, .06, track)) * step(.74, tactileNoise(tactileP * vec3(31.,1.,31.)));
  scratch *= 1. - smoothstep(.0, 1.5, length(fwidth(tactileP.xz)) * 230.);
  diffuseColor.rgb *= 1. + .035 * scratch;
  roughnessFactor -= .09 * polish + .06 * scratch;
`;
// Loop-pile carpet: brushed lanes, a worn path from the door to the desk
// and the kotatsu, and compression under the zabuton.
export const carpetTactile = /* glsl */ `
  vec2 fp = tactileP.xz;
  float lane = tactileNoise(vec3(fp.x * 3.1 + fp.y * .4, 0., fp.y * .7));
  vec2 door = vec2(1.45, 1.32), seat = vec2(0., .02), lounge = vec2(.72, .55);
  vec2 a = fp - door, b = seat - door;
  float path = length(a - b * clamp(dot(a,b)/dot(b,b), 0., 1.));
  vec2 c = lounge - door;
  path = min(path, length(a - c * clamp(dot(a,c)/dot(c,c), 0., 1.)));
  float worn = (1. - smoothstep(.12, .42, path)) * (.55 + .45 * tactileNoise(vec3(fp * 6., 3.)));
  float pressed = 1. - smoothstep(.0, .05, length(max(abs(fp - vec2(0., .14)) - vec2(.24, .22), 0.)));
  diffuseColor.rgb *= (.95 + .1 * lane) * (1. + .08 * worn + .05 * pressed);
  roughnessFactor -= .05 * worn + .04 * pressed;
`;
// Kotatsu cover: asymmetric secondary compression creases from the four
// corners where the top board pins the quilt, tighter along the hem.
export const clothTactile = /* glsl */ `
  vec2 local = tactileP.xz - vec2(.72, 1.12);
  vec2 corner = abs(local) - vec2(.5);
  float reach = length(max(corner, 0.)) + .0001;
  float fan = atan(corner.y, corner.x) * 5.3 + 1.7 * sign(local.x) + .9 * sign(local.y);
  float crease = pow(abs(sin(fan + 3. * tactileNoise(tactileP * 9.))), 6.) * exp(-reach * 7.);
  float hem = (1. - smoothstep(.02, .2, tactileP.y)) * (.6 + .4 * tactileNoise(tactileP * vec3(13.,1.,13.)));
  diffuseColor.rgb *= 1. - .1 * crease - .04 * hem;
  roughnessFactor += .04 * crease;
`;
// Brushed aluminium: hand polish on the lever, faint bloom near the sill
// where condensation sits. Oxide reduces the metallic response locally.
export const metalTactile = /* glsl */ `
  float hand = 1. - smoothstep(.02, .09, length(tactileP - vec3(1.75, .98, 1.36)));
  float damp = (1. - smoothstep(.04, .32, tactileP.y)) * step(abs(tactileP.x), 1.79) * tactileNoise(tactileP * 40.);
  roughnessFactor -= .12 * hand;
  metalnessFactor -= .3 * damp;
  diffuseColor.rgb *= 1. - .12 * damp;
`;
// Cotton rag mount and print: off-white fibre tone that fades with the
// footprint of a pixel, and a slightly glossier pressed surface.
export const paperTactile = /* glsl */ `
  float fibre = tactileNoise(tactileP * 900.) - .5;
  float visible = 1. - smoothstep(.2, 1., length(fwidth(tactileP)) * 900.);
  float cloud = tactileNoise(tactileP * 28.) - .5;
  diffuseColor.rgb *= 1. + .06 * fibre * visible + .03 * cloud;
  diffuseColor.rgb *= vec3(1., .995, .985);
  roughnessFactor -= .05 * visible;
`;

// Room emitters at night. Daytime exposure scales them with the hall
// lights (sourceBalance's `artificial`), so the visible hallway, coves and
// shelf strips stay tied to the light they cast.
export const EMITTER_NIGHT = Object.freeze({
  artificial: 1,
  hallRadiance: hallRadiance(PHOTOMETRY.hall / PHOTOMETRY.meterArtificial),
});

/**
 * Generates a realistic blurred corporate hallway depth texture seen through
 * the full-height acid-etched frosted glass window (no flat #FFFFFF clipping!).
 */
function createBlurredHallwayTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 1024;
  const ctx = c.getContext('2d');

  // Vertical soft 4800K architectural hallway ambient gradient
  const bg = ctx.createLinearGradient(0, 0, 0, 1024);
  bg.addColorStop(0.00, '#c8d6e6'); // bright ceiling plenum near troffers
  bg.addColorStop(0.20, '#b5c6da');
  bg.addColorStop(0.52, '#9eb2c8'); // mid corridor drywall bounce
  bg.addColorStop(0.78, '#7d90a6'); // lower corridor wall shadow
  bg.addColorStop(0.92, '#5a6878'); // baseboard / corridor carpet bounce
  bg.addColorStop(1.00, '#45505e');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 1024);

  // Softly blurred recessed LED ceiling troffers (creamy luminous pools, not solid white!)
  const drawSoftGlow = (x, y, rx, ry, inner, outer) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
    g.addColorStop(0.0, inner);
    g.addColorStop(0.55, outer);
    g.addColorStop(1.0, 'rgba(180,200,224,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawSoftGlow(256, 72, 230, 74, 'rgba(246,251,255,0.88)', 'rgba(218,232,248,0.34)');
  drawSoftGlow(110, 165, 130, 55, 'rgba(232,242,252,0.45)', 'rgba(195,212,232,0.12)');
  drawSoftGlow(405, 165, 130, 55, 'rgba(232,242,252,0.45)', 'rgba(195,212,232,0.12)');

  // Subtle blurred architectural depth: opposite corridor walnut doorframe & recessed alcove
  ctx.filter = 'blur(26px)';
  ctx.fillStyle = 'rgba(54, 62, 74, 0.34)';
  ctx.fillRect(62, 225, 145, 760);
  ctx.fillStyle = 'rgba(68, 76, 90, 0.24)';
  ctx.fillRect(326, 250, 130, 735);
  // Soft warm corridor wall sconce hint on far corridor wall
  ctx.fillStyle = 'rgba(255, 226, 188, 0.34)';
  ctx.beginPath();
  ctx.ellipse(264, 385, 58, 92, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.filter = 'none';

  // Delicate vertical frosted glass micro-streaks & edge mullion shadow vignette
  const edgeVig = ctx.createLinearGradient(0, 0, 512, 0);
  edgeVig.addColorStop(0.00, 'rgba(30, 38, 48, 0.28)');
  edgeVig.addColorStop(0.09, 'rgba(30, 38, 48, 0.0)');
  edgeVig.addColorStop(0.91, 'rgba(30, 38, 48, 0.0)');
  edgeVig.addColorStop(1.00, 'rgba(30, 38, 48, 0.28)');
  ctx.fillStyle = edgeVig;
  ctx.fillRect(0, 0, 512, 1024);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export const ROOM_W = 3.66; // 12 ft
export const ROOM_D = 3.66; // 12 ft
export const ROOM_H = 2.95; // 9.7 ft executive high-rise ceiling
const HALF_W = ROOM_W * 0.5;
const HALF_D = ROOM_D * 0.5;

/**
 * Builds a coast redwood study in a stoneware tray on a low slate plinth.
 */
function buildBonsaiDisplay(textures) {
  const stand = new THREE.Group();
  stand.position.set(STAND.x, 0, STAND.z);
  stand.rotation.y = STAND.yaw;

  // Low honed slate display table (H = 0.28m) with beveled architectural edges
  const stoneMat = new THREE.MeshPhysicalMaterial({
    map: textures.slate.map,
    normalMap: textures.slate.normalMap,
    normalScale: new THREE.Vector2(0.11, 0.11),
    roughnessMap: textures.slate.roughnessMap,
    color: 0x818687,
    roughness: 0.56,
    metalness: 0,
  });
  stoneMat.onBeforeCompile = mineralFinish;
  addTactile(stoneMat, 'slate', stoneTactile);
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x262b33, roughnessMap: coating, roughness: .53 });

  const tableTop = new THREE.Mesh(createBeveledBox(...STAND.top, 0.006, 2), stoneMat);
  tableTop.position.y = STAND.topY;
  tableTop.castShadow = true;
  tableTop.receiveShadow = true;
  stand.add(tableTop);

  for (const sx of [-0.26, 0.26]) {
    for (const sz of [-0.2, 0.2]) {
      const leg = new THREE.Mesh(createBeveledBox(0.036, 0.24, 0.036, 0.003, 1), steelMat);
      leg.position.set(sx, 0.12, sz);
      leg.castShadow = leg.receiveShadow = true;
      stand.add(leg);
    }
  }

  stand.name = 'Redwood display stand';
  return { bonsai: interimRedwood(stand.position), stand };
}

/**
 * Builds the Rear-Left Corner Zen Sand Garden:
 *  - Brushed stainless steel perimeter grate border
 *  - Raked Shirakawa sand bed
 *  - Two natural sculpted volcanic rocks
 *  - Carved granite Stone Lantern (Kasuga / Yukimi tōrō) with warm glowing light!
 */
function buildZenSandGarden(textures) {
  const garden = new THREE.Group();
  const gx = -1.18;
  const gz = 1.04;
  const gw = 1.06;
  const gd = 1.32;
  garden.position.set(gx, 0, gz);

  // Warm the same shader variant as the sculpted bed. A corner of the
  // garden can enter the portrait frustum during a drawer transition.
  // The dynamic albedo and normal maps are still built only on first view.
  const sandMat = new THREE.MeshStandardMaterial({
    map: textures.sand.map,
    normalMap: textures.sand.normalMap,
    vertexColors: true,
    color: 0xf6f4ed,
    roughness: 0.94,
    metalness: 0.0,
  });
  sandMat.onBeforeCompile = sandFinish;
  const sandBed = new THREE.Mesh(new THREE.PlaneGeometry(gw - 0.10, gd - 0.10), sandMat);
  sandBed.rotation.x = -Math.PI / 2;
  sandBed.position.y = 0.0115;
  sandBed.receiveShadow = true;
  garden.add(sandBed);

  // Brushed Stainless Steel Grate bordering the entire Zen Sand Garden!
  const steelMat = brushedFinish('titanium');
  const darkRecessMat = new THREE.MeshStandardMaterial({ color: 0x090b0f, roughness: 0.9 });

  const borderW = 0.068;
  // Dark recessed drain trough under the stainless grate
  const recess = new THREE.Mesh(new THREE.BoxGeometry(gw + 0.02, 0.010, gd + 0.02), darkRecessMat);
  recess.position.y = 0.003;
  garden.add(recess);

  drainGrille(garden, gw, gd, borderW, steelMat);

  // Two sculptural volcanic garden rocks seated in the concentric sand rings
  const rockMat = new THREE.MeshStandardMaterial({
    map: textures.granite.map,
    normalMap: textures.granite.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    color: 0x3b4048,
    roughness: 0.78,
  });
  rockMat.onBeforeCompile = mineralFinish;

  const makeGardenRock = (seed, sx, sy, sz) => {
    // Indexed SphereGeometry ensures smooth weathered stone normals (no flat low-poly facets!)
    const g = new THREE.SphereGeometry(1, 72, 48);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const d = 1.0
        + 0.14 * Math.sin(x * 3.4 + seed) * Math.cos(z * 3.1 - seed)
        + 0.08 * Math.sin(y * 4.5 + x * 2.2 + seed)
        + 0.04 * Math.cos(z * 6.0 - y * 5.0);
      p.setXYZ(i, x * sx * d, Math.max(-sy * 0.25, y * sy * d), z * sz * d);
    }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, rockMat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  };

  const rock1 = makeGardenRock(2.3, 0.135, 0.105, 0.110);
  rock1.position.set(-0.14, 0.048, -0.18);
  rock1.rotation.y = 0.6;
  garden.add(rock1);

  const rock2 = makeGardenRock(6.1, 0.100, 0.072, 0.088);
  rock2.position.set(0.14, 0.036, 0.06);
  rock2.rotation.y = -0.9;
  garden.add(rock2);

  // Carved Granite Japanese Stone Lantern (Tōrō) — V3 Smooth LatheGeometry Profile!
  const lanternMat = new THREE.MeshStandardMaterial({
    map: textures.granite.map,
    normalMap: textures.granite.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: textures.granite.roughnessMap,
    color: new THREE.Color(5.2,5.55,5.75),
    roughness: 0.88,
  });
  lanternMat.onBeforeCompile = stoneFinish;
  const lantern = new THREE.Group();
  lantern.position.set(-0.20, 0.008, 0.26);

  // Smooth carved stone pedestal + lotus column + chūdai firebox platform via LatheGeometry
  const baseProfile = [
    new THREE.Vector2(0.001, 0.000),
    new THREE.Vector2(0.108, 0.000),
    new THREE.Vector2(0.104, 0.022),
    new THREE.Vector2(0.088, 0.044),
    new THREE.Vector2(0.068, 0.060),
    new THREE.Vector2(0.050, 0.078),
    new THREE.Vector2(0.044, 0.140),
    new THREE.Vector2(0.040, 0.215),
    new THREE.Vector2(0.048, 0.258),
    new THREE.Vector2(0.078, 0.285),
    new THREE.Vector2(0.098, 0.305),
    new THREE.Vector2(0.096, 0.326),
    new THREE.Vector2(0.062, 0.328),
    new THREE.Vector2(0.001, 0.328),
  ];
  const baseLathe = new THREE.Mesh(carveGranite(baseProfile), lanternMat);
  baseLathe.castShadow = true;
  baseLathe.receiveShadow = true;
  lantern.add(baseLathe);

  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const pillar = new THREE.Mesh(createBeveledBox(0.015, 0.104, 0.015, 0.002, 1), lanternMat);
    const uv = pillar.geometry.attributes.uv;
    for (let v=0;v<uv.count;v++) {
      uv.setXY(v,(.23+.19*uv.getX(v)+.015*k)/2.2,(.631+.35*uv.getY(v))/2.2);
    }
    pillar.position.set(Math.cos(a) * 0.058, 0.378, Math.sin(a) * 0.058);
    pillar.rotation.y = -a;
    pillar.castShadow = pillar.receiveShadow = true;
    lantern.add(pillar);
  }

  // Sweeping upturned pagoda eaves (kasa) + lotus bud finial (hōju) via LatheGeometry
  const roofProfile = [
    new THREE.Vector2(0.001, 0.424),
    new THREE.Vector2(0.072, 0.424),
    new THREE.Vector2(0.148, 0.432),
    new THREE.Vector2(0.156, 0.442),
    new THREE.Vector2(0.122, 0.464),
    new THREE.Vector2(0.074, 0.492),
    new THREE.Vector2(0.036, 0.512),
    new THREE.Vector2(0.022, 0.520),
    new THREE.Vector2(0.026, 0.534),
    new THREE.Vector2(0.018, 0.552),
    new THREE.Vector2(0.001, 0.566),
  ];
  const roofLathe = new THREE.Mesh(carveGranite(roofProfile), lanternMat);
  roofLathe.castShadow = true;
  roofLathe.receiveShadow = true;
  lantern.add(roofLathe);

  garden.add(lantern);
  for (const material of [lanternMat, sandMat, steelMat, rockMat]) material.userData.garden = true;
  const oil = createOilLamp(garden, lantern);
  return { garden, lantern, oil, lanternLight: oil.light, sandBed, rock1, rock2 };
}

// Dark walnut case with six separately culled rows of physical books.
function buildRealBookcase(textures) {
  const bc = new THREE.Group();
  bc.name = 'Executive library';
  bc.position.set(BOOKCASE.x, 0, BOOKCASE.z);
  bc.rotation.y = -Math.PI / 2; // Faces into the room (-X)

  const woodMat = new THREE.MeshPhysicalMaterial({
    map: textures.wood.map,
    normalMap: textures.wood.normalMap,
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughnessMap: textures.wood.roughnessMap,
    color: 0x644836,
    roughness: 0.67,
    metalness: 0.02,
    clearcoat: 0.05,
    clearcoatRoughness: 0.56,
  });
  addTactile(woodMat, 'walnut', walnutTactile);

  const bcW = BOOKCASE.width, bcH = BOOKCASE.height, bcD = BOOKCASE.depth;
  // Back panel + beveled side uprights + shelves
  const back = new THREE.Mesh(new THREE.BoxGeometry(bcW - .072, bcH, 0.022), woodMat);
  back.position.set(0, bcH * 0.5, -bcD * 0.5 + 0.011);
  back.receiveShadow = true;
  bc.add(back);

  const sideGeo = createBeveledBox(0.036, bcH, bcD, 0.004, 2);
  for (const sx of [-bcW * 0.5 + 0.018, bcW * 0.5 - 0.018]) {
    const side = new THREE.Mesh(sideGeo, woodMat);
    side.position.set(sx, bcH * 0.5, 0);
    side.castShadow = true;
    side.receiveShadow = true;
    bc.add(side);
  }

  // Seven boards enclose the six bays.
  const shelfYs = [0.05, 0.45, 0.85, 1.25, 1.65, 2.05, 2.46];
  const shelfGeo = createBeveledBox(bcW - 0.072, 0.028, bcD - .022, 0.004, 2);
  for (const sy of shelfYs) {
    const sh = new THREE.Mesh(shelfGeo, woodMat);
    sh.position.set(0, sy, .011);
    sh.castShadow = true;
    sh.receiveShadow = true;
    bc.add(sh);
  }

  // Subtle warm shelf LED strips tucked under upper shelves
  const ledMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 0.98, 0.58) });
  ledMat.userData.nightColor = ledMat.color.clone();
  bc.userData.emitters = [ledMat];
  for (let i = 1; i < shelfYs.length; i++) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(bcW - 0.09, 0.006, 0.008), ledMat);
    strip.position.set(0, shelfYs[i] - 0.017, bcD * 0.38);
    bc.add(strip);
  }

  addShelfAccents(bc, shelfYs, woodMat);
  const library = fillBooks(bc, shelfYs, woodMat);
  if (library && typeof library === 'object') library.emitters = [ledMat];
  return library;
}

// Reserve the same footprints as the baked bookends. At reading
// distance the silhouetted brass and the lip of the vase need real depth.
function addShelfAccents(bc, shelfYs, woodMat) {
  function accent(geo, mat, x, y, z) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    bc.add(m);
    return m;
  }
  const bronze = brushedFinish('brass');
  bronze.color.setHex(0xb28248);
  bronze.roughness = .49;
  const base = shelfYs[1] + .014;
  accent(createBeveledBox(.175,.026,.108,.004,2), woodMat, 0,base+.013,.042);
  accent(new THREE.CylinderGeometry(.009,.012,.042,24), bronze, 0,base+.047,.042);
  accent(new THREE.TorusGeometry(.078,.011,14,72), bronze, 0,base+.145,.042);
  const stack = shelfYs[2] + .014;
  const profile = [[0,0],[.035,0],[.037,.002],[.037,.008],[.036,.011],[.043,.018],
    [.05,.03],[.054,.045],[.055,.054],[.054,.064],[.051,.077],[.046,.087],[.036,.100],
    [.031,.106],[.027,.113],[.024,.121],[.023,.128],[.024,.132],[.026,.134],
    [.026,.136],[.025,.138],[.021,.138],[.019,.129],[.022,.114],[0,.065]];
  const glaze = new THREE.MeshPhysicalMaterial({
    color: 0x436760, roughness: .43, clearcoat: .59, clearcoatRoughness: .17, roughnessMap: coating
  });
  glaze.onBeforeCompile = celadon;
  accent(new THREE.LatheGeometry(profile.map(([x,y])=>new THREE.Vector2(x,y)),64), glaze,.265,stack+.096,.042);
}

// The mount board and the print are paper; the frame is walnut.
function tactileGallery(group) {
  group?.traverse?.(({ material }) => {
    if (!material?.isMeshStandardMaterial || material.transparent) return;
    if (material.metalness === 0 && material.roughness >= 0.85) addTactile(material, 'paper', paperTactile);
    else if (material.metalness === 0 && material.map && material.roughness < 0.85) addTactile(material, 'walnut', walnutTactile);
  });
}

function celadon(shader) {
  // The coating pools at the shoulder and runs thin at the rim of the
  // vessel. Keep the foot unglazed and the kiln speckles below the glass.
  shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_fragment>', `
    float turn = vRoughnessMapUv.x * 3.141593;
    float h = vRoughnessMapUv.y*.5;
    float foot = 1.-smoothstep(.088,.134,h+.012*sin(11.*turn));
    float lip = smoothstep(.57,.67,h)*(1.-smoothstep(.72,.8,h));
    float pool = .5+.29*sin(7.*turn+3.*h)+.21*sin(19.*turn+7.*h);
    diffuseColor.rgb *= .96+.34*lip+.74*(texelRoughness.g-.88)-.22*pool;
    // Thick glaze reads deeper and greener; thin glaze at the rim and the
    // breaking edge above the foot lets the clay body warm through.
    float thickness = clamp(.55+.45*pool-.5*lip+.35*smoothstep(.134,.2,h)*(1.-smoothstep(.2,.3,h)), 0., 1.);
    diffuseColor.rgb *= mix(vec3(1.06,1.02,.94), vec3(.9,.97,.95), thickness);
    float breakEdge = smoothstep(.12,.134,h)*(1.-smoothstep(.134,.16,h));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.33,.2,.12), .35*breakEdge);
    diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.19,.109,.068),foot);
    roughnessFactor += .37*foot + .035*(1.-thickness);
    #include <lights_physical_fragment>
    material.clearcoat *= (1.-foot)*(.75+.25*pool);
    material.clearcoatRoughness += .042*lip + .03*(1.-thickness);
  `);
}

// Visible emitters follow the same exposure as the light they cast. Call
// the returned function with sourceBalance(); without it the emitters keep
// their night balance. Returns the frosted pane's radiance for `lights.hall`.
function roomEmitters(basic, pane) {
  return function updateLighting(lights = {}) {
    const artificial = Number.isFinite(lights.artificial) ? lights.artificial : EMITTER_NIGHT.artificial;
    for (const m of basic) {
      if (m?.userData.nightColor) m.color.copy(m.userData.nightColor).multiplyScalar(artificial);
    }
    pane.emissiveIntensity = pane.userData.nightEmissive * artificial;
    return hallRadiance(Number.isFinite(lights.hall) ? lights.hall : PHOTOMETRY.hall / PHOTOMETRY.meterArtificial);
  };
}

export function buildExecutiveOfficeRoom(textures, cushionMat, refractTex, initialResolution) {
  const room = new THREE.Group();
  room.name = 'executive-office-10x10';

  // =========================================================================
  // 1. FLOOR: Black subtle-texture medium-low-pile corporate carpet (real CC0 wool_boucle!)
  // =========================================================================
  const carpetMat = new THREE.MeshPhysicalMaterial({
    map: textures.carpet.map,
    normalMap: textures.carpet.normalMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughnessMap: textures.carpet.roughnessMap,
    color: 0x1e2128,
    roughness: 0.94,
    metalness: 0.0,
    sheen: 0.22,
    sheenRoughness: 0.85,
    sheenColor: new THREE.Color(0x282d38),
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_D), carpetMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  room.add(floor);

  // Matte concrete. The scan supplies fine grain on the walls and ceiling.
  const wallMat = new THREE.MeshStandardMaterial({
    map: textures.wall.map,
    normalMap: textures.wall.normalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughnessMap: textures.wall.roughnessMap,
    // The scan is already charcoal in linear light (mean Y about .016).
    color: new THREE.Color(.76, .75, .72),
    roughness: 0.92,
    metalness: 0,
  });
  const ceilingMat = new THREE.MeshStandardMaterial({
    map: textures.wall.map,
    normalMap: textures.wall.normalMap,
    normalScale: new THREE.Vector2(0.18, 0.18),
    color: new THREE.Color(.61, .61, .60),
    roughness: 0.94,
    metalness: 0,
  });
  const frameMetalMat = new THREE.MeshStandardMaterial({
    color: 0x20252d,
    // Powder-coated mullions have a neutral highlight over the pigment.
    metalness: 0,
    roughness: 0.49,
    roughnessMap: coating,
  });
  const brightAlumMat = addTactile(brushedFinish('aluminium'), 'aluminium', metalTactile);

  // Left Wall (-X)
  const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_D, ROOM_H), wallMat);
  leftWall.position.set(-HALF_W, ROOM_H * 0.5, 0);
  leftWall.rotation.y = Math.PI / 2;
  leftWall.receiveShadow = true;
  room.add(leftWall);

  // Rear Wall (+Z)
  const rearWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_H), wallMat);
  rearWall.position.set(0, ROOM_H * 0.5, HALF_D);
  rearWall.rotation.y = Math.PI;
  rearWall.receiveShadow = true;
  room.add(rearWall);

  // Ceiling (+Y)
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_D), ceilingMat);
  ceiling.position.set(0, ROOM_H, 0);
  ceiling.rotation.x = Math.PI / 2;
  room.add(ceiling);

  // Sleek dark architectural baseboard trim along left & rear walls
  const baseL = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.09, ROOM_D), frameMetalMat);
  baseL.position.set(-HALF_W + 0.01, 0.045, 0);
  const baseB = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W, 0.09, 0.02), frameMetalMat);
  baseB.position.set(0, 0.045, HALF_D - 0.01);
  room.add(baseL, baseB);

  // Subtle recessed architectural ceiling coves (warm dim ambient light strips)
  const coveMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.05, 0.78, 0.48) });
  coveMat.userData.nightColor = coveMat.color.clone();
  for (const cx of [-0.92, 0.92]) {
    const cove = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.015, 2.2), coveMat);
    cove.position.set(cx, ROOM_H - 0.012, 0.0);
    room.add(cove);
  }

  // =========================================================================
  // 2. FRONT WALL (-Z): Floor-to-Ceiling High-Rise Panoramic Curtain-Wall Window
  // =========================================================================
  // Deep brushed dark-steel beveled window sill & header transom
  const winSill = new THREE.Mesh(createBeveledBox(ROOM_W, 0.09, 0.14, 0.005, 2), frameMetalMat);
  winSill.position.set(0, 0.045, -HALF_D + 0.03);
  winSill.receiveShadow = true;
  const winHeader = new THREE.Mesh(createBeveledBox(ROOM_W, 0.12, 0.14, 0.005, 2), frameMetalMat);
  winHeader.position.set(0, ROOM_H - 0.06, -HALF_D + 0.03);
  room.add(winSill, winHeader);

  // Clean structural beveled vertical mullions framing the wide center glass pane (never bisecting center!)
  const mullionGeo = createBeveledBox(0.062, ROOM_H, 0.11, 0.004, 2);
  // Recess the end jambs into the plaster, otherwise a strip of unobstructed
  // sky shows through at grazing angles between the bevel and the wall.
  const jambGeo = createBeveledBox(0.078, ROOM_H, 0.11, 0.004, 2);
  for (const mx of [-HALF_W + 0.032, -1.16, 1.16, HALF_W - 0.032]) {
    const mullion = new THREE.Mesh(Math.abs(mx) > 1.7 ? jambGeo : mullionGeo, frameMetalMat);
    mullion.position.set(mx, ROOM_H * 0.5, -HALF_D + 0.02);
    mullion.castShadow = true;
    room.add(mullion);
  }

  // The pane adds reflected radiance and attenuates the view beyond it.
  const windowGlassUniforms = {
    uTime: { value: 0 },
    uNightVis: { value: 1.0 },
    uRainAmt: { value: 0.0 },
    uWind: { value: 0.0 },
    uFilm: { value: 0.0 },
    uSnowAmt: { value: 0.0 },
    uFogAmt: { value: 0.0 },
    uCameraShape: { value: 0 },
    uRingLight: { value: 0.0 },
    uRefractTex: { value: refractTex },
    uResolution: { value: initialResolution.clone() },
  };
  const windowGlassMat = new THREE.ShaderMaterial({
    vertexShader: WINDOW_GLASS_VS,
    fragmentShader: WINDOW_GLASS_FS,
    uniforms: windowGlassUniforms,
    premultipliedAlpha: true,
    transparent: true,
    depthWrite: false,
  });
  const windowGlass = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W - 0.08, ROOM_H - 0.18), windowGlassMat);
  windowGlass.position.set(0, ROOM_H * 0.5, -HALF_D + 0.005);
  windowGlass.renderOrder = 12;
  room.add(windowGlass);

  // =========================================================================
  // 3. RIGHT WALL (+X = +1.83m): Bookcase + 1/3-Width Frosted Hallway Window + Solid Wood Door
  // =========================================================================
  // Front right wall section behind the bookcase (Z from -1.83 to -0.42, width 1.42m)
  const rWallFront = new THREE.Mesh(new THREE.PlaneGeometry(1.42, ROOM_H), wallMat);
  rWallFront.position.set(HALF_W, ROOM_H * 0.5, -1.12);
  rWallFront.rotation.y = -Math.PI / 2;
  rWallFront.receiveShadow = true;
  room.add(rWallFront);

  // Narrow drywall pier between frosted hallway window (+0.80) and door frame (+0.93)
  const rWallPier = new THREE.Mesh(new THREE.PlaneGeometry(0.16, ROOM_H), wallMat);
  rWallPier.position.set(HALF_W, ROOM_H * 0.5, 0.87);
  rWallPier.rotation.y = -Math.PI / 2;
  rWallPier.receiveShadow = true;
  room.add(rWallPier);

  // FULL-HEIGHT 1/3 WALL-WIDTH FROSTED HALLWAY WINDOW (Z from -0.42 to +0.80 -> 1.22m = 1/3 of 3.66m!)
  const hallZCenter = 0.19;
  const hallW = 1.22;

  // V3 Creamy Luminous Blurred Corporate Hallway Alcove (fully sealed 3D recess so ZERO sky leaks!)
  const blurredHallTex = createBlurredHallwayTexture();
  const hallAlcoveMat = new THREE.MeshBasicMaterial({
    map: blurredHallTex,
    color: new THREE.Color(1.45, 1.52, 1.62),
  });
  const hallBackPlane = new THREE.Mesh(new THREE.PlaneGeometry(hallW + 0.10, ROOM_H + 0.06), hallAlcoveMat);
  hallBackPlane.position.set(HALF_W + 0.32, ROOM_H * 0.5, hallZCenter);
  hallBackPlane.rotation.y = -Math.PI / 2;
  room.add(hallBackPlane);

  // Seal top, bottom, and side returns of the hallway alcove cleanly
  hallAlcoveMat.userData.nightColor = hallAlcoveMat.color.clone();
  const hallReturnMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.68, 0.76, 0.88) });
  hallReturnMat.userData.nightColor = hallReturnMat.color.clone();
  const hallReturnGeo = new THREE.PlaneGeometry(0.36, ROOM_H + 0.06);
  const hallSideL = new THREE.Mesh(hallReturnGeo, hallReturnMat);
  hallSideL.position.set(HALF_W + 0.16, ROOM_H * 0.5, hallZCenter - hallW * 0.5 - 0.02);
  const hallSideR = new THREE.Mesh(hallReturnGeo, hallReturnMat);
  hallSideR.position.set(HALF_W + 0.16, ROOM_H * 0.5, hallZCenter + hallW * 0.5 + 0.02);
  hallSideR.rotation.y = Math.PI;
  const hallFloor = new THREE.Mesh(new THREE.PlaneGeometry(0.38, hallW + 0.08), new THREE.MeshBasicMaterial({ color: 0x3b4452 }));
  hallFloor.rotation.x = -Math.PI / 2;
  hallFloor.position.set(HALF_W + 0.16, 0.005, hallZCenter);
  const hallCeil = new THREE.Mesh(new THREE.PlaneGeometry(0.38, hallW + 0.08), new THREE.MeshBasicMaterial({ color: 0xb8cae0 }));
  hallCeil.rotation.x = Math.PI / 2;
  hallCeil.position.set(HALF_W + 0.16, ROOM_H - 0.01, hallZCenter);
  room.add(hallSideL, hallSideR, hallFloor, hallCeil);
  for (const m of [hallFloor.material, hallCeil.material]) m.userData.nightColor = m.color.clone();

  // Acid-etched Frosted Glass Pane (full ceiling height, realistic diffused transmission & satin micro-normal!)
  const frostedMat = new THREE.MeshPhysicalMaterial({
    color: 0xcfe0f0,
    normalMap: textures.frosted.normalMap,
    normalScale: new THREE.Vector2(0.30, 0.30),
    roughnessMap: textures.frosted.roughnessMap,
    roughness: 0.72,
    metalness: 0.0,
    transparent: true,
    opacity: 0.52,
    emissive: new THREE.Color(0x9cb8d4),
    emissiveIntensity: 0.18,
  });
  frostedMat.userData.nightEmissive = frostedMat.emissiveIntensity;
  frostedMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float incidence = 1.-saturate(dot(normalize(vViewPosition),normal));
      diffuseColor.a = saturate(opacity + .19*(roughnessFactor-.5)+.26*incidence*incidence);
      #include <opaque_fragment>
    `);
  };
  const frostedPane = new THREE.Mesh(new THREE.PlaneGeometry(hallW, ROOM_H - 0.08), frostedMat);
  frostedPane.name = 'Frosted hallway pane';
  frostedPane.position.set(HALF_W - 0.004, ROOM_H * 0.5, hallZCenter);
  frostedPane.rotation.y = -Math.PI / 2;
  room.add(frostedPane);

  // Brushed aluminum beveled full-height mullions framing the frosted hallway window
  const hMullGeo = createBeveledBox(0.06, ROOM_H, 0.048, 0.004, 2);
  for (const hz of [-0.42, 0.80]) {
    const hMull = new THREE.Mesh(hMullGeo, brightAlumMat);
    hMull.position.set(HALF_W - 0.015, ROOM_H * 0.5, hz);
    room.add(hMull);
  }
  const hMidTransom = new THREE.Mesh(createBeveledBox(0.04, 0.036, hallW, 0.003, 2), brightAlumMat);
  hMidTransom.position.set(HALF_W - 0.015, 2.24, hallZCenter);
  room.add(hMidTransom);

  // PERMANENT BRIGHT CORPORATE HALLWAY LIGHT SPILL INTO THE OFFICE!
  const hallwaySpot = new THREE.SpotLight(0xddeeff, 4.8, 5.8, Math.PI * 0.45, 0.68, 2);
  hallwaySpot.position.set(...HALL.spot);
  hallwaySpot.target.position.set(-0.35, 0.0, 0.18);
  // The broad etched pane is integrated into the stationary visibility
  // atlas, independent of splat streaming or interactive shadow updates.
  room.add(hallwaySpot, hallwaySpot.target);

  // Subtle floor light-spill glow gradient on the black corporate carpet directly beneath the frosted window
  const spillLight = new THREE.PointLight(0xd8ecff, 1.75, 3.4, 2);
  spillLight.position.set(...HALL.spill);
  room.add(spillLight);

  // SOLID WOOD OFFICE DOOR AT THE RIGHT EDGE OF THE ROOM (Z from +0.93 to +1.77 — NO window on door!)
  // Calibrated deep espresso-stained black walnut veneer: silky satin sheen, ZERO sparkly mud!
  const doorWoodMat = new THREE.MeshPhysicalMaterial({
    map: textures.wood.map,
    normalMap: textures.wood.normalMap,
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughnessMap: textures.wood.roughnessMap,
    color: 0x523a29,
    roughness: 0.46,
    metalness: 0.02,
    clearcoat: 0.14,
    clearcoatRoughness: 0.38,
  });
  addTactile(doorWoodMat, 'walnut', walnutTactile);
  const doorW = 0.84, doorH = 2.24;
  const doorZ = HALF_D - doorW * 0.5 - 0.06;

  // Wall transom above the solid wood door
  const aboveDoor = new THREE.Mesh(new THREE.PlaneGeometry(0.96, ROOM_H - doorH), wallMat);
  aboveDoor.position.set(HALF_W, doorH + (ROOM_H - doorH) * 0.5, doorZ);
  aboveDoor.rotation.y = -Math.PI / 2;
  room.add(aboveDoor);

  // Beveled solid wood door slab & recessed architectural panels (zero glass!)
  const doorSlab = new THREE.Mesh(createBeveledBox(0.052, doorH, doorW, 0.005, 2), doorWoodMat);
  doorSlab.position.set(HALF_W - 0.02, doorH * 0.5, doorZ);
  doorSlab.castShadow = true;
  doorSlab.receiveShadow = true;
  room.add(doorSlab);

  for (const [py, ph] of [[1.52, 0.86], [0.54, 0.72]]) {
    const dp = new THREE.Mesh(createBeveledBox(0.018, ph, doorW - 0.16, 0.005, 2), doorWoodMat);
    dp.position.set(HALF_W - 0.054, py, doorZ);
    dp.castShadow = true;
    dp.receiveShadow = true;
    room.add(dp);
  }

  // Beveled door header jamb & brushed stainless commercial cylinder lever handle
  const doorFrameTop = new THREE.Mesh(createBeveledBox(0.08, 0.05, doorW + 0.06, 0.004, 2), doorWoodMat);
  doorFrameTop.position.set(HALF_W - 0.02, doorH + 0.025, doorZ);
  room.add(doorFrameTop);

  const leverPlate = new THREE.Mesh(createBeveledBox(0.014, 0.145, 0.042, 0.003, 2), brightAlumMat);
  leverPlate.position.set(HALF_W - 0.052, 0.98, doorZ - doorW * 0.38);
  const leverPost = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.046, 14), brightAlumMat);
  leverPost.rotation.z = Math.PI / 2;
  leverPost.position.set(HALF_W - 0.072, 0.98, doorZ - doorW * 0.38);
  const leverBar = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.118, 14), brightAlumMat);
  leverBar.rotation.x = Math.PI / 2;
  leverBar.position.set(HALF_W - 0.092, 0.98, doorZ - doorW * 0.32);
  for (const part of [leverPlate, leverPost, leverBar]) part.castShadow = part.receiveShadow = true;
  room.add(leverPlate, leverPost, leverBar);

  // =========================================================================
  // 4. FURNITURE & ORGANIC SANCTUARY FEATURES
  // =========================================================================
  // Seal the outer jamb between the door edge and the rear wall.
  const jamb = new THREE.Mesh(new THREE.BoxGeometry(.067, doorH, .078), doorWoodMat);
  jamb.position.set(HALF_W-.02, doorH*.5, HALF_D-.034);
  room.add(jamb);
  // The carpet and concrete are the last opaque surfaces an interior ray
  // can reach. Let the desk, shelves and foliage write depth before these
  // large receivers, keeping the city at order 4 behind the whole room.
  for (const plane of [floor, leftWall, rearWall, ceiling, rWallFront, rWallPier, aboveDoor]) {
    plane.renderOrder = 3;
  }
  const indirect = applyRoomLighting({ floor, leftWall, rearWall, ceiling });
  finishCarpet(carpetMat);
  addTactile(carpetMat, 'carpet', carpetTactile);
  finishConcrete({ leftWall, rearWall, right: [rWallFront, rWallPier, aboveDoor], ceiling });
  indirect.attachProp(addArchitectLamp(room, textures));
  const gallery = addGallery(room, textures);
  indirect.attachProp(gallery);
  tactileGallery(gallery);
  indirect.attachProp(addKotatsuTop(room, textures));
  const architecture = room.children.filter(m => m.isMesh && !m.material.transparent && !m.material.alphaTest);
  const bookcase = buildRealBookcase(textures);
  room.add(bookcase.group);
  indirect.attachProp(bookcase.group);

  const { bonsai, stand } = buildBonsaiDisplay(textures);
  room.add(bonsai, stand);
  addNameplate(stand);
  architecture.push(stand);

  const zen = buildZenSandGarden(textures);
  const { garden, lanternLight } = zen;
  room.add(garden, lanternLight);

  const quilt = addKotatsuQuilt(room, textures, cushionMat);
  indirect.attachProp(quilt);
  quilt.traverse?.(({ material, name }) => {
    if (material?.isMeshStandardMaterial && /cover|quilt/i.test(material.name || name || '')) addTactile(material, 'cloth', clothTactile);
  });
  architecture.push(quilt);
  attachRoomSources(room, [floor, leftWall, rearWall]);
  lightLibrary(bookcase);

  const updateLighting = roomEmitters(
    [coveMat, hallAlcoveMat, hallReturnMat, hallFloor.material, hallCeil.material, ...(bookcase.emitters || [])],
    frostedMat
  );

  // Cull the live sand bed while retaining the lamp as a room light.
  function showFallback(tree, sand) {
    bonsai.visible = tree;
    garden.visible = sand;
  }

  return {
    room,
    architecture,
    indirect,
    windowGlass,
    windowGlassUniforms,
    hallwayMap: blurredHallTex,
    ...zen,
    hallwaySpot,
    spillLight,
    showFallback,
    updateLighting,
    // Fraction of the camera's screen-space AO still required (Track B).
    residualAoStrength: RESIDUAL_AO_STRENGTH,
  };
}
