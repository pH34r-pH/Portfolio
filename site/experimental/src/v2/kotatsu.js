import * as THREE from 'three';
import { KOTATSU } from './roomGeometrySpec.js';
import { teaContact } from './teaSetting.js';
import { prepareTeapot } from './teapot.js';

// Same 680 × 36 × 680 mm slab and 8 mm round-over as the Cycles model.
// Scale the flat part independently so the arcs on the narrow edges
// remain circular. The normal at each fillet joins the flat face exactly.
function walnutSlab() {
  const geometry = new THREE.BoxGeometry(2, 2, 2, 9, 9, 9);
  const { position, normal, uv } = geometry.attributes;
  const edge = KOTATSU.halfWidth - 0.008;
  const inner = new THREE.Vector3(edge, KOTATSU.thickness / 2 - 0.008, edge);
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

// Dried coffee concentrates along the receding edge. A little residue
// soaked into the grain and two drops followed the cup when lifted.
function satinFinish(shader) {
  const data = this.userData;
  shader.uniforms.teaLoaded = { get value() { return !!data.teaLoaded; } };
  shader.vertexShader =
    'varying vec3 vTimber;\n' +
    shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vTimber = position;');
  shader.fragmentShader =
    'varying vec3 vTimber;\nuniform bool teaLoaded;\n' + teaContact(false) +
    shader.fragmentShader
      .replace(
        '#include <aomap_fragment>',
        `
      #include <aomap_fragment>
      if (teaLoaded) {
        float access = teaAccess(vTimber);
        reflectedLight.indirectDiffuse *= access;
        reflectedLight.indirectSpecular *= access * access;
        #ifdef USE_CLEARCOAT
          clearcoatSpecularIndirect *= access * access;
        #endif
      }
    `
      )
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
      float grain = texture2D(map,vMapUv*3.1).r;
      float rim = length(local)-.04+.00024*sin(480.*local.y)-grain*.002;
      float aa = max(.00024,fwidth(rim));
      float wet = .58+.26*sin(124.*local.x+55.*local.y)+.14*sin(367.*local.y);
      float traced = 1.-smoothstep(.00065,.0011+aa+.0022*wet,abs(rim));
      float haze = (1.-smoothstep(.001,.006+aa,abs(rim+.002))) * wet;
      float coffee = traced*(.16+.93*wet)*min(1.,.004/aa)+.18*haze+.16*(1.-smoothstep(-.004,.001,rim));
      float drip = min(length(local+vec2(.047,.037))-.003,length(local+vec2(.058,.041))-.00155);
      float mark = smoothstep(.012,.018,vTimber.y)*(coffee+.62*(1.-smoothstep(-aa,aa,drip)));
      float chip = length((vTimber.xz-vec2(-.108,-.337))*vec2(.4,1.));
      float nick = (1.-smoothstep(.001,.005+aa,chip+grain*.004))*burnish;
      diffuseColor.rgb *= mix(vec3(1.),vec3(.38,.19,.08),min(mark,1.));
      // The residue feathering just outside the dark tide mark has
      // clouded the varnish. It catches diffuse as well as raking light.
      float blush = smoothstep(.012,.018,vTimber.y)*(1.-smoothstep(.0001,.0016+aa,abs(rim-.003)));
      diffuseColor.rgb += vec3(.046,.026,.008)*blush*wet;
      diffuseColor.rgb += nick*vec3(.14,.08,.04);
      roughnessFactor = clamp(roughnessFactor+.32*mark+.23*nick-.085*burnish, .235, .79);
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
  material.userData.walnutWear = 1;
  material.onBeforeCompile = satinFinish;
  const top = new THREE.Mesh(walnutSlab(), material);
  top.position.set(KOTATSU.x, KOTATSU.height - KOTATSU.thickness / 2, KOTATSU.z);
  top.name = 'Kotatsu / satin walnut';
  top.castShadow = top.receiveShadow = true;
  room.add(top);
  if (textures.enqueue && typeof DecompressionStream === 'function') {
    room.userData.prepareTea = prepareTeapot(room, top, textures);
  }
  return top;
}
