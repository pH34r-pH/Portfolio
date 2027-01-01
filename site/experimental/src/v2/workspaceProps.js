import * as THREE from 'three';
import { createBeveledBox } from './geoUtils.js';
import { vessels, thrownVessel } from './pottery.js';
import { firedGlaze } from './ceramicGlaze.js';
import { DESK_Y as y } from './deskBuilder.js';
import { coating } from './hardwareFinish.js';
import { dielectric } from './surfaceOptics.js';
import { pencilContact, restPencil } from './pencilRest.js';
import { pruningSketch } from './pruningSketch.js';
import { stockGeometry, stockMaterial, DESK_STOCK } from './stockSurface.js';

function obj(parent, geometry, mat, x, h, z) {
  const m = new THREE.Mesh(geometry, mat);
  m.position.set(x, h, z);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
}

function ruledPage(sketch = false) {
  const page = document.createElement('canvas');
  // Rasterise the pencil hatching at six pixels/mm on the exposed sheet.
  // The five ruled leaves beneath it still share a single smaller canvas.
  const scale = sketch && !globalThis.matchMedia?.('(pointer: coarse)').matches ? 2 : 1;
  page.width = 450 * scale;
  page.height = 588 * scale;
  const ctx = page.getContext('2d');
  ctx.scale(scale, scale);
  const fold = ctx.createLinearGradient(0, 0, 0, 52);
  fold.addColorStop(0, '#c6bba8');
  fold.addColorStop(0.45, '#ebe1d2');
  fold.addColorStop(1, '#ffffff');
  ctx.fillStyle = fold;
  ctx.fillRect(0, 0, 450, 588);
  ctx.fillStyle = '#779fb7';
  for (let row = 63; row < 571; row += 24) ctx.fillRect(18, row, 414, 1.9);
  ctx.fillStyle = '#d78473';
  ctx.fillRect(53, 42, 1.8, 531);
  // The 21 mm binding pitch gives 63 pixels between punch holes.
  for (let x = 36; x < 450; x += 63) {
    const hole = ctx.createRadialGradient(x, 24, 5, x, 24, 14);
    hole.addColorStop(0, '#4c3b2e');
    hole.addColorStop(0.24, 'rgba(87,59,40,.32)');
    hole.addColorStop(1, 'rgba(87,59,40,0)');
    ctx.fillStyle = hole;
    ctx.fillRect(x - 14, 10, 28, 28);
  }
  if (sketch) pruningSketch(ctx);
  const map = new THREE.CanvasTexture(page);
  map.anisotropy = 4;
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function pageEdges() {
  const edge = document.createElement('canvas');
  edge.width = 1;
  edge.height = 64;
  const ctx = edge.getContext('2d');
  ctx.fillStyle = '#f5efdf';
  ctx.fillRect(0, 0, 1, 64);
  ctx.fillStyle = '#b8a58e';
  for (const line of [2, 5, 9, 14, 16, 19, 26, 32, 37, 41, 47, 49, 55, 61]) ctx.fillRect(0, line, 1, 1);
  const map = new THREE.CanvasTexture(edge);
  map.colorSpace = THREE.SRGBColorSpace;
  map.repeat.y = 0.35 / 0.009; // Undo the common box UV scale for the 9 mm page block.
  return map;
}

function underPencil(shader, { pencilBase, pencilShaft }) {
  Object.assign(shader.uniforms, { pencilBase, pencilShaft });
  shader.fragmentShader = pencilContact + shader.fragmentShader.replace(
    '#include <aomap_fragment>',
    '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= pencilLight(surfacePoint);'
  );
}

// Wetness is sampled in desk space. The coating stays glossy as the base
// darkens, so highlights move with the observer even on a stationary puddle.
function stationeryMaterials(desk, water) {
  const { brassMat, titaniumMat } = desk;
  const cover = new THREE.MeshStandardMaterial({ color: 0x572f1a, roughness: 0.64, roughnessMap: coating });
  const paper = new THREE.MeshStandardMaterial({
    color: 0xe4d3ae, roughness: 1, roughnessMap: coating, side: THREE.DoubleSide
  });
  const block = paper.clone();
  block.map = pageEdges();
  const study = paper.clone();
  paper.map = ruledPage();
  study.map = ruledPage(true);
  const graphite = new THREE.MeshStandardMaterial({ color: 0x41454a, roughness: 0.43, metalness: 0.31 });
  const barrel = new THREE.MeshPhysicalMaterial({
    color: 0x171922, roughness: 0.36, clearcoat: 0.63, clearcoatRoughness: 0.19,
  });
  const cedar = new THREE.MeshStandardMaterial({ color: 0xc0945b, roughness: 0.86, roughnessMap: coating });
  // The slab has its own film overlay. Its granite material also belongs
  // to the dry sliding lid above the trough, which must stay uncoated.
  for (const material of [desk.woodTrimMat, brassMat, titaniumMat, cover, block, paper, study, barrel, graphite, cedar]) {
    const porous = material === paper || material === study || material === block || material === cedar;
    const sealed = material.metalness > .5 || material === barrel;
    const prior = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    const finish = porous ? 'fibre' : sealed ? 'sealed' : 'hide';
    material.customProgramCacheKey = () => key + '-wet-film-' + (material === study ? 'sketch' : finish);
    material.onBeforeCompile = function (shader, renderer) {
      prior.call(this, shader, renderer);
      shader.uniforms.wetFilm = { value: water.wetTex };
      shader.vertexShader =
        'varying vec3 surfacePoint;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          vec4 wetPoint = vec4(transformed, 1.);
          #ifdef USE_INSTANCING
            wetPoint = instanceMatrix * wetPoint;
          #endif
          surfacePoint = (modelMatrix * wetPoint).xyz;`
        );
      shader.fragmentShader =
        'uniform sampler2D wetFilm; varying vec3 surfacePoint;\n' +
        shader.fragmentShader.replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
        vec2 filmUV=(surfacePoint.xz+1.15)/vec2(2.3,1.6);
        float film=texture2D(wetFilm,filmUV).g
          *smoothstep(.38,.419,surfacePoint.y)*(1.-smoothstep(.45,.51,surfacePoint.y));
        // Wet fibres darken before a free water layer forms. Polished
        // hardware can hold beads but the substrate doesn't soak them up.
        diffuseColor.rgb*=1.-${porous ? '.49' : sealed ? '.06' : '.33'}*film;
        roughnessFactor=mix(roughnessFactor,min(roughnessFactor,${porous ? '.47' : '.18'}),film);`
        );
      if (porous) shader.fragmentShader = dielectric(shader.fragmentShader, 'mix(.016,.023,film)');
      if (material === study) underPencil(shader, desk.graniteMat.userData.contacts);
    };
  }
  return { cover, block, paper, study, barrel, graphite, cedar };
}
function addNotepad(group, brassMat, stationery, deskItems) {
  const { cover, block, paper, study } = stationery;
  // Open leather-bound pad, pages hinged at the rear binding.
  const book = new THREE.Group();
  book.position.set(0.634, y, -0.662);
  book.rotation.y = -0.235;
  book.userData.axis = new THREE.Vector2(Math.cos(book.rotation.y), -Math.sin(book.rotation.y));
  book.userData.kind = 'paper';
  group.add(book);
  deskItems.push(book);
  for (const material of [paper, study, cover, block]) stockMaterial(material);
  const back = stockGeometry(createBeveledBox(0.157, 0.006, 0.21, 0.002), DESK_STOCK.hide);
  const leaves = stockGeometry(createBeveledBox(0.15, 0.009, 0.2, 0.001), DESK_STOCK.leaves);
  obj(book, back, cover, 0, 0.003, 0);
  obj(book, leaves, block, 0, 0.0105, 0);
  const pages = [];
  for (let i = 0; i < 6; i++) {
    const geo = new THREE.PlaneGeometry(0.15, 0.196, 6, 20);
    stockGeometry(geo, DESK_STOCK.page, i);
    curlPage(geo, i, 2, 0);
    const page = obj(book, geo, i === 5 ? study : paper, 0, 0.01515 + i * 0.00026, 0);
    pages.push(page);
  }
  const rings = new THREE.InstancedMesh(new THREE.TorusGeometry(0.008, 0.00095, 6, 20), brassMat, 7);
  const transform = new THREE.Matrix4().makeRotationY(Math.PI / 2);
  for (let i = 0; i < 7; i++) {
    rings.setMatrixAt(i, transform.setPosition((i - 3) * 0.021, 0.013, -0.097));
  }
  rings.castShadow = rings.receiveShadow = true;
  book.add(rings);
  return { book, pages };
}
// Integrate the tangent of each strip so a page stays the same length
// as it rises. The top leaves lift first and settle last.
function curlPage(geometry, index, elapsed, riffle, pin) {
  const { position, uv } = geometry.attributes;
  const rise = THREE.MathUtils.smootherstep(elapsed - (5 - index) * 0.024, 0, 0.33);
  const fall = THREE.MathUtils.smootherstep(elapsed - index * 0.054, 0.38, 0.78);
  const angle = (0.53 + index * 0.09 + 0.105 * Math.sin(riffle)) * rise * (1 - fall);
  for (let i = 0; i < position.count; i++) {
    const t = 1 - uv.getY(i);
    const z = -.098 + .196 * t;
    const hinge = pin ? THREE.MathUtils.clamp(pin(position.getX(i)), -.098, .098) : -.098;
    const free = Math.max(0, z - hinge);
    // Keep the bend radius when pinned. Only the free corner flutters
    // over the pencil, leaving its shaft visible even at a low desk view.
    const turn = angle * free / .196;
    const radius = turn > .00001 ? free / turn : 0;
    const corner = (t * uv.getX(i)) ** 5 * (index * .00034) * THREE.MathUtils.smoothstep(free, 0, .027);
    position.setY(i, radius * (1 - Math.cos(turn)) + corner);
    position.setZ(i, radius ? hinge + radius * Math.sin(turn) : z);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
}

function addPencil(group, brassMat, { barrel, graphite, cedar }, deskItems) {
  const pencil = new THREE.Group();
  pencil.userData.kind = 'pencil';
  group.add(pencil);
  deskItems.push(pencil);
  for (const [a, b, h, x, mat] of [
    [0.005, 0.005, 0.149, 0, barrel],
    [0.0008, 0.005, 0.015, 0.082, cedar],
    [0, 0.0012, 0.004, 0.091, graphite],
  ]) {
    obj(pencil, new THREE.CylinderGeometry(a, b, h, mat === barrel ? 6 : 16), mat, x, 0, 0).rotation.z =
      -Math.PI / 2;
  }
  // Rolled edges on the brass ferrule catch two separate lines of light.
  const collar = [
    [4.9, -72], [5.5, -71.6], [5.5, -70.8], [5.2, -70.3], [5.2, -59.7],
    [5.5, -59.2], [5.5, -58.4], [4.9, -58],
  ].map(([r, h]) => new THREE.Vector2(r / 1000, h / 1000));
  obj(pencil, new THREE.LatheGeometry(collar, 18), brassMat, 0, 0, 0).rotation.z = -Math.PI / 2;
  return pencil;
}
function cupCoordinates(shader) {
  const local = 'varying vec3 cupPoint;\n';
  shader.vertexShader = local + shader.vertexShader.replace(
    '#include <begin_vertex>', '#include <begin_vertex>\n cupPoint = position;'
  );
  shader.fragmentShader = local + shader.fragmentShader;
}

// Two standing waves in a cup of radius 34 mm. The first lateral and
// radial modes have kR = 1.84 and 3.83. Their deep-water frequencies
// follow sqrt(g*k). Only a tap on the desk excites them.
function teaResponse(tea) {
  const slopes = { value: new THREE.Vector2() };
  tea.onBeforeCompile = (shader) => {
    cupCoordinates(shader);
    shader.uniforms.teaSlopes = slopes;
    shader.fragmentShader = 'uniform vec2 teaSlopes;\n' + shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
      vec2 q = cupPoint.xz/.0346;
      float r2 = dot(q,q);
      vec2 lateral = vec2(1.-r2/3.,0.) - (2./3.)*q.x*q;
      vec2 radial = q*(1.-r2);
      vec2 tilt = teaSlopes.x*lateral + teaSlopes.y*radial;
      normal = normalize(normal + mat3(viewMatrix)*vec3(tilt.x,0.,tilt.y));
      diffuseColor.rgb *= 1. - .65*smoothstep(.79,1.,r2);`
    );
  };
  let elapsed = 2;
  return {
    tap() { if (elapsed > .3) elapsed = 0; },
    step(dt) {
      if (elapsed >= 2) return;
      elapsed += dt;
      const decay = elapsed >= 2 ? 0 : .017 * Math.exp(-3.6*elapsed);
      slopes.value.set(decay * Math.sin(23*elapsed), decay * Math.sin(33.2*elapsed));
    },
  };
}

function addCup(group, textures) {
  const cup = firedGlaze(vessels.cup,textures);
  obj(group, thrownVessel(vessels.cup), cup, -0.64, y, -0.7);
  const tea = new THREE.MeshPhysicalMaterial({ color: 0x49200a, ior: 1.33, roughness: 0.07 });
  const meniscus = [
    new THREE.Vector2(0.0346, 0.0011),
    new THREE.Vector2(0.0342, 0.00028),
    new THREE.Vector2(0.0333, 0),
    new THREE.Vector2(0, 0),
  ];
  obj(group, new THREE.LatheGeometry(meniscus, vessels.cup.sides), tea, -0.64, y + 0.057, -0.7);
  return teaResponse(tea);
}

export function addDeskProps(desk, water, textures) {
  const { group, brassMat, graniteMat } = desk;
  const deskItems = [];
  const stationery = stationeryMaterials(desk, water);
  const { book, pages } = addNotepad(group, brassMat, stationery, deskItems);
  const pencil = addPencil(group, brassMat, stationery, deskItems);
  const rest = restPencil(pencil, book, graniteMat.userData.contacts);
  const tea = addCup(group, textures);
  let shadowRevision = 0;
  let riffle = 0, elapsed = 2;
  function interact(kind, ray, dx) {
    if (kind === 'paper') {
      if (elapsed > 1.05) {
        tea.tap();
        elapsed = 0;
        riffle = 0;
      }
      riffle = Math.min(Math.PI / 2, riffle + Math.abs(dx ?? 0) * 0.018);
      return;
    }
    if (dx === undefined) tea.tap();
    rest.move(ray, dx === undefined);
    shadowRevision++;
  }
  function update(dt) {
    tea.step(dt);
    if (elapsed > 1.1) return;
    elapsed += dt;
    shadowRevision++;
    for (const [i, page] of pages.entries()) curlPage(page.geometry, i, elapsed, riffle, rest.pin);
  }
  return {
    deskItems, interact, update, savePencil: rest.save,
    get shadowRevision() {
      return shadowRevision;
    },
  };
}
