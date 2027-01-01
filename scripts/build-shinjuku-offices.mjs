// Offline oblique ray projection through the two office towers. Lengths are
// metres, Y points down from the ceiling, positive Z goes into the building.
// Run with --check to verify the shipped bake or --preview for contact sheets.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { gzipSync, gunzipSync } from 'node:zlib';
import { OFFICE_SIZE, OFFICE_BYTES } from '../site/experimental/src/v2/shinjukuOffices.js';

const output = new URL('../site/experimental/assets/v4/shinjuku-offices.bin', import.meta.url);
const tileW = 64, tileH = 32, edge = 4, strata = 8;
const atlas = Buffer.alloc(OFFICE_BYTES);
const height = 2.72;
const views = [
  // Tangent/normal ratios from the three measured wall segments in
  // shinjukuGeometry. Behind the corner the direction of foreshortening flips.
  { slope: -1.69, floors: 5, width: 7.90, panes: 5, lift: .31 },
  { slope: .78, floors: 5, width: 7.25, panes: 5, lift: .19 },
  { slope: -.60, floors: 6, width: 4.55, panes: 2, lift: .165 },
];

function randomSource(index) {
  let state = 1347513 + index * 5743;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// The ray hits a monitor, its support or a chair back before a cubicle
// partition. Narrow features are integrated over 64 primary rays per pixel.
function workplace(add, x, z, random) {
  const monitor = x + .28 * (random() - .5);
  add(x,height-.73,z, [1.48,.054,.70], .74);
  add(x-.51,height-.48,z, [.34,.46,.63], .32);
  add(monitor,height-.88,z, [.048,.33,.055], .09);
  add(monitor,height-1.07,z, [.54,.335,.047], .08);
  add(monitor,height-1.07,z-.026, [.50,.292,.006], .11,.05+.33*random());
  add(x+.30,height-.78,z-.66, [.44,.52,.14], .13);
  add(x,height-.61,z+.42, [1.54,1.24,.048], .31+.28*random());
}

function fitOut(add, view, index, random) {
  const {width, slope} = view;
  const offset = (.5-random())*1.3;
  for (let k=0; k < 3; k++) {
    const z = 1.77+2.26*k;
    for (let i=-1; i < 4; i++) {
      const x = i*2.25+offset+slope*z;
      if (index!==2 && index!==6) workplace(add,x,z,random);
      add(x,.045,z, [1.33,.09,.48], .94,.77+.23*random());
      // T-bars run across the bays of a suspended acoustic ceiling.
      add(x,.011,z+.62, [2.26,.022,.024], .27);
    }
    const side = index%2 ? .2 : .75;
    if (k!==1) add(width*side+slope*z,1.36,z, [.125,height,.38], .53);
  }
  if (index===2 || index===6) {
    add(width*.5+slope*2.8,1.97,2.8, [4.1,.08,1.5], .67);
    add(width*.5+slope*4.4,1.3,4.4, [2.52,1.23,.08], .14,index===2 ? .31 : .025);
  }
  // Corridor, borrowed light through a glass door, and storage cabinets.
  add(width*.3+slope*7.4,1.60,7.4, [1.10,2.24,.14], .46,.18);
  add(width*.6+slope*5.1,1.63,5.1, [1.43,2.18,.4], .62);
}

function makeRoom(view, index) {
  const solids = [];
  function add(x,y,z,size,albedo,light=0) {
    const [w,h,d] = size;
    solids.push({left:x-w/2,right:x+w/2,top:y-h/2,bottom:y+h/2,
      front:z-d/2,back:z+d/2,albedo,light});
  }
  const random = randomSource(index);
  fitOut(add,view,index,random);
  const blinds = [];
  const bank = [.03,.11,.02,.65,.20,.028,.13,.88][index];
  for (let i=0; i < view.panes; i++) {
    const drop = Math.min(1,bank+random()**3*.56);
    blinds.push({drop, tint:.36+.28*random()});
  }
  return {solids,blinds};
}

function nearHit(box, ray, limit) {
  const a = (box.left-ray.x)*ray.dx, b = (box.right-ray.x)*ray.dx;
  const c = (box.top-ray.y)*ray.dy, d = (box.bottom-ray.y)*ray.dy;
  const near = Math.max(box.front,Math.min(a,b),Math.min(c,d));
  if (near>=limit || near>=Math.min(box.back,Math.max(a,b),Math.max(c,d))) return limit;
  return near;
}

function trace(room, ray, sample) {
  let limit = Math.min(8.1, ((ray.dy<0 ? 0 : height)-ray.y)*ray.dy);
  let material;
  for (const box of room.solids) {
    const depth = nearHit(box,ray,limit);
    if (depth<limit) {
      limit=depth;
      material=box;
    }
  }
  const ceiling = ray.dy<0 && limit<8.1;
  const y = Math.min(1,Math.max(0,(ray.y+limit/ray.dy)/height));
  const albedo = material ? material.albedo : (limit>=8.1 ? .64 : ceiling ? .82 : .27);
  const axis = Math.abs(ray.dx)*(limit-(material?.front??limit));
  const bounce = albedo*(1.-.51*y)*(axis>.0001 ? .71 : 1.);
  // Separate incident sky, diffuse response to room lighting and luminous
  // surfaces. The runtime can operate each circuit without tinting the sky.
  sample[0]=albedo*(.31+.69/(1.+.38*limit));
  sample[1]=.047+1.08*bounce;
  sample[2]=material?.light??0;
}

function glass(room,view,u,v,sample) {
  const across=u*view.panes;
  const i=Math.floor(across), blind=room.blinds[i];
  const phase=across-i;
  const stone=view.panes===2;
  // Punched stone apertures reveal a deeper jamb than the curtain wall.
  // The photo already masks the outer edge, so only darken the inner return.
  const reveal=view.slope>0 ? 1-phase : phase;
  let jamb = reveal < 0.045;
  if (stone) jamb = phase < 0.279 || phase > 0.792;
  if (v < blind.drop) {
    const selvage = blind.drop-v < 0.012 ? .29 : 1;
    const weave = .93+.07*Math.sin(v*391.);
    sample[0]=.79*selvage*weave;
    sample[1]=blind.tint*.72*selvage*weave;
    sample[2]*=.09;
  }
  if (jamb || v>.991) {
    sample[0]*=.37;
    sample[1]*=.13;
    sample[2]=0;
  }
}

function bakeTile(room,view,slopeY,x0,y0) {
  const w=tileW-2*edge, h=tileH-2*edge;
  const sample=[0,0,0], sum=[0,0,0];
  const ray={dx:1/view.slope,dy:1/(slopeY||.0001)};
  for (let j=0;j<h;j++) for (let i=0;i<w;i++) {
    sum.fill(0);
    for (let n=0;n<strata*strata;n++) {
      const u=(i+(n%strata+.5)/strata)/w;
      const v=(j+(Math.floor(n/strata)+.5)/strata)/h;
      ray.x=u*view.width;
      ray.y=.095+2.35*v;
      trace(room,ray,sample);
      glass(room,view,u,v,sample);
      for (let c=0;c<3;c++) sum[c]+=sample[c];
    }
    const offset=3*((y0+j+edge)*OFFICE_SIZE+x0+i+edge);
    for (let c=0;c<3;c++) atlas[offset+c]=Math.min(255,Math.round(255*sum[c]/(strata*strata)));
  }
  // Replicate the boundary through mip 3. The runtime clamps the footprint
  // to this before mixing the suite into its integrated energy.
  for (let j=0;j<tileH;j++) for (let i=0;i<tileW;i++) {
    const x=Math.min(w-1,Math.max(0,i-edge))+edge;
    const y=Math.min(h-1,Math.max(0,j-edge))+edge;
    const from=3*((y0+y)*OFFICE_SIZE+x0+x), to=3*((y0+j)*OFFICE_SIZE+x0+i);
    for (let c=0;c<3;c++) atlas[to+c]=atlas[from+c];
  }
}

async function preview() {
  const {default:sharp}=await import('sharp');
  const dir=new URL('../target/shinjuku-offices/',import.meta.url);
  await mkdir(dir,{recursive:true});
  const night=Buffer.alloc(atlas.length);
  for (let i=0;i<atlas.length;i+=3) {
    const power=atlas[i+1]*.5+atlas[i+2]*1.45;
    const val=255*(1-Math.exp(-power/119));
    night[i]=val; night[i+1]=.92*val; night[i+2]=.75*val;
  }
  const raw={width:OFFICE_SIZE,height:OFFICE_SIZE,channels:3};
  await sharp(night,{raw}).png().toFile(fileURLToPath(new URL('lit.png',dir)));
  await sharp(atlas,{raw}).png().toFile(fileURLToPath(new URL('transfer.png',dir)));
}

let row=0;
for (const view of views) {
  for (let band=0;band<view.floors;band++) {
    const slope=(band-(view.floors-1)/2)*view.lift;
    for (let i=0;i<8;i++) bakeTile(makeRoom(view,i),view,slope,tileW*i,tileH*row);
    row++;
  }
}
const compressed=gzipSync(atlas,{level:9});
if (process.argv.includes('--check')) {
  if (!gunzipSync(await readFile(output)).equals(atlas)) throw new Error('Stale Shinjuku office atlas');
} else await writeFile(output,compressed);
if (process.argv.includes('--preview')) await preview();
console.log(`Baked ${row*8} office views, ${strata*strata} samples/texel, ${compressed.length} bytes`);
