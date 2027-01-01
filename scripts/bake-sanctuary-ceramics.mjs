// node scripts/bake-sanctuary-ceramics.mjs
// Fire two profiles onto one atlas. Distances are mm. V goes up the outside,
// over the lip and back down inside. Only the final image storage flips V.
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { ceramicProfile, vessels } from '../site/experimental/src/v2/pottery.js';

const output = new URL('../site/experimental/assets/ceramics/',import.meta.url);
const edge = 512, samples = 8, n = edge*samples;
const channels = { glaze: Buffer.alloc(edge*edge*3), glaze_normal: Buffer.alloc(edge*edge*3),
  glaze_finish: Buffer.alloc(edge*edge*3) };
const mix = (a,b,f) => a+(b-a)*f;
const sat = x => Math.max(0,Math.min(1,x));
const smooth = x => x*x*(3-2*x);
const ramp = (lo,hi,x) => smooth(sat((x-lo)/(hi-lo)));
const rgb = (a,b,t) => [mix(a[0],b[0],t),mix(a[1],b[1],t),mix(a[2],b[2],t)];

// Ray/frustum intersection. Substitute t in [0,1] along the profile segment.
// The squared horizontal radius minus the squared ring radius is quadratic.
function crosses(r,h,dir,p,q) {
  const [x,y,z] = dir;
  const a = (p[1]-h)/y, b = (q[1]-h)/y;
  if (Math.max(a,b) <= 0) return false;
  const lo = Math.max(0,Math.min(a,b)), hi = Math.max(a,b);
  const x0 = r+x*lo, z0 = z*lo, dx = x*(hi-lo), dz = z*(hi-lo);
  if (a === b) {
    const d = x0*x0+z0*z0;
    return d >= Math.min(p[0],q[0])**2 && d <= Math.max(p[0],q[0])**2;
  }
  const dr = (q[0]-p[0])/(b-a);
  const radius = p[0]+(lo-a)*dr, delta = dr*(hi-lo);
  const A = dx*dx+dz*dz-delta*delta;
  const B = 2*(x0*dx+z0*dz-radius*delta);
  const C = x0*x0+z0*z0-radius*radius;
  if (C*(A+B+C) <= 0) return true;
  const extremum = -B/(2*A);
  return extremum > 0 && extremum < 1 && C*(C+extremum*B/2) <= 0;
}

// The nominal body is rotationally symmetric. Trace the open sky once per
// ring with cosine-weighted directions instead of baking direct light or
// tracing identical rays for every longitude. Bounce survives in the cavity.
function openness(rings,index) {
  const [r,h] = rings[index];
  const a = rings[Math.max(0,index-1)], b = rings[Math.min(rings.length-1,index+1)];
  const angle = Math.atan2(a[0]-b[0],b[1]-a[1]);
  const x = Math.cos(angle), y = Math.sin(angle);
  const rays = 4096;
  let blocked = 0;
  for (let i=0; i<rays; i++) {
    const k = (i+.5)/rays;
    const t = Math.sqrt(k)*Math.cos(i*2.39996323), w = Math.sqrt(1-k);
    const dir = [x*w-y*t, y*w+x*t, Math.sqrt(k)*Math.sin(i*2.39996323)];
    for (let j=1; j<rings.length; j++) {
      if (crosses(r+.04*x,h+.04*y,dir,rings[j-1],rings[j])) {
        blocked++;
        break;
      }
    }
  }
  return 1-.87*blocked/rays;
}

function sectionAt(spec) {
  const rings = ceramicProfile(spec);
  const sky = rings.map((_,i) => openness(rings,i));
  return v => {
    let j=1;
    while (j < rings.length-1 && rings[j][2] < v) j++;
    const a = rings[j-1], b = rings[j];
    const t = sat((v-a[2])/(b[2]-a[2]));
    const millimetres = Math.hypot(a[0]-b[0],a[1]-b[1])/((b[2]-a[2])*edge);
    return { r: mix(a[0],b[0],t), h: mix(a[1],b[1],t), inside: a[3],
      sky: mix(sky[j-1],sky[j],t), millimetres, cup: spec === vessels.cup };
  };
}

// Lattice noise wraps at an integer number of cells around the wheel.
function hash(x,y,seed) {
  let m = Math.imul(x,1597334677)^Math.imul(y,3812015801)^seed;
  m = Math.imul(m^(m>>>16),0x7feb352d);
  m = Math.imul(m^(m>>>15),0x846ca68b);
  return ((m^(m>>>16))>>>0)/4294967296;
}
function field(u,v,cells,seed) {
  const x = u*cells, i = Math.floor(x), j = Math.floor(v);
  const a = (i+cells)%cells, b = (a+1)%cells;
  const t = smooth(x-i);
  return mix(mix(hash(a,j,seed),hash(b,j,seed),t),
    mix(hash(a,j+1,seed),hash(b,j+1,seed),t),smooth(v-j));
}

// A broken network of cooling cracks under the gloss. Warp the boundaries
// before resolving the fine dark crazing against a much larger pixel.
function craze(u,v,count) {
  const x = u*count;
  let first=9, next=9;
  for (let i=Math.floor(x)-1; i<=Math.floor(x)+1; i++) {
    const k=(i+count)%count;
    for (let j=Math.floor(v)-1; j<=Math.floor(v)+1; j++) {
      const dx=x-i-.14-.72*hash(k,j,371), dy=v-j-.14-.72*hash(k,j,571);
      const d=dx*dx+dy*dy;
      next=Math.min(next,Math.max(d,first));
      first=Math.min(d,first);
    }
  }
  return 1-ramp(.004,.034,Math.sqrt(next)-Math.sqrt(first));
}

// A few iron inclusions diffuse into the molten glass. Keep their centres
// and radii independent of the pooling noise so they stay rounded.
function inclusions(u,v,cup) {
  const cells = cup ? 123 : 154;
  const x = u*cells, y = v*164, i = Math.floor(x), j = Math.floor(y);
  const density = hash(i,j,612);
  if (density > (cup ? .26 : .12)) return 0;
  const dx = x-i-.29-.42*hash(i,j,229);
  const dy = y-j-.29-.42*hash(i,j,581);
  const radius = .04+.195*hash(i,j,99)**2;
  return 1-ramp(.34*radius,radius+.067,Math.hypot(dx,dy));
}

function surface(row,u,v) {
  const { h,r,cup,inside } = row;
  const drift = field(u,v*7,13,120)-.5;
  const pool = field(u+.014*drift,v*10,34,521);
  const flow = field(u+.008*drift,v*18,96,131);
  const slip = field(u,v*95,57,224)-.5;
  const iron = inclusions(u,v,cup);
  const wave = Math.sin(h*2.46+drift*4+slip*.46+1.7*Math.sin(.31*h));
  const fine = field(u,v*1050,814,767)-.5;
  const crack = craze(u+.006*slip+.001*fine,v*42+.32*drift+.04*slip,cup ? 33 : 45);
  const crazeLine = crack*(cup ? .31 : .98)*(.55+.45*flow);
  const glaze = sat(.16+.45*pool+.23*flow+.32*drift+.06*slip+.04*wave);
  const clay = 1-ramp(-.5,.6,h-(cup ? 5 : 10)+.63*drift+.45*flow+.12*fine);
  const lip = ramp(.04,1,(h-(cup ? 70 : 134))/(cup ? 3 : 4)+.15*slip+.19*drift);
  const stain = cup && inside ? 1-ramp(.23,1.15,Math.abs(h-59.6+.6*drift)) : 0;
  const colour = cup ? rgb([81,102,102],[29,50,56],glaze) : rgb([105,141,127],[43,86,83],glaze);
  const shell = rgb(colour,cup ? [148,92,52] : [158,154,112],lip);
  const body = rgb(shell,[143,101,74],clay);
  const value = Math.max(.17,1-.53*iron-.68*crazeLine+.16*fine+.085*slip)*(1-.22*stain);
  const relief = .043*slip+.016*wave+.08*glaze-.032*iron-.019*crazeLine+(.018+.061*clay)*fine;
  const rough = mix((cup ? .38 : .34)-.08*glaze+.026*wave+.09*iron+.06*lip,.79,clay);
  const centre = ramp(5,20,r);
  return [body[0]*value+9*iron,body[1]*value*(1-.13*stain),body[2]*value*(1-.29*stain),
    relief*centre,rough**4,row.sky*(1-.17*iron-.13*crazeLine)];
}

// Stream a three-row strip of the supersampled relief. Colour is integrated
// in linear light. Unresolved slope variance widens the GGX lobe instead of
// sparkling or disappearing when the tangent normal is reduced to 512².
const srgb = Array.from({length:256},(_,i) => ((i/255+.055)/1.055)**2.4);
const encode = l => Math.round(255*sat(1.055*l**(1/2.4)-.055));
function rowOf(section,y) {
  const v = (y+.5)/n;
  const row = section(v);
  const data = new Float32Array(n*6);
  for (let i=0; i<n; i++) data.set(surface(row,(i+.5)/n,v),i*6);
  return { data, scaleX: n/(4*Math.PI*Math.max(20,row.r)), scaleY: samples/(2*row.millimetres) };
}
function accumulate(sums,prev,current,next) {
  const {data,scaleX,scaleY} = current;
  for (let i=0; i<n; i++) {
    const j = 6*i, k = Math.floor(i/samples)*8;
    const x = (data[6*((i+n-1)%n)+3]-data[6*((i+1)%n)+3])*scaleX;
    const y = (prev.data[j+3]-next.data[j+3])*scaleY;
    for (let c=0; c<3; c++) sums[k+c] += srgb[Math.round(data[j+c])];
    sums[k+3] += x;
    sums[k+4] += y;
    sums[k+5] += x*x+y*y;
    sums[k+6] += data[j+4];
    sums[k+7] += data[j+5];
  }
}
// Keep data channels independent. A two-level step in the tangent map
// avoids YUV cross-talk while bounding the normal error to about 0.65°.
const pack = x => Math.min(255,2*Math.round(x*.5));
function storeRow(y,sums) {
  for (let i=0; i<edge; i++) {
    const j = (y*edge+i)*3;
    const [r,g,b,x,t,energy,rough,sky] = sums.subarray(i*8,i*8+8).map(a=>a/(samples*samples));
    const norm = 127.5/Math.hypot(x,t,1);
    const alpha2 = rough+2*Math.max(0,energy-x*x-t*t);
    channels.glaze.set([encode(r),encode(g),encode(b)],j);
    channels.glaze_normal.set([x,t,1].map(a=>pack(127.5+norm*a)),j);
    channels.glaze_finish.set([pack(255*sky),pack(255*sat(alpha2**.25)),0],j);
  }
}
function bake(spec) {
  const section = sectionAt(spec);
  const read = y => rowOf(section,y);
  let current = read(spec.start*samples), prev = current;
  for (let y=spec.start; y<spec.end; y++) {
    const sums = new Float64Array(edge*8);
    for (let iy=0; iy<samples; iy++) {
      const next = read(y*samples+iy+1);
      accumulate(sums,prev,current,next);
      prev=current;
      current=next;
    }
    storeRow(y,sums);
  }
}

for (const spec of Object.values(vessels)) bake(spec);
await mkdir(output,{recursive:true});
for (const [name,data] of Object.entries(channels)) {
  const texture = sharp(data,{raw:{width:edge,height:edge,channels:3}}).flip();
  const options = name === 'glaze' ? { nearLossless:true,quality:60 } : { lossless:true };
  const info = await texture.webp({...options,effort:6}).toFile(fileURLToPath(new URL(name+'.webp',output)));
  console.log(name,info.size,'bytes');
}
