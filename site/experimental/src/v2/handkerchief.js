import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { DESK_Y } from './deskBuilder.js';
import {
  N,
  COUNT,
  DS,
  H,
  PIN_Y,
  CENTER_Z,
  HOLD,
  DROP,
  NUM_FRAMES,
  createClothSolver,
  settledGap,
  FREE_GAP,
} from './handkerchiefDynamics.js';
import { createLinenSurface } from './handkerchiefSurface.js';

const floor = DESK_Y + 0.004;
const { clamp, lerp, smootherstep } = THREE.MathUtils;
const DIM = COUNT * 3;
const recordingUrl = new URL('../../assets/handkerchief.bin', import.meta.url);

// While the clip downloads use a local approximation, also usable when offline.
function fallbackPose(out, pinch, t) {
  const open = smootherstep(t, 0.04, 0.32),
    fall = smootherstep(t, 0, 0.68);
  for (let i = 0; i < COUNT; i++) {
    const u = (i % N) / (N - 1) - 0.5,
      v = Math.floor(i / N) / (N - 1) - 0.5,
      k = 3 * i;
    const wave = Math.sin(22 * u + 8 * v) * Math.cos(v * 32 - u * 3);
    out[k] = lerp(pinch[k], u * 0.38 + 0.013 * wave, open) + 0.11 * fall;
    out[k + 1] =
      lerp(pinch[k + 1], floor + 0.016 * (1 + wave), fall) +
      (Math.abs(u) + Math.abs(v)) * 0.164 * Math.sin(Math.PI * open);
    out[k + 2] = lerp(pinch[k + 2], CENTER_Z + v * 0.35 + 0.015 * wave, open);
  }
}

function readPose(out, pinch, clip, t) {
  if (!clip) return fallbackPose(out, pinch, t);
  const s = t * (NUM_FRAMES - 1),
    frame = Math.floor(s);
  const a = DIM * frame,
    b = DIM * Math.min(NUM_FRAMES - 1, frame + 1);
  for (let i = 0; i < DIM; i++) out[i] = lerp(clip[a + i], clip[b + i], s - frame) / 8000;
}

// Three layers per direction, with a little separation between folded sheets.
function foldedEdge(t) {
  const u = t * 3;
  return (Math.abs(u - 2 * Math.floor((u + 1) / 2)) - 0.5) * 0.153;
}

// Only one grip point needs the inverse of the display transform. A
// sub-millimetre bisection keeps a low grab attached during a slow lift.
function gripHeight(y, base) {
  if (y <= base || y >= base + FREE_GAP) return Math.max(base, y);
  let low = y - base,
    high = FREE_GAP;
  for (let i = 0; i < 11; i++) {
    const gap = 0.5 * (low + high);
    if (settledGap(gap) < y - base) low = gap;
    else high = gap;
  }
  return base + high;
}

function createTouch(state, sim, group) {
  const { p } = sim;
  const hit = new THREE.Vector3(),
    cursor = new THREE.Vector3(),
    axis = new THREE.Vector3();
  const dragPlane = new THREE.Plane(),
    deskPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -floor);
  function stopTouch() {
    state.grabbed = false;
    sim.release();
    state.accumulator = 0;
    state.quiet = 0;
  }

  // Capture the surface under the pointer, keep the remainder of the cached
  // velocity field and let the solver take over. Only seek() rejoins playback.
  function grab(point, uv) {
    if (state.mode === 'lift') return false;
    hit.copy(point);
    group.worldToLocal(hit);
    let particle = 0;
    if (uv) {
      // Material-space targeting keeps a folded-over hem from grabbing an
      // unrelated layer that happens to be closer to a control particle.
      const u = Math.round(clamp(uv.x, 0, 1) * (N - 1));
      const v = Math.round(clamp(1 - uv.y, 0, 1) * (N - 1));
      particle = v * N + u;
    } else {
      let best = Infinity;
      for (let i = 0; i < COUNT; i++) {
        const k = i * 3;
        const d = (p[k] - hit.x) ** 2 + (p[k + 1] - hit.y) ** 2 + (p[k + 2] - hit.z) ** 2;
        if (d < best) {
          best = d;
          particle = i;
        }
      }
    }
    stopTouch();
    sim.catchAt(particle);
    state.mode = 'live';
    state.grabbed = true;
    hit.fromArray(sim.target);
    const base = sim.support(hit.x, hit.z);
    hit.y = base + settledGap(hit.y - base);
    return true;
  }
  function drag(ray) {
    if (!state.grabbed) return;
    // A vertical screen-facing plane makes an upward gesture lift. Near the
    // desk switch continuously to the tabletop plane for wiping in depth.
    axis.subVectors(ray.origin, hit).setY(0).normalize();
    dragPlane.setFromNormalAndCoplanarPoint(axis, hit);
    if (!ray.intersectPlane(dragPlane, cursor)) return;
    if (cursor.y < floor && ray.direction.y < -0.001) ray.intersectPlane(deskPlane, cursor);
    sim.target[0] = clamp(cursor.x, -0.43, 0.43);
    sim.target[2] = clamp(cursor.z, -0.95, -0.39);
    sim.target[1] = gripHeight(Math.min(cursor.y, PIN_Y + 0.19), sim.support(sim.target[0], sim.target[2]));
  }
  function release() {
    if (!state.grabbed) return;
    stopTouch();
  }
  return { stopTouch, grab, drag, release };
}

function createRecording(state, sim, surface, stopTouch) {
  const { p, prev, water } = sim;
  const initial = p.slice(),
    pinch = p.slice();
  let clip = null;
  const ready = fetch(recordingUrl)
    .then((response) => {
      if (!response.ok) throw new Error('missing drop');
      return response.arrayBuffer();
    })
    .then((bytes) => {
      if (bytes.byteLength !== DIM * NUM_FRAMES * 2) throw new Error('invalid drop');
      clip = new Int16Array(bytes);
      readPose(pinch, initial, clip, 0);
      if (state.mode === 'play' || state.mode === 'seek') {
        sample(state.progress);
        surface.update(p, water, true);
      }
      return true;
    })
    .catch(() => false);

  function sample(t) {
    state.progress = clamp(t, 0, 1);
    readPose(p, initial, clip, state.progress);
    sim.contacts(p, true);
    if (state.progress <= 0 || state.progress >= 1) prev.set(p);
    else {
      readPose(prev, initial, clip, Math.max(0, state.progress - H / DROP));
      sim.contacts(prev, true);
    }
  }

  function reset() {
    stopTouch();
    state.hold = HOLD;
    state.mode = 'play';
    sample(0);
    surface.update(p, water, true);
  }
  function seek(t) {
    stopTouch();
    state.mode = 'seek';
    state.hold = 0;
    sample(t);
    surface.update(p, water, true);
  }
  function resume() {
    if (state.mode === 'seek') state.mode = 'play';
  }

  function play(dt) {
    let changed = false;
    if (state.mode === 'play' && state.progress < 1) {
      const moving = Math.max(0, dt - state.hold);
      state.hold = Math.max(0, state.hold - dt);
      if (moving > 0) {
        sample(state.progress + moving / DROP);
        changed = true;
      }
    }
    return changed;
  }

  return { ready, pinch, sample, reset, seek, resume, play };
}

function createDrawerLift(state, sim, surface, group, stopTouch, pinch) {
  const { p, water } = sim;
  const departure = p.slice();
  let returning = false,
    lastLift = 0;
  // The returning cloth retains the exact manipulated pose at t=1. The pinch
  // clears the drawer before moving rearward, with the hem trailing behind.
  function setLift(t, origin) {
    t = clamp(t, 0, 1);
    if (state.mode !== 'lift') {
      returning = t > 0.5;
      if (returning) departure.set(p);
      stopTouch();
      state.mode = 'lift';
    } else if (t > lastLift && lastLift === 0) returning = false;
    lastLift = t;
    group.visible = true;
    const settle = returning ? smootherstep(t, 0.72, 1) : 0;
    for (let i = 0; i < COUNT; i++) {
      const u = (i % N) / (N - 1),
        v = Math.floor(i / N) / (N - 1);
      const trail = Math.hypot(u - 0.5, v - 0.5);
      const rise = smootherstep(t, trail * 0.23, 0.55 + trail * 0.12);
      const cross = smootherstep(t, 0.34 + trail * 0.12, 0.96);
      const k = i * 3;
      const x = lerp(origin.x + foldedEdge(u), origin.x + pinch[k], rise) - origin.x * cross;
      const y = lerp(origin.y + 0.006 + 0.017 * (u + v / 3), pinch[k + 1], rise);
      const z =
        lerp(origin.z + foldedEdge(v), origin.z + pinch[k + 2] - CENTER_Z, rise) +
        (CENTER_Z - origin.z) * cross;
      p[k] = lerp(x, departure[k], settle);
      p[k + 1] = lerp(y + 0.026 * rise * Math.sin(Math.PI * cross), departure[k + 1], settle);
      p[k + 2] = lerp(z, departure[k + 2], settle);
    }
    surface.update(p, water, true, settle);
  }
  return setLift;
}

function createWicking(state, sim, weir) {
  const { p, water } = sim;
  const nextWet = water.slice();
  let wet = false,
    transferTime = 0;

  function absorb(dt) {
    if (!weir?.wipe) return false;
    let peak = 0;
    for (let i = 0; i < COUNT; i++) {
      const k = 3 * i;
      let w = water[i];
      if (p[k + 1] <= floor + 0.004 && w < 0.98 && weir.sampleWetness(p[k], p[k + 2]) > 0.008) {
        w += weir.wipe(p[k], p[k + 2], DS * 1.12, Math.min(0.88, dt * 12) * (1 - w));
      }
      // Wick through adjacent yarns in UV space, then slowly evaporate.
      const left = i % N ? i - 1 : i,
        right = i % N === N - 1 ? i : i + 1;
      const above = i < N ? i : i - N,
        below = i >= COUNT - N ? i : i + N;
      const lap = water[left] + water[right] + water[above] + water[below] - 4 * water[i];
      nextWet[i] = clamp(w + lap * Math.min(0.16, 1.4 * dt) - dt * 0.009, 0, 1);
      peak = Math.max(peak, nextWet[i]);
    }
    const wasWet = wet;
    wet = peak > 0;
    if (wet || wasWet) water.set(nextWet);
    return wet || wasWet;
  }

  function transfer(dt) {
    transferTime += dt;
    let dyed = false;
    if (state.mode !== 'lift' && transferTime >= 1 / 20) {
      dyed = absorb(Math.min(0.1, transferTime));
      transferTime = 0;
    }
    return dyed;
  }
  return transfer;
}

function trackProps(state, sim, sample) {
  let pencil = null,
    lastX = 0,
    lastZ = 0;
  function setProps(desk, items) {
    sim.setProps(desk, items);
    pencil = items.find((item) => item.userData.kind === 'pencil')?.position;
    if (pencil) {
      lastX = pencil.x;
      lastZ = pencil.z;
    }
  }

  function checkPencil() {
    let changed = false;
    if (pencil && (pencil.x !== lastX || pencil.z !== lastZ)) {
      lastX = pencil.x;
      lastZ = pencil.z;
      if (state.mode === 'live') state.quiet = 0;
      else if (state.mode === 'seek' || state.progress === 1) {
        sample(state.progress);
        changed = true;
      }
    }
    return changed;
  }

  return { setProps, checkPencil };
}

function liveStep(state, sim, dt) {
  const { p, prev } = sim;
  let changed = false;
  if (state.mode === 'live' && state.quiet < 0.2) {
    state.accumulator += dt;
    while (state.accumulator >= H) {
      sim.step();
      state.accumulator -= H;
      changed = true;
    }
    if (!state.grabbed) {
      let motion = 0;
      for (let i = 0; i < p.length; i++) motion += (p[i] - prev[i]) ** 2;
      state.quiet = motion < COUNT * (0.038 * H) ** 2 ? state.quiet + dt : 0;
    }
  }
  return changed;
}

export function createHandkerchief(textures, weir) {
  const sim = createClothSolver(floor);
  const { p, water } = sim;
  const surface = createLinenSurface(textures.hemp, floor, sim.support);
  const group = new THREE.Group();
  group.name = 'Linen drawer';
  group.add(surface.mesh, surface.shadow);
  const state = { mode: 'play', progress: 0, hold: HOLD, grabbed: false, accumulator: 0, quiet: 0 };
  const { stopTouch, grab, drag, release } = createTouch(state, sim, group);
  const { ready, pinch, sample, reset, seek, resume, play } = createRecording(state, sim, surface, stopTouch);
  const setLift = createDrawerLift(state, sim, surface, group, stopTouch, pinch);
  const transfer = createWicking(state, sim, weir);
  const { setProps, checkPencil } = trackProps(state, sim, sample);

  function update(dt, visibility = 1, finish = 0) {
    group.visible = visibility > 0.02;
    if (!group.visible) return state.progress;
    surface.finish(finish);
    dt = clamp(dt, 0, 1 / 15);
    const pencilMoved = checkPencil();
    const played = play(dt);
    const simulated = liveStep(state, sim, dt);
    const dyed = transfer(dt);
    const changed = pencilMoved || played || simulated;
    if (changed || dyed) surface.update(p, water, changed);
    return state.progress;
  }

  surface.finish(0);
  reset();
  return {
    group,
    mesh: surface.mesh,
    shadow: surface.shadow,
    setDetail: surface.setDetail,
    setPattern: surface.setPattern,
    getPattern: surface.getPattern,
    center: surface.center,
    ready,
    reset,
    update,
    grab,
    drag,
    release,
    seek,
    resume,
    setLift,
    setProps,
    get progress() {
      return state.progress;
    },
  };
}
