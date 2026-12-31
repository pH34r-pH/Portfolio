import * as THREE from 'three';
import { bookBinding } from './bookBinding.js';
import { stockGeometry, stockMaterial, DESK_STOCK } from './stockSurface.js';
import { createBeveledBox } from './geoUtils.js';

// Two small clothbound editions at the back of the tea cup. The curved
// spine is cut from the same title atlas as the upright shelf copies.
function edition(textures, title, width, thickness, depth, color) {
  const book = new THREE.Group();
  const cover = new THREE.MeshStandardMaterial({
    color,
    normalMap: textures.cushion.normalMap,
    normalScale: new THREE.Vector2(0.19, 0.19),
    roughness: 0.73,
    roughnessMap: textures.cushion.roughnessMap,
  });
  const leaves = new THREE.MeshStandardMaterial({ color: 0xcfb98c, roughness: 0.9 });
  stockMaterial(cover);
  stockMaterial(leaves);
  const add = (geom, mat, y, z = 0) => {
    const kind = mat === leaves ? DESK_STOCK.leaves : DESK_STOCK.cloth;
    const mesh = new THREE.Mesh(stockGeometry(geom, kind, title), mat);
    mesh.position.set(0, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    book.add(mesh);
    return mesh;
  };
  for (const y of [0.0012, thickness - 0.0012]) {
    add(createBeveledBox(width, 0.0024, depth, 0.00048), cover, y);
  }
  // The boards overhang the fore-edge, head and tail only. The sewn
  // edge is flush with both boards beneath the rolled spine.
  const inset = 0.0025, foreEdge = 0.0038;
  add(
    createBeveledBox(width - 2 * inset, thickness - 0.0048, depth - foreEdge, 0.00032),
    leaves,
    thickness / 2,
    foreEdge / 2
  );
  const binding = bookBinding(thickness, width, depth, title, inset);
  binding.rotateZ(Math.PI / 2);
  const spine = new THREE.MeshStandardMaterial({ ...textures.books, roughness: 0.68 });
  add(binding, stockMaterial(spine), thickness / 2);
  return book;
}

export function readingStack(textures) {
  const stack = new THREE.Group();
  stack.name = 'Reading stack';
  const lower = edition(textures, 5, 0.19, 0.029, 0.146, 0x5c352b);
  const upper = edition(textures, 15, 0.173, 0.024, 0.133, 0x243a41);
  lower.rotation.y = 0.085;
  upper.position.set(-0.009, 0.029, 0.007);
  upper.rotation.y = -0.132;
  const ribbon = new THREE.Mesh(
    stockGeometry(createBeveledBox(0.033, 0.0005, 0.009, 0.00008), DESK_STOCK.cloth),
    stockMaterial(new THREE.MeshStandardMaterial({ color: 0xa13e29, roughness: 0.68 }))
  );
  ribbon.position.set(-0.099, 0.015, -0.035);
  ribbon.rotation.y = -0.11;
  ribbon.castShadow = ribbon.receiveShadow = true;
  upper.add(ribbon);
  stack.add(lower, upper);
  stack.position.set(-0.65, 0.42, -0.878);
  return stack;
}
