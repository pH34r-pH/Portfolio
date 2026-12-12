import assert from 'node:assert/strict';

// Test the local visibility term with the room shadow maps disabled. The
// same receiver, case opening and domain are used in all three passes.
// Looking straight down avoids mistaking the spines for their shadows.
async function sampleShelf() {
  const T = await import('/assets/vendor/three@0.186.1/three.module.js');
  const { shelfField } = await import('/experimental/src/v2/bookContacts.js');
  const { lightLibrary } = await import('/experimental/src/v2/bookLight.js');
  const group = new T.Group();
  const scene = new T.Scene();
  const wood = new T.MeshPhysicalMaterial({ roughness: 0.82 });
  const plane = new T.Mesh(new T.PlaneGeometry(1.12, 0.3), wood);
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = 0.064;
  group.add(plane);
  const book = { x: 0, y: 130, w: 42, h: 260, lip: 15, d: 160, angle: 0, soft: true };
  const field = shelfField([[book], [], [], [], [], []]);
  // RoomSources expands the stock light loop before the case hook runs.
  wood.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_begin>',
      T.ShaderChunk.lights_fragment_begin
    );
  };
  lightLibrary({ group, wood, field });
  const direct = new T.DirectionalLight(0xffffff, 3);
  const bounce = new T.AmbientLight(0xffffff, 0);
  scene.add(group, direct, bounce);
  const camera = new T.OrthographicCamera(-0.56, 0.56, 0.15, -0.15, 0.01, 2);
  camera.position.set(0, 1, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  const { renderer } = qa;
  const target = new T.WebGLRenderTarget(560, 150);
  const previous = renderer.getRenderTarget();
  const pixel = new Uint8Array(4);
  function read(x, depth = 100) {
    renderer.readRenderTargetPixels(target, 280 + x / 2, depth / 2, 1, 1, pixel);
    return pixel[1];
  }
  function measure(x) {
    direct.position.set(x, 0.4, 0.5);
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, camera);
    return { leftPanel: read(-490), lip: read(-490, 10), left: read(-50), right: read(50), open: read(280) };
  }
  try {
    const morning = measure(-1);
    const reverse = measure(1);
    direct.intensity = 0;
    bounce.intensity = 2;
    return { morning, reverse, ambient: measure(-1) };
  } finally {
    renderer.setRenderTarget(previous);
    target.dispose();
    plane.geometry.dispose();
    wood.dispose();
    field.dispose();
  }
}

export async function checkLibrary(page, shot) {
  await page.waitForFunction(() => window.qa && qa.splatRoom.isReady() && !qa.cabinet.busy);
  const { morning, reverse, ambient } = await page.evaluate(sampleShelf);
  console.log('Library light samples', { morning, reverse, ambient });
  assert.ok(morning.left > 30 && reverse.right > 30, 'exposed board receives direct light');
  assert.ok(
    morning.right < morning.left * 0.1 && reverse.left < reverse.right * 0.1,
    'moving light swaps book shadow sides'
  );
  assert.ok(
    morning.leftPanel < morning.lip * 0.1 && morning.lip > 30,
    'upright stops a grazing ray behind the lip'
  );
  assert.ok(ambient.leftPanel < ambient.open * 0.35, 'left panel shields diffuse window light');
  assert.ok(ambient.right < ambient.left * 0.6, 'less sky reaches the far side of the book');
  await page.evaluate(() => qa.plant(1.17, -1.155, -1.57, 0.698, -0.53));
  for (const [hour, name] of [
    [8.2, 'morning'],
    [10.35, 'grazing'],
    [13, 'shade'],
    [23, 'night'],
  ]) {
    await page.evaluate((h) => qa.setSky(h, 0), hour);
    await page.waitForTimeout(1200);
    await shot('library-' + name);
  }
}
