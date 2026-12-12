import { CITY, platePixel } from './cityProjection.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

const grade = CITY.eye-CITY.drop;

// Axes along and across the avenue, centred on the T intersection in
// the 2018 orthophoto. These roads run under the edge of the 2016 view.
function avenue(u,v,h=0) {
  return [31+(u-v)*Math.SQRT1_2,grade+h,-106+(u+v)*Math.SQRT1_2];
}

export const plazaLanes = [-5.3,-1.88,1.88,5.3].map((v,i) => {
  const start = v<0 ? -94 : 63, stop = -31-start;
  return [...platePixel(avenue(start,v)),...platePixel(avenue(stop,v)),[8.7,11.3,10.6,8.4][i],5];
});

export function avenueApproach(i) {
  return new THREE.Vector3(...avenue([-5.4,-1.8,1.8,5.4][i],-16.7));
}

export function parkedCars(uniforms, actors) {
  const bays = [[-1,1,2,4,5,8,9,10],[0,1,3,4,6,7,8,10,11]];
  const colors = [0x707886,0xeadfda,0x20212c,0x36526c,0x8c2223,0xb0aa9e];
  const mesh = actors(bays.flat().length,false,uniforms,true);
  const car = new THREE.Object3D();
  let index = 0;
  for (const [row,spaces] of bays.entries()) {
    for (const slot of spaces) {
      const n = index*18.7;
      car.position.fromArray(avenue(slot*2.6+.09*Math.sin(n),24+12*row+.16*Math.cos(n)));
      car.rotation.y = Math.PI*(slot%4===0 ? .25 : 1.25) + .04*Math.cos(n);
      car.scale.set(.95+.12*Math.sin(n),1+.13*Math.cos(n),.97);
      car.updateMatrix();
      mesh.setMatrixAt(index,car.matrix);
      mesh.setColorAt(index,new THREE.Color(colors[(index+slot+2)%colors.length]));
      mesh.geometry.attributes.street.setXYZ(index++,1,.31,0);
    }
  }
  mesh.name = 'Shinjuku parking court';
  mesh.frustumCulled = true;
  mesh.computeBoundingSphere();
  return mesh;
}

// Broken rows of crowns hide the flat edges of the aerial image. A small
// irregular shell allows the trees to parallax in front of the pavement.
function layout(plant) {
  let seed = 2460;
  function rand() { return (seed = seed*16807%2147483647)/2147483647; }
  function tree(u,v) {
    plant(u,v,2.55+1.95*rand(),rand());
  }
  for (let u=-88; u<77; u+=5.1+rand()*3.8) {
    tree(u,11+rand()*2.);
    if (Math.abs(u)>15) tree(u,-11-rand()*1.4);
  }
  for (let v=-21; v> -89; v-=5.8+rand()*2.6) {
    tree(-12-rand()*2,v);
    tree(12+rand()*1.4,v);
  }
  for (let u=-24; u<41; u+=4.7+rand()*2.) tree(u,45+rand()*5.);
  for (let i=0; i<45; i++) tree(-19-37*rand(),23+40*rand());
  for (let i=0; i<19; i++) tree(38+10*rand(),25+60*rand());
}

export function plantAvenue(face) {
  layout((u,v,radius,seed)=>{
    const h = 3.3+.84*radius+seed;
    const top = avenue(u,v,h+2.7);
    const rim = Array.from({length:12},(_,i)=>{
      const a = Math.PI*i/6;
      const r = radius*(.96+.18*Math.sin(i*37.3+seed*63.));
      return avenue(u+r*Math.cos(a),v+r*Math.sin(a),h+.56*Math.sin(i*7.8));
    });
    for (let i=0; i<rim.length; i++) {
      face(7,[rim[i],top,rim[(i+1)%rim.length]],top[0],top[2]);
    }
  });
}

// Ground contact and soft projected shadows from the exact same crowns.
export function canopyMap() {
  const bytes = new Uint8Array(512*512);
  layout((u,v,r)=>{
    const [x,,z] = avenue(u,v);
    const ix = 256+2*x, iz = 470+2*z;
    for (let i=Math.floor(ix-17); i<=ix+17; ++i) {
      for (let j=Math.floor(iz-17); j<=iz+17; ++j) {
        const d = Math.hypot(i+.5-ix,j+.5-iz)/r;
        const opacity = Math.min(1,Math.max(0,1.65-d*.57));
        const k = j*512+i;
        bytes[k] = Math.max(bytes[k],255*opacity);
      }
    }
  });
  const map = new THREE.DataTexture(bytes,512,512,THREE.RedFormat);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}
