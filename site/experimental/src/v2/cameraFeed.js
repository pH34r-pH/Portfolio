import { createSignal } from './feedSignal.js';
import { rememberLens } from './feedLens.js';

export const profiles = [
  {name:'Live Tokyo', long:1280, short:720, barrel:.009, rate:30},
  {name:'Professional', long:1920, short:1080, barrel:.003, rate:0},
  {name:'Unfiltered', barrel:0, rate:0},
];

export function rasterSize(w,h,profile) {
  if (!profile.long) return [w,h];
  const scale = Math.min(1,profile.long/Math.max(w,h),profile.short/Math.min(w,h));
  const even = size=>Math.max(2,2*Math.floor((size*scale+.0001)/2));
  return [even(w),even(h)];
}

// Keep a fractional period across 60/90/120/144 Hz screens. No burst of
// catch-up frames after restoring a backgrounded tab.
export function createFeedClock() {
  let next = 0;
  return function due(now,rate,reset=false) {
    if (!rate) return true;
    if (!reset && now+.35<next) return false;
    const period = 1000/rate;
    next = reset || now-next>period ? now+period : next+period;
    return true;
  };
}

export function sceneTime(hour,local) {
  const seconds = Math.floor(((hour%24+24)%24)*3600+1e-6)%86400;
  const two = n=>String(Math.floor(n)%60).padStart(2,'0');
  return two(seconds/3600)+':'+two(seconds/60)+':'+two(seconds)+(local?' LOCAL':' MANUAL');
}

function telemetry() {
  const clock = document.getElementById('osd-jst');
  const level = document.getElementById('osd-ae');
  const signal = document.getElementById('osd-signal');
  let start, frames=0, last=0, fps=0;
  return function report(info,ae,w,h,exposed,reset) {
    if (reset || !start || info.now-start>1700) {
      start=info.now;
      frames=0;
      fps=0;
      last=-Infinity;
    } else if (exposed) frames++;
    if (info.now-start>=1000) {
      fps=Math.round(1000*frames/(info.now-start));
      frames=0;
      start=info.now;
    }
    if (info.now-last<225) return;
    last=info.now;
    clock.textContent=sceneTime(info.hour,info.local);
    const ev=Math.log2(ae);
    level.textContent='AE '+(ev>=0?'+':'')+ev.toFixed(1)+' EV';
    signal.textContent='· '+w+'×'+h+(fps?' · '+fps+' FPS':'');
  };
}

function optics(u,lens,mode,ring) {
  const clean = mode===2, live = mode===0;
  u.uLiveFeed.value=Number(live);
  u.uClean.value=Number(clean);
  u.uBarrel.value=profiles[mode].barrel;
  u.uLensCA.value=lens.ca;
  u.uLensBloom.value=lens.bloom*(live ? .74 : .92);
  u.uAnamorphic.value=live?0:lens.anamorphic;
  u.uLensGrain.value=lens.grain*(live ? .72 : .32);
  u.uLensSharpen.value=lens.sharpen+(live ? .12 : 0);
  u.uLensDof.value=lens.dof*(live ? .82 : 1.);
  u.uLensVig.value=lens.vig*(live ? .55 : .85);
  u.uLensWarmth.value=lens.warmth;
  u.uLensExposure.value=lens.exposure;
  u.uRingGlare.value=ring;
}

// A close focus pull narrows the field slightly. Apply it to the actual
// projection so raycasting, reflection and temporal reprojection agree.
export function focusField(fov,distance,mode) {
  if (mode===2) return fov;
  const extension=(mode===0 ? .0031 : .0017)/Math.max(.27,distance);
  return 360/Math.PI*Math.atan(Math.tan(fov*Math.PI/360)/(1+extension));
}

export function createCameraFeed(post,camera) {
  const signal = createSignal(), due = createFeedClock(), report = telemetry();
  const u = post.uniforms;
  let mode=0, invalid=true, width=0, height=0;
  let motion = 0, samples=0;
  post.temporal.trackMotion=true;
  function select(index) {
    mode=index;
    invalid=true;
  }
  function configure(lens,ring) {
    const res = u.uResolution.value;
    if (invalid || width!==res.x || height!==res.y) {
      width=res.x;
      height=res.y;
      invalid=true;
      const [w,h]=rasterSize(width,height,profiles[mode]);
      u.uRaster.value.set(w,h);
      signal.size(mode===2 ? 1:w,mode===2 ? 1:h,mode===0);
    }
    optics(u,lens,mode,ring);
  }
  function display(renderer,info) {
    const profile=profiles[mode];
    const expose=due(info.now,profile.rate,invalid);
    motion=Math.max(motion,post.temporal.motion.speed);
    if (expose) {
      u.uTime.value=info.now*.001;
      u.uNear.value=camera.near;
      u.uFar.value=camera.far;
      if (mode===2) {
        renderer.setRenderTarget(null);
        renderer.render(post.postScene,post.postCam);
      } else signal.expose(renderer,post,mode===0,motion);
      rememberLens(camera,profile.barrel);
      motion=0;
      samples++;
    }
    if (mode!==2) signal.present(renderer,post);
    if (mode===0) report(info,u.uAutoExposure.value,u.uRaster.value.x,u.uRaster.value.y,expose,invalid);
    invalid=false;
  }
  return {configure,display,select,get mode(){return mode;},get samples(){return samples;}};
}
