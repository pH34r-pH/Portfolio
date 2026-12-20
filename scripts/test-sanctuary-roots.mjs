import assert from 'node:assert/strict';
import * as THREE from 'three';
import { potDisplay, soilHeight } from '../site/experimental/src/v2/domotoPot.js';
import { rootWGSL } from '../site/experimental/src/v2/domotoRoots.js';

const [,,soil]=await potDisplay({granite:{}},()=>{});
const feeder=soil.getObjectByName('Domoto | feeder roots');
const parent=soil.geometry.attributes;
const {position,uv,normal,aTreeAmbient}=feeder.geometry.attributes;
assert.equal(soil.material,feeder.material);
assert.equal(parent.position.count,35248,'Baked terrain vertex order has a fixed extent');
assert.equal(soil.geometry.index.count,134595);
assert.equal(position.count,aTreeAmbient.count);
assert.ok(aTreeAmbient.normalized);
assert.ok(feeder.geometry.index.count/3 < 2400);

// Check that each collar actually starts inside a ring in the parent.
// Measured in the pot frame before the common rotation is applied.
function collar(first) {
  const centre=new THREE.Vector3();
  for (let i=0;i<6;i++) centre.add(new THREE.Vector3().fromBufferAttribute(position,first+i));
  centre.divideScalar(6);
  const p=parent.position;
  for (let i=0; i<p.count; i++) {
    if (parent.uv.getX(i)<=1.5) continue;
    if (Math.hypot(p.getX(i)-centre.x,p.getZ(i)-centre.z)>1e-6) continue;
    assert.ok(centre.y < p.getY(i));
    assert.ok(centre.y > Math.max(p.getY(i-4),p.getY(i+4)));
    return;
  }
  assert.fail('Detached lateral root');
}

function buried(end) {
  for (let i=end-7;i<end;i++) {
    const y=soilHeight(position.getX(i)+1.32,position.getZ(i)+.78);
    assert.ok(position.getY(i)<y-.001,'Exposed cut end');
  }
}

let forks=0;
for (let i=0; i<position.count; i+=7) {
  if (!i || uv.getX(i+3)-uv.getX(i-4)>.02) {
    collar(i);
    if (i) buried(i);
    forks++;
  }
  const a=new THREE.Vector3().fromBufferAttribute(position,i);
  assert.ok(a.distanceTo(new THREE.Vector3().fromBufferAttribute(position,i+6))<1e-6);
  for (let j=i;j<i+7;j++) assert.ok(new THREE.Vector3().fromBufferAttribute(normal,j).length()>.999);
}
buried(position.count);
assert.equal(forks,12);
for (const geo of [soil.geometry,feeder.geometry]) {
  const tex=geo.attributes.uv, ix=geo.index.array;
  for (let i=0;i<ix.length;i+=3) {
    const a=ix[i],b=ix[i+1],c=ix[i+2];
    if (tex.getX(a)<=1.5) continue;
    assert.ok(tex.getX(b)>1.5 && tex.getX(c)>1.5);
    const area=(tex.getX(b)-tex.getX(a))*(tex.getY(c)-tex.getY(a))-
      (tex.getY(b)-tex.getY(a))*(tex.getX(c)-tex.getX(a));
    assert.ok(area>1e-9,'Folded or collapsed fibre chart');
  }
}
const shader={...THREE.ShaderLib.standard,uniforms:{}};
soil.material.onBeforeCompile(shader);
assert.match(shader.fragmentShader,/rootSkin\(soilPosition/);
assert.match(rootWGSL,/bump\(n,world,relief\)/);
console.log('PASS attached root collars, buried tips, filtered relief and continuous fibre direction');
