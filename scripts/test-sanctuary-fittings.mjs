import assert from 'node:assert/strict';
import * as T from '../site/assets/vendor/three@0.186.1/three.module.js';
import { fitBookcase, fitEntry, fitStand, fitTray } from '../site/experimental/src/v2/fittedFurniture.js';
import { STAND } from '../site/experimental/src/v2/roomGeometrySpec.js';

const solid = () => new T.MeshStandardMaterial();
const box = (mesh) => new T.Box3().setFromObject(mesh);
const near = (a, b) => assert.ok(Math.abs(a - b) < .00001, `${a} versus ${b}`);
function check(group, batches) {
  assert.equal(group.children.length, batches);
  for (const { geometry, material } of group.children) {
    const { position, uv, normal, color } = geometry.attributes;
    assert.equal(position.count, uv.count);
    assert.equal(position.count, normal.count);
    if (material.vertexColors) assert.equal(color.count, position.count);
    assert.ok(position.array.every(Number.isFinite));
    assert.ok(normal.array.every(Number.isFinite));
    assert.ok(geometry.index.array.every((v) => v < position.count));
  }
}

// Inspect physical geometry, independently of the part-building helpers.
function section(group, name, inside) {
  const { position } = group.getObjectByName(name).geometry.attributes;
  const bounds = new T.Box3(), p = new T.Vector3();
  for (let i=0; i<position.count; i++) {
    p.fromBufferAttribute(position, i);
    if (inside(p)) bounds.expandByPoint(p);
  }
  assert.ok(!bounds.isEmpty(), name);
  return bounds;
}
const size = bounds => bounds.getSize(new T.Vector3());
const center = bounds => bounds.getCenter(new T.Vector3());

const stand = new T.Group();
fitStand(stand, solid());
check(stand, 2);
near(box(stand).min.y, 0);
near(box(stand).max.y, STAND.topY - STAND.top[1] / 2);
near(box(stand.getObjectByName('Slate stand / steel')).max.y, box(stand).max.y - .002);

const shelves = new T.Group();
const ys = [.05, .45, .85, 1.25, 1.65, 2.05, 2.46];
fitBookcase(shelves, ys, solid(), new T.MeshBasicMaterial());
check(shelves, 4);
const diffuser = box(shelves.getObjectByName('Library / led'));
near(size(diffuser).x, 1);
near(size(diffuser).z, .0112);
for (const y of ys.slice(1)) {
  const ray = new T.Raycaster(new T.Vector3(0, y-.03, .114), new T.Vector3(0,1,0));
  const [hit] = ray.intersectObjects(shelves.children);
  assert.equal(hit.object.name, 'Library / led');
  near(hit.point.y, y-.0198);
  const rail = section(shelves,'Library / alloy',p => Math.abs(p.x)<.504 && Math.abs(p.y-y)<.023);
  near(size(rail).z, .0152);
  near(size(rail).y, .006);
  near(rail.max.y, y-.014);
  const board = section(shelves,'Library / walnut',p => Math.abs(p.y-y)<.015);
  for (const row of [.113,-.111]) {
    const bracket = section(shelves,'Library / alloy',
      p => p.x>.503 && Math.abs(p.z-row)<.008 && Math.abs(p.y-y)<.020);
    near(size(bracket).z, .013);
    near(size(bracket).y, .0165);
    near(.524-bracket.min.x, .0175);
    near(bracket.max.x-.524, .008);
    near(bracket.min.y+.0015, board.min.y);
    assert.ok(board.max.x < .524-.0015, 'side plate must clear the shelf end');
    assert.ok(bracket.min.x-rail.max.x > .004, 'end cap must clear the bracket');
  }
}

const tray = new T.Group();
fitTray(tray, solid(), solid(), solid());
check(tray, 4);
for (const x of [-.048,.048]) {
  const post = section(tray,'Drawer / brass',p => Math.abs(p.x-x)<.012);
  const bolt = section(tray,'Drawer / steel',p => Math.abs(p.x-x)<.012);
  near(center(post).x, x);
  near(center(bolt).x, x);
  near(size(bolt).y, .0098);
  near(bolt.max.z-(-.0085), .035);
  near(bolt.max.z-post.min.z, .0075);
  near(post.max.z, .044);
}
const entry = new T.Group();
fitEntry(entry, { trim: solid(), walnut: solid(), alloy: solid() },
  { x: 1.83, z: 1.83, doorZ: 1.35, doorW: .84, doorH: 2.24, lockZ: 1.0308 });
check(entry, 4);
near(box(entry.getObjectByName('Office trim / walnut')).max.z, 1.83);
const skirt = section(entry,'Office trim / trim',p => p.x< -1.81 && p.z < 1.82);
near(size(skirt).y, .08);
near(size(skirt).x, .01);
near(skirt.min.y, .0015);
const sill = section(entry,'Office trim / trim',p => p.z>.92 && p.z<1.78);
near(size(sill).x, .1016);
near(size(sill).y, .00635);
assert.ok(sill.max.y < .011);
const barrel = section(entry,'Office trim / alloy',
  p => p.y < .30 && p.y > .16 && p.x<1.768 && p.z>1.76);
near(size(barrel).z, .01548);
assert.ok(barrel.max.x < 1.83-.06, 'hinge must turn clear of jamb');
const plate = section(entry,'Office trim / alloy',p => p.y>.9 && p.y<1.06 && p.z<1.1);
near(size(plate).y,.118);
near(size(plate).z,.041);
for (const x of [-1,1]) {
  for (const y of [-1,1]) {
    const screw = section(entry,'Office trim / alloy',p => p.x<1.77299 &&
      Math.abs(p.y-(.98+y*.051))<.004 && Math.abs(p.z-(1.0308+x*.013))<.004);
    near(center(screw).z,1.0308+x*.013);
    near(center(screw).y,.98+y*.051);
  }
}
console.log('Assembly batches, slate bedding, clear diffusers, fitted door and drawer hardware passed.');
