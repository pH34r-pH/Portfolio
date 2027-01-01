import { makeSmokePoints } from './incenseSmoke.js';

// A brief, bounded burst, separate from the continuously burning incense.
// Dimensions are local to the six posts and the underside of the stone cap.
const count = 48, duration = .74, life = 1.85;

export function wickSmoke(lantern) {
  const pos = new Float32Array(3 * count);
  const radius = new Float32Array(count), density = new Float32Array(count);
  const points = makeSmokePoints(pos, radius, density, new Float32Array(count));
  points.name = 'Cooling wick';
  points.raycast = () => {};
  points.visible = false;
  lantern.add(points);
  const geometry = points.geometry, u = points.material.uniforms;
  const a = geometry.attributes;
  geometry.setDrawRange(0, 0);
  let clock = Infinity, seed = 0, stop = duration;
  function toggle(lit) {
    if (lit) {
      stop = Math.min(clock, duration);
    } else {
      seed = (seed + 2.4) % (2 * Math.PI);
      clock = 0;
      stop = duration;
    }
  }

  function update(dt, day, heat) {
    if (clock > stop + life) return;
    clock += dt;
    let n = 0;
    for (let i = 0; i < count; i++) {
      const born = (i + .5) * duration / count;
      const t = clock - born;
      if (born > stop || t <= 0 || t >= life) continue;
      // Vent down the gap between two pillars. The cap deflects the hot
      // trail sideways until it clears the 156 mm eave, then it can rise.
      const along = .132 * t + .032 * (1 - Math.exp(-5 * t));
      const roll = Math.sin(seed + 12 * born - 3 * t);
      pos[3*n] = (.002 + along * .051) * roll;
      pos[3*n+1] = .362 + .039 * (1 - Math.exp(-4 * t)) +
        .112 * Math.max(0, along - .165) / .132 + .002 * Math.sin(17 * born + seed);
      pos[3*n+2] = -along;
      radius[n] = .003 + .011 * t + .0025 * t * roll;
      density[n] = .092 * Math.min(1, t * 16) * (1 - t / life) ** 2 * (1 - .82 * born / duration);
      n++;
    }
    points.visible = n > 0;
    geometry.setDrawRange(0, n);
    if (!n) return;
    u.uDay.value = day;
    lantern.getWorldPosition(u.uEmber.value).y += .362;
    u.uHeat.value = heat * .004;
    a.position.needsUpdate = a.radius.needsUpdate = a.density.needsUpdate = true;
  }
  return { toggle, update };
}
