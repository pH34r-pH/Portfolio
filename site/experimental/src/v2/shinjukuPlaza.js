import { CITY, platePixel } from './cityProjection.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

const grade = CITY.eye-CITY.drop;

// Axes along and across the avenue, centred on the T intersection in
// the 2018 orthophoto. These roads run under the edge of the 2016 view.
function avenue(u,v,h=0) {
  return [31+(u-v)*Math.SQRT1_2,grade+h,-106+(u+v)*Math.SQRT1_2];
}

export const plazaLanes = [-5.3,-1.88,1.88,5.3].map((v,i) => {
  const start = v < 0 ? -94 : 63, stop = -31-start;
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

// Broken rows of crowns hide the flat edges of the aerial image. Crown
// layers allow the trees to parallax in front of the pavement.
function layout(plant) {
  let seed = 2460;
  function rand() { return (seed = seed*16807%2147483647)/2147483647; }
  function tree(u,v) {
    plant(u,v,2.55+1.95*rand(),rand());
  }
  for (let u=-88; u < 77; u+=5.1+rand()*3.8) {
    tree(u,11+rand()*2.0);
    if (Math.abs(u) > 15) tree(u,-11-rand()*1.4);
  }
  for (let v=-21; v > -89; v-=5.8+rand()*2.6) {
    tree(-12-rand()*2+.06*(v+17),v);
    tree(12+rand()*1.4+.06*(v+17),v);
  }
  for (let u=-24; u < 41; u+=4.7+rand()*2.0) tree(u,45+rand()*5.0);
  for (let i=0; i < 45; i++) tree(-19-37*rand(),23+40*rand());
  for (let i=0; i < 19; i++) tree(38+10*rand(),25+60*rand());
  for (let v=-94;v > -247;v-=6+rand()*4) tree(13+rand()*1.9+.06*(v+17),v);
  for (let v=-32; v >= -184; v-=6.5+rand()*5.0) tree(18.9+rand(),v);
  for (let u=-80;u <= -30;u+=17) {
    for (const d of [-3,0,3]) tree(u+d,-23+rand()-.5);
  }
}

function trunk(face, base, head, r, kind=14) {
  const inv = r/Math.hypot(base[0],base[2]);
  const x = -base[2]*inv, z = base[0]*inv;
  const shift = (p,s) => [p[0]+x*s,p[1],p[2]+z*s];
  face(kind,[shift(base,-1),shift(base,1),shift(head,.73),shift(head,-.73)],1);
}

// Three offset layers per crown. Each has its own depth and fixed world
// orientation towards the office, so its silhouette travels at the right
// speed while the viewer walks across the window. Leaves are cut out in GLSL.
function canopy(face,u,v,radius,h,seed,park=false) {
  const centre = new THREE.Vector3(...avenue(u,v,h));
  const view = new THREE.Vector3(0,CITY.eye,CITY.pane).sub(centre).normalize();
  const side = new THREE.Vector3(-view.z,0,view.x).normalize();
  const up = side.clone().cross(view);
  function lobe(x,y,z,w,d) {
    const point = (a,b) => centre.clone().addScaledVector(side,radius*(x+w*a))
      .addScaledVector(up,radius*(y+d*b)).addScaledVector(view,radius*z).toArray();
    face(7,[point(-1,-1),point(1,-1),point(1,1),point(-1,1)],.001+seed);
  }
  lobe(0,0,0,1.08,.78+.26*seed);
  const turn = Math.sin(seed*61.3);
  lobe(-.52,-.04-.28*turn,.31,.58+.16*seed,.59);
  lobe(.49,.17+.29*turn,.43,.64,.52+.21*seed);
  if (park) lobe(.26*turn,-.41,.56,.68,.51);
}

// Shinjuku Central Park on the far side of the civic centre. The clusters
// run along the observed edge of the 2018 green belt, leaving its paths
// and the crossed access road clear. Only the near rise needs geometry.
function parkRidge(face) {
  let seed=897;
  const rand=()=> (seed=seed*16807%2147483647)/2147483647;
  for (let u=157; u < 267; u+=16) {
    for (let v=-332; v < 18; v+=17) {
      if ((u < 180 && v < -245) || (v > -129 && v < -110)) continue;
      canopy(face,u+rand()*13,v+rand()*10,10+rand()*6,9+rand()*6,rand(),true);
    }
  }
}

export function plantAvenue(face) {
  layout((u,v,radius,seed)=>{
    const h = 3.8+.75*radius+seed*1.7;
    const fork = avenue(u+.18*seed,v-.11*seed,2.3+seed);
    const head = avenue(u,v,h);
    trunk(face,avenue(u,v),head,.18+.13*seed);
    for (const side of [-1,1]) {
      trunk(face,fork,avenue(u+side*1.4,v+side*(seed-1),h+.42),.16);
    }
    canopy(face,u,v,radius,h,seed);
  });
  parkRidge(face);
  streetFurniture(face);
}

function streetFurniture(face) {
  function lamp(x,z,turn,side) {
    const pos=(lateral,y,along=0)=> turn
      ? avenue(lateral*side+.06*(x+17),x+along,y) : avenue(x+along,lateral*side,y);
    const top=pos(z,7.2), tip=pos(z-1.82,8.05);
    trunk(face,pos(z,0),top,.116,9);
    trunk(face,top,tip,.099,9);
    face(12,[pos(z-2.35,8,-.21),pos(z-2.35,8,.21),
      pos(z-1.45,8,.21),pos(z-1.45,8,-.21)],-1);
  }
  for (const side of [-1,1]) {
    for (let x=-80;x <= 60;x+=20) {
      if (x!==0 || side > 0) lamp(x,8.36,false,side);
    }
    for (let v=-20;v >= -220;v-=20) lamp(v,8.4,true,side);
    for (const x of [-16,16]) {
      const post=avenue(x,side*8.45,4.7);
      trunk(face,avenue(x,side*8.45),post,.16,9);
      trunk(face,post,avenue(x,side*5.15,4.7),.11,9);
      trunk(face,avenue(x,side*5.85,4.28),avenue(x,side*5.85,4.98),.61,9);
    }
  }
}

// Ground contact and soft projected shadows from the exact same crowns.
export function canopyMap() {
  const bytes = new Uint8Array(512*512);
  layout((u,v,r)=>{
    const [x,,z] = avenue(u,v);
    const ix = 256+2*x, iz = 470+2*z;
    for (let i=Math.max(0,Math.floor(ix-17)); i <= Math.min(511,ix+17); ++i) {
      for (let j=Math.max(0,Math.floor(iz-17)); j <= Math.min(511,iz+17); ++j) {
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
