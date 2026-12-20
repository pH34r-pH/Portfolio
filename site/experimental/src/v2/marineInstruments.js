import * as THREE from 'three';
import { createClockDialCanvas, createBarometerDialCanvas, pressureAngle } from './deskDials.js';
import { createCradle } from './instrumentCradle.js';
import { crystalFinish, printedDial, shadowAxes } from './instrumentOptics.js';
import { MOUNT } from './instrumentLayout.js';
import { fixedParts } from './fixedParts.js';
import { brushedFinish } from './surfaceWear.js';
import { turned } from './weirJoinery.js';

// Based on Weems & Plath Atlantis 200500 and 200700 with the 101B cradle.
// Published envelopes: 138 mm flange, 102 mm dial, 73 mm depth. The
// intermediate sections and hands are estimates from the product photos.
// https://www.weems-plath.com/Products/Atlantis-1/Nautical-Quartz-Clock.html
// https://www.weems-plath.com/Brass-Barometer.html
// https://www.weems-plath.com/Products/Wood-Instrument-Bases-and-Plaques-1/Wood-Clock-Base_2.html
const lathe = (path, segments = 128) => turned(path, segments).rotateX(Math.PI / 2);

function fittings() {
  const brass = brushedFinish('brass');
  brass.name = 'Lacquered marine brass';
  brass.color.setHex(0xffd98b);
  brass.roughness = 0.145;
  brass.anisotropy = 0.06;
  brass.clearcoat = 0.32;
  brass.clearcoatRoughness = 0.105;
  brass.userData.turningOxide = 0.1;
  brass.userData.instrumentBrass = true;
  const black = new THREE.MeshStandardMaterial({color:0x191918, metalness:0.28, roughness:0.39});
  black.name = 'Black enamel';
  const liner = new THREE.MeshStandardMaterial({color:0xddd5b9, metalness:0.38, roughness:0.39});
  liner.name = 'Satin dial recess';
  return { brass, black, liner };
}

// A drilled flange is left empty when the barrel is supported in the saddle.
// Cut right through the plate so the bores also read correctly from the back.
function flange() {
  const plate = new THREE.Shape();
  plate.moveTo(68.65, 0);
  for (let i = 1; i < 144; i++) {
    const a = Math.PI * i / 72;
    plate.lineTo(68.65 * Math.cos(a), 68.65 * Math.sin(a));
  }
  plate.closePath();
  for (let i = 0; i < 3; i++) {
    const a = 2 * i * Math.PI / 3;
    const hole = new THREE.Path();
    hole.absarc(65.45 * Math.sin(a), 65.45 * Math.cos(a), 1.97, 0, Math.PI * 2, true);
    plate.holes.push(hole);
  }
  const flange = new THREE.ExtrudeGeometry(plate, {
    depth:2.3, curveSegments:10, bevelSegments:3, bevelSize:0.35, bevelThickness:0.35,
  }).translate(0,0,-39.15).scale(0.001,0.001,0.001);
  // Extrusion UVs are millimetres. Match the brush pitch of the barrel.
  const uv = flange.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i,uv.getX(i)/68,uv.getY(i)/68);
  return flange;
}

function housing(materials) {
  const { add, finish } = fixedParts(materials, 'Atlantis case');
  add('brass', flange());
  add('brass', lathe([
    [61.9,-36.5], [61.9,-36.35], [61.2,-36.16], [60.1,-35.4], [59.4,-34.35],
    [59.06,-33.35], [59,-32], [59,-31], [59,13.1], [59,14.5],
    [58.9,14.9], [58.5,15.2], [57.9,15.2], [57.9,17.5], [52,17.5], [52,13], [0,13],
  ]));
  // A separate threaded bezel curls back over the shoulder of the barrel.
  add('black',lathe([[58.4,15.17],[58.4,15.82]]));
  add('brass',lathe([
    [57.95,15.65], [58.75,15.65], [59.1,15.83], [59.4,16.28],
    [59.55,17.8], [59.6,19.65], [59.86,20.67], [60.55,21.69],
    [61.8,22.46], [63.7,23.05], [65.35,24.04], [66.22,25.13], [66.63,26.51],
    [66.63,27.61], [66.28,28.78], [65.44,30.01], [64.16,31.18],
    [62.65,32.09], [60.7,32.86], [58.3,33.35], [56.62,33.5], [55.24,33.45],
    [53.94,33.16], [52.96,32.68], [52.35,31.95], [52.1,31.1],
    [52.1,29.9], [51.86,29.46], [51.3,29.02], [51.07,28.72], [51.07,28.32],
    [51.36,28.08], [51.87,28.08], [52.2,27.8], [52.2,26.15], [53,26],
  ]));
  add('black',lathe([[51.64,26.54],[51.57,26.48],[51.57,26.17],[51.95,26.08]]));
  add('liner',lathe([
    [52.6,26.16], [51.61,26.16], [51.36,25.95], [51.21,25.63],
    [50.95,14.42], [50.94,14.12], [51.1,14.02], [51.9,14.02],
  ]));
  return finish();
}

function dialGlass(barometer) {
  const material = crystalFinish();
  const hole = barometer ? 1.55 : 0;
  const glass = new THREE.Mesh(lathe([
    [hole,26.52],[51.7,26.52],[51.94,26.73],[51.94,27.78],[51.59,28.08],[hole,28.08],
  ]), material);
  glass.name = 'Bezel glass';
  return glass;
}

// Stamp the blades in millimetres with a narrow rolled edge. Each movement
// rotates about the same pivot on its own layer above the printed face.
function stamp(group, name, material, shape, z, thickness = 0.36) {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth:thickness, curveSegments:10, bevelSegments:2, bevelThickness:0.065, bevelSize:0.055,
  });
  const hand = new THREE.Mesh(geo.scale(0.001,0.001,0.001), material);
  hand.name = name;
  hand.castShadow = hand.receiveShadow = true;
  hand.position.z = z / 1000;
  group.add(hand);
  return hand;
}

function hourHand() {
  const p = new THREE.Shape();
  p.moveTo(-1.42,0);
  p.lineTo(-1.17,17);
  p.bezierCurveTo(-5.5,20.8,-2.15,23.4,-1.04,27.8);
  p.quadraticCurveTo(-0.44,30,-0.18,34);
  p.lineTo(0.18,34);
  p.quadraticCurveTo(0.44,30,1.04,27.8);
  p.bezierCurveTo(2.15,23.4,5.5,20.8,1.17,17);
  p.lineTo(1.42,0);
  p.closePath();
  return p;
}

const polygon = points => new THREE.Shape(points.map(([x,y]) => new THREE.Vector2(x,y)));

function clockHands(group, materials) {
  const face = group.getObjectByName('Dial plate');
  const { black } = materials;
  const hour = stamp(group,'Hour spade',black,hourHand(),16.06);
  const minute = stamp(group,'Minute lance',black,polygon([
    [-1.06,0],[-1.52,35],[-1.17,38],[-0.67,39.1],[0,46.3],
    [0.67,39.1],[1.17,38],[1.52,35],[1.06,0],
  ]),17.55);
  const second = stamp(group,'Sweep seconds',black,polygon([
    [0,-9],[-0.83,-5.3],[-0.22,3.2],[-0.16,46],[0.16,46],[0.22,3.2],[0.83,-5.3],
  ]),19.12,0.19);
  const { add, finish } = fixedParts(materials, 'Clock arbor');
  add('black',lathe([[3.82,14],[3.82,15.55],[3.56,16.16],[3.56,17.25],
    [3.1,17.66],[3.1,18.87],[2.72,19.34],[1.95,19.34]],48));
  add('brass',lathe([[2.19,19.34],[2.19,19.89],[1.91,20.21],[1.46,20.32],
    [1.24,20.28],[1.13,20.48],[0.76,20.66],[0,20.72]],48));
  group.add(finish());
  return (hours,seconds) => {
    hour.rotation.z = -hours * Math.PI / 6;
    minute.rotation.z = -hours * Math.PI * 2;
    second.rotation.z = -Math.floor(seconds) * Math.PI / 30;
    shadowAxes(face,hour,minute,second);
  };
}

function pressureHand() {
  const p = new THREE.Shape();
  p.moveTo(-0.4,45.8);
  p.lineTo(-0.92,-8.2);
  p.bezierCurveTo(-4.2,-9.1,-5.3,-12.71,-3.25,-15.2);
  p.bezierCurveTo(-3.51,-10.35,3.51,-10.35,3.25,-15.2);
  p.bezierCurveTo(5.3,-12.71,4.2,-9.1,0.92,-8.2);
  p.lineTo(0.4,45.8);
  p.closePath();
  return p;
}

// Fine vertical knurling on the setting knob outside the glass. The
// separate reference hand stays behind the crystal, above the live pointer.
function settingKnob() {
  const geo = lathe([[3.35,30.5],[4.46,30.61],[4.8,31.02],[4.8,31.24],
    [4.8,34.8],[4.75,34.98],[4.44,35.32],[4.12,35.4],[0,35.4]],144);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    if (z < 0.0311 || z > 0.0349 || Math.floor(i/9)%2) continue;
    p.setX(i,p.getX(i)*0.973);
    p.setY(i,p.getY(i)*0.973);
  }
  geo.computeVertexNormals();
  return geo;
}

function pressureHands(group, materials) {
  const face = group.getObjectByName('Dial plate');
  const needle = stamp(group,'Pressure needle',materials.black,pressureHand(),17.8);
  const marker = stamp(group,'Reference pointer',materials.brass,polygon([
    [-0.43,0],[-0.33,30.1],[-2.7,29.2],[0,38.3],[2.7,29.2],[0.33,30.1],[0.43,0],
  ]),24.2);
  const { add, finish } = fixedParts(materials,'Aneroid setting');
  add('black',lathe([[2.8,14],[2.8,17.25],[2.4,18.16],[2.05,18.56],[0,18.56]],40));
  add('brass',lathe([[0,23.3],[2.13,23.3],[2.4,23.5],[2.4,25.45],
    [1.32,25.76],[1.32,28.16],[3.67,28.16],[3.88,28.26],[3.88,28.84],[3.36,29],[3.36,30.61]],48));
  add('brass',settingKnob());
  group.add(finish());
  let setting;
  return (pressure,weatherTarget) => {
    // A preset or live report replaces the target object. Set the marker
    // to the last observed pressure before the needle starts to move.
    const angle = -pressureAngle(pressure);
    if (setting !== weatherTarget) marker.rotation.z = setting ? needle.rotation.z : angle;
    setting = weatherTarget;
    needle.rotation.z = angle;
    shadowAxes(face,needle,marker);
  };
}

function mount(parent, deck, kind, materials, textures) {
  const clock = kind === 'clock';
  const side = clock ? 1 : -1;
  const group = new THREE.Group();
  group.name = clock ? 'Marine quartz clock' : 'Aneroid barometer';
  group.userData.kind = kind;
  group.position.set(side*MOUNT.x,deck+MOUNT.axisHeight,MOUNT.z);
  group.rotation.y = -side*MOUNT.yaw;
  const print = clock ? createClockDialCanvas() : createBarometerDialCanvas();
  group.add(createCradle(textures,clock ? 0 : 0.37), housing(materials), printedDial(print.texture,!clock), dialGlass(!clock));
  parent.add(group);
  return group;
}

export function installInstruments(parent, deck, textures) {
  const materials = fittings();
  const clockGroup = mount(parent,deck,'clock',materials,textures);
  const baroGroup = mount(parent,deck,'barometer',materials,textures);
  const showTime = clockHands(clockGroup,materials);
  const showPressure = pressureHands(baroGroup,materials);
  function updateInstruments(hours, pressure, seconds, weatherTarget) {
    showTime(hours,seconds);
    showPressure(pressure,weatherTarget);
  }
  return {clockGroup,baroGroup,updateInstruments};
}
