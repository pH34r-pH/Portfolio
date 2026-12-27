import { distanceField } from './weirDistance.js';
import { DESK_Y } from './deskBuilder.js';
import { FORMS, hullSection } from './weirHull.js';
import { createBasalt, createJadeBoat } from './weirCarvings.js';

export function createWeirTray(desk, water, onSelect, compile) {
  const mesh = desk.weirStone;
  const { body } = water;
  // Keep the original pick target and its shadow proxy. Only one model
  // is submitted for rendering, regardless of how many are in the tray.
  const models = [{ geometry:mesh.geometry, material:mesh.material }];
  mesh.material.userData.runoff.value = water.runoff;
  function prepare(id) {
    if (models[id]) return;
    const field = distanceField(hullSection(id));
    const model = id === 1 ? createBasalt() : createJadeBoat();
    model.material.userData.runoff.value = water.runoff;
    desk.attachWeirFinish(model.material);
    models[id] = model;
    compile(model,field);
  }
  function warm() {
    // Only visitors who open the selector pay for the two extra meshes.
    // Spread preparation over idle periods during the approach.
    for (const id of [1,2]) {
      if (models[id]) continue;
      if (window.requestIdleCallback) window.requestIdleCallback(() => prepare(id));
      else setTimeout(() => prepare(id), 240*id);
    }
  }
  const tray = document.getElementById('weir-tray');
  const buttons = FORMS.map((name,i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    button.title = 'Drop ' + name.toLowerCase() + ' into the weir';
    button.setAttribute('aria-pressed',String(i===0));
    button.addEventListener('click', () => {
      if (!water.drop(i)) return;
      prepare(i);
      for (const [id,b] of buttons.entries()) b.setAttribute('aria-pressed',String(id===i));
      onSelect();
    });
    tray.appendChild(button);
    return button;
  });
  function sync() {
    const model = models[body.index];
    mesh.geometry = model.geometry;
    mesh.material = model.material;
    mesh.position.x = body.x;
    mesh.position.y = DESK_Y + body.pose.y + body.carry;
    mesh.rotation.z = body.roll;
  }
  return { tray, sync, warm, get name() { return FORMS[body.next]; } };
}
