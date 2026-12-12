import assert from 'node:assert/strict';

// Isolate the production materials from exposure, other objects, and
// weather. Illuminate the same small patch through the front and back.
// Read the central texel of a linear target before tone mapping.
async function measureTissue() {
  const T = await import('three');
  const { fernMaterial } = await import('/experimental/src/v2/domotoFern.js');
  const { canopyMaterial } = await import('/experimental/src/v2/canopyLight.js');
  const { scene, renderer } = window.qa;
  const specimen = scene.getObjectByName('Redwood | near field');
  const source = specimen.getObjectByProperty('isInstancedMesh', true);
  const uniforms = { ...source.material.uniforms };
  const sun = new T.DirectionalLight(0xffffff, 0);
  const rig = new T.Scene();
  const camera = new T.OrthographicCamera(-0.055, 0.055, 0.055, -0.055, 0.1, 2);
  camera.position.z = 1;
  const target = new T.WebGLRenderTarget(16, 16);
  const previous = renderer.getRenderTarget();
  const geo = new T.PlaneGeometry(0.18, 0.18);
  function constant(name, ...value) {
    geo.setAttribute(name, new T.Float32BufferAttribute(Array(4).fill(value).flat(), value.length));
  }
  for (const key of ['uTreeSky', 'uGroveRing', 'uCyclesLightning', 'uCyclesTwilight'])
    uniforms[key] = { value: 0 };
  for (const key of ['uTreeAir', 'uTreeMapWeight', 'uGroveEnergy'])
    uniforms[key] = { value: new T.Vector2() };
  uniforms.uGroveSun = { value: new T.Vector3() };
  uniforms.uGroveDetail = uniforms.uGroveCoverage = { value: 1 };
  for (const key of ['aLightBase', 'aLightTip']) constant(key, 0xffffff);
  constant('aSprigAO', 1);
  constant('aSprigHue', 0.5);
  constant('aSprigSeed', 0.04);
  const sprig = new T.InstancedMesh(geo, canopyMaterial(uniforms), 1);
  const fern = fernMaterial(
    new T.Mesh(geo, new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide }))
  );
  rig.add(sun, sprig, fern);
  function sample(power, sign) {
    sun.intensity = Math.PI * power;
    sun.position.set(0.18, 0, sign);
    uniforms.uGroveSun.value.copy(sun.position).normalize();
    uniforms.uGroveEnergy.value.x = power;
    renderer.render(rig, camera);
    const pixel = new Uint8Array(4);
    renderer.readRenderTargetPixels(target, 8, 8, 1, 1, pixel);
    return Array.from(pixel.subarray(0, 3));
  }
  function test(blade, wood) {
    sprig.visible = blade;
    fern.visible = !blade;
    constant('color', ...(blade ? [0.81, 0.95, Number(wood)] : [0.12, 0.24, 0.04]));
    constant('aBlade', 0.52, wood ? -1 : 0.71);
    constant('uv', wood ? 0 : 1.54, 0.48);
    const dark = sample(0, -1);
    const direct = (sign) => sample(1, sign).map((v, i) => v - dark[i]);
    return { rear: direct(-1), front: direct(1) };
  }
  try {
    renderer.setRenderTarget(target);
    return [test(true, false), test(true, true), test(false, false), test(false, true)];
  } finally {
    renderer.setRenderTarget(previous);
    for (const item of [target, geo, sprig, sprig.material, fern.material]) item.dispose();
  }
}

export async function checkTissue(page) {
  await page.waitForFunction(() => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy);
  await page.keyboard.press('5');
  await page.waitForFunction(() => qa.scene.getObjectByName('Redwood | near field')?.visible);
  await page.waitForTimeout(2600);
  const samples = await page.evaluate(measureTissue);
  console.log('Linear RGB above ambient', JSON.stringify(samples));
  for (const i of [0, 2]) {
    const { rear, front } = samples[i];
    assert(rear[1] > Math.max(1, rear[0], rear[2]), 'green transmission through tissue');
    assert(rear[1] < front[1], 'transmitted light weaker than front reflection');
    assert(
      samples[i + 1].rear.every((c) => Math.abs(c) <= 1),
      'opaque stem'
    );
  }
}
