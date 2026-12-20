// node scripts/test-sanctuary-stationery.mjs
import assert from 'node:assert/strict';
import * as T from 'three';
import { addDeskProps } from '../site/experimental/src/v2/workspaceProps.js';
import { DESK_Y } from '../site/experimental/src/v2/deskBuilder.js';

// Real geometry and raycasts, without needing a WebGL context. Drawing is
// covered by the render harness, so only the texture dimensions matter here.
const pen = new Proxy({}, { get: () => () => pen });
globalThis.document = { createElement: () => ({ getContext: () => pen }) };
globalThis.Path2D = class {};
let saved;
globalThis.localStorage = { getItem: () => saved, setItem: (_, value) => { saved = value; } };

function workspace() {
  const desk = { group: new T.Group() };
  for (const name of ['brassMat', 'woodTrimMat', 'titaniumMat', 'graniteMat']) {
    desk[name] = new T.MeshStandardMaterial();
  }
  const contacts = desk.graniteMat.userData.contacts = { pencilBase: { value: new T.Vector3() } };
  const props = addDeskProps(desk, { wetTex: null });
  const [pad, pencil] = props.deskItems;
  desk.group.updateMatrixWorld(true);
  return { pad, pencil, contacts, props };
}

const { pad, pencil, contacts, props } = workspace();
assert.equal(contacts.padBase.value, pad.position);
assert.equal(contacts.pencilBase.value, pencil.position);
assert.ok(pencil.position.y > DESK_Y + .021);
const initial = pencil.position.clone();
const eye = new T.Vector3(0, .981, 1.45);
function pick(p) {
  const ray = new T.Raycaster(eye, p.clone().sub(eye).normalize());
  return ray.intersectObjects(props.deskItems, true)[0].object.parent.userData.kind;
}

assert.equal(pick(pad.position), 'paper');
props.interact('paper', null, 24);
for (let frame = 0; frame < 70; frame++) {
  props.update(1 / 60);
  assert.equal(pick(pencil.position), 'pencil', 'pinning the paper keeps the shaft reachable');
}

const down = (x, z) => new T.Ray(new T.Vector3(x, 1, z), new T.Vector3(0, -1, 0));
props.interact('pencil', down(initial.x - .03, initial.z));
assert.deepEqual(pencil.position, initial, 'an off-centre grip does not recenter the shaft');
props.interact('pencil', down(.492, -.575), 1);
assert.ok(contacts.pencilShaft.value.y > 0 && pencil.position.y < initial.y, 'bridges the lip');
assert.ok(new T.Vector3(1, 0, 0).applyQuaternion(pencil.quaternion)
  .distanceTo(contacts.pencilShaft.value.clone().normalize()) < 1e-6);
props.savePencil();
assert.deepEqual(workspace().pencil.position, pencil.position, 'returning restores the incline');
props.interact('pencil', down(-3, 2), 1);
assert.equal(pencil.position.y, DESK_Y + .0055);
const roll = pencil.rotation.x;
props.interact('pencil', down(-4, 2), 1);
assert.equal(pencil.rotation.x, roll, 'stationary at the limit');
saved = 'bad';
assert.deepEqual(workspace().pencil.position, initial);
console.log('Stationery grip, weighted page turn, edge support, shaft alignment and restore passed.');
