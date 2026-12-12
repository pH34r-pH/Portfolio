import assert from 'node:assert/strict';

// Compare actual WebGL outputs with the lighting, UVs, and camera held
// fixed. First two stripes change colour, the third changes finish only.
async function measure() {
  const T = await import('/assets/vendor/three@0.186.1/three.module.js');
  const { finishTimber } = await import('/experimental/src/v2/timber.js');
  const bytes = new Uint8Array(64 * 4);
  for (let i = 0; i < 64; i++) {
    const value = i % 8 < 4 ? 44 : 86;
    bytes.set([value, value, value, i % 16 >= 12 ? 128 : 255], 4 * i);
  }
  const map = new T.DataTexture(bytes, 64, 1);
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.needsUpdate = true;
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 2);
  camera.position.z = 1;
  const wood = new T.MeshPhysicalMaterial({ map, roughness: 0.32 });
  const paper = new T.MeshStandardMaterial({ map });
  paper.onBeforeCompile = qa.scene.getObjectByName('Bound editions / shelf 1').material.onBeforeCompile;
  const test = new T.Mesh(new T.PlaneGeometry(2, 2), wood);
  for (const [key, row] of [
    ['binding', [0, 110, -44, 5]],
    ['trim', [30, 220, 1.66, 7]],
  ]) {
    test.geometry.setAttribute(key, new T.Float32BufferAttribute(Array(4).fill(row).flat(), 4));
  }
  const beam = new T.DirectionalLight(0xffffff, 0.13);
  scene.add(test, beam);
  finishTimber(scene, map);
  for (const surface of [wood, paper]) {
    const prepare = surface.onBeforeCompile;
    surface.onBeforeCompile = function (shader, renderer) {
      prepare.call(this, shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        outgoingLight = vec3(min(1.,material.specularColorBlended.r*7.),
          material.roughness,reflectedLight.directSpecular.r*2.);
        #include <opaque_fragment>
      `
      );
    };
  }
  const { renderer } = qa;
  const previous = renderer.getRenderTarget();
  const target = new T.WebGLRenderTarget(64, 8);
  function sample(material, x) {
    beam.position.set(x, 0, 1);
    test.material = material;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    const data = new Uint8Array(64 * 4);
    renderer.readRenderTargetPixels(target, 0, 4, 64, 1, data);
    return [17, 21, 29].map((i) => Array.from(data.slice(i * 4, i * 4 + 3)));
  }
  try {
    return { axial: sample(wood, 0), side: sample(wood, 1.2), jacket: sample(paper, 0) };
  } finally {
    renderer.setRenderTarget(previous);
    for (const asset of [wood, paper, map, test.geometry, target]) asset.dispose();
  }
}

// A loaded carving can still lose the depth test against its own backer.
// Read the live colour buffer across two complete temporal jitter cycles.
async function panelLuminance() {
  const { DataUtils } = await import('/assets/vendor/three@0.186.1/three.module.js');
  const { sceneRT, renderer, cabinet, camera } = qa;
  const point = cabinet.drawers[2].group.position.clone();
  point.x += 0.122;
  point.z += 0.018;
  point.project(camera);
  const x = Math.round(((point.x + 1) * sceneRT.width) / 2) - 12;
  const y = Math.round(((point.y + 1) * sceneRT.height) / 2) - 10;
  const data = new Uint16Array(24 * 20 * 4);
  const levels = [];
  for (let i = 0; i < 8; i++) {
    await new Promise(requestAnimationFrame);
    renderer.readRenderTargetPixels(sceneRT, x, y, 24, 20, data);
    let total = 0;
    for (let k = 0; k < data.length; k += 4) total += DataUtils.fromHalfFloat(data[k]);
    levels.push(total / (24 * 20));
  }
  return levels;
}

export async function checkFinishes(page, shot) {
  await page.waitForFunction(() => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy);
  const { axial, side, jacket } = await page.evaluate(measure);
  console.log('Specular reflectance, roughness, direct glint', { axial, side, jacket });
  assert.ok(axial[0][0] < axial[1][0] && axial[0][1] > axial[1][1], 'open grain absorbs and scatters');
  assert.ok(axial[1][2] > axial[0][2] && side[1][2] < axial[1][2], 'highlight follows the lamp');
  assert.deepEqual(jacket[0].slice(0, 2), jacket[1].slice(0, 2), 'ink under one continuous laminate');
  assert.ok(jacket[2][0] > jacket[1][0] && jacket[2][1] < jacket[1][1], 'foil overrides the laminate');
  await page.waitForFunction(() => {
    const { spark } = qa.splatRoom;
    return (
      !spark.visible &&
      spark.activeSplats > 0 &&
      qa.cabinet.drawers.every(
        ({ skin }) =>
          skin?.objectModifiers?.length &&
          skin.numSplats > 0 &&
          spark.display.mapping.some(({ node }) => node === skin)
      )
    );
  });
  if (page.viewportSize().width > page.viewportSize().height) {
    const levels = await page.evaluate(panelLuminance);
    console.log(
      'Carved walnut over eight frames',
      levels.map((v) => v.toFixed(4))
    );
    assert.ok(Math.min(...levels) > 0.85 * Math.max(...levels), 'the carving survives temporal jitter');
  }
  await shot('desk');
  for (const [name, pose, hour] of [
    ['drawers', [0.45, 0.36, 0, 0.55, -0.45], 12],
    ['door', [0.7, 0.91, -1.85, 1.1, -0.12], 15],
    ['shelf', [1.09, -0.925, -1.63, 1.18, -0.16], 10],
    ['window', [0.54, 0.73, 0.54, 0.84, -0.02], 19],
    ['floor', [0.1, 0.44, 0, 0.49, -0.38], 23],
  ]) {
    await page.evaluate(
      ({ pose, hour }) => {
        qa.plant(...pose);
        qa.setSky(hour, 0);
      },
      { pose, hour }
    );
    await page.waitForTimeout(2300);
    await shot(name);
  }
}
