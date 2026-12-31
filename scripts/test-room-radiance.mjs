import assert from 'node:assert/strict';
import * as THREE from 'three';
import { roomOutput, shadingScale } from '../site/experimental/src/v2/roomGPU.js';
import { cameraResolve } from '../site/experimental/src/v2/roomResolve.js';
import { newLight, roomRadiance } from '../site/experimental/src/v2/roomRadiance.js';
import { createFeedClock } from '../site/experimental/src/v2/cameraFeed.js';

const display={width:2160,height:3840}, samples={width:1080,height:1920};
assert.deepEqual(roomOutput(samples,display,8192),[2160,3840]);
assert.deepEqual(roomOutput(samples,display,2048),[1152,2048]);
assert.deepEqual(roomOutput(display,samples,4096),[2160,3840]);
for(const value of ['', '?shading=1.5','?shading=0','?shading=NaN','?shading=0.49']) {
  assert.equal(shadingScale(value),1);
}
assert.equal(shadingScale('?shading=.65'),.65);

// A clock seen at an angle has linear inverse depth. Each output ray
// should recover the same local plane, including at jittered 2/3 scale.
const receiver = cameraResolve('', true, 4, 'f.tone.zw');
assert.match(receiver, /pitch=f.output.xy\/vec2f\(textureDimensions\(depth\)\)/);
assert.match(receiver, /slope\(c,vec2f\(pitch.x,0.\),z\)/);
for (const scale of [1, 2/3, .625, .5]) {
  const pitch = 1 / scale;
  for (const shift of [-.375, .125, 0]) {
    const sample = x => 1 / (1.6 + .002 * Math.floor(x * scale + shift));
    for (let x = 100.5; x < 162; x++) {
      const z = sample(x);
      const gradient = z * (1 - z / sample(x + pitch)) / pitch;
      const offset = Math.round(23 / pitch) * pitch;
      assert.ok(Math.abs(z / (1 - gradient * offset / z) - sample(x + offset)) < 1e-10);
    }
  }
}

const clock=createFeedClock();
assert.ok(clock(0,30));
assert.ok(!clock.ready(14,30));
assert.ok(clock.ready(15,30,true));
assert.ok(clock.ready(34,30));
assert.ok(clock.ready(34,30),'Preflight cannot consume the next exposure');
assert.ok(clock(34,30));
assert.ok(!clock.ready(34,30));

const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera(45,1,.1,45);
const sun=new THREE.DirectionalLight();
const wall=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial());
const top=wall.clone(),glass=wall.clone();
glass.material=glass.material.clone();
glass.material.transparent=true;
const room=new THREE.Group();
room.add(wall,glass);
scene.add(sun,room,top);
wall.layers.enable(3);
const output={width:960,height:620};
let target=output, throwOnRecord=false;
const renderer={
  shadowMap:{autoUpdate:false,needsUpdate:false},
  getRenderTarget(){return target;},
  setRenderTarget(t){target=t;},
  render(current,eye){
    assert.equal(current,scene);
    assert.ok(sun.layers.test(eye.layers));
    assert.ok(wall.layers.test(eye.layers));
    assert.ok(!glass.layers.test(eye.layers));
    assert.ok(target.depthTexture);
    assert.equal(target.texture.type,THREE.HalfFloatType);
    if(throwOnRecord)throw new Error('Injected capture fault');
  },
};
const stats={};
const desk={deskGroup:top,zabuton:new THREE.Group()};
const record=roomRadiance({office:{room,architecture:[wall,glass]},desk,scene,renderer,plan:{mobile:true}},stats);
const light={hour:14,sky:.6,sun:2,ring:0,lamp:.08,key:'a',parked:false};
assert.ok(!newLight(light,{...light,sun:2.002}));
for (const k of ['key','sun','lamp','ring','hour','sky','environment']) {
  assert.ok(newLight(light,{...light,[k]:4}),k);
}
const quad=scene.getObjectByName('Room | retained illumination');
function intact() {
  assert.equal(target,output);
  assert.equal(camera.layers.mask,1);
  assert.equal(sun.layers.mask,1);
  assert.equal(wall.layers.mask,9);
  assert.equal(top.layers.mask,1);
  assert.ok(!quad.visible);
}
function render() {
  assert.equal(wall.layers.test(camera.layers),!quad.visible);
  assert.equal(top.layers.test(camera.layers),!quad.visible || !light.parked);
  assert.ok(glass.layers.test(camera.layers));
}
function next(n=1){
  for(let i=0;i<n;i++) {
    record.capture(camera,light,render);
    intact();
  }
}
next(6);
assert.deepEqual(stats,{bakes:1,reused:2});
light.parked=true;
next(4);
assert.equal(stats.bakes,2);
assert.throws(()=>record.capture(camera,light,()=>{throw new Error('After apply');}),/After apply/);
intact();
camera.position.x+=.1;
camera.updateMatrixWorld();
next(3);
throwOnRecord=true;
assert.throws(()=>next(),/Injected capture fault/);
intact();
throwOnRecord=false;
next();
renderer.shadowMap.needsUpdate=true;
next(6);
assert.equal(stats.bakes,3);
renderer.shadowMap.needsUpdate=false;
next(4);
assert.equal(stats.bakes,4);
output.width=2160;output.height=3840;
next(5);
assert.equal(stats.bakes,4);
record.release();
record.dispose();
assert.equal(quad.parent,null);
console.log('Room visibility sizes, feed pacing, radiance reuse, fault recovery and shadow guards passed.');
