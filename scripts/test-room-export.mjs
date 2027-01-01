// Offline tests. No browser, scene cache or source scans needed.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { flatten } from './room-export.mjs';

function fixture() {
  const geo = new THREE.PlaneGeometry(.02, .02);
  const pixel = new THREE.DataTexture(new Uint8Array([128,64,32,255]), 1, 1);
  pixel.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshStandardMaterial({map:pixel});
  const mesh = new THREE.InstancedMesh(geo,material,401);
  const matrix = new THREE.Matrix4();
  for (let i=0;i<mesh.count;i++) {
    mesh.setMatrixAt(i,matrix.makeTranslation(i,0,0));
    mesh.setColorAt(i,new THREE.Color(i === 400 ? .25 : 1,1,1));
  }
  geo.setDrawRange(3,Infinity);
  const root = new THREE.Group();
  root.add(mesh);
  const {out} = flatten([root,mesh]);
  assert.equal(out.kind.length,401,'Export all instances once and respect the active index range');
  assert.ok(Math.abs(out.albedo[0] - .21586) < 1e-5,'Decode sRGB before accumulating light');
  assert.equal(out.albedo.at(-3),out.albedo[0]*.25,'Apply the last instance colour in linear space');
  assert.ok(Math.abs(out.points.at(-3)-400) < .02);
  mesh.visible = false;
  assert.equal(flatten([root]).out.kind.length,0);
}

function plants(sprig) {
  const geo = new THREE.PlaneGeometry(.1,.1);
  const metadata = new THREE.Float32BufferAttribute(Array(4).fill([.95,.9,0]).flat(),3);
  geo.setAttribute('color',metadata);
  const variation = values => new THREE.InstancedBufferAttribute(new Float32Array(values),1);
  const hue = sprig ? 'aSprigHue' : 'aTuftHue';
  geo.setAttribute(hue,variation([0,1]));
  if (sprig) {
    geo.setAttribute('aSprigSeed',variation([.42,.37]));
    geo.setAttribute('aBlade',new THREE.Float32BufferAttribute(Array(8).fill(.5),2));
  }
  const mesh = new THREE.InstancedMesh(geo,new THREE.ShaderMaterial(),2);
  mesh.setMatrixAt(1,new THREE.Matrix4().makeTranslation(2,0,0));
  const {out} = flatten([mesh]);
  assert.equal(out.kind.length,4,'Both generations of foliage cast and return light');
  assert.ok(out.points.every(Number.isFinite) && out.points.at(-3)>1.9);
  assert.ok(out.points[0]!==geo.attributes.position.getX(0),'Leaf shape includes the local bend');
  assert.ok(out.emission.every(x=>x===0));
  assert.ok(out.albedo[1]>out.albedo[0] && out.albedo[1]<.3,'Decode growth into leaf pigment');
  assert.notEqual(out.albedo[0],out.albedo[6],'Hue varies between instances');
  geo.deleteAttribute(hue);
  assert.equal(flatten([mesh]).out.kind.length,0,'Other shader overlays remain excluded');
}
fixture();
plants(true);
plants(false);
console.log('Full instance ranges, linear pigment, static leaf shapes and canopy colour passed');
