import * as THREE from 'three';
import { bookBinding } from './bookBinding.js';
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
  leaves.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      float edgeY = cameraPosition.y - (vViewPosition * mat3(viewMatrix)).y;
      float leaf = edgeY * 17000.;
      float grain = sin(leaf+.57*sin(leaf*.22))*(1.-smoothstep(1.,4.,fwidth(leaf)));
      diffuseColor.rgb *= .84+.14*grain+.055*cos(leaf*.18);
    `
    );
  };
  const add = (geom, mat, y, z = 0) => {
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(0, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    book.add(mesh);
    return mesh;
  };
  for (const y of [0.0012, thickness - 0.0012]) {
    add(createBeveledBox(width, 0.0024, depth, 0.00048), cover, y);
  }
  add(
    createBeveledBox(width - 0.005, thickness - 0.0048, depth - 0.007, 0.001),
    leaves,
    thickness / 2,
    -0.0003
  );
  const binding = bookBinding(thickness, width, depth, title);
  const { start, count } = binding.groups[4];
  binding.setDrawRange(start, count);
  binding.rotateZ(Math.PI / 2);
  const spine = new THREE.MeshStandardMaterial({ ...textures.books, roughness: 0.68 });
  add(binding, spine, thickness / 2, 0.0036);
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
    createBeveledBox(0.033, 0.0005, 0.009, 0.00008),
    new THREE.MeshStandardMaterial({ color: 0xa13e29, roughness: 0.68 })
  );
  ribbon.position.set(-0.099, 0.015, -0.035);
  ribbon.rotation.y = -0.11;
  ribbon.castShadow = true;
  upper.add(ribbon);
  stack.add(lower, upper);
  stack.position.set(-0.65, 0.42, -0.878);
  return stack;
}
