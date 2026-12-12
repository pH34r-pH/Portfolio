import * as THREE from 'three';

// Same 680 × 36 × 680 mm slab and 8 mm round-over as the Cycles model.
// Scale the flat part independently so the arcs on the narrow edges
// remain circular. The normal at each fillet joins the flat face exactly.
function walnutSlab() {
  const geometry = new THREE.BoxGeometry(2, 2, 2, 9, 9, 9);
  const { position, normal, uv } = geometry.attributes;
  const inner = new THREE.Vector3(0.332, 0.01, 0.332);
  const base = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const p = new THREE.Vector3();
  const face = new THREE.Vector3();
  for (let i = 0; i < position.count; ++i) {
    p.fromBufferAttribute(position, i);
    face.fromBufferAttribute(normal, i);
    base.copy(p).multiplyScalar(9).clampScalar(-1, 1);
    direction
      .copy(p)
      .addScaledVector(base, -1 / 9)
      .normalize();
    p.copy(base).multiply(inner).addScaledVector(direction, 0.008);
    position.setXYZ(i, p.x, p.y, p.z);
    normal.setXYZ(i, direction.x, direction.y, direction.z);
    // The walnut scan runs along local x. Carry the grain through the
    // round-over and switch to cross grain on the two end faces.
    const u = face.x ? -p.z : p.x;
    const v = face.y ? -p.z : p.y;
    // Cycles uses 1.4 repeats per metre. The library already applies 1.2.
    uv.setXY(i, (u * 1.4) / 1.2, (v * 1.4) / 1.2);
  }
  return geometry;
}

// An oiled, hand-burnished edge and a faint broken coaster imprint in the
// finish. The imprint affects the spread of grazing reflections only.
function satinFinish(shader) {
  shader.vertexShader =
    'varying vec3 vTimber;\n' +
    shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vTimber = position;');
  shader.fragmentShader =
    'varying vec3 vTimber;\n' +
    shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      float edgeDist = .34 - max(abs(vTimber.x), abs(vTimber.z));
      float burnish = (1. - smoothstep(.001, .016, edgeDist)) * smoothstep(.002, .016, vTimber.y);
      float contact = smoothstep(-.018, -.005, vTimber.y);
      diffuseColor.rgb *= mix(.45, 1., contact) + burnish * vec3(.10,.13,.17);
    `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `
      #include <roughnessmap_fragment>
      vec2 local = vTimber.xz - vec2(.166,-.153);
      float rim = abs(length(local) - .041);
      float aa = max(.0004, fwidth(rim));
      float trace = 1. - smoothstep(.001, .0015+aa, rim);
      float broken = smoothstep(-.2,.9, sin(138.*local.x + 65.*local.y) + .22);
      float worn = smoothstep(.012,.018,vTimber.y)*trace*broken*min(1.,.002/aa);
      roughnessFactor = clamp(roughnessFactor + .049*worn - .052*burnish, .235, .72);
    `
      );
}

export function addKotatsuTop(room, textures) {
  const material = new THREE.MeshPhysicalMaterial({
    ...textures.wood,
    color: new THREE.Color(0.37, 0.244, 0.166),
    normalScale: new THREE.Vector2(0.42, 0.42),
    roughness: 0.64,
    clearcoat: 0.09,
    clearcoatRoughness: 0.4,
    metalness: 0,
  });
  material.onBeforeCompile = satinFinish;
  const top = new THREE.Mesh(walnutSlab(), material);
  top.position.set(0.72, 0.355, 1.12);
  top.name = 'Kotatsu / satin walnut';
  top.castShadow = top.receiveShadow = true;
  room.add(top);
  return top;
}
