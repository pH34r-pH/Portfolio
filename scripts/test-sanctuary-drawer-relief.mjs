import assert from 'node:assert/strict';
import * as T from '../site/assets/vendor/three@0.186.1/three.module.js';
import { drawerReliefs } from '../site/experimental/src/v2/drawerRelief.js';

const wood = new T.MeshPhysicalMaterial({ map: new T.Texture() });
const faces = drawerReliefs(wood, [[-.06,.02,.03,.8],[.04,.01,-.05,.6]]);
const [first, other] = faces;
const { index, attributes } = first.geometry;
const { position, normal, color, uv } = attributes;
assert.equal(first.material, other.material);
assert.equal(first.material.map, wood.map);
assert.equal(wood.vertexColors, false);
assert.equal(position, other.geometry.attributes.position);
assert.equal(index, other.geometry.index);
assert.notDeepEqual(color.array, other.geometry.attributes.color.array);
assert.notDeepEqual(uv.array, other.geometry.attributes.uv.array);
for (const attr of Object.values(attributes)) {
  assert.equal(attr.count, position.count);
  assert.ok(attr.array.every(Number.isFinite));
}

// Check winding against the analytic profile normals, including the
// rounded ends. A collapsed triangle will also fail the strict dot test.
const a = new T.Vector3(), b = a.clone(), c = a.clone(), n = a.clone(), q = a.clone();
for (let i=0; i<index.count; i+=3) {
  const x = index.getX(i), y = index.getX(i+1), z = index.getX(i+2);
  a.fromBufferAttribute(position,x);
  b.fromBufferAttribute(position,y).sub(a);
  c.fromBufferAttribute(position,z).sub(a);
  n.fromBufferAttribute(normal,x).add(q.fromBufferAttribute(normal,y)).add(q.fromBufferAttribute(normal,z));
  assert.ok(b.cross(c).dot(n)>0, 'Unexpected normal at triangle ' + i/3);
}

// Check the surface that actually meets the pull washers and badge.
first.position.set(.53,.268,.15);
first.updateMatrixWorld();
function depth(x,y,expected) {
  const eye = first.position.clone().add(new T.Vector3(x,y,.1));
  const ray = new T.Raycaster(eye, new T.Vector3(0,0,-1));
  const [hit] = ray.intersectObject(first);
  assert.ok(Math.abs(hit.point.z-first.position.z-expected)<1e-6);
}
depth(-.046,0,.0195);
depth(.046,0,.0195);
depth(-.109,0,.02485);
depth(.082,0,.0215);
depth(0,.043,.0144);
console.log('Shared walnut geometry, independent veneer and drawer hardware clearances passed.');
