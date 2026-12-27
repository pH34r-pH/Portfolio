// node scripts/qa-sanctuary-room-gpu.mjs --wet (or --study for six views)
// node scripts/sanctuary-reference.mjs [target/room-native-desktop-wet]
// Reproject the exact QA lens into the furniture tracer. This is a diffuse
// lighting reference, not an RGB golden image: the city, overlays, glossy
// reflections and moving objects aren't part of the static geometry export.
import { existsSync,readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Matrix4,Vector3 } from 'three';
import sharp from 'sharp';
import { exportRoom,sceneOf } from './bake-room-bounce.mjs';
import { powers } from './bake-sanctuary-reflections.mjs';
import { createTracer } from './room-tracer.mjs';
import { OIL } from '../site/experimental/src/v2/roomGeometrySpec.js';

function render(scene,camera,width,height,strata) {
  const inverse=new Matrix4().fromArray(camera.projectionInverse);
  const world=new Matrix4().fromArray(camera.world);
  // The runtime interpolates adjacent half-hour angles for indirect light.
  // Aim the reference directly at the live sun to avoid twin cast shadows.
  const tracer=createTracer(scene,[{direction:camera.sun}],camera.lamp ? OIL.position : null);
  const hour=camera.hour??13,power=powers(hour,Number(hour===13),0,camera.cloud);
  power.splice(3,3,...camera.beam);
  power.push(camera.lamp,.35*camera.lamp,.052*camera.lamp);
  const sum=new Float64Array(power.length),dir=new Vector3();
  const bytes=Buffer.alloc(width*height*3);
  for(let i=0;i<width*height;i++){
    const x=i%width,y=Math.floor(i/width);
    sum.fill(0);
    tracer.random.seed(i+1);
    for(let j=0;j<strata*strata;j++){
      const u=(x+(j%strata+tracer.random())/strata)/width;
      const v=(y+(Math.floor(j/strata)+tracer.random())/strata)/height;
      dir.set(2*u-1,1-2*v,0).applyMatrix4(inverse).transformDirection(world);
      tracer.trace(camera.origin,dir.toArray(),sum);
    }
    for(let c=0;c<3;c++){
      let value=0;
      for(let k=c;k<sum.length;k+=3)value+=power[k]*sum[k];
      const linear=value/(strata*strata);
      bytes[3*i+c]=Math.round(255*(linear/(1+linear))**(1/2.2));
    }
  }
  return sharp(bytes,{raw:{width,height,channels:3}});
}
export async function compare(room,folder,strata=4) {
  const read=name=>JSON.parse(readFileSync(folder+'/'+name+'.json','utf8'));
  const study=existsSync(folder+'/study.json');
  const cameras=study?read('study'):{dry:read('camera')};
  const scene=sceneOf(room),height=study?180:240;
  const width=Math.round(height*Object.values(cameras)[0].aspect),rows=[];
  let top=0;
  for(const [name,camera] of Object.entries(cameras)){
    const traced=await render(scene,camera,width,height,strata).png().toBuffer();
    const frame=await sharp(folder+'/'+name+'.png').resize(width,height).png().toBuffer();
    rows.push({input:traced,left:0,top},{input:frame,left:width,top});
    top+=height;
    console.log('Traced',name);
  }
  await sharp({create:{width:width*2,height:top,channels:3,background:'black'}})
    .composite(rows).png().toFile(folder+'/reference-vs-webgpu.png');
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  await compare(await exportRoom(),process.argv[2]??'target/room-native-desktop-wet');
}
