import assert from 'node:assert/strict';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { CITY } from '../site/experimental/src/v2/cityProjection.js';
import { districtGeometry } from '../site/experimental/src/v2/shinjukuGeometry.js';
import { canopyMap, plantAvenue } from '../site/experimental/src/v2/shinjukuPlaza.js';

// Distinct from the central plate calibration. Rays that leave the original
// photograph should still meet a building, tree crown or physical walkway.
const geometry = districtGeometry();
const mesh = new Mesh(geometry,new MeshBasicMaterial({side:DoubleSide}));
const eye = new Vector3(0,CITY.eye,CITY.pane);
const floor = CITY.eye-CITY.drop;
function first(x,y,z) {
  const ray = new Raycaster(eye,new Vector3(x,y,z).sub(eye).normalize());
  const hit = ray.intersectObject(mesh)[0];
  return {point:hit.point,kind:geometry.attributes.surface.getX(hit.face.a)};
}
const plant = first(-56,-80,-65);
assert.equal(plant.kind,13,'condenser on the nearest service roof');
assert(plant.point.y>floor+18.1);
assert.equal(first(92,14,-88).kind,10,'east lift core');
assert.equal(first(-135,-4,-43).kind,10,'west lift core');
const arcade = first(31+65*Math.SQRT1_2,floor+7.4,-106-11*Math.SQRT1_2);
assert.equal(arcade.kind,8);
assert(Math.abs(arcade.point.y-floor-7.57)<.01,'the arcade has an elevated roof');
for (let x=155; x<=184; x+=.25) {
  const {point} = first(x,-70,-228);
  assert(Math.abs(point.z+228)<6, 'skybridge must span the photo boundary');
}
for (const [x,z] of [[305,-65],[395,-125]]) {
  const {point,kind} = first(x,-85,z);
  assert.equal(kind,7,'the eastern park rises above the orthophoto');
  assert(point.y>floor+2 && point.y<floor+27);
}

// Every near crown has a trunk rooted in the same location as its ground
// occlusion texel. A tree outside this atlas must never wrap to the far edge.
const shadow = canopyMap().image;
let trees=0;
let layers=0;
plantAvenue((kind,ring,seed)=>{
  if (kind===7) {
    assert.equal(ring.length,4,'each foliage layer needs four signed texture corners');
    assert(seed>0,'a zero seed collapses the signed canopy coordinates');
    const [a,b,c] = ring.map(p => new Vector3(...p));
    const normal = b.sub(a).cross(c.sub(a)).normalize();
    assert(Math.abs(normal.dot(eye.clone().sub(a).normalize()))>.98);
    layers++;
  }
  if (kind!==14 || Math.abs(ring[0][1]-floor)>.001) return;
  const x = (ring[0][0]+ring[1][0])/2, z = (ring[0][2]+ring[1][2])/2;
  const i=Math.floor(256+2*x), j=Math.floor(470+2*z);
  if (i<0 || j<0 || i>=shadow.width || j>=shadow.height) return;
  assert.equal(shadow.data[i+j*shadow.width],255);
  trees++;
});
assert(trees>100);
assert(layers>trees*3);
console.log('Side elevations, rooftop plant, skybridge, park canopy and street grounding passed.');
