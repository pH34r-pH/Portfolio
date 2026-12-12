import assert from 'node:assert/strict';
import sharp from 'sharp';

export async function checkSkyline(page, shot) {
  const stereo = [];
  await page.waitForFunction(() => window.qa && qa.splatRoom.isReady() &&
    !qa.cabinet.busy && qa.city.sky.material.uniforms.uPlateDay.value.image?.width);
  await page.addStyleTag({ content:
    'body *:not(canvas):not(:has(canvas)){visibility:hidden!important}canvas{visibility:visible!important}' });
  const views = [
    ['centre', 0, 0, -.05], ['left', -1.47, 0, -.05], ['right', 1.47, 0, -.05],
    ['streets', 0, 0, -.42], ['east', -1.2, -1.04, -.25], ['west', 1.2, 1.04, -.25],
    ['up', 0, 0, .58], ['down', 0, 0, -.95], ['dusk', 0, .1, .04, 18.8],
    ['night', 0, 0, -.22, 22], ['storm', 0, 0, -.03, 14, 4],
    ['mist', 0, 0, -.10, 9, 2], ['snow', 0, 0, -.32, 10, 5],
  ];
  for (const [name,x,yaw,pitch,hour=13,preset=0] of views) {
    await page.evaluate(([px,pan,angle,h,w]) => {
      qa.plant(px,-1.46,pan,1.46,angle);
      qa.setSky(h,w);
    },[x,yaw,pitch,hour,preset]);
    await page.waitForFunction(() => Math.abs(qa.camera.position.z + 1.46)<.08);
    await page.evaluate(async () => {
      for (let i=0; i<15; i++) await new Promise(requestAnimationFrame);
    });
    const png = await shot(name);
    if (name==='left' || name==='right') stereo.push(png);
    const width = await page.evaluate(() => qa.city.sky.material.uniforms.uPlateDay.value.image.width);
    assert.ok(width===2048 || width===4096);
    if (name==='centre' || name==='storm') {
      const timing = await page.evaluate(measureView);
      console.log(name, width, JSON.stringify(timing));
      assert.ok(timing.triangles>1000 && timing.triangles<12000);
    }
  }
  if (page.viewportSize().width===1440) await checkStereo(...stereo);
}

// Match patches in the actual rendered pair, including temporal resolve,
// postprocessing and any lens changes. The sky and cars are poor anchors.
export async function checkStereo(left,right) {
  const images = await Promise.all([left,right].map(png => sharp(png).greyscale().raw().toBuffer()));
  const near = shift(images,1090,337,40,228);
  const middle = shift(images,473,315,31,175);
  const far = shift(images,812,308,15,29);
  console.log('Measured lateral shifts in pixels', {near,middle,far});
  assert(Math.abs(near-17)<=2 && Math.abs(middle-13)<=2 && far<=5);
  assert(near>middle && middle>far);
}

function shift([a,b],x,y,w,h) {
  const scores = [];
  for (let d=0; d<30; d++) {
    let error = 0;
    for (let v=y-h; v<y+h; v+=2) {
      for (let i=v*1440+x-w; i<v*1440+x+w; i++) error += Math.abs(a[i]-b[i-d]);
    }
    scores.push(error);
  }
  return scores.indexOf(Math.min(...scores));
}

async function measureView() {
  const ticks = [];
  let last = await new Promise(requestAnimationFrame);
  for (let i=0; i<60; i++) {
    const t = await new Promise(requestAnimationFrame);
    ticks.push(t-last);
    last = t;
  }
  const gl = qa.renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    renderer: info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL),
    triangles: qa.city.sky.geometry.index.count/3,
    meanFps: Math.round(60000/ticks.reduce((a,b) => a+b,0)),
    p95ms: Math.round(ticks.sort((a,b) => a-b)[56]),
    fov: qa.camera.fov,
    pixels: [qa.sceneRT.width,qa.sceneRT.height],
  };
}
