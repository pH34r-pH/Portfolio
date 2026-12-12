// Run with node scripts/test-incense-buoyancy.mjs
import assert from 'node:assert/strict';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { makeSmoke } from '../site/experimental/src/v2/incenseSmoke.js';

const ember = new THREE.Vector3(0.025, 0.17, -0.03);
const angled = new THREE.Vector3(0.1, -0.8, -0.6).normalize();
const overhead = new THREE.Vector3(0, -1, 0);

// Measure the GPU inputs. Subtracting the centroid distinguishes a fan of
// separate wisps from a column simply blown sideways as one solid streak.
function measure(geometry, begin, end) {
  const { position, density, radius } = geometry.attributes;
  const count = end - begin;
  assert(count > 0, 'Missing smoke particles');
  let x = 0,
    z = 0,
    y = 0,
    radius2 = 0,
    opacity = 0,
    size = 0,
    coverage = 0;
  for (let i = begin; i < end; i++) {
    const dx = position.getX(i) - ember.x;
    const dz = position.getZ(i) - ember.z;
    x += dx;
    z += dz;
    y += position.getY(i) - ember.y;
    radius2 += dx * dx + dz * dz;
    opacity += density.getX(i);
    size += radius.getX(i);
    coverage += density.getX(i) * radius.getX(i) ** 2;
  }
  return {
    height: y / count,
    spread: Math.sqrt(Math.max(0, radius2 / count - (x * x + z * z) / (count * count))),
    forward: (x * angled.x + z * angled.z) / count,
    density: opacity / count,
    size: size / count,
    coverage,
  };
}

function run(fps, detail, action) {
  // Rewind turbulence for the undisturbed reference and each intervention.
  let seed = 80519;
  Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const smoke = makeSmoke();
  smoke.setDetail(detail);
  const geo = smoke.points.geometry;
  const position = geo.attributes.position;
  const previous = new Float32Array(position.count);
  const direction = action === 'overhead' ? overhead : angled;
  const aim = ember.clone().add(new THREE.Vector3(0, 0.03, 0));
  const ray = new THREE.Ray(aim.addScaledVector(direction, -1), direction);
  const label = `${action}, ${fps} fps, detail ${detail}`;
  let frame = 0;
  // No particles retire during this short interval. Compare the same live
  // particles frame by frame, including immediately after a downward impulse.
  function advance(seconds, air = 0) {
    for (let k = 0; k < Math.round(seconds * fps); k++) {
      smoke.advance(1 / fps, ++frame / fps, ember, true, air, 0.8, direction);
      for (let i = 0; i < geo.drawRange.count; i++) {
        const y = position.getY(i);
        if (!(y >= (previous[i] || ember.y) - 1e-7))
          assert.fail(`${label} particle ${i} fell on frame ${frame}`);
        previous[i] = y;
      }
    }
    return geo.drawRange.count;
  }
  const oldest = advance(0.05);
  const cohort = advance(0.35);
  const before = measure(geo, 0, cohort);
  if (action === 'sweep') smoke.disturb(ray, new THREE.Vector3(0, -0.085, 0), false);
  if (action === 'puff' || action === 'overhead') smoke.disturb(ray, new THREE.Vector3(), true);
  const recovery = advance(0.3, action === 'air' ? 1 : 0);
  const affected = measure(geo, 0, cohort);
  assert(affected.height > before.height + 0.002, label + ' lost buoyancy');
  advance(0.3);
  const rise = measure(geo, 0, oldest).height;
  const fresh = measure(geo, recovery, advance(0.1));
  return { label, affected, fresh, rise };
}

function check(fps, detail) {
  const idle = run(fps, detail, 'idle');
  assert(idle.rise >= 0.12 && idle.rise <= 0.16, `${idle.label} rose ${idle.rise} m in the first second`);
  for (const action of ['air', 'puff', 'overhead', 'sweep']) {
    const { label, affected, fresh } = run(fps, detail, action);
    // Sustained airflow broadens individual wisps. A local impulse also
    // separates their centres, even when the camera looks straight down.
    if (action === 'air') {
      assert(affected.forward > 0.005, label + ' ignored the camera direction');
      assert(affected.size > 1.15 * idle.affected.size, label + ' failed to widen the smoke');
    } else assert(affected.spread > idle.affected.spread + 0.01, label + ' failed to disperse');
    assert(affected.density < 0.9 * idle.affected.density, label + ' retained full density');
    assert(affected.density > 0, label + ' erased the whole plume');
    assert(affected.coverage < 1.15 * idle.affected.coverage, label + ' caused an opacity flash');
    if (action === 'puff') assert(affected.forward > 0.01, label + ' ignored the camera direction');
    assert(fresh.density > 0.8 * idle.fresh.density, label + ' did not replenish');
    assert(fresh.spread < 0.01 && fresh.height > 0.01, label + ' failed to reform a rising core');
  }
  return (100 * idle.rise).toFixed(1);
}

const originalRandom = Math.random;
try {
  for (const fps of [20, 120]) {
    for (const detail of [0, 1]) {
      console.log(`${fps} fps, detail ${detail} passed, first-second rise ${check(fps, detail)} cm`);
    }
  }
} finally {
  Math.random = originalRandom;
}
