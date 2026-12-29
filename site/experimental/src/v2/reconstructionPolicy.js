// Two alternating RGBA16F HDR images store radiance and signed axial depth.
// The output sensor may be much smaller than the presentation canvas.
export function reconstructionPolicy(request,plan,feed,source,output,tier='temporal') {
  const [width,height]=output;
  const bytes=16*width*height;
  const fallback=reason=>({mode:'spatial',reason,bytes:0});
  if(feed!==1) return fallback('feed');
  if(request==='spatial') return fallback('override');
  if(source[0]>=width || source[1]>=height) return fallback('native');
  if(bytes>plan.temporalBytes || !plan.temporalBytes) return fallback('memory');
  if(request!=='auto') return {mode:request,bytes,reason:'override'};
  if(plan.constrained) return fallback('constrained');
  if(tier==='spatial') return fallback('pressure');
  if(source[0]*source[1]>.90*width*height) return fallback('small change');
  return {mode:tier,bytes,reason:'adaptive'};
}

// Observe presented exposures, not animation callbacks. Ratio changes still
// belong to renderBudget. Demand several good windows before adding cost.
export function reconstructionTier(plan) {
  const target=plan.target??60;
  let last,frames=0,elapsed=0,spare=0,slow=0,tier=1;
  return (now,eligible)=>{
    const dt=now-last;
    last=now;
    if(!eligible || !(dt>0 && dt<250)) {
      frames=elapsed=spare=slow=0;
      tier=1;
    } else {
      elapsed+=dt;
      frames++;
      if(elapsed>=500) {
        const rate=1000*frames/elapsed;
        spare=rate>target*.91?spare+1:0;
        const drop=tier===2 ? .81 : .48;
        slow=rate<target*drop?slow+1:0;
        if(slow>=2){tier=Math.max(0,tier-1);slow=0;}
        if(spare>=5){tier=Math.min(plan.mobile?1:2,tier+1);spare=0;}
        frames=elapsed=0;
      }
    }
    return ['spatial','temporal','learned'][tier];
  };
}

const offsets=[[-.125,-.375],[.125,.375],[.375,-.125],[-.375,.125]];

// Add the screen-space displacement to the clip matrix in the GPU uniform
// only. The camera, motion vectors, culling and input rays remain unshifted.
export function shiftLattice(words,width,height,index) {
  const [x,y]=offsets[index%offsets.length];
  for(let i=0;i<16;i+=4) {
    words[i]+=2*x*words[i+3]/width;
    words[i+1]-=2*y*words[i+3]/height;
  }
  return [x,y];
}

export function createReconstruction(plan,feed,search) {
  const query=new URLSearchParams(search);
  const value=query.get('reconstruction');
  const disabled=query.get('temporal')==='0';
  const request=disabled?'spatial':['spatial','temporal','learned'].includes(value)?value:'auto';
  const choose=reconstructionTier(plan);
  let index=0;
  return (words,source,output,info)=>{
    const eligible=feed.mode===1 && source[0]<output[0] && !info.backdrop;
    const tier=choose(info.now,eligible);
    // The botanical foreground uses the original projection. Its backdrop
    // must share that lattice even when a filter has been explicitly set.
    const choice=info.backdrop?{mode:'spatial',reason:'composite',bytes:0}:
      reconstructionPolicy(request,plan,feed.mode,source,output,tier);
    const active=choice.mode!=='spatial';
    if(!active) index=0;
    const shift=active?shiftLattice(words,source[0],source[1],index++):[0,0];
    // Keep the cheaper source-sized camera when it cannot afford a full
    // sensor history. The existing last pass scales to the physical display.
    const cap=['pressure','memory','constrained'].includes(choice.reason);
    return {...choice,active,shift,output:cap?source:output,cap};
  };
}
