import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { CITY, streetPoint } from './cityProjection.js';
import { cloudTransmission, extinction } from './shinjukuAir.js';
import { roadActors } from './streetActors.js';
import { plazaLanes, avenueApproach, parkedCars } from './shinjukuPlaza.js';

// Traced in the 2048 × 1536 source image, with left-hand traffic. Only
// endpoints use the photograph. Each lane has a fixed speed in m/s and a
// small platoon with fixed spacing, so vehicles never pass through each other.
const lanes = [
  // West of the skybridge, then the return carriageway.
  [1763, 1536, 1987, 1181, 8.8, 4],
  [1803, 1536, 2010, 1181, 11.1, 3],
  [2046, 1181, 1865, 1536, 10.3, 4],
  [2047, 1262, 1906, 1536, 8.1, 3],
  // Diagonal road between the trees and the pale office block.
  [775, 1366, 1195, 1175, 9.5, 6],
  [1195, 1209, 778, 1395, 8.8, 6],
  // The more distant avenue under the footbridge.
  [245, 1170, 374, 1003, 9.9, 4],
  [402, 1006, 275, 1175, 9.1, 4],
];

const walks = [
  [1957, 1179, 1702, 1515, 1.35, 6],
  [2046, 1320, 1968, 1471, 1.25, 4],
  [786, 1412, 1181, 1232, 1.42, 7],
  [959, 1335, 1102, 1394, 1.28, 5],
  [1584, 1467, 1676, 1363, 1.33, 5],
];

function route([x0, y0, x1, y1, speed, count]) {
  return {
    x0: x0 / CITY.width,
    y0: y0 / CITY.height,
    x1: x1 / CITY.width,
    y1: y1 / CITY.height,
    speed,
    count,
  };
}

function roadPoint(x, y) {
  const p = streetPoint(x, y);
  return new THREE.Vector3(p.x, p.y, p.z);
}

function projectPath(path) {
  const from = roadPoint(path.x0, path.y0);
  const to = roadPoint(path.x1, path.y1);
  const vector = to.clone().sub(from);
  path.from = from;
  path.to = to;
  path.length = vector.length();
  path.yaw = Math.atan2(-vector.z, vector.x);
  // A street cannot extend several metres above its tallest umbrella.
  // Keep lateral headlamp pools without falsely exposing the road at eye level.
  path.bounds = new THREE.Box3().setFromPoints([from, to]);
  if (path.approach) extendRoad(path);
  path.bounds.expandByVector(new THREE.Vector3(6, 2.4, 6));
}

// Continue past the edge of the photograph without changing the section
// registered with painted lane markings. Distance is continuous at the join.
function extendRoad(path) {
  const point = path.approach;
  const leaving = path.y0===1;
  const join = leaving ? path.from : path.to;
  const extension = point.distanceTo(join);
  const direction = point.clone().sub(join).multiplyScalar(leaving ? -1 : 1);
  path.turn = {
    start: leaving ? point : join, end: leaving ? join : point,
    yaw: Math.atan2(-direction.z,direction.x), span: extension, leaving,
  };
  path.length += extension;
  path.bounds.expandByPoint(point);
}

function placeActor(pose,path,progress,speed) {
  let distance = progress*path.length;
  const bend = path.turn;
  const main = path.length - (bend?.span ?? 0);
  const side = bend && (bend.leaving ? distance<bend.span : distance>=main);
  if (bend?.leaving && !side) distance -= bend.span;
  if (side && !bend.leaving) distance -= main;
  if (side) pose.position.lerpVectors(bend.start,bend.end,distance/bend.span);
  else pose.position.lerpVectors(path.from,path.to,distance/main);
  pose.rotation.y = (side ? bend.yaw : path.yaw) + (speed<0 ? Math.PI : 0);
}

// Clock time is independent of visibility. Cull the whole pass from the
// back of the room, then cull each street independently across the window.
export function createStreetVisibility(paths) {
  const window = new THREE.Box3(new THREE.Vector3(-1.87, -0.04, -1.88), new THREE.Vector3(1.87, 3.0, -1.78));
  const frustum = new THREE.Frustum();
  const projection = new THREE.Matrix4();
  for (const path of paths) projectPath(path);
  return (camera) => {
    if (camera)
      frustum.setFromProjectionMatrix(
        projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      );
    const visible = !camera || frustum.intersectsBox(window);
    for (const path of paths) path.visible = visible && (!camera || frustum.intersectsBox(path.bounds));
    return visible;
  };
}

function makeStream(paths, onFoot, rand) {
  const palette = onFoot
    ? [0x2a2c33, 0x857974, 0x364657, 0xe5dad0]
    : [0xedf1f5, 0x21242d, 0x9aa4b4, 0x3b4454, 0xe3af38, 0x2d4a6e, 0x883834, 0xfafafa];
  const items = [];
  for (const path of paths) {
    for (let i = 0; i < path.count; i++) {
      const start = (i + 0.58 * rand()) / path.count;
      const speed = onFoot ? path.speed * (0.78 + 0.42 * rand()) * (rand() < 0.5 ? -1 : 1) : path.speed;
      const size = new THREE.Vector3();
      if (onFoot) size.setScalar(0.91 + 0.16 * rand());
      else size.set(0.81 + 0.29 * rand(), 0.92 + 0.29 * rand(), 0.91 + 0.12 * rand());
      const color = new THREE.Color(palette[Math.floor(rand() * palette.length)]);
      items.push({ path, start, speed, size, color });
    }
  }
  return items;
}

function createStream(group, items, onFoot, uniforms) {
  const mesh = roadActors(items.length, onFoot, uniforms);
  group.add(mesh);
  const pose = new THREE.Object3D();
  const state = mesh.geometry.attributes.street;
  const edge = onFoot ? 2.5 : 7;
  return function animate(seconds, wx) {
    let count = 0;
    for (const { path, speed, start, size, color } of items) {
      if (!path.visible) continue;
      const progress = start + (speed * seconds) / path.length;
      const t = progress - Math.floor(progress);
      placeActor(pose,path,t,speed);
      pose.scale.copy(size);
      pose.updateMatrix();
      mesh.setMatrixAt(count, pose.matrix);
      mesh.setColorAt(count, color);
      const fade = THREE.MathUtils.smoothstep(path.length * Math.min(t, 1 - t), 0, edge);
      const sun = wx.sunDir ? cloudTransmission(wx, wx.sunDir, wx.time, pose.position) : 0;
      const stride = onFoot ? Math.sin((speed * seconds + start * path.length) * 4.3) : 0;
      state.setXYZ(count++, fade, sun, stride);
    }
    mesh.visible = count > 0;
    mesh.count = count;
    if (!count) return;
    state.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
  };
}

export function createTraffic(group) {
  const roads = lanes.concat(plazaLanes).map(route);
  for (let i=0; i<4; i++) {
    roads[i].approach = avenueApproach(i);
    roads[i].count += 2;
  }
  const pavement = walks.map(route);
  const cull = createStreetVisibility(roads.concat(pavement));
  let seed = 42077;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const uniforms = {
    daylight: { value: new THREE.Vector4() },
    airLoss: { value: 0 },
    rainfall: { value: 0 },
    sunRay: { value: new THREE.Vector3(0, 1, 0) },
  };
  const cars = createStream(group, makeStream(roads, false, rand), false, uniforms);
  const people = createStream(group, makeStream(pavement, true, rand), true, uniforms);
  group.add(parkedCars(uniforms,roadActors));
  return function update(seconds, camera, day, night, wx) {
    const visible = cull(camera);
    uniforms.daylight.value.set(day, night, wx.wetness, wx.lightning);
    uniforms.airLoss.value = extinction(wx);
    uniforms.rainfall.value = wx.rain;
    if (wx.sunDir) uniforms.sunRay.value.copy(wx.sunDir);
    cars(seconds, wx);
    people(seconds, wx);
    return visible;
  };
}
