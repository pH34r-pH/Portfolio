// Run with node scripts/test-incense-buoyancy.mjs
import assert from 'node:assert/strict';
import * as THREE from '../site/assets/vendor/three@0.186.1/three.module.js';
import { makeSmoke } from '../site/experimental/src/v2/incenseSmoke.js';
import { ThermalColumn } from '../site/experimental/src/v2/thermalColumn.js';

const ember = new THREE.Vector3(0.025, 0.17, -0.03);
const angled = new THREE.Vector3(0.1, -0.8, -0.6).normalize();
const reversed = new THREE.Vector3(-angled.x, angled.y, -angled.z);
const overhead = new THREE.Vector3(0, -1, 0);

// Measure the GPU inputs. Subtracting the centroid distinguishes a fan of
// separate wisps from a column simply blown sideways as one solid streak.
function measure(geometry, begin, end, bottom = -Infinity, top = Infinity) {
  const { position, density, radius } = geometry.attributes;
  let count = 0,
    x = 0,
    z = 0,
    y = 0,
    xx = 0,
    xz = 0,
    zz = 0,
    opacity = 0,
    size = 0,
    coverage = 0;
  for (let i = begin; i < end; i++) {
    const height = position.getY(i) - ember.y;
    if (height < bottom || height >= top) continue;
    count++;
    const dx = position.getX(i) - ember.x;
    const dz = position.getZ(i) - ember.z;
    x += dx;
    z += dz;
    y += height;
    xx += dx * dx;
    xz += dx * dz;
    zz += dz * dz;
    opacity += density.getX(i);
    size += radius.getX(i);
    coverage += density.getX(i) * radius.getX(i) ** 2;
  }
  assert(count > 0, `Missing smoke between ${bottom} and ${top} m`);
  assert(Number.isFinite(coverage + xx + zz + y), 'Nonfinite particle data reached the smoke shader');
  // The smaller eigenvalue of the horizontal covariance is the width
  // across the narrowest axis, independent of the direction of a curl.
  const varianceX = xx / count - (x / count) ** 2;
  const varianceZ = zz / count - (z / count) ** 2;
  const covariance = xz / count - (x * z) / (count * count);
  const sum = varianceX + varianceZ;
  const difference = Math.hypot(varianceX - varianceZ, 2 * covariance);
  return {
    height: y / count,
    rms: Math.sqrt((xx + zz) / count),
    spread: Math.sqrt(Math.max(0, sum)),
    minor: Math.sqrt(Math.max(0, 0.5 * (sum - difference))),
    forward: (x * angled.x + z * angled.z) / count,
    density: opacity / count,
    size: size / count,
    coverage,
  };
}

function seededSmoke(detail) {
  // Rewind turbulence for the undisturbed reference and each intervention.
  let seed = 80519;
  Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const smoke = makeSmoke();
  smoke.setDetail(detail);
  return smoke;
}

function run(fps, detail, action) {
  const smoke = seededSmoke(detail);
  const geo = smoke.points.geometry;
  const position = geo.attributes.position;
  const previous = new Float32Array(position.count);
  const direction = action === 'overhead' ? overhead : action === 'reverse' ? reversed : angled;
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
  const recovery = advance(0.3, action === 'air' || action === 'reverse' ? 1 : 0);
  const affected = measure(geo, 0, cohort);
  assert(affected.height > before.height + 0.002, label + ' lost buoyancy');
  // Isolate parcels born just after release. At measurement they have
  // risen for 200 to 400 ms, well clear of the ember's initial fade-in.
  const replenished = advance(0.2);
  advance(0.1);
  const rise = measure(geo, 0, oldest).height;
  advance(0.1);
  const fresh = measure(geo, recovery, replenished);
  return { label, affected, fresh, rise };
}

function check(fps, detail) {
  const idle = run(fps, detail, 'idle');
  assert(idle.rise >= 0.07 && idle.rise <= 0.09, `${idle.label} rose ${idle.rise} m in the first second`);
  const reverse = run(fps, detail, 'reverse');
  assert(reverse.affected.forward < -0.005, reverse.label + ' breeze did not turn with the camera');
  for (const action of ['air', 'puff', 'overhead', 'sweep']) {
    const { label, affected, fresh } = run(fps, detail, action);
    // Sustained airflow broadens individual wisps. A local impulse also
    // separates their centres, even when the camera looks straight down.
    if (action === 'air') {
      assert(affected.forward > 0.005, label + ' ignored the camera direction');
      assert(affected.size > 1.15 * idle.affected.size, label + ' failed to widen the smoke');
    } else assert(affected.spread > idle.affected.spread + 0.01, label + ' failed to disperse');
    assert(affected.height < idle.affected.height, label + ' did not slow the rise');
    assert(affected.density < 0.9 * idle.affected.density, label + ' retained full density');
    assert(affected.density > 0, label + ' erased the whole plume');
    assert(affected.coverage < 1.15 * idle.affected.coverage, label + ' caused an opacity flash');
    if (action === 'puff') assert(affected.forward > 0.01, label + ' ignored the camera direction');
    assert(fresh.density > 0.8 * idle.fresh.density, label + ' did not replenish');
    assert(fresh.spread < 0.01 && fresh.height > 0.014, label + ' failed to reform a rising core');
  }
  return (100 * idle.rise).toFixed(1);
}

function checkBurnout(smoke, seconds) {
  const geo = smoke.points.geometry;
  const lit = measure(geo, 0, smoke.live).coverage;
  for (let k = 1; k <= 60; k++) {
    smoke.advance(0.1, seconds + k / 10, ember, false, 0, 0.8, angled);
    if (k === 1) {
      const residual = measure(geo, 0, smoke.live).coverage;
      assert(residual > 0.5 * lit && residual < 1.1 * lit, 'Abrupt opacity change at burnout');
    }
  }
  assert.equal(smoke.live, 0);
  assert.equal(geo.drawRange.count, 0);
  assert.equal(smoke.points.visible, false);
}

function checkColumn(detail) {
  const smoke = seededSmoke(detail);
  const geo = smoke.points.geometry;
  const previous = new Float32Array(geo.attributes.position.count);
  // The outdoor wind can still be strong with the room airflow turned off.
  smoke.draft.set(0.052, 0, 0.018);
  for (let k = 1; k <= 270; k++) {
    smoke.advance(0.1, k / 10, ember, true, 0, 0.8, angled);
    // Track parcel identities only before the oldest ones retire. Once the
    // pool turns over, a live parcel can change slots during compaction.
    if (k > 200) continue;
    for (let i = 0; i < smoke.live; i++) {
      const y = smoke.positions[3 * i + 1];
      if (y < ember.y + 0.9 && y <= previous[i]) assert.fail(`Idle parcel ${i} stalled or fell at ${k / 10}s`);
      previous[i] = y;
    }
  }
  assert.equal(geo.drawRange.start, 0);
  assert.equal(geo.drawRange.count, smoke.live);
  let oldest = 0;
  for (let i = 0; i < smoke.live; i++) oldest = Math.max(oldest, smoke.ages[i]);
  assert(oldest > 21 && oldest < 26, `Unexpected live plume age ${oldest}s`);

  // The entire lower column stays centred. Measure short slices as well so
  // the denser base cannot disguise a premature split or a sideways draft.
  for (let i = 0; i < 9; i++) {
    const band = measure(geo, 0, smoke.live, i / 10, (i + 1) / 10);
    assert(band.rms < 0.01, `Idle plume drifted ${band.rms} m at ${band.height} m`);
  }
  const core = measure(geo, 0, smoke.live, 0.25, 0.75);
  const cloud = measure(geo, 0, smoke.live, 1.1);
  const section = measure(geo, 0, smoke.live, 1.15, 1.25);
  assert(section.minor > 0.006, 'Upper smoke collapsed into a ribbon');
  assert(cloud.spread > Math.max(0.015, 3 * core.spread), 'Upper smoke did not diffuse');
  assert(cloud.size > core.size * 1.5, 'Upper particles did not broaden');
  assert(cloud.density > 0 && cloud.density < core.density * 0.7, 'Upper smoke did not thin');
  checkBurnout(smoke, 27);
  const mm = (core.rms * 1000).toFixed(1);
  console.log(`Detail ${detail} core RMS ${mm} mm, cloud spread ${(cloud.spread * 100).toFixed(1)} cm`);
}

function checkRelight() {
  const smoke = seededSmoke(0.5);
  for (let i = 1; i <= 40; i++)
    smoke.advance(0.1, i / 10, ember, i <= 10, 0, 0.8, angled);
  const geo = smoke.points.geometry;
  const survivors = smoke.live;
  const cooled = measure(geo, 0, survivors).coverage;
  smoke.advance(0.01, 4.01, ember, true, 0, 0.8, angled);
  assert(smoke.live > survivors, 'Relighting did not resume emission');
  assert(measure(geo, 0, survivors).coverage < 1.02 * cooled, 'Relighting restored old smoke');
}

// A small rotating puff on a uniform updraft. Check each orientation
// separately because the grid stores the vertical axis last.
function checkRoll(axis, spin) {
  const column = new ThermalColumn(49);
  const plume = { positions: [], velocity: [], weight: [], heat: [], live: 49 };
  const a = (axis + 1) % 3, b = (axis + 2) % 3;
  for (let i = -3; i <= 3; i++) {
    for (let k = -3; k <= 3; k++) {
      // Place the samples directly on grid nodes. No trilinear filtering
      // should affect the change in tangential speed at the inner rim.
      const p = [ember.x + 0.008, ember.y + 0.32, ember.z + 0.008];
      p[a] += 0.016 * i;
      p[b] += 0.016 * k;
      const speed = spin * Math.exp(-0.16 * (i * i + k * k));
      const v = [0, 0.06, 0];
      v[a] -= k * speed;
      v[b] += i * speed;
      plume.positions.push(...p);
      plume.velocity.push(...v);
      plume.heat.push(0.7);
      plume.weight.push(1);
    }
  }
  const before = plume.velocity.slice();
  column.deposit(plume, ember);
  for (let i = 0; i < plume.live; i++) column.mix(plume, i, ember, 0.1);
  const rim = 3 * (4 * 7 + 3);
  const gain = (plume.velocity[rim + b] - before[rim + b]) * Math.sign(spin);
  assert(gain > 0.001 && gain < 0.0065, 'Lost rotation or injected excessive energy');
  assert(Math.abs(plume.velocity[rim + a] - before[rim + a]) < 1e-6, 'Added radial drift');

  // A fresh, uniformly translating puff must not retain a previous curl
  // or roll at its free edges, even with asymmetric mass and empty nodes.
  plume.live = 11;
  for (let i = 0; i < plume.live; i++) {
    plume.weight[i] = 0.1 + i;
    plume.velocity.fill(0.08, i * 3, i * 3 + 3);
  }
  column.deposit(plume, ember);
  for (let i = 0; i < plume.live; i++) {
    column.mix(plume, i, ember, 1);
    for (let k = 0; k < 3; k++) assert(Math.abs(plume.velocity[3 * i + k] - 0.08) < 1e-6);
  }
}

const originalRandom = Math.random;
try {
  for (let axis = 0; axis < 3; axis++) {
    checkRoll(axis, 0.012);
    checkRoll(axis, -0.18);
  }
  checkRelight();
  for (const detail of [0, 1]) checkColumn(detail);
  for (const fps of [20, 120]) {
    for (const detail of [0, 1]) {
      console.log(`${fps} fps, detail ${detail} passed, first-second rise ${check(fps, detail)} cm`);
    }
  }
} finally {
  Math.random = originalRandom;
}
