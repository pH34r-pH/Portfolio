import assert from 'node:assert/strict';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { CITY } from '../site/experimental/src/v2/cityProjection.js';
import { districtGeometry } from '../site/experimental/src/v2/shinjukuGeometry.js';
import { canopyMap, plantAvenue } from '../site/experimental/src/v2/shinjukuPlaza.js';
import { surfaces } from '../site/experimental/src/v2/shinjukuSurfaces.js';
import { distanceEffects } from '../site/experimental/src/v2/shinjukuDistance.js';
import { airSpread, extinction } from '../site/experimental/src/v2/shinjukuAir.js';
import { WEATHER_PRESETS } from '../site/experimental/src/v2/weatherSystem.js';
import { skyWGSL } from '../site/experimental/src/v2/nativeSky.js';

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

// Numerically integrate the resolved blind, lamp and ceiling strip over
// a pane. When the same suite is smaller than a pixel its mean emitted
// radiance should be independent of where the pixel centre falls.
function smooth(a,b,x) {
  const t = Math.max(0,Math.min(1,(x-a)/(b-a)));
  return t*t*(3-2*t);
}
function paneAverage(level) {
  const n = 256, spread = .19+.46*level, bulb = .36+2.4*level;
  let sum = 0, width = 0;
  for (let i=0; i<n; i++) {
    const x = (i+.5)/n;
    width += smooth(.02,.22,Math.min(x,1-x))/n;
  }
  for (let j=0; j<n; j++) {
    const y = (j+.5)/n;
    const strip = width*(1-smooth(.035,.125,Math.abs(y-(.26+.15*level))));
    for (let k=0; k<n; k++) {
      const shade = smooth(.22,.77,(k+.5)/n+.28*(y-.5));
      sum += spread*(.14+.86*shade)+bulb*strip*shade*shade;
    }
  }
  return sum/(n*n);
}
assert.match(surfaces,/float stripArea = \.16\*\.76/);
for (const level of [0,.25,.5,.75,1]) {
  const mean = (.19+.46*level)*(.14+.86*.505)
    + (.36+2.4*level)*.16*.76*(.505-.55*9/70+.28*(.26+.15*level-.5));
  assert(Math.abs(mean-paneAverage(level))<.00001);
}

// Vertical field of view sets the angular size of a pixel at the horizon.
// A large sensor resolves part of the first horizon row even through
// clear air, while mist and a small reflection probe lose the fine lamps.
const [law, limit, half] = airSpread.match(/return ([\d.]+)\*pathLength\/\(([\d.]+)\+pathLength\);/);
assert.ok(skyWGSL.includes(law),'The native and fallback paths must filter the same sky');
const density = id => extinction(WEATHER_PRESETS.find(p=>p.id===id));
function angle(distance, weather) {
  const opticalDepth = distance*density(weather);
  return Number(limit)*opticalDepth/(Number(half)+opticalDepth);
}
assert(angle(120,'clear')*CITY.focal<.5,'Nearest towers retain their facades');
assert(angle(1500,'clear')*CITY.focal>1.2,'Fine distant details reach a coarser mip');
assert(angle(120,'rain')>angle(120,'clear'));
const rows = [...distanceEffects.matchAll(/horizonRow\(viewArc,(\d+)\./g)].map(m=>+m[1]);
function floorDetail(height,fov,distance,weather='clear') {
  const pitch = 2*Math.tan(fov*Math.PI/360)/height;
  return 1-smooth(.35,1,distance*Math.hypot(pitch,angle(distance,weather))*.27);
}
assert.equal(rows.length,4);
assert(rows.every(d=>floorDetail(192,126,d)===0));
const sharpest = floorDetail(3840,70,rows[0]);
assert(sharpest>.15 && sharpest<.7);
assert(floorDetail(3840,70,rows[0],'fog')<.01);
assert.equal(floorDetail(3840,70,rows.at(-1)),0);
const partial = floorDetail(1471,78.74,rows[0]);
assert(partial>0 && partial<sharpest);

// Integrate the two filtered lobes, including the finite cutoff, against
// the flux of the unfiltered lamp. Exercise the broad footprint of the
// reflection probe as well as a nearly resolved and an oblique lamp.
const markers = [...surfaces.matchAll(/beacon\(px-vec2\((\d+)\.,(\d+)\./g)];
assert.equal(markers.length,14);
assert(markers.every(([,x,y])=>x<CITY.width && +y>=19 && +y<=660));
const [,peak,core,glow,halo] = surfaces.match(/energy = vec2\(([\d.]+)\/([\d.]+),([\d.]+)\/([\d.]+)\)/).map(Number);
const cutoff = +surfaces.match(/if \(halo>=([\d.]+)\)/)[1];
function integrateBeacon(w,h) {
  const kernel = a=>[1/(1/a+w*w/6),1/(1/a+h*h/6)];
  const [cx,cy] = kernel(core), [hx,hy] = kernel(halo);
  const dx = Math.sqrt(cutoff/hx)/64, dy = Math.sqrt(cutoff/hy)/64;
  let flux = 0;
  for (let i=-64; i<64; i++) {
    const x2 = ((i+.5)*dx)**2;
    for (let j=-64; j<64; j++) {
      const y2 = ((j+.5)*dy)**2;
      if (x2*hx+y2*hy>=cutoff) continue;
      flux += peak/core*Math.sqrt(cx*cy)*Math.exp(-x2*cx-y2*cy)
        + glow/halo*Math.sqrt(hx*hy)*Math.exp(-x2*hx-y2*hy);
    }
  }
  return flux*dx*dy;
}
for (const [w,h] of [[1,1],[4,9],[20,25]]) {
  const reference = Math.PI*(3.8/.33+.19/.027);
  assert(Math.abs(integrateBeacon(w,h)/reference-1)<1e-6);
}
console.log('Pane radiance, horizon footprint and beacon filtering passed.');
