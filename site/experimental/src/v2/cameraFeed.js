import { createSignal } from './feedSignal.js';
import { rememberLens } from './feedLens.js';
import { opticsOf } from '../sim/cameraProfiles.js';
import { sensorModel } from './cameraSensor.js';
import { cornerPixels } from './cameraOptics.js';
import { FULL_WELL, displayWhite } from './cameraTone.js';

export const profiles = [
  {name:'Live Tokyo', long:1280, short:720, barrel:.009, rate:30},
  {name:'Professional', long:1920, short:1080, barrel:.003, rate:0},
  {name:'Unfiltered', barrel:0, rate:0},
];

// Open in Professional: full resolution and motion with a real lens. Live
// Tokyo gives up both for the look of a remote webcam.
const DEFAULT_FEED = 1;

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
  function due(now,rate,reset=false) {
    if (!rate) return true;
    if (!due.ready(now,rate,reset)) return false;
    const period = 1000/rate;
    next = reset || now-next>period ? now+period : next+period;
    return true;
  }
  due.ready=(now,rate,reset=false)=>!rate || reset || now+.35>=next;
  return due;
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

// Calibrated tone response at each sensor's full well.
const WHITE_OUT = { live: displayWhite(FULL_WELL.live), standard: displayWhite(FULL_WELL.standard) };

function sensor(u,l,live) {
  const model = sensorModel(l.grain,live);
  u.uShotScale.value=model.shotScale;
  u.uReadVar.value=model.readVariance;
  u.uWhite.value=live ? FULL_WELL.live : FULL_WELL.standard;
  u.uWhiteOut.value=live ? WHITE_OUT.live : WHITE_OUT.standard;
}

function optics(u,lens,mode,ring) {
  const clean = mode===2, live = mode===0;
  const l = opticsOf(lens);
  u.uLiveFeed.value=Number(live);
  u.uClean.value=Number(clean);
  u.uBarrel.value=profiles[mode].barrel;
  u.uLensCA.value=cornerPixels(l.ca);
  u.uLensBloom.value=l.bloom*(live ? .74 : .92);
  u.uScatter.value=l.scatter*(live ? 1.2 : 1);
  u.uPsfSigma.value=l.psf*(live ? 1.18 : 1);
  u.uPsfEdge.value=live ? 1.1 : .8;
  u.uAnamorphic.value=live?0:l.anamorphic;
  u.uLensGrain.value=l.grain*(live ? .72 : .32);
  u.uLensSharpen.value=l.sharpen+(live ? .12 : 0);
  u.uLensDof.value=l.dof*(live ? .82 : 1.);
  u.uLensVig.value=l.vig*(live ? .55 : .85);
  u.uLensWarmth.value=l.warmth;
  u.uLensExposure.value=l.exposure;
  u.uRingGlare.value=ring;
  sensor(u,l,live);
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
  let mode=DEFAULT_FEED, invalid=true, width=0, height=0, direct=false;
  let motion = 0, samples=0;
  post.temporal.trackMotion=true;
  function restart() {
    invalid=true;
    post.temporal.reset();
    post.micro.reset();
    if (mode===2) post.scatter.release();
  }
  function select(index) {
    mode=index;
    restart();
  }
  function configure(lens,ring) {
    const res = u.uResolution.value;
    if (invalid || width!==res.x || height!==res.y) {
      width=res.x;
      height=res.y;
      restart();
      const [w,h]=rasterSize(width,height,profiles[mode]);
      u.uRaster.value.set(w,h);
      // At 1:1 the professional image is already display-referred. Skip
      // storing and re-sampling an identical RGBA8 frame on every refresh.
      // Live still needs a retained picture between its 30 Hz exposures.
      direct = mode===2 || (mode===1 && w===width && h===height);
      signal.size(direct ? 1:w,direct ? 1:h,mode===0);
    }
    optics(u,lens,mode,ring);
    post.micro.configure({rms:opticsOf(lens).shake});
  }
  function display(renderer,info) {
    const profile=profiles[mode];
    const expose=due(info.now,profile.rate,invalid);
    motion=Math.max(motion,post.temporal.motion.speed);
    if (expose) {
      u.uTime.value=info.now*.001;
      u.uNoiseSeed.value=samples+1;
      u.uNear.value=camera.near;
      u.uFar.value=camera.far;
      if (mode!==2) post.prepare(renderer);
      if (direct) {
        renderer.setRenderTarget(null);
        renderer.render(post.postScene,post.postCam);
      } else {
        signal.expose(renderer,post,mode===0,motion);
      }
      rememberLens(camera,profile.barrel,post.displayShift);
      motion=0;
      samples++;
    }
    if (!direct) signal.present(renderer,post);
    if (mode===0) report(info,u.uAutoExposure.value,u.uRaster.value.x,u.uRaster.value.y,expose,invalid);
    invalid=false;
    return expose;
  }
  const setInteraction = ({dragging=false}={}) => post.micro.configure({dragging});
  const setResidualAo = strength => post.setResidualAoStrength(strength);
  function nativeExposure(info) {
    samples++;
    if(!info) {
      if(!invalid) restart();
      return;
    }
    const profile=profiles[mode];
    due(info.now,profile.rate,invalid);
    rememberLens(camera,profile.barrel,post.displayShift);
    if(mode===0) report(info,u.uAutoExposure.value,u.uRaster.value.x,u.uRaster.value.y,true,invalid);
    invalid=false;
  }
  const ready=now=>due.ready(now,profiles[mode].rate,invalid);
  return {configure,display,select,ready,nativeExposure,setInteraction,setResidualAo,get mode(){return mode;},get samples(){return samples;}};
}
