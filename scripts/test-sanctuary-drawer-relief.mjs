import assert from 'node:assert/strict';
import * as T from '../site/assets/vendor/three@0.186.1/three.module.js';
import { drawerReliefs } from '../site/experimental/src/v2/drawerRelief.js';
import { DRAWER } from '../site/experimental/src/v2/drawerLayout.js';
import { pedestalJoinery } from '../site/experimental/src/v2/casework.js';
import { fitTray } from '../site/experimental/src/v2/fittedFurniture.js';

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

// Probe the batched geometry, including the case lip and the parts behind
// the carved panel. Ray origins are in desk space, before its Z translation.
const carcass = pedestalJoinery(wood);
const tray = new T.Group();
fitTray(tray, wood, new T.MeshStandardMaterial(), new T.MeshStandardMaterial());
for (const mesh of [carcass, ...tray.children]) {
  assert.ok(mesh.castShadow && mesh.receiveShadow, mesh.name);
  if (mesh.material.vertexColors) {
    assert.equal(mesh.geometry.attributes.color.count, mesh.geometry.attributes.position.count);
  }
}
const box = tray.getObjectByName('Drawer / wood');
function hit(mesh, at, axis, sign) {
  const direction = new T.Vector3();
  direction[axis] = sign;
  const [contact] = new T.Raycaster(new T.Vector3(...at), direction).intersectObject(mesh);
  assert.ok(contact, mesh.name + ' missed from ' + at);
  return contact.point[axis];
}
function check(distance, mm) {
  assert.ok(Math.abs(distance * 1000 - mm) < .001, distance * 1000 + ' mm, expected ' + mm);
}

function fit(x, y, travel) {
  const z = DRAWER.closedZ + travel;
  tray.position.set(x,y,z);
  tray.updateMatrixWorld();
  for (const side of [-1, 1]) {
    const space = [x+side*.187, y, .185];
    const wall = hit(carcass, space, 'x', side);
    check(side * (wall - hit(box, space, 'x', -side)), 2);
    const edge = hit(box, [x+side*.23, y, z-.002], 'x', -side);
    check(side * (edge - wall), 29);
    const lip = [x+side*.201, y, .3605];
    check(hit(box, lip, 'z', 1) - hit(carcass, lip, 'z', -1) - travel, 1.5);
    // The bearing surface remains in contact even with the pull fully out.
    const rail = x+side*.177;
    const bottom = hit(box, [rail, y-.062, .185], 'y', 1);
    check(bottom - hit(carcass, [rail, y, .185], 'y', -1), 0);
    const stop = hit(carcass, [rail, y-.05, -.30], 'z', -1);
    check(hit(box, [rail, y-.05, -.34], 'z', 1) - stop, travel*1000);
  }
  const lining = tray.getObjectByName('Drawer / lining');
  check(y - hit(lining, [x,y,z-.119], 'y', -1), 41);
  return [-1, 1].map(s => hit(box, [x,y+s*.085,z-.002], 'y', -s));
}

for (const x of [-DRAWER.pedestalX, DRAWER.pedestalX]) {
  for (const extension of [0, .5, 1]) {
    const [[midTop, top], [base, midBase]] = DRAWER.levels.map(y => fit(x, y, extension*DRAWER.travel));
    check(midTop - midBase, 3);
    check(hit(carcass, [x,top,.367], 'y', 1) - top, 3);
    check(base - hit(carcass, [x,base,.367], 'y', -1), 3);
  }
}
console.log('Walnut relief, overlay reveals, side clearances, runner contact and drawer stops passed.');
