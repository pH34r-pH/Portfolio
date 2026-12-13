import assert from 'node:assert/strict';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { createFeedClock, profiles, rasterSize, sceneTime, focusField } from '../site/experimental/src/v2/cameraFeed.js';
import { aimFrame, displayPoint, projectFrame, rememberLens, sourcePoint } from '../site/experimental/src/v2/feedLens.js';
import { createCameraPostPass } from '../site/experimental/src/v2/cameraPost.js';
import { meterReadings } from '../site/experimental/src/v2/cameraMeter.js';
import { prepareMaterials } from '../site/experimental/src/v2/prepareMaterials.js';

for (const hz of [24,30,60,90,100,120,144,240]) {
  const due = createFeedClock();
  let captures = 0;
  for (let n=0;n<hz*10;n++) {
    if (due(n*1000/hz,30,n===0)) captures++;
  }
  assert.equal(captures,Math.min(30,hz)*10);
  assert(due(11000,30));
  assert(!due(11004,30),'no catch-up after sleep');
  assert(due(11004,30,true),'resize presents immediately');
  assert(due(11006,0));
}
assert.deepEqual(rasterSize(3840,2160,profiles[0]),[1280,720]);
assert.deepEqual(rasterSize(2160,3840,profiles[1]),[1080,1920]);
assert.deepEqual(rasterSize(645,1398,profiles[0]),[590,1280]);
assert.deepEqual(rasterSize(430,932,profiles[0]),[430,932]);
assert.deepEqual(rasterSize(645,1398,profiles[2]),[645,1398]);
assert.equal(sceneTime(25.5,false),'01:30:00 MANUAL');
assert.equal(sceneTime(-1/3600,true),'23:59:59 LOCAL');
assert.equal(focusField(45,.3,2),45);
assert(focusField(45,.28,0)<focusField(45,20,0));

const samples = new Uint8ClampedArray(1024);
assert.equal(meterReadings(samples).red,1);
samples.set([105,110,180,70]);
assert(Math.abs(meterReadings(samples).blue-1)<.01);
for (let i=4;i<samples.length;i+=4) samples.copyWithin(i,0,4);
const wb = meterReadings(samples);
assert(wb.red<1 && wb.blue>1 && wb.red>.9 && wb.blue<1.1);

const camera = new THREE.PerspectiveCamera(56,1.6,.02,800);
const ray = new THREE.Raycaster();
const subject = new THREE.Vector3(.36,-.5,-1.4);
for (const {barrel} of profiles) {
  for (let i=-10;i<=10;i++) {
    const point = new THREE.Vector2(i/10,.75);
    const source = sourcePoint(point.clone(),barrel);
    assert(displayPoint(source,barrel).distanceTo(point)<1e-7);
  }
  camera.position.set(0,0,0);
  camera.updateMatrixWorld();
  rememberLens(camera,barrel);
  const pointer = projectFrame(subject.clone(),camera);
  camera.position.set(.7,.2,.15);
  camera.updateMatrixWorld();
  aimFrame(ray,pointer,camera);
  assert(ray.ray.distanceToPoint(subject)<1e-7,'picking uses the displayed exposure');
}

// Verify both the temporal transform and the prior HDR target after swapping.
const post = createCameraPostPass(new THREE.Texture(),new THREE.DepthTexture(32,16),32,16);
const u = post.uniforms;
const history = post.temporal;
history.trackMotion=true;
u.uLiveFeed.value=1;
let target={width:32,height:16};
const fake={getRenderTarget:()=>target,setRenderTarget:v=>{target=v;},render(){}};
function step(dt=1/60) {
  camera.updateMatrixWorld();
  history.render(fake,null,camera,dt);
}
step();
step();
const prior=u.uSceneTex.value;
step();
assert(u.uSubjectExposure.value>0);
assert.equal(u.uPrior.value,prior);
assert.notEqual(u.uPrior.value,u.uSceneTex.value);
const old=subject.clone().project(camera);
camera.position.x+=.036;
camera.rotation.y+=.011;
step();
assert(history.active && u.uShutter.value===1);
assert.equal(u.uSubjectExposure.value,0);
const back=subject.clone().project(camera).applyMatrix4(u.uPreviousClip.value);
assert(back.distanceTo(old)<1e-9);
camera.position.x+=1;
step();
assert(!history.active && !u.uShutter.value);
step();
step(.25);
assert(!history.active);
// Hold the first compilation open to make sure it cannot starve the room
// when a user leaves the desk immediately, or start a toy while walking.
const scene=new THREE.Scene(), room=new THREE.Group(), tripod=new THREE.Group();
scene.add(room,tripod);
tripod.visible=false;
const fixture=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial());
tripod.add(fixture);
for (let i=0;i<13;i++) room.add(new THREE.Mesh(fixture.geometry,new THREE.MeshStandardMaterial()));
const jobs=[];
const compiler={
  extensions:{has:()=>true},
  compileAsync:object=>{jobs.push(object);return new Promise(()=>{});},
};
const hero={ferroMesh:new THREE.Mesh(),incense:{group:new THREE.Group()}};
const prepare=prepareMaterials(compiler,scene,camera,hero,{room,tripod});
prepare(true);
for(let i=0;i<9;i++) prepare(false);
assert.equal(jobs.length,3);
assert.equal(jobs[0],hero.ferroMesh);
assert.equal(jobs[1].children[0].material,fixture.material);
assert.equal(fixture.parent,tripod);
assert(!tripod.visible);
console.log('Camera timing, metering, lens, picking, shutter, history and room preparation passed.');
