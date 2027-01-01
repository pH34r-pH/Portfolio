import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { carving, hoteiDisplay, HOTEI } from '../site/experimental/src/v2/hotei.js';
import { furniture } from '../site/experimental/src/v2/roomNavigation.js';
import { DESK_Y } from '../site/experimental/src/v2/deskBuilder.js';

const path=new URL('../site/experimental/assets/hotei.bin',import.meta.url);
const bytes=gunzipSync(await readFile(path));
const data=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
assert.throws(()=>carving(data.slice(0,32)),/Invalid Hotei mesh/);
const geometry=carving(data);
const {position,normal,color}=geometry.attributes;
assert.ok(geometry.index.array.every(i=>i<position.count));
assert.ok(geometry.index.count >= 3*125000 && bytes.length < 1330000, 'retain carved detail within the 16-bit mesh budget');
assert.ok(position.count<65536 && normal.count===position.count && color.count===position.count);
assert.ok(color.normalized && color.array.some(x=>x<130) && color.array.some(x=>x>200));
assert.ok(normal.array.every(Number.isFinite));
// The slope distribution stays in object space as the camera orbits.
const slopes=geometry.attributes.uv;
assert.equal(slopes.count,position.count);
assert.ok(slopes.array.every(Number.isFinite));
let polished=0,folds=0;
for(let i=0;i<slopes.count;i++){
  assert.ok(slopes.getY(i)>.0099);
  assert.ok(slopes.getX(i)>=0 && slopes.getX(i)<=1);
  if(slopes.getX(i)<.01)polished++;
  if(slopes.getX(i)>.08)folds++;
}
assert.ok(polished>500 && folds>500,'smooth cheeks and carved folds are distinct');
const stand=hoteiDisplay(geometry,DESK_Y);
stand.updateMatrixWorld();
const figure=stand.getObjectByName('Laughing Buddha');
const slab=stand.getObjectByName('Lacquered display slab');
const feet=stand.getObjectByName('Three turned ball feet');
const bounds=o=>new THREE.Box3().setFromObject(o,true);
const near=(x,y)=>assert.ok(Math.abs(x-y)<.00005,`${x} vs ${y}`);
near(bounds(figure).min.y,bounds(slab).max.y);
near(bounds(figure).max.y-bounds(figure).min.y,.198);
assert.equal(feet.count,3);
assert.equal(slab.geometry.attributes.uv.getX(0),-2,'the top lacquer accounts for the carving above it');
assert.equal(feet.geometry.attributes.uv.getX(0),-1);
assert.equal(figure.material.userData.rosewood,true);
const finish={...THREE.ShaderLib.physical,uniforms:{}};
figure.material.onBeforeCompile(finish);
assert.match(finish.vertexShader,/vCarvingSlopes=uv/);
assert.match(finish.fragmentShader,/material.clearcoatRoughness=max/);
const triangle=[];
for(let i=0;i<feet.count;i++){
  const m=new THREE.Matrix4();
  feet.getMatrixAt(i,m);
  const p=new THREE.Vector3().setFromMatrixPosition(m);
  const radius=feet.geometry.parameters.radius;
  near(p.y,radius);
  near(p.y+radius,HOTEI.seat-.012+.002);
  triangle.push(new THREE.Vector3(p.x,0,p.z));
}
assert.ok(new THREE.Triangle(...triangle).containsPoint(new THREE.Vector3()));
const box=bounds(stand);
assert.ok(box.min.x>.50 && box.max.x<.765 && box.min.z>-.98 && box.max.z<-.74);
assert.ok(furniture.some(([l,r,b,f,top,bottom])=>l<=box.min.x && r>=box.max.x &&
  b<=box.min.z && f>=box.max.z && top>=box.max.y && bottom<=box.min.y+.00001));
for(const part of [slab,feet,figure]) assert.ok(part.castShadow && part.receiveShadow);
console.log('Hotei mesh, rosewood occlusion, mount, tripod stability and camera clearance passed.');
