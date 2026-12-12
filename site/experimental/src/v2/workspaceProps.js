import * as THREE from 'three';
import { createBeveledBox } from './geoUtils.js';
import { DESK_Y as y } from './deskBuilder.js';

function obj(parent, geometry, mat, x, h, z) {
  const m = new THREE.Mesh(geometry, mat);
  m.position.set(x, h, z);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
}

function ruledPage() {
  const page = document.createElement('canvas');
  page.width = 450;
  page.height = 588;
  const ctx = page.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, page.width, page.height);
  ctx.fillStyle = '#b7ccda';
  for (let row = 57; row < 571; row += 21) ctx.fillRect(20, row, 410, 1.25);
  ctx.fillStyle = '#e7ba9b';
  ctx.fillRect(53, 42, 1.25, 531);
  const map = new THREE.CanvasTexture(page);
  map.anisotropy = 4;
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

// Wetness is sampled in desk space. The coating stays glossy as the base
// darkens, so highlights move with the observer even on a stationary puddle.
function stationeryMaterials(desk, water) {
  const { brassMat, titaniumMat } = desk;
  const cover = new THREE.MeshStandardMaterial({ color: 0x572f1a, roughness: 0.73 });
  const paper = new THREE.MeshStandardMaterial({ color: 0xe4d3ae, roughness: 0.86, side: THREE.DoubleSide });
  const block = paper.clone();
  paper.map = ruledPage();
  const graphite = new THREE.MeshStandardMaterial({ color: 0x20222a, roughness: 0.6 });
  const cedar = new THREE.MeshStandardMaterial({ color: 0xc0945b, roughness: 0.65 });
  // The slab has its own film overlay. Its granite material also belongs
  // to the dry sliding lid above the trough, which must stay uncoated.
  for (const material of [desk.woodTrimMat, brassMat, titaniumMat, cover, block, paper, graphite, cedar]) {
    const prior = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + '-wet-film';
    material.onBeforeCompile = function (shader, renderer) {
      prior.call(this, shader, renderer);
      shader.uniforms.wetFilm = { value: water.wetTex };
      shader.vertexShader =
        'varying vec3 surfacePoint;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nsurfacePoint=(modelMatrix*vec4(transformed,1.)).xyz;'
        );
      shader.fragmentShader =
        'uniform sampler2D wetFilm; varying vec3 surfacePoint;\n' +
        shader.fragmentShader.replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
        vec2 filmUV=(surfacePoint.xz+1.15)/vec2(2.3,1.6);
        float film=texture2D(wetFilm,filmUV).g
          *smoothstep(.38,.419,surfacePoint.y)*(1.-smoothstep(.45,.51,surfacePoint.y));
        diffuseColor.rgb*=1.-.38*film;
        roughnessFactor=mix(roughnessFactor,min(roughnessFactor,.18),film);`
        );
    };
  }
  return { cover, block, paper, graphite, cedar };
}
function addNotepad(group, brassMat, stationery, shade, deskItems) {
  const { cover, block, paper } = stationery;
  // Open leather-bound pad, pages hinged at the rear binding.
  const book = new THREE.Group();
  book.position.set(0.64, y, -0.675);
  book.rotation.y = -0.12;
  book.userData.kind = 'paper';
  group.add(book);
  deskItems.push(book);
  shade(0.64, -0.675, 0.245, 0.299);
  obj(book, createBeveledBox(0.157, 0.006, 0.21, 0.002), cover, 0, 0.003, 0);
  obj(book, createBeveledBox(0.15, 0.009, 0.2, 0.001), block, 0, 0.01, 0);
  const pages = [];
  for (let i = 0; i < 6; i++) {
    const geo = new THREE.PlaneGeometry(0.15, 0.196, 3, 20);
    geo.rotateX(-Math.PI / 2);
    const page = obj(book, geo, paper, 0, 0.0148 + i * 0.00038, 0);
    pages.push(page);
  }
  for (let i = 0; i < 7; i++) {
    const loop = obj(
      book,
      new THREE.TorusGeometry(0.008, 0.00095, 6, 16),
      brassMat,
      (i - 3) * 0.021,
      0.013,
      -0.097
    );
    loop.rotation.y = Math.PI / 2;
  }
  return pages;
}
// Integrate the tangent of each strip so a page stays the same length
// as it rises. The top leaves lift first and settle last.
function curlPage(geometry, index, elapsed, riffle) {
  const { position, uv } = geometry.attributes;
  const rise = THREE.MathUtils.smootherstep(elapsed - (5 - index) * 0.024, 0, 0.33);
  const fall = THREE.MathUtils.smootherstep(elapsed - index * 0.054, 0.38, 0.78);
  const angle = (0.53 + index * 0.09 + 0.105 * Math.sin(riffle)) * rise * (1 - fall);
  const radius = angle > 0.00001 ? 0.196 / angle : 0;
  for (let i = 0; i < position.count; i++) {
    const t = 1 - uv.getY(i);
    position.setY(i, radius * (1 - Math.cos(angle * t)));
    position.setZ(i, -0.098 + (radius ? radius * Math.sin(angle * t) : 0.196 * t));
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
}

function addPencil(group, brassMat, graphite, cedar, shade, deskItems) {
  const pencil = new THREE.Group();
  pencil.position.set(0.601, y + 0.0055, -0.491);
  pencil.userData.kind = 'pencil';
  group.add(pencil);
  deskItems.push(pencil);
  const shadow = shade(0.601, -0.491, 0.21, 0.026);
  for (const [a, b, h, x, mat] of [
    [0.005, 0.005, 0.149, 0, graphite],
    [0.0055, 0.0055, 0.014, -0.065, brassMat],
    [0.0008, 0.005, 0.015, 0.082, cedar],
    [0, 0.0012, 0.004, 0.091, graphite],
  ]) {
    obj(pencil, new THREE.CylinderGeometry(a, b, h, mat === graphite ? 6 : 16), mat, x, 0, 0).rotation.z =
      -Math.PI / 2;
  }
  return { pencil, shadow };
}
function addCup(group, shade) {
  const cup = new THREE.MeshPhysicalMaterial({ color: 0x424e55, clearcoat: 0.55, roughness: 0.35 });
  const profile = [
    [0, 0],
    [0.026, 0],
    [0.028, 0.006],
    [0.034, 0.022],
    [0.039, 0.07],
    [0.038, 0.073],
    [0.035, 0.073],
    [0.031, 0.02],
    [0, 0.014],
  ];
  obj(
    group,
    new THREE.LatheGeometry(
      profile.map((a) => new THREE.Vector2(...a)),
      36
    ),
    cup,
    -0.64,
    y,
    -0.7
  );
  const tea = new THREE.MeshPhysicalMaterial({ color: 0x381e09, ior: 1.33, roughness: 0.095 });
  const meniscus = [new THREE.Vector2(0.034, 0.0008), new THREE.Vector2(0.033, 0), new THREE.Vector2(0, 0)];
  obj(group, new THREE.LatheGeometry(meniscus, 36), tea, -0.64, y + 0.057, -0.7);
  shade(-0.64, -0.7, 0.132, 0.132);
}

export function addDeskProps(desk, water) {
  const { group, brassMat, deskContactAoMat } = desk;
  const deskItems = [];
  const stationery = stationeryMaterials(desk, water);
  const { graphite, cedar } = stationery;
  function shade(x, z, w, d) {
    const shadow = obj(group, new THREE.PlaneGeometry(w, d), deskContactAoMat, x, y + 0.001, z);
    shadow.rotation.x = -Math.PI / 2;
    shadow.renderOrder = 2;
    shadow.castShadow = false;
    return shadow;
  }
  const pages = addNotepad(group, brassMat, stationery, shade, deskItems);
  const { pencil, shadow } = addPencil(group, brassMat, graphite, cedar, shade, deskItems);
  addCup(group, shade);
  let shadowRevision = 0;
  let riffle = 0,
    elapsed = 2,
    roll = 0;
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
  const point = new THREE.Vector3();
  function interact(kind, ray, dx = 0) {
    if (kind === 'paper') {
      if (elapsed > 1.05) {
        elapsed = 0;
        riffle = 0;
      }
      riffle = Math.min(Math.PI / 2, riffle + Math.abs(dx) * 0.018);
      return;
    }
    if (!ray.intersectPlane(plane, point)) return;
    const x = THREE.MathUtils.clamp(point.x, -0.672, 0.672);
    const z = THREE.MathUtils.clamp(point.z, -0.552, -0.418);
    roll += (z - pencil.position.z) / 0.005;
    pencil.position.set(x, y + 0.0055, z);
    shadowRevision++;
    shadow.position.set(x, y + 0.001, z);
  }
  function update(dt) {
    pencil.rotation.x = roll;
    if (elapsed > 1.1) return;
    elapsed += dt;
    shadowRevision++;
    for (const [i, page] of pages.entries()) curlPage(page.geometry, i, elapsed, riffle);
  }
  return {
    deskItems, interact, update,
    get shadowRevision() {
      return shadowRevision;
    },
  };
}
