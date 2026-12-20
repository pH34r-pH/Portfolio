import assert from 'node:assert/strict';
import { Box3, Group, Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { Texture, TextureLoader } from '../site/assets/vendor/three@0.186.1/three.module.js';
import { buildDowntownCity } from '../site/experimental/src/v2/cityBuilder.js';
import { createTraffic } from '../site/experimental/src/v2/cityTraffic.js';
import { CITY, platePixel } from '../site/experimental/src/v2/cityProjection.js';
import { extinction } from '../site/experimental/src/v2/shinjukuAir.js';

const group = new Group();
const render = createTraffic(group);
const [traffic, pedestrians, parked] = group.children;
const clear = {
  cloudCover: 0.16,
  travel: 0,
  time: 1,
  rain: 0,
  snow: 0,
  wetness: 0,
  fogDensity: 0.08,
  lightning: 0,
  sunDir: new Vector3(0, 1, 0),
};

function states(batch) {
  return Array.from({ length: batch.count }, (_, i) => {
    const transform = new Matrix4();
    batch.getMatrixAt(i, transform);
    const position = new Vector3().setFromMatrixPosition(transform);
    const heading = new Vector3(1, 0, 0).transformDirection(transform);
    return { position, heading, size: new Vector3().setFromMatrixScale(transform) };
  });
}

function checkTravel(batch, first, slow, fast) {
  const next = states(batch);
  const heights = first.map(({ position }) => position.y);
  assert(
    Math.abs(heights[0] - (CITY.eye - CITY.drop)) < 0.0001,
    'street is registered to the optical horizon'
  );
  assert(Math.max(...heights) - Math.min(...heights) < 1e-4, 'the ground plane stays level');
  first.forEach(({ position, heading, size }, i) => {
    const step = next[i].position.clone().sub(position);
    const speed = step.length() / 0.1;
    assert(speed >= slow && speed <= fast, 'travel is in metres per second');
    assert(step.normalize().dot(heading) > 0.99999, 'actors face along their velocity');
    assert(next[i].size.equals(size), 'perspective alone changes apparent scale');
  });
}

render(0, null, 1, 0.1, clear);
const cars = states(traffic);
const walkers = states(pedestrians);
const parking = states(parked);
assert.equal(cars.length,62);
assert.equal(walkers.length,27);
assert.equal(parking.length,17);
assert.equal(parked.material.defines.PARKED,1);
render(0.1, null, 1, 0.1, clear);
checkTravel(traffic, cars, 7, 13);
checkTravel(pedestrians, walkers, 0.9, 1.8);

// Verify the full centre lane through a wrap, not just the endpoints.
let observed = 0;
for (let t = 0; t < 24; t += 0.35) {
  render(t, null, 1, 0.1, clear);
  const positions = states(traffic).map((p) => p.position);
  for (const [i, p] of positions.entries()) {
    const [x, y] = platePixel(p.toArray());
    if (x > 775 && x < 1195 && y < 1366 + ((x - 775) * (1175 - 1366)) / 420 + 5) {
      assert(Math.abs(y - 1366 - ((x - 775) * (1175 - 1366)) / 420) < 0.02, 'corner tracking');
      observed++;
    }
    for (let j = 0; j < i; j++) assert(p.distanceTo(positions[j]) > 3.3, 'no overlapping traffic');
  }
}
assert(observed > 300, 'continuous centre lane coverage');

const camera = new PerspectiveCamera(44, 1, 0.05, CITY.far);
camera.position.set(0, 1.4, -1.5);
camera.lookAt(0, 1.4, 1);
camera.updateMatrixWorld();
const before = traffic.instanceMatrix.version;
const fog = { ...clear, fogDensity: 0.96, rain: 0.92 };
assert.equal(render(46, camera, 1, 0.1, fog), false);
assert.equal(traffic.count + pedestrians.count, 0, 'hidden roads submit no instances');
assert.equal(traffic.instanceMatrix.version, before, 'hidden instances do not re-upload');
assert.equal(traffic.material.uniforms.airLoss.value, extinction(fog));
assert.equal(traffic.material.fog, false, 'scene fog cannot double-attenuate street lighting');
assert(extinction(fog) > extinction(clear));

render(54, null, 1, 0.1, clear);
const other = new Group();
createTraffic(other)(54, null, 1, 0.1, clear);
assert.deepEqual(states(traffic), states(other.children[0]), 'invisible traffic keeps the same clock');
assert.deepEqual(states(pedestrians), states(other.children[1]));
assert.deepEqual(states(parked),parking,'parked cars keep their bays as the camera moves');

// Exercise the production assembly without a DOM, stubbing only the
// photographic plates. The street clock must survive looking away.
function district() {
  const load = TextureLoader.prototype.load;
  TextureLoader.prototype.load = () => new Texture();
  try {
    return buildDowntownCity({ slate: { normalMap: null } });
  } finally {
    TextureLoader.prototype.load = load;
  }
}

const city = district();
assert.equal(city.update(3, 0, 0, fog, 46, camera), undefined);
assert.equal(city.group.visible, false);
assert.equal(city.sky.material.uniforms.uRain.value, fog.rain);
city.update(4, 1, 0, clear, 8, null);
assert.equal(city.group.visible, true);
assert.equal(city.sky.material.uniforms.uRain.value, 0);
const street = city.group.children.filter(mesh => mesh.geometry?.attributes.street);
assert.deepEqual(street.map(states), [states(traffic), states(pedestrians), parking]);
assert.ok(city.group.children.every(mesh => mesh===city.sky || new Box3().setFromObject(mesh).max.y<0),
  'Only the skyline, ground traffic and lower ledge should face the office window');
console.log('PASS street-only district, weather, metric traffic, visibility and air attenuation');
