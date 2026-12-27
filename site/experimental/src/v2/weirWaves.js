import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { NX, NZ, dx, dz, nominal } from './weirHydraulics.js';

const half = THREE.DataUtils.toHalfFloat;

export function createWaves() {
  // Half precision keeps highlights continuous even when the disturbance
  // is a fraction of a millimetre. Slopes are signed in world space.
  const data = new Uint16Array(NX*NZ*4);
  const waveTex = new THREE.DataTexture(data,NX,NZ,THREE.RGBAFormat,THREE.HalfFloatType);
  waveTex.minFilter = waveTex.magFilter = THREE.LinearFilter;
  const hits = Array.from({length:8}, () => new THREE.Vector4(0,0,-10,0));
  let cursor = 0;
  function ripple(x,z,time,strength) {
    if (hits.some(p => time-p.z < .047 && (p.x-x)**2+(p.y-z)**2 < .0012 && p.w >= strength*.75)) return;
    hits[cursor].set(x,z,time,strength);
    cursor = (cursor+1)%hits.length;
  }
  function upload({ h, occupied, energy, level }) {
    for (let k=0; k<h.length; k++) level[k] = h[k]+occupied[k];
    for (let j=0; j<NZ; j++) {
      for (let i=0; i<NX; i++) {
        const k = j*NX+i;
        const left = i ? level[k-1] : level[k];
        const right = i < NX-1 ? level[k+1] : level[k];
        const back = j ? level[k-NX] : level[k];
        const front = j < NZ-1 ? level[k+NX] : level[k];
        data[k*4] = half(level[k]-nominal);
        data[k*4+1] = half((right-left)/(2*dx));
        data[k*4+2] = half((front-back)/(2*dz));
        data[k*4+3] = half(Math.min(1,energy[k]));
      }
    }
    waveTex.needsUpdate = true;
  }
  return { waveTex, hits, ripple, upload };
}

// Reflect beads that strike the inside below the lip. A bead which has
// already cleared the rim must remain free to land outside the channel.
export function confine(drop, y, z, halfWidth, halfDepth, dt) {
  if (drop.y > y+.005) return;
  const r = .0046*drop.r;
  const x = drop.x, side = drop.z-z;
  if (Math.abs(x-drop.vx*dt) > halfWidth || Math.abs(side-drop.vz*dt) > halfDepth) return;
  if (Math.abs(x) > halfWidth-r) {
    drop.x = Math.sign(x)*(halfWidth-r);
    drop.vx = -Math.sign(x)*Math.abs(drop.vx)*.32;
  }
  if (Math.abs(side) > halfDepth-r) {
    drop.z = z + Math.sign(side)*(halfDepth-r);
    drop.vz = -Math.sign(side)*Math.abs(drop.vz)*.32;
  }
}
