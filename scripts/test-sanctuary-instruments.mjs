// node scripts/test-sanctuary-instruments.mjs
import assert from 'node:assert/strict';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { createCradle } from '../site/experimental/src/v2/instrumentCradle.js';
import { MOUNT, clearInstrument, instrumentHull } from '../site/experimental/src/v2/instrumentLayout.js';
import { pressureAngle } from '../site/experimental/src/v2/deskDials.js';
import { DESK_Y } from '../site/experimental/src/v2/deskBuilder.js';

const near = (a,b) => assert.ok(Math.abs(a-b)<1e-6, a+' versus '+b);
near(pressureAngle(1000),0);
near(pressureAngle(1033.86389),Math.PI/2);
near(pressureAngle(966.13611),-Math.PI/2);
near(pressureAngle(900),pressureAngle(940));
near(pressureAngle(1100),pressureAngle(1060));

// A constant cut per triangle lets the solid grain wrap the routed edges.
// The base, saddle and companion instrument must all use different stock.
function cuts(group) {
  const {material,geometry} = group.getObjectByName('Mahogany instrument cradle / mahogany');
  assert.ok(material.userData.mahogany);
  assert.equal(material.map,null);
  const {uv} = geometry.attributes, boards = new Map();
  for (let i = 0; i < geometry.index.count; ++i) {
    const j = geometry.index.getX(i), board = uv.getX(j), seed = uv.getY(j);
    assert.ok(Number.isFinite(seed));
    assert.equal(boards.get(board) ?? seed,seed);
    if (i%3) assert.equal(uv.getX(geometry.index.getX(i-1)),board);
    boards.set(board,seed);
  }
  assert.deepEqual([...boards.keys()].sort(),[0,1]);
  return [...boards.values()];
}
const cradle = createCradle();
assert.equal(new Set([...cuts(cradle),...cuts(createCradle(false))]).size,4);
const bounds = new THREE.Box3().setFromObject(cradle,true);
near(bounds.min.y, -MOUNT.axisHeight);
near(bounds.max.x, MOUNT.halfWidth);
near(bounds.min.z, -MOUNT.halfDepth);
for (const side of [-1,1]) {
  const [x0,x1,z0,z1,top,bottom] = instrumentHull(side,DESK_Y);
  // Inner ends of the book stack and Hotei base, back edge of the slab.
  assert.ok(x0>-.54 && x1<.533 && z0>-.99);
  near(bottom,DESK_Y);
  near(top,DESK_Y+MOUNT.axisHeight+MOUNT.radius);
  cradle.position.set(side*MOUNT.x,DESK_Y+MOUNT.axisHeight,MOUNT.z);
  cradle.rotation.y = -side*MOUNT.yaw;
  const box = new THREE.Box3().setFromObject(cradle,true);
  assert.ok(box.min.x>=x0 && box.max.x<=x1 && box.min.z>=z0 && box.max.z<=z1);
  const point = (x,y,z) => cradle.localToWorld(new THREE.Vector3(x,y,z)).toArray();
  const cloth = point(.09,-.105,.052);
  clearInstrument(cloth,0,cradle,side);
  const local = cradle.worldToLocal(new THREE.Vector3(...cloth));
  near(local.z,MOUNT.halfDepth+.009);
  near(local.x,.09);
  const above = point(0,.09,0);
  const before = above.slice();
  clearInstrument(above,0,cradle,side);
  assert.deepEqual(above,before);
}
console.log('PASS pressure calibration, cradle seat, camera hulls and fabric clearance');
