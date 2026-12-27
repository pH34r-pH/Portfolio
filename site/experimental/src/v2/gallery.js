import * as THREE from 'three';
import { createBeveledBox } from './geoUtils.js';

function box(parent, dimensions, position, material, radius = 0.002) {
  const part = new THREE.Mesh(createBeveledBox(...dimensions, radius, 2), material);
  part.position.set(...position);
  part.castShadow = !material.transparent;
  part.receiveShadow = true;
  parent.add(part);
  return part;
}

function print(parent, width, height, depth, map) {
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const surface = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshStandardMaterial({ map, roughness: 0.87 })
  );
  // The backing already casts for the paper mounted flush against it.
  surface.position.z = depth;
  surface.receiveShadow = true;
  parent.add(surface);
  return surface;
}

function studyLabel() {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 448;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#eae4d4';
  ctx.fillRect(0, 0, 960, 448);
  ctx.fillStyle = '#85352c';
  ctx.fillRect(0, 0, 26, 448);
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText('STUDY AFTER PACIFIC BONSAI MUSEUM    /    139', 68, 68);
  ctx.fillStyle = '#262821';
  ctx.font = '88px Georgia, serif';
  ctx.fillText('Coast Redwood', 66, 178);
  ctx.font = 'italic 51px Georgia, serif';
  ctx.fillText('Sequoia sempervirens', 68, 242);
  ctx.fillRect(70, 284, 812, 2);
  ctx.font = '44px Georgia, serif';
  ctx.fillText('Toichi Domoto', 69, 355);
  ctx.font = '33px sans-serif';
  ctx.fillText('In training since 1960', 69, 403);
  return new THREE.CanvasTexture(canvas);
}

export function addNameplate(stand) {
  const holder = new THREE.Group();
  stand.add(holder);
  holder.position.set(0.228, 0.282, 0.133);
  holder.rotation.y = 0.45;
  const bronze = new THREE.MeshStandardMaterial({ color: 0x8e7042, metalness: 0.77, roughness: 0.37 });
  box(holder, [0.112, 0.008, 0.035], [0, 0.004, 0.009], bronze);
  const face = box(holder, [0.127, 0.061, 0.004], [0, 0.032, 0], bronze, 0.0014);
  face.rotation.x = -Math.PI / 6;
  print(face, 0.124, 0.058, 0.0021, studyLabel());
}

// Original ink landscape on a warm paper ground. The distant ridges
// dissolve into the paper, with a small vermilion sun above the pass.
function ridge(ctx, layer, color, random) {
  const y = 206 + layer * 69;
  const wash = ctx.createLinearGradient(0, y - 30, 0, y + 142);
  wash.addColorStop(0, color);
  wash.addColorStop(1, layer === 5 ? '#193335' : '#cfccaf');
  ctx.fillStyle = wash;
  ctx.beginPath();
  let drift = 0;
  for (let x = 0; x <= 512; x++) {
    drift = 0.96 * drift + 3.6 * (random() - 0.5);
    const crest =
      38 * Math.sin(layer * 2.7 + x * 0.009) +
      18 * Math.sin(x * 0.019 + layer * 0.64) +
      6 * Math.sin(x * 0.061 + layer);
    ctx.lineTo(x, y + crest + drift);
  }
  ctx.lineTo(512, 680);
  ctx.lineTo(0, 680);
  ctx.fill();
}

function mountainPrint() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 680;
  const ctx = canvas.getContext('2d');
  let seed = 217;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  ctx.fillStyle = '#e5ddc4';
  ctx.fillRect(0, 0, 512, 680);
  ctx.fillStyle = '#bf5130';
  ctx.beginPath();
  ctx.arc(345, 142, 57, 0, Math.PI * 2);
  ctx.fill();
  const inks = ['#a9b7af', '#8c9c99', '#688283', '#496666', '#2c4b4e', '#15282e'];
  inks.forEach((ink, n) => ridge(ctx, n, ink, random));
  ctx.fillStyle = '#b0432f';
  ctx.fillRect(458, 599, 19, 36);
  const data = ctx.getImageData(0, 0, 512, 680);
  for (let i = 0; i < data.data.length; i += 4) {
    const grain = (random() - 0.5) * 21;
    for (let c = 0; c < 3; c++) data.data[i + c] += grain;
  }
  ctx.putImageData(data, 0, 0);
  return new THREE.CanvasTexture(canvas);
}

export function addGallery(room, textures) {
  const frame = new THREE.Group();
  frame.position.set(-1.815, 1.34, 0.92);
  frame.rotation.y = Math.PI / 2;
  room.add(frame);
  const walnut = new THREE.MeshStandardMaterial({ ...textures.wood, roughness: 0.6, color: 0x84604b });
  const ivory = new THREE.MeshStandardMaterial({ color: 0xc5b99e, roughness: 0.94 });
  box(frame, [0.54, 0.68, 0.028], [0, 0, 0], walnut);
  box(frame, [0.502, 0.642, 0.002], [0, 0, 0.015], ivory, 0.0006);
  print(frame, 0.34, 0.452, 0.0162, mountainPrint());
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xc0d6e6,
    roughness: 0.09,
    metalness: 0,
    ior: 1.51,
    transparent: true,
    opacity: 0.085,
    depthWrite: false,
  });
  glass.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float viewFalloff = pow(1.-saturate(abs(dot(normal,normalize(vViewPosition)))),5.);
      diffuseColor.a += .56*viewFalloff;
      #include <opaque_fragment>
    `);
  };
  box(frame, [0.5, 0.64, 0.002], [0, 0, 0.018], glass, 0.0006);
  return frame;
}
