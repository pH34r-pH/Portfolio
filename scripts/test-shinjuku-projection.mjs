import assert from 'node:assert/strict';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { CITY, mapPoint, platePixel, streetPoint } from '../site/experimental/src/v2/cityProjection.js';
import { districtGeometry } from '../site/experimental/src/v2/shinjukuGeometry.js';
import { roofHeights } from '../site/experimental/src/v2/shinjukuGround.js';
import { BLOCKS } from '../site/experimental/src/v2/shinjukuBlocks.js';

const geometry = districtGeometry();
const building = new Mesh(geometry,new MeshBasicMaterial({side:DoubleSide}));
const origin = new Vector3(0,CITY.eye,CITY.pane);
function hit(x,y) {
  const ray = new Vector3(x-1024,CITY.horizon-y,-CITY.focal).normalize();
  const first = new Raycaster(origin,ray).intersectObject(building)[0];
  assert(first, 'the district enclosure must cover every ray');
  const p = first.point;
  const [u,v] = platePixel(p.toArray());
  assert(Math.hypot(x-u,y-v)<1e-5);
  return {depth:CITY.pane-p.z,kind:geometry.attributes.surface.getX(first.face.a),p};
}

assert(geometry.attributes.position.array.every(Number.isFinite));
assert(geometry.index.count<36000);
const vertex = new Vector3();
for (let i=0; i<geometry.attributes.position.count; i++) {
  assert(vertex.fromBufferAttribute(geometry.attributes.position,i).length()+4<CITY.far);
}
assert.throws(()=>streetPoint(.5,.4),RangeError);
for (const [x,y,kind,d] of [
  [519,650,3,277.5], [691,650,3,237.2], [899,650,3,270.8],
  [1201,660,4,219], [1515,650,4,184.8], [1647,660,4,190.4],
  [1144,605,2,1440], [350,1430,2,128], [1900,1140,2,226],
]) {
  const first = hit(x,y);
  assert.equal(first.kind,kind);
  assert(Math.abs(first.depth-d)<1.2, 'unexpected nearer occluder at '+x);
}

const road = hit(1000,1290);
assert.equal(road.kind,1);
assert(Math.abs(road.p.y-CITY.eye+CITY.drop)<.001);
assert(hit(1900,1140).p.y>road.p.y+20, 'the skybridge screens the road');
assert.equal(hit(382,405).kind,0, 'sky is visible between the towers');

// Positions in a pair of equal, rectilinear 1440 × 900 views. A 2.94 m
// baseline moves the spire ~2 pixels but the white tower ~17 pixels.
function disparity(point) {
  const focal = 450/Math.tan(Math.PI/8);
  const screen = x => 720+focal*(point.x-x)/(-1.46-point.z);
  return screen(-1.47)-screen(1.47);
}
const spire = disparity(hit(1144,605).p);
const tower = disparity(hit(1515,650).p);
assert(Math.abs(spire-2.22)<.04 && Math.abs(tower-17.25)<.1);

// The optical fit and shadow atlas are independently derived from the survey.
const heights = roofHeights().image;
for (const [i,left,right] of [[22,1200,1648],[40,515,901],[661,1120,1168]]) {
  const [h,...coords] = BLOCKS[i];
  const x = [], y = [];
  while (coords.length) {
    const [east,north] = coords.splice(0,2);
    x.push(east);
    y.push(north);
  }
  const projected = x.map((e,j)=>platePixel(mapPoint(e,y[j],h))[0]);
  assert(Math.abs(Math.min(...projected)-left)<2 && Math.abs(Math.max(...projected)-right)<2);
  if (i===661) continue;
  const texel = a => Math.floor((.5+a.reduce((s,n)=>s+n,0)/a.length/1600)*heights.width);
  assert.equal(heights.data[texel(y)*heights.width+texel(x)],Math.round(h));
}
console.log('Occlusion, stereo disparity, road datum, roof shadows and plate registration passed.');
