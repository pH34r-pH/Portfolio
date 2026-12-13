// Offline only. Use --camera-study --fixed and FFmpeg in PATH. No video
// encoder, frame readback or capture hooks are present in the shipped page.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';

export function instrument(body) {
  const tick = '    requestAnimationFrame(animate);';
  const time = '  let lastTime = performance.now();';
  assert(body.includes(tick) && body.includes(time));
  return body.replace(tick,
    '    if (window.freeze && !window.advance) return; if (!window.freeze) requestAnimationFrame(animate);')
    .replace(time, time+`
      window.tick = () => {
        window.advance=true;
        animate(lastTime+1000/60);
        window.advance=false;
      };`);
}

const encoder = [
  '-c:v','libx264','-threads','5','-preset','veryfast','-tune','zerolatency','-g','60',
  '-b:v','1500k','-maxrate','1500k','-bufsize','1500k','-pix_fmt','yuv420p',
  '-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-movflags','+faststart',
];

export function video(input,filters,file) {
  const child = spawn('ffmpeg',[
    '-v','error','-y',...input,'-an','-vf',filters,'-frames:v','120',...encoder,file,
  ],{windowsHide:true,stdio:['pipe','ignore','inherit']});
  const done = once(child,'close');
  return {stream:child.stdin,done};
}

async function prepare([name,hour,preset]) {
  qa.setSky(hour,preset);
  window.positionAt = t=>{
    const s = t*t*(3-2*t);
    if (name==='office') qa.plant(1.65,1.63,.795-.41*s,1.35,-.29+.175*s);
    if (name==='rain') qa.plant(-.69+1.6*s,-1.32,.08-.18*s,1.47,-.085-.13*s);
    if (name==='twilight') qa.plant(.14,-1.38,.072-.22*s,1.51,-.045-.044*s);
    if (name==='city') qa.plant(-.44,-1.41,.32-.32*s,1.45,-.104+.076*s);
  };
  window.positionAt(0);
  for (let i=0;i<135;i++) {
    window.tick();
    if (!(i%3)) await new Promise(requestAnimationFrame);
  }
  // At the next 30 Hz boundary, start with a fresh presentation.
  qa.feed.select(0);
  window.tick();
  return qa.cabinet.parked && qa.post.uniforms.uRaster.value.x===1280;
}

function frame(i) {
  const before = qa.feed.samples;
  for (let j=0;j<2;j++) {
    window.positionAt((2*i+j)/239);
    window.tick();
  }
  if (qa.feed.samples-before!==1) throw new Error('Unexpected exposure cadence');
  return qa.renderer.domElement.toDataURL('image/png').split(',')[1];
}

async function shoot(page,file) {
  const {stream,done} = video(['-f','image2pipe','-framerate','30','-i','pipe:0'],
    'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',file);
  try {
    for (let i=0;i<120;i++) {
      const png = await page.evaluate(frame,i);
      if (!stream.write(Buffer.from(png,'base64'))) await once(stream,'drain');
    }
  } finally {
    stream.end();
  }
  assert.equal((await done)[0],0,'FFmpeg failed');
}

export async function record(page,out) {
  await page.waitForFunction(()=>window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy &&
    qa.cloth.progress===1 && qa.office.indirect.uniforms.resolved.value===1 &&
    qa.officeIBL.iblReadyCount>=qa.officeIBL.neededCount);
  await page.evaluate(()=>{window.freeze=true;});
  await page.evaluate(()=>new Promise(requestAnimationFrame));
  for (const take of [['twilight',19.36,0],['city',21.5,0],['office',13,0],['rain',18.7,3]]) {
    assert(await page.evaluate(prepare,take),'Full frame with drawers stowed');
    await shoot(page,path.join(out,take[0]+'.mp4'));
    console.log('Recorded',take[0]);
  }
}
