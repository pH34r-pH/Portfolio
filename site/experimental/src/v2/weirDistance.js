import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Signed horizontal distance on 2 mm elevation slices. An X derivative
// of beam width is singular at a rounded tip. A distance field stays
// continuous there and keeps the contact reflection local to the hull.
const width = 145, depth = 121, layers = 29;
const edge = new Float64Array(width+1), site = new Int32Array(width);
const f = new Float64Array(width);

// Lower envelope of distance parabolas. The input is squared distance
// along Z at each X. The envelope then minimizes over all X locations.
function envelope(data, start, sign) {
  let n = 0;
  edge[0] = -Infinity;
  site[0] = 0;
  for (let x=1; x<width; x++) {
    let crossing;
    while (true) {
      const i = site[n];
      crossing = (x+i+(f[x]-f[i])/(x-i))*.5;
      if (crossing>edge[n]) break;
      n--;
    }
    site[++n] = x;
    edge[n] = crossing;
  }
  edge[n+1] = Infinity;
  let k=0;
  for (let x=0; x<width; x++) {
    while (edge[k+1]<x) k++;
    const i=site[k];
    const d=Math.sqrt((i-x)**2+f[i]);
    if (d>0) data[start+x] = 128+sign*Math.min(127,Math.round(4*d));
  }
}

export function distanceField(section) {
  if (section.distance) return section.distance;
  const field = new Uint8Array(width*depth*layers);
  field.fill(128);
  for (let layer=0; layer<layers; layer++) {
    const base = (12+layer*2)*width*2;
    for (let j=0; j<depth; j++) {
      const z = j-60;
      const start = (layer*depth+j)*width;
      for (const sign of [-1,1]) {
        for (let i=0; i<width; i++) {
          const a = section.image.data[base+i*2]*.25;
          const b = section.image.data[base+i*2+1]*.25;
          const gap = Math.max(-z-a,z-b);
          const d = a+b>0 ? Math.max(0,sign*gap) : sign>0 ? 128 : 0;
          f[i] = d*d;
        }
        envelope(field,start,sign);
      }
    }
  }
  const texture = new THREE.Data3DTexture(field,width,depth,layers);
  texture.format = THREE.RedFormat;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  section.distance = texture;
  return texture;
}
