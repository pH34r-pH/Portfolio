// Run with node scripts/test-air-scattering.mjs.
import assert from 'node:assert/strict';
import { AIR_LIGHT, airResolution, airWeights } from '../site/experimental/src/v2/airVolume.js';
import { blurredBeam, blurRadius, PlumeScatter } from '../site/experimental/src/v2/plumeScatter.js';

const close = (value, target, tolerance=1e-7) =>
  assert.ok(Math.abs(value-target) < tolerance, `${value} should be within ${tolerance} of ${target}`);

// Changing the ray sample budget must preserve brightness. Each composite
// rule integrates cubics exactly, including both ends and shared samples.
for (const panels of [2,4]) {
  const weights=airWeights(panels);
  for (let power=0;power<=3;power++) {
    const value=weights.reduce((sum,w,i)=>sum+w*(i/(weights.length-1))**power,0);
    close(value,1/(power+1));
  }
}
for (const mobile of [false,true]) {
  const size=airResolution(mobile);
  assert.ok(size.every(x=>x>0 && x%4===0), 'workgroups must cover the field exactly');
  assert.ok(size.reduce((n,x)=>n*x,8) <= (mobile?192:1100)*1024);
}
assert.ok(AIR_LIGHT.scatter>0 && AIR_LIGHT.scatter<=AIR_LIGHT.extinction);
assert.ok(Math.exp(-4*AIR_LIGHT.extinction)>.98);

// The split must preserve cross-sectional power as well as slope. A
// discontinuity at R becomes a bright ring when the beam crosses a cell.
const r=blurRadius, n=4096, step=r/n;
let integral=0;
for(let i=0;i<n;i++) {
  const h=(i+.5)*step;
  integral+=h*blurredBeam(h)*step;
}
close(integral,r);
close(blurredBeam(2*r),.5/r);
close(blurredBeam(r-step)*r,1+1/n,1e-6);
assert.ok(Number.isFinite(blurredBeam(0)));

const source={x:0,y:0,z:0};
const scatter=new PlumeScatter();
function column(count,radius) {
  const positions=new Float32Array(count*3);
  for(let i=0;i<count;i++) positions[3*i+1]=.128;
  const smoke={live:count,positions,secondary:new Float32Array(count),
    sizes:new Float32Array(count).fill(radius),opacity:new Float32Array(count).fill(.4/count)};
  scatter.resolve(smoke,source);
  return smoke;
}

const core=column(1,.004).secondary[0];
assert.ok(core>0 && core<.22);
assert.ok(core>scatter.sample(8,.003,0), 'subcell core must be resolved');
const smoke=column(30,.004);
close(smoke.secondary[0],core);
smoke.positions[0]=.08;
scatter.resolve(smoke,source);
assert.ok(smoke.secondary[0]<smoke.secondary[1], 'a parcel leaving the column loses its fill');
for(let i=0;i<smoke.live;i++) smoke.positions[i*3]=.08;
scatter.resolve(smoke,source);
close(smoke.secondary[0],core,2e-6);
assert.ok(scatter.sample(8,0,0)<core*.1, 'no bright trail at the previous position');
smoke.opacity.fill(0);
scatter.resolve(smoke,source);
assert.ok(smoke.secondary.every(x=>x===0), 'no residual light after burn-out');
smoke.opacity.fill(1e3);
smoke.positions[1]=-.01;
smoke.positions[4]=2;
scatter.resolve(smoke,source);
assert.ok(smoke.secondary.every(x=>x>=0 && x<=.22));
assert.equal(smoke.secondary[0]+smoke.secondary[1],0);
console.log('Air integration, beam energy, resolution, drift and extinction passed.');

// --gpu additionally reads back a single HDR pixel through the production
// pipelines. Compare the same sight line with a wall, a closed window and
// a shadow blocker. Alpha carries temporal coverage and must survive.
async function measureAir(samples) {
  const {PerspectiveCamera}=await import('three');
  const {createAirVolume}=await import('/experimental/src/v2/nativeAir.js');
  const device=await(await navigator.gpu.requestAdapter()).requestDevice();
  device.pushErrorScope('validation');
  const frame=new Float32Array(184);
  const camera=new PerspectiveCamera(55,1,.01,10);
  camera.position.y=1;
  camera.updateMatrixWorld();
  camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).toArray(frame);
  frame[47]=1; // centre every solar shadow tap at depth 0.5
  frame.set([0,1,0,1,0,0,-1,8],80);
  frame.set([1,1],96);
  frame.set([1,1,1,1],104);
  const uniform=device.createBuffer({size:frame.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
  const air=await createAirVolume(device,uniform,samples,samples===1);
  const depthTexture=(layers,sampleCount)=>device.createTexture({size:[1,1,layers],sampleCount,format:'depth32float',
    usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING});
  const shadow=depthTexture(3,1),depth=depthTexture(1,samples);
  const light=device.createTexture({size:[1,1],format:'rgba16float',
    usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC});
  const copy=device.createBuffer({size:8,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
  async function sample(distance,blocker,aperture,time=0) {
    frame[100]=time;
    frame[107]=aperture;
    device.queue.writeBuffer(uniform,0,frame);
    const encoder=device.createCommandEncoder();
    function clear(texture,z) {
      const view=texture.createView({dimension:'2d',arrayLayerCount:1});
      encoder.beginRenderPass({colorAttachments:[],depthStencilAttachment:{
        view,depthLoadOp:'clear',depthStoreOp:'store',depthClearValue:z}}).end();
    }
    clear(shadow,blocker);
    const {near,far}=camera;
    clear(depth,far*(distance-near)/((far-near)*distance));
    encoder.beginRenderPass({colorAttachments:[{view:light.createView(),
      clearValue:[0,0,0,.75],loadOp:'clear',storeOp:'store'}]}).end();
    air.draw(encoder,{shadow,depth,light},frame);
    encoder.copyTextureToBuffer({texture:light},{buffer:copy},[1,1]);
    device.queue.submit([encoder.finish()]);
    await copy.mapAsync(GPUMapMode.READ);
    const pixel=Array.from(new Float16Array(copy.getMappedRange()));
    copy.unmap();
    return pixel;
  }
  const lit=await sample(3,1,1);
  const wall=await sample(.3,1,1);
  const outside=await sample(9,1,1);
  const shade=await sample(3,0,1);
  const closed=await sample(3,1,0);
  const moved=await sample(3,1,1,9);
  air.release();
  const error=await device.popErrorScope();
  device.destroy();
  return {lit,wall,outside,shade,closed,moved,error:error?.message};
}

// Compile and draw the actual GLSL fallback, including the roof survey.
async function fallbackSky() {
  const T=await import('three');
  const {createSkyline}=await import('/experimental/src/v2/shinjuku.js');
  const {WEATHER_PRESETS}=await import('/experimental/src/v2/weatherSystem.js');
  const renderer=new T.WebGLRenderer();
  renderer.setSize(160,100);
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(65,1.6,.1,13000);
  camera.position.set(0,1.34,-1.6);
  const {updateSky}=createSkyline(scene);
  const gl=renderer.getContext();
  const pixel=new Uint8Array(4);
  const colours=[];
  for(const id of [0,2,4]){
    updateSky(20,.85,0,{...WEATHER_PRESETS[id],lightning:id===4?1:0});
    renderer.render(scene,camera);
    gl.readPixels(80,50,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
    colours.push(...pixel);
  }
  const error=gl.getError();
  renderer.dispose();
  return {colours,error};
}

// Sample the production atlas with the production distance mapping. The
// solid roof fixture casts a shadow at the same fixed density as open sky.
async function measureDistrict(mobile) {
  const {createSkyVolume,skyPathWGSL}=await import('/experimental/src/v2/nativeSkyVolume.js');
  const {cloudPixels,extinction}=await import('/experimental/src/v2/shinjukuAir.js');
  const {WEATHER_PRESETS}=await import('/experimental/src/v2/weatherSystem.js');
  const d=await(await navigator.gpu.requestAdapter()).requestDevice();
  d.pushErrorScope('validation');
  const air=await createSkyVolume(d,mobile);
  function map(bytes,n) {
    const texture=d.createTexture({size:[n,n],format:'r8unorm',
      usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
    d.queue.writeTexture({texture},bytes,{bytesPerRow:n},[n,n]);
    return texture.createView();
  }
  const noise=map(cloudPixels(),128),open=map(new Uint8Array([0]),1),roof=map(new Uint8Array([255]),1);
  const module=d.createShaderModule({code:`
    struct SkyWeather { fog:f32, cover:f32, day:f32, dusk:f32, rain:f32, snow:f32 }
    @group(0) @binding(0) var tex6:texture_2d<f32>;
    @group(0) @binding(1) var clampSampler:sampler;
    @group(0) @binding(2) var<storage,read_write> samples:array<vec4f>;
    ${skyPathWGSL}
    @compute @workgroup_size(1) fn test() {
      let rays=array(0.,60.,120.,300.,600.,1200.,1800.,3600.);
      for(var i=0u;i<8u;i++){samples[i]=sky_path(vec3f(0,0,-1),rays[i]);}
      samples[8]=vec4f(sky_sheet(-2.,100.),sky_sheet(50.,100.),sky_sheet(103.,100.),sky_sheet(0.,100.));
      let strike=vec3f(0,0,-700);
      let ray=vec3f(0,0,-1);
      samples[9]=vec4f(sky_lightning(strike,ray,120.,.15),sky_lightning(strike,ray,960.,1.2),
        sky_lightning(strike,vec3f(1,0,0),960.,1.2),sky_lightning(strike,ray,0.,0.));
    }`});
  const pipeline=await d.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'test'}});
  const output=d.createBuffer({size:160,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
  const copy=d.createBuffer({size:160,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
  const slots=[air.view,d.createSampler({magFilter:'linear',minFilter:'linear'}),{buffer:output}];
  const group=d.createBindGroup({layout:pipeline.getBindGroupLayout(0),
    entries:slots.map((resource,binding)=>({binding,resource}))});
  const words=new Float32Array(84);
  words.set([0,1.34,-1.8,1],80);
  async function sample(preset,heights,time=0) {
    const wx=WEATHER_PRESETS[preset];
    const params=[1,0,wx.cloudCover,wx.fogDensity,wx.rain,wx.snow,wx.wetness,extinction(wx),time,-time,12,1,0,.6,-.8,0];
    air.prepare({textures:[,,noise,,heights],params},{view:x=>x});
    const encoder=d.createCommandEncoder();
    air.draw(encoder,words);
    const pass=encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0,group);
    pass.dispatchWorkgroups(1);
    pass.end();
    encoder.copyBufferToBuffer(output,0,copy,0,160);
    d.queue.submit([encoder.finish()]);
    await copy.mapAsync(GPUMapMode.READ);
    const values=Array.from(new Float32Array(copy.getMappedRange()));
    copy.unmap();
    return values;
  }
  const clear=await sample(0,open),shade=await sample(0,roof),fog=await sample(2,open),moved=await sample(2,open,42);
  const error=await d.popErrorScope();
  d.destroy();
  return {clear,shade,fog,moved,error:error?.message};
}

async function checkSky(page) {
  const errors=[];
  page.on('console',message=>{if(message.type()==='error') errors.push(message.text().slice(0,1300));});
  const result=await page.evaluate(fallbackSky);
  assert.deepEqual(errors,[]);
  assert.equal(result.error,0);
  assert.notDeepEqual(result.colours.slice(0,3),result.colours.slice(4,7));
  for(const mobile of [false,true]) {
    const {clear,shade,fog,moved,error}=await page.evaluate(measureDistrict,mobile);
    assert.equal(error,undefined);
    for(const values of [clear,shade,fog,moved]) {
      assert.ok(values.every(Number.isFinite));
      assert.equal(values[0],0);
      for(let i=4;i<=24;i+=4) assert.ok(values[i]>values[i-4]);
      assert.equal(values[28],values[24],'atlas clamps before far-field extrapolation');
    }
    assert.ok(clear[9]>shade[9]*4 && clear[8]===shade[8],'roofs block light without changing density');
    assert.ok(fog[12]>clear[12]*6);
    assert.notEqual(fog[12],moved[12]);
    assert.deepEqual(clear.slice(32,36),[0,50,100,0]);
    assert.ok(clear[37]>clear[36] && clear[37]>clear[38] && clear[39]===0);
    console.log(mobile?'Mobile':'Desktop','Shinjuku path, wind, shadow, rain and lightning passed');
  }
}

async function checkPixels() {
  const {launchBrowser}=await import('./sanctuary-gpu-browser.mjs');
  const {installRoutes,parseQaFlags}=await import('./qa_sanctuary.mjs');
  const browser=await launchBrowser();
  try {
    const page=await browser.newPage();
    await installRoutes(page,parseQaFlags([]),new Map());
    const imports={three:'/assets/vendor/three@0.186.1/three.module.js'};
    await page.route('**/air.html',route=>route.fulfill({contentType:'text/html',
      body:'<script type="importmap">'+JSON.stringify({imports})+'</script>'}));
    await page.goto('https://test.invalid/air.html');
    await checkSky(page);
    for(const samples of [1,4]) {
      const {lit,wall,outside,shade,closed,moved,error}=await page.evaluate(measureAir,samples);
      assert.equal(error,undefined);
      assert.ok(lit[0]>wall[0]*4 && wall[0]>0, JSON.stringify({lit,wall}));
      assert.deepEqual(outside,lit,'no indoor air beyond the window');
      assert.notEqual(moved[0],lit[0],'the medium should drift in a fixed beam');
      assert.equal(lit[3],.75);
      assert.deepEqual(shade,[0,0,0,.75]);
      assert.deepEqual(closed,shade);
      console.log(samples+'x coverage, HDR air and foreground',lit[0],wall[0]);
    }
  } finally {
    await browser.close();
  }
}
if(process.argv.includes('--gpu')) await checkPixels();
