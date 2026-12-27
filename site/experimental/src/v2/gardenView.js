import * as THREE from 'three';
import { createZenGarden } from './zenGarden.js';
import { aimFrame } from './feedLens.js';

// Fit the near corners inside the usable portion of the screen. The lamp
// sits at the far side from the landscape viewpoint, clear of the tool rack.
export function gardenPose(width, height, lamp) {
  const portrait = height > width * 1.05;
  if (lamp) return { yaw: 2.08, pitch: 0.062, distance: 0.665, target: [-1.38, 0.348, 1.3], fov: 44 };
  const yaw = portrait ? 0 : Math.PI / 2;
  const pitch = portrait ? 1.325 : 1.15;
  const distance = portrait ? 2.1 : 1.91;
  const across = portrait ? 0.535 : 0.665,
    depth = portrait ? 0.665 : 0.535;
  const safe = Math.max(0.43, 1 - (2 * (width < 700 ? 115 : 76)) / height);
  const extent = Math.max((across * height) / (0.93 * width), (depth * Math.sin(pitch)) / safe);
  const fov = (2 * Math.atan(extent / (distance - depth * Math.cos(pitch))) * 180) / Math.PI;
  return { yaw, pitch, distance, target: [-1.18, 0.014, 1.04], fov };
}

function gardenPicker(office, camera) {
  const ray = new THREE.Raycaster(),
    pointer = new THREE.Vector2();
  function aim(e) {
    pointer.set((2 * e.clientX) / innerWidth - 1, 1 - (2 * e.clientY) / innerHeight);
    aimFrame(ray,pointer,camera);
  }
  function hitLamp() {
    return ray.intersectObject(office.lantern, true).length > 0;
  }
  function target(e) {
    if (!office.garden.visible) return null;
    aim(e);
    if (hitLamp()) return 'lamp';
    const p = ray.ray.intersectPlane(
      new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.012),
      new THREE.Vector3()
    );
    if (!p || p.distanceTo(camera.position) > 2.5) return null;
    return Math.abs(p.x + 1.18) < 0.48 && Math.abs(p.z - 1.04) < 0.61 ? 'sand' : null;
  }
  return { aim, hitLamp, target, ray };
}

function lampSwitch(office, button) {
  function toggle() {
    const on = office.oil.toggle();
    button.textContent = on ? 'Blow out' : 'Relight';
  }
  button.addEventListener('click', toggle);
  return toggle;
}

export function gardenControls(office, canvas, camera, enter, exit) {
  const zen = createZenGarden(office, exit);
  const lamp = document.getElementById('btn-lamp');
  const flame = document.getElementById('btn-wick');
  const { aim, hitLamp, target, ray } = gardenPicker(office, camera);
  let active = false, close = false;
  let owner = null, start = null;
  const toggle = lampSwitch(office, flame);
  function end() {
    if (owner !== null && !start) zen.end();
    owner = start = null;
  }
  function show(on, inspect = false) {
    end();
    active = on;
    close = active && inspect;
    lamp.hidden = !active;
    lamp.textContent = close ? 'Sand' : 'Oil lamp';
    flame.hidden = !close;
    zen.setActive(active && !close);
    if (active) canvas.style.cursor = 'default';
  }
  lamp.addEventListener('click', () => enter(!close));
  document.getElementById('btn-garden').addEventListener('click', () => enter(false));

  function press(e) {
    if (owner !== null || e.button !== 0) return;
    aim(e);
    if (hitLamp()) start = [e.clientX, e.clientY];
    else if (close || !zen.begin(ray.ray)) return;
    owner = e.pointerId;
    if (e.isTrusted) canvas.setPointerCapture(owner);
  }
  function move(e) {
    if (owner !== null && e.pointerId !== owner) return;
    aim(e);
    if (start) {
      if (close && office.oil.lit && Math.hypot(start[0] - e.clientX, start[1] - e.clientY) > 28) {
        toggle();
        end();
      }
      return;
    }
    if (!close) zen.move(ray.ray);
    if (owner === null) canvas.style.cursor = hitLamp() ? 'pointer' : close ? 'default' : 'crosshair';
  }
  function release(e) {
    if (owner !== e.pointerId) return;
    const tap =
      start && e.type === 'pointerup' && Math.hypot(start[0] - e.clientX, start[1] - e.clientY) < 12;
    end();
    if (tap) {
      if (close) toggle();
      else enter(true);
    }
  }
  canvas.addEventListener('lostpointercapture', release);
  window.addEventListener('blur', end);
  return {
    show,
    press,
    move,
    release,
    target,
    update: zen.update,
    shadowPose: zen.shadowPose,
    get active() {
      return active;
    },
    get lamp() {
      return close;
    },
  };
}
