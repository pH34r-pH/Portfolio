import assert from 'node:assert/strict';

// Isolate the production shader to measure linear light before AgX,
// bloom or the luminous city can bias the inverse-square measurement.
async function profile() {
  const T = await import('/assets/vendor/three@0.186.1/three.module.js');
  const { renderer } = qa;
  const lamp = qa.scene.getObjectByName('AV searchlight').clone();
  lamp.position.set(0,0,0);
  lamp.rotation.set(0,0,0);
  const scene = new T.Scene();
  scene.add(lamp);
  const camera = new T.PerspectiveCamera(2*Math.atan(.0625)*180/Math.PI,1,.1,200);
  const target = new T.WebGLRenderTarget(401,401,{type:T.HalfFloatType});
  const prev = renderer.getRenderTarget();
  const values = new Uint16Array(4);
  function get(x,y) {
    renderer.readRenderTargetPixels(target,x,y,1,1,values);
    return T.DataUtils.fromHalfFloat(values[1]);
  }
  function draw(y,z) {
    camera.position.set(0,y,z);
    camera.lookAt(0,-5,0);
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene,camera);
  }
  const result = {};
  try {
    draw(-5,100);
    const beam = range=>get(200,Math.round(200+(5-range)*401/12.5));
    result.side = [1,2,4,4.75,4.85,8,10].map(beam);
    result.edge = [200,222,239,250].map(x=>get(x,200));
    draw(-100,.001);
    result.axial = get(200,200);
  } finally {
    renderer.setRenderTarget(prev);
    target.dispose();
  }
  return result;
}

export async function checkBeam(page,shot) {
  await page.waitForFunction(()=>window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy);
  await page.evaluate(()=>{
    qa.setSky(23,0);
    qa.plant(0,-1.19,0,1.45,.08);
    const craft = qa.scene.getObjectByName('AV searchlight').parent;
    const set = craft.position.set.bind(craft.position);
    craft.position.set = (x,y,z)=>set(1.8,y,z);
  });
  await page.waitForTimeout(2100);
  await shot('night-flight');
  const {side,edge,axial}=await page.evaluate(profile);
  console.log('Beam intensity', {side,edge,axial});
  for (const [near,far] of [[0,1],[1,2],[2,5]]) {
    assert.ok(Math.abs(side[near]/side[far]-4)<.24,'doubling range quarters the signal');
  }
  assert.ok(side[4]/side[3]>.91 && side[6]>0,'continuous beyond the old end cap');
  assert.ok(edge[0]>edge[1] && edge[1]>edge[2] && edge[2]>edge[3],'soft shoulders');
  assert.ok(axial>side[0] && Number.isFinite(axial),'finite on-axis core');
}
