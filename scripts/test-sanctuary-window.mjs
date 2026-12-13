import assert from 'node:assert/strict';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { createPaneReflection, reflectView } from '../site/experimental/src/v2/paneReflection.js';

const glassZ = -1.825;
const reflection = new THREE.Matrix4().makeScale(1,1,-1).setPosition(0,0,2*glassZ);
const eye = new THREE.PerspectiveCamera(54,1.6,.02,250);
const virtual = new THREE.PerspectiveCamera();

for (const position of [[0,1.12,1.3],[-1.45,.86,-1.25],[1.55,1.83,-1.32]]) {
  eye.position.set(...position);
  eye.lookAt(0,1.04,glassZ);
  eye.updateMatrixWorld();
  reflectView(virtual,eye,reflection);
  const mirrorEye = new THREE.Vector3().setFromMatrixPosition(virtual.matrixWorld);
  assert.ok(mirrorEye.distanceTo(eye.position.clone().applyMatrix4(reflection)) < 1e-8);
  assert.ok(virtual.matrixWorld.determinant()<0);
  const reflectedLamp = new THREE.Vector3(-1.24,1.18,-.18);
  const lampImage = reflectedLamp.clone().applyMatrix4(reflection).project(eye);
  assert.ok(reflectedLamp.project(virtual).distanceTo(lampImage)<1e-8);
  for (const x of [-1.12,0,1.13]) {
    const mark = new THREE.Vector3(x,1.22,glassZ);
    // Projecting the pane itself must never slide or reverse its image.
    const through = mark.clone().project(eye);
    const mirrored = mark.clone().project(virtual);
    assert.ok(mirrored.distanceTo(through)<1e-8);
  }
}

function fixture(mobile) {
  const pane = {uRingLight:{value:0},uCameraShape:{value:0}};
  const room = new THREE.Group();
  const tripod = new THREE.Group();
  tripod.name = 'physical-camera-tripod';
  tripod.visible = false;
  const led = new THREE.MeshStandardMaterial({emissive:0xfff5e8});
  tripod.add(new THREE.Mesh(new THREE.TorusGeometry(.088,.008,4,12),led));
  new THREE.Scene().add(room,tripod);
  const diffuser = new THREE.PlaneGeometry(.26,.26);
  diffuser.setAttribute('color',new THREE.Float32BufferAttribute(Array(4).fill([8,6,3]).flat(),3));
  const lamp = new THREE.Mesh(diffuser,new THREE.MeshBasicMaterial({vertexColors:true}));
  lamp.name = 'Architect lamp / diffuser';
  lamp.position.set(-1.24,1.18,-.18);
  room.add(lamp);
  // An instanced slat is measured in metres. A unit-radius foliage proxy
  // here would fill most of the glass directly under the reflected lamp.
  const slat = new THREE.InstancedMesh(new THREE.BoxGeometry(.015,.01,.15),led,1);
  slat.setColorAt(0,new THREE.Color(.6,.58,.52));
  slat.setMatrixAt(0,new THREE.Matrix4().makeTranslation(-1,0,1));
  room.add(slat);
  const office = {room,windowGlassUniforms:pane,windowGlass:{position:{z:glassZ}}};
  const desk = {group:new THREE.Group()};
  const reflect = createPaneReflection(office,desk,{group:new THREE.Group()},mobile);
  return {pane,reflect};
}

function verifyCache(mobile) {
  const {pane,reflect} = fixture(mobile);
  const lights = {sun:1,sky:1,lamp:.25};
  const weather = {sunDir:new THREE.Vector3(.06,.66,-.75)};
  const original = {};
  let target = original, calls = 0;
  const renderer = {
    shadowMap:{autoUpdate:true},
    getRenderTarget:()=>target,
    setRenderTarget:value=>{target=value;},
    render(group,camera) {
      calls++;
      assert.equal(renderer.shadowMap.autoUpdate,false);
      assert.equal(camera.matrixWorldAutoUpdate,false);
      assert.equal(target.texture,pane.uRoomMirror.value);
      assert.equal(target.texture.type,THREE.HalfFloatType);
      assert.equal(target.width,mobile ? 300 : 512);
      assert.equal(target.height,Math.round(target.width / eye.aspect));
      const [room,device] = group.children;
      assert.deepEqual([...room.geometry.attributes.finish.array.slice(0,4)],[8,6,3,2]);
      room.geometry.computeBoundingBox();
      assert.ok(Math.abs(room.geometry.boundingBox.min.y + .005)<1e-6,'grille retains its dimensions');
      assert.equal(device.geometry.attributes.finish.getW(0),4,'hidden camera still reflects');
      assert.equal(device.material.uniforms.ring,pane.uRingLight);
    },
  };
  const update = () => reflect(renderer,eye,lights,weather);
  update();
  update();
  assert.equal(calls,1,'cache unchanged view');
  pane.uRingLight.value = 1;
  update();
  lights.lamp = 5;
  update();
  assert.equal(calls,3,'reflect lighting changes');
  eye.position.x -= .018;
  eye.updateMatrixWorld();
  update();
  assert.equal(calls,4,'track moving camera');
  pane.uCameraShape.value = 2;
  const draw = renderer.render;
  renderer.render = () => {throw Error('interrupted draw');};
  assert.throws(update,/interrupted draw/);
  assert.equal(renderer.shadowMap.autoUpdate,true);
  assert.equal(target,original);
  renderer.render = draw;
  update();
  assert.equal(calls,5,'retry failed lens change');
  assert.ok(pane.uMirrorVP.value.equals(new THREE.Matrix4().multiplyMatrices(
    eye.projectionMatrix,eye.matrixWorldInverse)));
}

verifyCache(true);
verifyCache(false);
console.log('Pane reflection, room lights, tripod visibility and caching passed.');
