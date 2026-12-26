// Run with node scripts/test-native-mirror.mjs. No graphics adapter needed.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createMirror, paneBounds, reflectedView } from '../site/experimental/src/v2/nativeMirror.js';
import { rainField } from '../site/experimental/src/v2/nativeRain.js';
import { mirrorCrop, captureSchedule } from '../site/experimental/src/v2/mirrorProjection.js';

const glass=new THREE.Mesh(new THREE.PlaneGeometry(3.58,2.77));
const z=-1.825;
glass.position.set(0,1.475,z);
glass.updateMatrixWorld();
const camera=new THREE.PerspectiveCamera(45,1.6,.02,100);
function look(x,y,z) {
  camera.lookAt(x,y,z);
  camera.updateMatrixWorld();
  return new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
}
camera.position.set(.24,1.475,1.2);
const vp=look(0,1.475,z);
const bounds=paneBounds(glass,vp);
assert.ok(bounds.containsPoint(new THREE.Vector2(.5,.5)));
assert.ok(bounds.min.x>0 && bounds.max.x<1);
const full=new THREE.Box2(new THREE.Vector2(),new THREE.Vector2(1,1));
const tight=new THREE.Box2(new THREE.Vector2(.2,.3),new THREE.Vector2(.4,.55));
const limited={mobile:true,constrained:true};
const low=mirrorCrop(full,680,1472,limited,.54);
const high=mirrorCrop(full,680,1472,limited,1,low);
assert.ok(high.w*high.h<=524288 && high.w*high.h>low.w*low.h);
assert.equal(mirrorCrop(full,680,1472,limited,1,high).w,high.w);
const native=mirrorCrop(full,3840,2160,{mobile:false},1);
assert.equal(native.w,3840);
assert.equal(native.h,2160);
const compact=mirrorCrop(tight,1440,900,{mobile:false},1);
assert.ok(compact.w*compact.h<1440*900*.12);
for(const point of [tight.min,tight.max]){
  const edge=new THREE.Vector3(2*point.x-1,1-2*point.y,0).applyMatrix4(compact.matrix);
  assert.ok(Math.abs(edge.x)<1 && Math.abs(edge.y)<1,'Crop lost a corner');
}
const rate=captureSchedule({mobile:false});
for(let i=0;i<60;i++)rate(i*1000/120);
assert.equal(rate(500).hz,60);
for(let i=1;i<60;i++)rate(500+i*1000/60);
assert.equal(rate(1500).hz,30);

// A real point seen in the reflected eye must land at the same pixel
// as the place where its virtual image ray pierces the pane.
const p=new THREE.Vector3(-.74,.66,.82);
const reflected=camera.projectionMatrix.clone().multiply(reflectedView(camera,z));
const virtual=p.clone().setZ(2*z-p.z);
const intersection=camera.position.clone().lerp(virtual,(z-camera.position.z)/(virtual.z-camera.position.z));
const delta=p.clone().applyMatrix4(reflected).sub(intersection.applyMatrix4(vp));
assert.ok(Math.hypot(delta.x,delta.y)<1e-10);
assert.equal(paneBounds(glass,look(.24,1.475,5)),null);
// The near plane cuts through the glass when walking alongside it.
camera.position.set(0,1.475,z+.12);
const edge=paneBounds(glass,look(1,1.475,z+.12));
assert.ok(edge && edge.min.x>=-1e-8 && edge.max.x<=1+1e-8 && edge.max.x>edge.min.x);

globalThis.GPUBufferUsage={UNIFORM:1,COPY_DST:2};
globalThis.GPUTextureUsage={RENDER_ATTACHMENT:1,TEXTURE_BINDING:2,COPY_DST:4};
let destroyed=0,written,uploads=0;
const device={
  createBuffer:()=>({}),createBindGroup:()=>({}),createSampler:()=>({}),
  createTexture:()=>({createView:()=>({}),destroy(){destroyed++;}}),
  queue:{writeBuffer(buffer,offset,data){written=data;},writeTexture(){uploads++;}},
};
const weather={uCameraShape:{value:1},uRainAmt:{value:0},uFilm:{value:0}};
const options={office:{windowGlass:glass,windowGlassUniforms:weather},
  plan:{mobile:true},scene:new THREE.Scene()};
const words=new Float32Array(184),stats={};
words.set([.1,.8,.2,1.5,680,1472],92);
words.set([.2,.4,.7,.3],112);
const mirror=createMirror(device,{},options,[],words,stats);
let passes=0;
const encoder={beginRenderPass(){
  passes++;
  return {setScissorRect(){},setBindGroup(){},setPipeline(){},end(){}};
}};
function prepare(now) {
  const frame=mirror.prepare(camera,{now,time:now*.001});
  mirror.draw(encoder,{},{},frame);
  return frame;
}
camera.aspect=.46;
camera.updateProjectionMatrix();
camera.position.set(0,1.475,1.2);
look(0,1.475,z);
const frame=prepare(1);
assert.ok(frame.capture && frame.frustum.containsPoint(new THREE.Vector3(0,1.475,1)));
assert.ok(Math.abs(written[82]-(2*z-camera.position.z))<1e-6);
assert.equal(words[82],0);
assert.deepEqual(written.slice(92,96),words.slice(92,96));
assert.deepEqual(written.slice(112,116),words.slice(112,116));
assert.ok(written[97]>672 && written[97]<=1472);
assert.ok(written[96]<=680);
assert.equal(frame.previous.length,24);
assert.ok(frame.rect[2]<=written[96] && frame.rect[3]<=written[97]);
assert.equal(prepare(18).capture,false);
camera.position.x+=.008;
camera.updateMatrixWorld();
assert.equal(prepare(18.1).previous[16],1,'Moving eye needs depth reprojection');
camera.position.x-=.008;
camera.updateMatrixWorld();
assert.equal(passes,1);
assert.equal(uploads,0);
weather.uRainAmt.value=weather.uFilm.value=1;
words[95]=3;
assert.ok(prepare(19).capture);
assert.ok(prepare(112).capture);
assert.equal(uploads,2);
look(.65,1.475,z);
assert.ok(prepare(113).capture);
assert.equal(uploads,2);
weather.uRainAmt.value=weather.uFilm.value=0;
look(0,1.475,4);
assert.equal(prepare(114),null);
look(.14,1.475,z);
assert.ok(prepare(115).capture);
words.set([1440,800],96);
camera.aspect=1.8;
camera.updateProjectionMatrix();
assert.ok(prepare(116).capture);
assert.ok(written[96]>672 && written[96]<=1440);
assert.equal(destroyed,2);
mirror.release();
mirror.release();
assert.equal(destroyed,5);
assert.ok(prepare(117).capture);
mirror.release();
assert.equal(destroyed,8);
assert.equal(uploads,2);
assert.equal(passes,stats.mirrorFrames);
const field=rainField();
field.start(50,15,.23);
field.step(0);
assert.equal(field.runners[0].y,15);
field.start(50,15.4,.74);
field.step(0);
assert.equal(field.runners.length,1);
assert.ok(field.runners[0].mass>.9);
field.step(0);
assert.ok(field.runners[0].y<15);
const trail=4*(50+15*128)+1;
assert.ok(field.data[trail]>0);
for(let i=0;i<100;i++) field.step(0);
assert.equal(field.runners.length,0);
assert.equal(field.data[trail],0);
console.log('Native window projection, cache, resize, rain transport and drying checks passed.');
