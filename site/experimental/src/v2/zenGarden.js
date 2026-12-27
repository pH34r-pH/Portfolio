import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { createSandField, onBed, TOOLS } from './zenSand.js';
import { createSandRelief, seatStone } from './zenRelief.js';
import { gardenTools } from './zenTools.js';
import { rakePower } from './zenLight.js';

function toolTray(choose, clear, undo, exit) {
  const tray = document.createElement('div');
  tray.id = 'zen-tools';
  tray.hidden = true;
  tray.setAttribute('role', 'group');
  tray.setAttribute('aria-label', 'Sand tools. Drag on the garden to draw.');
  document.body.append(tray);
  function button(label, title, action) {
    const el = document.createElement('button');
    el.type = 'button';
    el.title = title;
    el.textContent = label;
    el.addEventListener('click', action);
    tray.append(el);
    return el;
  }
  const buttons = TOOLS.map(tool => button(tool.name, tool.title, () => {
    choose(tool);
    mark(tool);
  }));
  function mark(active) {
    buttons.forEach((el, i) => el.setAttribute('aria-pressed', String(TOOLS[i] === active)));
  }
  mark(TOOLS[0]);
  const back = button('Undo', 'Undo the last stroke or clear', undo);
  button('Clear', 'Level all the sand', clear);
  button('Done', 'Return to the desk', exit);
  return { tray, back };
}

export function createZenGarden({ garden, sandBed, rock1, rock2 }, exit) {
  // Seat the two flattened undersides below even the deepest grooves.
  seatStone(rock1, .024, .08);
  seatStone(rock2, .017, .25);
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -sandBed.position.y);
  const hit = new THREE.Vector3();
  const point = new THREE.Vector3(.298, 0, -.184);
  let field, sculpt, tools, chosen = TOOLS[0], yaw = .15;
  const { tray, back } = toolTray(choose, () => edit('clear'), () => edit('undo'), exit);

  function prepare() {
    if (field) return;
    field = createSandField();
    sculpt = createSandRelief(sandBed, field);
  }
  function edit(action) {
    field[action]();
    back.disabled = !field.canUndo;
  }
  function choose(tool) {
    if (field.drawing) edit('end');
    chosen = tool;
    tools.pick(tool);
  }
  function setActive(on) {
    tray.hidden = !on;
    if (!on) {
      if (field?.drawing) edit('end');
      if (tools) tools.group.visible = false;
      return;
    }
    prepare();
    tools ??= gardenTools(garden);
    tools.group.visible = true;
    back.disabled = !field.canUndo;
    choose(chosen);
  }
  function aim(ray) {
    if (tray.hidden || !ray.intersectPlane(plane, hit)) return false;
    garden.worldToLocal(hit);
    if (!onBed(hit.x, hit.z)) return false;
    // The plinth is solid. Park the instrument at the edge while the
    // pointer crosses it rather than flying through the firebox.
    if (Math.hypot(hit.x + .2, hit.z - .26) < .117) return false;
    point.copy(hit);
    return true;
  }
  function begin(ray) {
    if (!aim(ray)) return false;
    field.begin(chosen, point, yaw);
    return true;
  }
  function move(ray) {
    const touching = aim(ray);
    if (field?.drawing) yaw = field.move(touching ? point : null);
  }
  function update(dt, daylight) {
    const light = sandBed.material.userData.rakeLight;
    light.value = rakePower(light.value, dt, daylight, !tray.hidden);
    if (!garden.visible) return;
    prepare();
    sculpt();
    if (!tray.hidden) tools.update(dt, point, yaw, field.drawing);
  }
  const shadowPose = pose => garden.visible && tools ? tools.shadowPose(pose) : pose;
  return { begin, move, end: () => field?.drawing && edit('end'), setActive, update, shadowPose };
}
