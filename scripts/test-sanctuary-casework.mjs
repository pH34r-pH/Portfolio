import assert from 'node:assert/strict';
import * as THREE from 'three';
import { addArchitectLamp } from '../site/experimental/src/v2/architectLamp.js';
import { buildAcousticProps } from '../site/experimental/src/v2/acousticProps.js';
import { pedestalJoinery } from '../site/experimental/src/v2/casework.js';
import { createSlab, createWeirLid } from '../site/experimental/src/v2/stoneSlab.js';

const vec = (x, y, z) => new THREE.Vector3(x, y, z);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' ≠ ' + b);
function verifyBatches(root) {
  let count = 0;
  root.traverse((part) => {
    if (!part.isMesh) return;
    count++;
    const { attributes, index } = part.geometry;
    for (const attribute of Object.values(attributes)) {
      assert.equal(attribute.count, attributes.position.count, part.name);
      assert.ok(attribute.array.every(Number.isFinite), part.name);
    }
    if (part.material.vertexColors) assert.ok(attributes.color, part.name);
    if (index)
      assert.ok(
        index.array.every((i) => i < attributes.position.count),
        part.name
      );
  });
  return count;
}

function firstHit(root, position, direction) {
  root.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(
    root.localToWorld(position),
    direction.transformDirection(root.matrixWorld)
  );
  const [hit] = ray.intersectObject(root, true);
  assert.ok(hit, 'expected a surface on ' + root.name);
  return root.worldToLocal(hit.point);
}

const cases = pedestalJoinery(new THREE.MeshPhysicalMaterial());
assert.equal(verifyBatches(cases), 1);
const bounds = new THREE.Box3().setFromObject(cases);
near(bounds.min.y, 0);
near(bounds.max.y, 0.372);
near(bounds.min.x, -0.77);
near(bounds.max.x, 0.77);
// At the box corners, sight along the runners, against their stops and
// through the clear opening above. Both pedestals have the same section.
for (const side of [-1, 1]) {
  for (const seat of [.052, .202]) {
    for (const x of [0.346, 0.714]) {
      const along = dy => firstHit(cases, vec(side * x, seat + dy, .8), vec(0, 0, -1)).z;
      near(along(.005), .355);
      near(along(.016), -.3185);
      near(along(.027), -.35);
      near(along(.127), -.35);
    }
  }
  const fromSide = (z) => Math.abs(firstHit(cases, vec(side, 0.2, z), vec(-side, 0, 0)).x);
  near(fromSide(0.01), 0.75);
  assert.ok(fromSide(0.18) < fromSide(0.01), 'field must sit below stile');
}

const texture = new THREE.Texture();
const lamp = addArchitectLamp(new THREE.Group(), {
  wood: { map: texture, normalMap: texture, roughnessMap: texture },
});
assert.equal(verifyBatches(lamp), 5);
// Sweep both faces of the lower pivot. The washer stops 27 mm from
// the centre, leaving the fastening nut and spindle clear of the flex.
const rubber = lamp.getObjectByName('Architect lamp / rubber').geometry.attributes.position;
const axis = vec(-.557896, .118985, -.821337).normalize();
const local = vec();
let rearLead = false;
for (let i = 0; i < rubber.count; i++) {
  local.fromBufferAttribute(rubber, i).sub(vec(-1.46, .554, -.18));
  const along = local.dot(axis);
  if (local.addScaledVector(axis, -along).length() > .014) continue;
  assert.ok(Math.abs(along) <= .0271 || Math.abs(along) >= .036, 'flex crosses pivot fastener');
  if (along > .036 && along < .05) rearLead = true;
}
assert.ok(rearLead, 'flex should pass behind the hinge');
const wood = lamp.getObjectByName('Architect lamp / walnut');
near(new THREE.Box3().setFromObject(wood).max.y, 0.42);
const fromFront = (x) => firstHit(wood, vec(-1.46 + x, 0.2, 0.1), vec(0, 0, -1)).z;
assert.ok(fromFront(0) - fromFront(0.01) > 0.014, 'slats should stand proud of their backing');

const { speakerRoot, ventRoot, update } = buildAcousticProps();
assert.equal(verifyBatches(speakerRoot), 10);
assert.equal(verifyBatches(ventRoot), 2);
const face = (x, y) => firstHit(speakerRoot, vec(x, y, 0.25), vec(0, 0, -1)).z;
near(face(0, 0.558), 0.094);
near(face(0.06, 0.558), 0.122);
near(face(0.071, 0.648), 0.125);
near(face(0.08, 0.515), 0.107);
update(0, true, 1);
const rest = face(0.04, 0.648);
assert.ok(rest < 0.121, 'the live cone sits behind the baffle');
update(0, false, 1);
near(face(0.04, 0.648) - rest, 0.0024);
near(face(0.071, 0.648), 0.125);

const lid = new THREE.Mesh(createWeirLid());
const slab = new THREE.Mesh(createSlab());
assert.equal(verifyBatches(lid) + verifyBatches(slab), 2);
near(new THREE.Box3().setFromObject(lid).min.y + 0.009, 0.005);
near(firstHit(slab, vec(0.349, 0.1, 0.411), vec(0, -1, 0)).y, 0.024);
const depth = (x) => firstHit(slab, vec(x, 0.021, 0.55), vec(0, 0, -1)).z;
assert.ok(depth(0.349) < depth(0.3), 'a chip interrupts the bevel without distorting the worktop');
console.log('Cabinet clearances, speaker apertures and motion, lamp slats, lid and slab passed.');
