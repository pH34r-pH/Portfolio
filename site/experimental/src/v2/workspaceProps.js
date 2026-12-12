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

// Wetness is sampled in desk space. The coating stays glossy as the base
// darkens, so highlights move with the observer even on a stationary puddle.
function stationeryMaterials(desk, water) {
  const { brassMat } = desk;
  const cover = new THREE.MeshStandardMaterial({ color: 0x572f1a, roughness: 0.73 });
  const paper = new THREE.MeshStandardMaterial({ color: 0xe4d3ae, roughness: 0.86, side: THREE.DoubleSide });
  const graphite = new THREE.MeshStandardMaterial({ color: 0x20222a, roughness: 0.6 });
  const cedar = new THREE.MeshStandardMaterial({ color: 0xc0945b, roughness: 0.65 });
  // The slab has its own film overlay. Its granite material also belongs
  // to the dry sliding lid above the trough, which must stay uncoated.
  for (const material of [desk.woodTrimMat, brassMat, cover, paper, graphite, cedar]) {
    material.onBeforeCompile = (shader) => {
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
  return { cover, paper, graphite, cedar };
}
function addNotepad(group, brassMat, cover, paper, shade, deskItems) {
  // Open leather-bound pad, pages hinged at the rear binding.
  const book = new THREE.Group();
  book.position.set(0.64, y, -0.675);
  book.rotation.y = -0.12;
  book.userData.kind = 'paper';
  group.add(book);
  deskItems.push(book);
  shade(0.64, -0.675, 0.245, 0.299);
  obj(book, createBeveledBox(0.157, 0.006, 0.21, 0.002), cover, 0, 0.003, 0);
  obj(book, createBeveledBox(0.15, 0.009, 0.2, 0.001), paper, 0, 0.01, 0);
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
function addPencil(group, brassMat, graphite, cedar, shade, deskItems) {
  const pencil = new THREE.Group();
  pencil.position.set(0.601, y + 0.005, -0.491);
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
function addCup(group, cover, shade) {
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
  obj(group, new THREE.CylinderGeometry(0.033, 0.033, 0.002, 32), cover, -0.64, y + 0.057, -0.7);
  shade(-0.64, -0.7, 0.132, 0.132);
}

export function addDeskProps(desk, water) {
  const { group, brassMat, deskContactAoMat } = desk;
  const deskItems = [];
  const { cover, paper, graphite, cedar } = stationeryMaterials(desk, water);
  function shade(x, z, w, d) {
    const shadow = obj(group, new THREE.PlaneGeometry(w, d), deskContactAoMat, x, y + 0.001, z);
    shadow.rotation.x = -Math.PI / 2;
    shadow.renderOrder = 2;
    shadow.castShadow = false;
    return shadow;
  }
  const pages = addNotepad(group, brassMat, cover, paper, shade, deskItems);
  const { pencil, shadow } = addPencil(group, brassMat, graphite, cedar, shade, deskItems);
  addCup(group, cover, shade);
  let riffle = 0,
    elapsed = 2,
    roll = 0;
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
  const point = new THREE.Vector3();
  function interact(kind, ray, dx = 0) {
    if (kind === 'paper') {
      elapsed = 0;
      riffle += Math.abs(dx) * 0.018;
      return;
    }
    if (!ray.intersectPlane(plane, point)) return;
    const x = THREE.MathUtils.clamp(point.x, -0.672, 0.672);
    const z = THREE.MathUtils.clamp(point.z, -0.552, -0.418);
    roll += (z - pencil.position.z) / 0.005;
    pencil.position.set(x, y + 0.005, z);
    shadow.position.set(x, y + 0.001, z);
  }
  function update(dt) {
    pencil.rotation.x = roll;
    if (elapsed > 1.1) return;
    elapsed += dt;
    for (let i = 0; i < pages.length; i++) {
      const geo = pages[i].geometry;
      const pos = geo.attributes.position;
      const wave = Math.sin(Math.PI * THREE.MathUtils.clamp((elapsed - 0.06 * (5 - i)) / 0.73, 0, 1));
      const angle = wave * (0.52 + i * 0.078 + 0.12 * Math.sin(riffle));
      for (let j = 0; j < pos.count; j++) {
        const t = (pos.getZ(j) + 0.098) / 0.196;
        pos.setY(j, angle * t * t * 0.115);
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
    }
  }
  return { deskItems, interact, update };
}
