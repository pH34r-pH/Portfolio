// One cell per large pinned bead. Keep only the water state in the map:
// mass, cleared track, runner centre and volume. The shader still resolves
// the meniscus and satellite drops analytically at display resolution.
const width=128,height=96,hz=20;
const size=[width,height];
const index=(x,y)=>4*(x+Math.floor(y)*width);

export function rainField(wet=0) {
  const data=new Uint8Array(width*height*4);
  const runners=[];
  let seed=9021;
  function random(){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  }
  function start(x,y,mass) {
    runners.push({x,y,mass,row:Math.floor(y)});
  }
  for(let i=0;i<data.length;i+=4) data[i]=65+155*random();
  // If the camera turns to a pane already soaked, populate its tracks.
  for(let i=0;i<Math.floor(58*wet);i++) {
    const x=Math.floor(random()*width),y=3+random()*90;
    start(x,y,.33+.63*random());
    for(let j=1;j<10 && y+j<height;j++) data[index(x,y+j)+1]=255-24*j;
  }
  function collect(rain) {
    // Rain joins pinned drops until gravity overcomes adhesion.
    for(let j=0;j<4;j++){
      if(random()>rain) continue;
      const x=Math.floor(random()*width),y=Math.floor(3+random()*91);
      const i=index(x,y);
      const volume=data[i]+26+random()*81;
      data[i]=volume<255?volume:12;
      if(volume>=255) start(x,y+.5,.38+(volume-255)/150);
    }
  }
  function advance(head,rain) {
    // Volume lost to the track can arrest a small drop. Passing another
    // pinned bead, or a fresh impact, sets it moving again.
    if(random()<rain*.012) head.mass=Math.min(1,head.mass+.19);
    head.mass-=.0035;
    head.y-=Math.max(0,head.mass-.26)*.52;
    const i=index(head.x,head.y);
    if(head.row!==Math.floor(head.y)) {
      head.mass=Math.min(1,head.mass+data[i]*.00017);
      data[i]=10;
      head.row=Math.floor(head.y);
    }
    data[i+1]=255;
  }
  function stamp({x,y,mass}) {
    // Repeat the centre in the adjacent rows so the analytic profile
    // spans cell edges without a blur or an extra lookup.
    for(let row=Math.floor(y)-1;row<=Math.floor(y)+1;row++) {
      const i=index(x,row);
      data[i+2]=(y-row+1)*85;
      data[i+3]=mass*255;
    }
  }
  function step(rain) {
    for(let i=0;i<data.length;i+=4) {
      data[i+1]=Math.max(0,data[i+1]-5);
      data[i+3]=0;
    }
    collect(rain);
    runners.sort((a,b)=>a.x-b.x || a.y-b.y);
    let count=0;
    for(const drop of runners) {
      advance(drop,rain);
      if(drop.y<2 || drop.mass<.08) continue;
      const front=runners[count-1];
      if(front && front.x===drop.x && drop.y-front.y<.54) {
        front.mass=Math.min(1,front.mass+drop.mass);
      } else runners[count++]=drop;
    }
    runners.length=count;
    for(const drop of runners) stamp(drop);
  }
  return {step,data,start,runners};
}

export function rainMap(device) {
  const texture=device.createTexture({size,format:'rgba8unorm',
    usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
  let field,last;
  function update(time,uniforms) {
    if(uniforms.uFilm.value<=.02) {field=null;return;}
    const tick=Math.floor(time*hz);
    const rain=uniforms.uRainAmt.value;
    if(!field) {
      field=rainField(uniforms.uFilm.value);
      last=tick-4;
    }
    if(last===tick) return;
    // Bound catch-up after a hidden pane or a suspended tab.
    const steps=Math.max(1,Math.min(4,tick-last));
    for(let i=0;i<steps;i++) field.step(rain);
    last=tick;
    device.queue.writeTexture({texture},field.data,{bytesPerRow:width*4},size);
  }
  return {view:texture.createView(),update,release:()=>texture.destroy()};
}
