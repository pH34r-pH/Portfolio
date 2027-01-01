import assert from 'node:assert/strict';
import { PerspectiveCamera, Raycaster, Vector3 } from 'three';
import { interimRedwood } from '../site/experimental/src/v2/domotoProxy.js';
import { STAND } from '../site/experimental/src/v2/roomGeometrySpec.js';
import { createInspectionTap, createTreePicker } from '../site/experimental/src/v2/inspectionTargets.js';
import {
  createGroveTransition,
  furniture,
  tripodHulls,
  constrainCamera,
  returnFromWalk,
} from '../site/experimental/src/v2/roomNavigation.js';
import { createStreetVisibility } from '../site/experimental/src/v2/cityBuilder.js';
import { followWalk, freePose } from '../site/experimental/src/v2/cameraMotion.js';

const camera = new PerspectiveCamera(44, 1, 0.05, 420);
const below = { x0: 0.46, y0: 0.86, x1: 0.54, y1: 0.91 };
const seesWindow = createStreetVisibility([below]);
camera.position.set(0, 1.4, -1.5);
function gaze(x, y, z) {
  camera.lookAt(x, y, z);
  camera.updateMatrixWorld();
  return seesWindow(camera);
}
assert.equal(gaze(0, 1.4, 1), false);
assert.equal(below.visible, false, 'the room blocks traffic behind the camera');
assert.equal(gaze(0, 1.4, -4), true);
assert.equal(below.visible, false, 'skyline is visible with street below frame');
// Look at the projected lane on the ground, then below it. With a 44°
// lens aimed 54° down the real street has already passed above the frame.
assert.equal(gaze(...below.from.toArray()), true);
assert.equal(below.visible, true, 'street returns on looking down');
assert.equal(gaze(0, 0, -2.5), true);
assert.equal(below.visible, false, 'a steep view clips the road above the frame');
assert.equal(gaze(0, 1.4, 1), false);
assert.equal(below.visible, false);

function checkTreePicks() {
  const tree = interimRedwood(new Vector3(STAND.x, 0, STAND.z));
  const pick = createTreePicker(tree);
  const eye = new Vector3(0.08, 0.94, 1.28);
  const ray = new Raycaster();
  function aimAt(x, y, z, near = false) {
    ray.set(eye, new Vector3(x,y,z).sub(eye).normalize());
    return pick(ray,near)?.kind;
  }
  for (const visible of [true, false]) {
    tree.visible = visible;
    assert.equal(aimAt(STAND.x,0.45,STAND.z),'bonsai');
    assert.equal(aimAt(STAND.x,0.84,STAND.z),'bonsai');
    assert.equal(aimAt(STAND.x,0.33,STAND.z),'bonsai');
    assert.equal(aimAt(STAND.x,0.33,STAND.z,true),'soil');
    assert.equal(aimAt(STAND.x,0.58,STAND.z,true),undefined);
    assert.equal(aimAt(STAND.x + 0.4,0.6,STAND.z),undefined);
  }
  eye.set(0,0.35,-0.04);
  assert.equal(aimAt(STAND.x,0.33,STAND.z),undefined,'Desk should block taps on the pot');
}

function checkInspectionTap() {
  let visits = 0;
  const tap = createInspectionTap({ bonsai: () => visits++ });
  const press = { button:0, pointerId:1, clientX:42, clientY:82 };
  const up = { ...press, type:'pointerup' };
  const start = () => tap.begin(press,'bonsai');
  const release = () => tap.finish(up,()=>'bonsai');
  start();
  for (let i=1; i<=10; ++i) tap.move({...press,clientX:42+i});
  release();
  start();
  tap.finish({...press,type:'pointercancel'},()=>'bonsai');
  start();
  tap.cancel(); // Second finger or loss of capture.
  release();
  start();
  tap.finish(up,()=>'soil');
  assert.equal(visits,0,'Drag, cancel and mismatched taps must not change view');
  start();
  tap.move({...press,clientX:45});
  release();
  release();
  assert.equal(visits,1,'A slightly unsteady tap should open exactly one view');
}

checkTreePicks();
checkInspectionTap();

// Walk -> preset must reproduce the live eye, even looking up with gyro on.
camera.position.set(1.2, 1.3, -.72);
camera.lookAt(1, 2, .2);
for (const gyro of [null, { yawSpring: { value: .2 }, pitchSpring: { value: -.11 } }]) {
  const pose = freePose(camera, gyro);
  const yaw = pose.yaw + (gyro?.yawSpring.value ?? 0);
  const pitch = -pose.pitch + (gyro?.pitchSpring.value ?? 0);
  const direction = new Vector3(Math.sin(yaw)*Math.cos(pitch), Math.sin(pitch), Math.cos(yaw)*Math.cos(pitch));
  const eye = pose.aim.addScaledVector(direction, pose.distance);
  assert.ok(eye.distanceTo(camera.position) < 1e-12, 'Walk handoff changed the eye');
}

function walkResponse(hz) {
  const eye = new Vector3(), from = new Vector3(), goal = new Vector3();
  for (let i = 0; i < hz; i++) {
    from.copy(goal);
    if (i < hz / 2) goal.x += 1.28 / hz;
    followWalk(eye, from, goal, 1 / hz);
  }
  return eye.x;
}
assert.ok(walkResponse(60) > .639 && walkResponse(60) < .64);
assert.ok(Math.abs(walkResponse(20) - walkResponse(120)) < 1e-12, 'Unequal travel at phone frame rates');

const fade = createGroveTransition();
assert.equal(fade(1.5, 0), 0);
const partial = fade(1.03, 40);
assert.ok(partial > 0 && partial < 1);
assert.ok(fade(1.21, 80) > partial, 'keep approaching through the hysteresis band');
assert.equal(fade(1.39, 120), partial, 'reverse without a jump');
for (let time = 160; time <= 400; time += 40) fade(0.96, time);
assert.equal(fade(1.24, 440), 1, 'no stationary dither at the handoff');
for (let time = 480; time <= 720; time += 40) fade(1.35, time);
assert.equal(fade(1.24, 760), 0, 'the distant view stays on the splat');

const drawers = [{ group: { position: new Vector3(0.53, 0.268, 0.15) } }];
const boxes = [...furniture, [0.313, 0.747, -0.5385, 0.203, 0.3415, 0.1945]];
function move(start, desired, walk = true) {
  const eye = constrainCamera(start, desired, walk, drawers, new Vector3());
  assert.ok(Math.abs(eye.x) <= 1.65 && eye.z >= -1.54 && eye.z <= 1.63);
  const r = (walk ? 0.145 : 0.095) - 1e-7;
  for (const [x0, x1, z0, z1, y1, y0] of boxes) {
    const clear =
      eye.x <= x0 - r ||
      eye.x >= x1 + r ||
      eye.z <= z0 - r ||
      eye.z >= z1 + r ||
      eye.y <= y0 - r ||
      (!walk && eye.y >= y1 + r);
    assert.ok(clear, JSON.stringify({ start, desired, eye, walk, box: [x0, x1, z0, z1, y1, y0] }));
  }
  checkTripod(eye, r);
  return eye;
}
function checkTripod({ x, y, z }, r) {
  for (const [a, b, c, d, top, base] of tripodHulls) {
    if (y >= top + r || y <= base - r) continue;
    assert.ok(x <= a - r || x >= b + r || z <= c - r || z >= d + r, 'tripod collision');
  }
}
const rail = move(new Vector3(-0.34, 0.82, 0.39), new Vector3(-0.34, 0.82, 1.5));
assert.ok(rail.z < 1.1, 'rail blocks a low pass');
const high = move(new Vector3(-0.34, 1.35, 0.39), new Vector3(-0.34, 1.35, 1.5));
assert.ok(high.z > 1.49, 'lens has clearance over the rail');
const orbit = move(new Vector3(0.08, 0.94, 1.28), new Vector3(-0.4, 0.82, 1.28), false);
assert.ok(orbit.x >= -0.055001 || orbit.y >= 0.962, 'orbit clears the visible rail');
const center = new Vector3(0, 0.98, 1.445);
const shelf = move(new Vector3(1, 1, -1.3), new Vector3(3, 1, -1.3));
assert.ok(Math.abs(shelf.x - 1.365) < 1e-7);
// This diagonal clips just 0.6 mm of the bookcase corner between samples.
// Lose only the inward motion, preserve the glide and release the next step.
const graze = move(new Vector3(1.337, 1, -.435), new Vector3(1.389, 1, -.399));
assert.ok(graze.distanceTo(new Vector3(1.365, 1, -.399)) < 1e-9);
assert.equal(move(graze, new Vector3(1.41, 1, -.388)).x, 1.41);
const desktop = move(new Vector3(.3, .7, -.5), new Vector3(.35, .23, -.5), false);
assert.ok(desktop.distanceTo(new Vector3(.35, .525, -.5)) < 1e-9, 'Slide across the slab at clearance');
function checkReturn(hz) {
  const from = new Vector3(-.35, .65, 1.6), goal = new Vector3(-.496, .75, -.04);
  let current = from, phase = 0;
  for (let i = 0; i < 2 * hz && phase < 1; i++) {
    const wanted = goal.clone(), aim = new Vector3(-1.32, .636, -.78);
    phase = returnFromWalk(wanted, aim, from, phase, 1 / hz);
    current = move(current, wanted, false);
    if (!i) assert.ok(current.distanceTo(from) < .025, 'First step must stay near the live eye');
  }
  assert.ok(current.distanceTo(goal) < 1e-9, 'Tripod must not trap a returning inspection');
}
checkReturn(20);
checkReturn(120);
const drawer = move(new Vector3(0.53, 0.8, 0.55), new Vector3(0.53, 0.8, -1));
assert.ok(Math.abs(drawer.z - 0.348) < 1e-7);
let eye = center;
for (const x of [1, -1])
  for (const z of [-1, 1]) {
    eye = move(eye, new Vector3(2 * x, 1.35, 2 * z));
    eye = move(eye, center);
  }
let seed = 123456;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (const walk of [true, false]) {
  eye = center;
  for (let i = 0; i < 3500; i++) {
    const target = new Vector3(4 * rand() - 2, 0.24 + rand() * 2.5, 4 * rand() - 2);
    eye = move(eye, target, walk);
  }
}
// Test transitions into Walk when orbiting above furniture.
for (const [x0, x1, z0, z1, top] of furniture) {
  const above = new Vector3((x0 + x1) * 0.5, top + 0.18, (z0 + z1) * 0.5);
  move(above, above);
}

console.log('Camera clearance, open drawers, corner sweeps and street visibility passed.');
