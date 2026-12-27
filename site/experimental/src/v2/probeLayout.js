import { BOUNCE_GRID } from './bounceVolume.js';
import { BOOKCASE, DESK, STAND } from './roomGeometrySpec.js';
import { MOUNT } from './instrumentLayout.js';

// Rows follow world X, then Z. Only horizontal surfaces sampled by the
// renderer belong here. Movable toys are absent from the offline scene.
function plane(x,y,z,width,depth,pitch,count=1) {
  const cols=Math.round(width/pitch),rows=Math.round(depth/pitch);
  return {origin:[x-width/2,y,z-depth/2],cols,rows,pitch,count};
}
export const receivers = [
  plane(0,DESK.y,DESK.z,DESK.top[0],DESK.top[2],.002),
  plane(MOUNT.x,DESK.y,MOUNT.z,.30,.18,.001),
  plane(-MOUNT.x,DESK.y,MOUNT.z,.30,.18,.001),
  plane(BOOKCASE.x,.064,BOOKCASE.z,BOOKCASE.depth,BOOKCASE.width,.004,6),
  plane(STAND.x,STAND.topY,STAND.z,.80,.72,.004),
];
let offset=1; // First word is zero for the neutral fallback.
for(const r of receivers) {
  r.start=offset;
  offset+=r.cols*r.rows*r.count;
}
export const surfaceBytes=offset*4;
export const gridSize=scale=>BOUNCE_GRID.map(n=>n*scale);
export const maskBytes=scale=>gridSize(scale).reduce((a,b)=>a*b);
export const tiers=[3,5];
export const visibilityBytes=surfaceBytes+tiers.reduce((n,k)=>n+maskBytes(k),0);
export const visibilityURL=new URL('../../assets/v4/room-visibility.bin',import.meta.url);
