// Both rendering paths use one walnut scan. The spill and the ash projection
// are local to the two pieces in question, including during drawer motion.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { gardenTools } from '../site/experimental/src/v2/zenTools.js';
import { TOOLS } from '../site/experimental/src/v2/zenSand.js';
import { addKotatsuTop } from '../site/experimental/src/v2/kotatsu.js';
import { makeBoat, trayHeight } from '../site/experimental/src/v2/incenseBoat.js';
import { trayStockGLSL, trayStockWGSL } from '../site/experimental/src/v2/incenseStock.js';
import { finishTimber } from '../site/experimental/src/v2/timber.js';
import { architectureWGSL } from '../site/experimental/src/v2/nativeArchitecture.js';
import { walnutGLSL, walnutWGSL } from '../site/experimental/src/v2/walnutGrain.js';

const wood = { map: new THREE.Texture(), normalMap: new THREE.Texture(), roughnessMap: new THREE.Texture() };
const room = new THREE.Group();
const plain = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(wood));
const top = addKotatsuTop(room, { wood });
const tray = makeBoat({ wood });
room.add(plain, tray);
finishTimber(room, wood.map);

function compile(material) {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.physical;
  const shader = { vertexShader, fragmentShader, uniforms: {} };
  material.onBeforeCompile(shader);
  const code = shader.fragmentShader;
  assert.equal(code.split(walnutGLSL).length, 2);
  assert.match(code, /#define vNormalMapUv plankUV/);
  assert.match(code, /#define vRoughnessMapUv plankUV/);
  assert.ok(code.indexOf('vec3 walnutCuts') < code.indexOf('float poreRoughness'));
  assert.ok(code.indexOf('float poreRoughness') < code.indexOf('tbn[1]'));
  return shader;
}

assert.equal(plain.material.userData.walnutWear, undefined);
assert.doesNotMatch(compile(plain.material).fragmentShader, /incenseWear|vTimber/);
assert.equal(top.material.userData.walnutWear, 1);
const slab = compile(top.material);
assert.match(slab.fragmentShader, /float coffee/);
assert.match(slab.fragmentShader, /teaAccess\(vTimber\)/);
assert.equal(slab.uniforms.teaLoaded.value, false, 'No detached foot shadow while loading');
top.material.userData.teaLoaded = true;
assert.equal(slab.uniforms.teaLoaded.value, true, 'The existing shader sees the loaded pot');
assert.equal(tray.material.userData.walnutWear, 2);
const wear = tray.material.trayWear();
const carved = compile(tray.material);
assert.equal(carved.uniforms.incenseWear.value, wear);
assert.ok(carved.fragmentShader.includes(trayStockGLSL));
assert.ok(architectureWGSL.includes(trayStockWGSL));
assert.match(carved.vertexShader, /vTray = position/);
assert.match(carved.fragmentShader, /trayCut\(vTray,/);
assert.match(architectureWGSL, /trayCut\(v\.local,/);
assert.doesNotMatch(trayStockWGSL, /\b(?:float|vec[234])\b/);
assert.ok(wear.userData.mipmappedFinish && wear.generateMipmaps);
assert.equal(wear.image.data.byteLength, 1024 * 256 * 4);
const peak = [0, 0, 0, 0];
wear.image.data.forEach((value, i) => (peak[i % 4] = Math.max(peak[i % 4], value)));
assert.ok(peak.every(x => x > 25), 'tray requires heat, ash, polish and score masks');
assert.ok(architectureWGSL.includes(walnutWGSL));
assert.match(walnutWGSL, /fn walnutDetail\(uv:vec2f,recessed:f32\)->vec3f/);
assert.doesNotMatch(walnutWGSL, /\b(?:float|vec[23])\b/);
assert.match(architectureWGSL, /trayFinish\(v,boardFinish\)/);
assert.match(architectureWGSL, /coffeeFinish\(v\.local,uv,boardFinish\)/);

// A single closed carving. A folded-over end cap or a reversed patch
// produces a missing opposite edge or a discontinuous surface normal.
function checkHull({ index, attributes: { position, normal } }) {
  const edges = new Set();
  const triangle = new THREE.Triangle();
  const face = new THREE.Vector3(), vertex = new THREE.Vector3();
  for (let i = 0; i < index.count; i += 3) {
    const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    triangle.setFromAttributeAndIndices(position, ...ids).getNormal(face);
    for (let j = 0; j < 3; j++) {
      const a = ids[j], b = ids[(j + 1) % 3];
      assert.ok(face.dot(vertex.fromBufferAttribute(normal, a)) > .88, 'pinched or degenerate tray face');
      const edge = position.count * a + b;
      assert.ok(!edges.has(edge));
      edges.add(edge);
    }
  }
  for (const e of edges) {
    assert.ok(edges.has((e % position.count) * position.count + Math.floor(e / position.count)));
  }
}
checkHull(tray.geometry);
const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
for (const x of [-.112, -.076, -.03, 0, .036, .063, .111]) {
  for (const z of [-.008, 0, .006]) {
    ray.ray.origin.set(x, .1, z);
    const hit = ray.intersectObject(tray, false)[0];
    assert.ok(Math.abs(hit.point.y - trayHeight(x, z)) < .00005, 'ash and channel must agree within 50 μm');
  }
}

// Ash tools use one board. The long rails run across the garden, but
// their fibres should run lengthwise, like those on the turned handles.
const garden = gardenTools(new THREE.Group());
let ash;
const cuts = new Set();
for (const tool of TOOLS) {
  garden.pick(tool);
  garden.group.traverseVisible(({ material, geometry }) => {
    if (!material?.bumpMap) return;
    ash ??= material;
    assert.equal(material, ash);
    const { position, uv } = geometry.attributes;
    assert.ok(uv.array.every(Number.isFinite));
    if (geometry.type === 'ExtrudeGeometry') {
      for (let i = 0; i < uv.count; i++) {
        assert.ok(Math.abs(uv.getY(i) - .5 - position.getX(i) / .256) < 1e-6);
      }
    }
    if (geometry.parameters.radiusTop === .01) cuts.add(uv.getX(0));
  });
}
assert.equal(cuts.size, TOOLS.length);
assert.equal(ash.bumpMap, ash.roughnessMap);
assert.equal(ash.bumpMap.format, THREE.RGFormat);
for (const map of [ash.bumpMap, ash.map]) {
  assert.ok(map.userData.mipmappedFinish && map.generateMipmaps);
  assert.equal(map.wrapS, THREE.RepeatWrapping);
  assert.equal(map.wrapT, THREE.RepeatWrapping);
}
assert.equal(ash.bumpMap.image.data.byteLength + ash.map.image.data.byteLength, 768 * 1024);
const relief = ash.bumpMap.image.data;
let pore = 0, polished = 0;
for (let i = 0; i < relief.length; i += 2) {
  if (relief[i] < 85 && relief[i + 1] > 192) pore++;
  if (relief[i] > 175 && relief[i + 1] < 145) polished++;
}
assert.ok(pore > 150 && polished > 15000, 'ash pores must be lower and rougher than polished fibres');
console.log('Walnut scan, pore shading, coffee, packed tray wear and six ash tools OK');
