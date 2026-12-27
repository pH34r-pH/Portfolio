// One byte per 2.5 mm sample. The full +/- 3.2 mm range stays inside the
// recess, between the drain below the bed and the inner steel lip.
export const STEP = .0025;
export const WIDTH = 385, DEPTH = 489;
export const HALF_X = (WIDTH - 1) * .5, HALF_Z = (DEPTH - 1) * .5;
export const TOOLS = [
  { name: 'Rake', title: 'Wide wooden rake', teeth: 7, pitch: .032, radius: .112 },
  { name: 'Comb', title: 'Fine detail rake', teeth: 5, pitch: .017, radius: .0425 },
  { name: 'Brush', title: 'Sweep fine broom marks', radius: .045 },
  { name: 'Level', title: 'Smooth with the leveling board', radius: .095 },
  { name: 'Stylus', title: 'Draw a single furrow', radius: .014 },
  { name: 'Trowel', title: 'Scoop sand into raised banks', radius: .049 },
];
const KEY = 'sanctuary.karesansui.v1';

export function onBed(x, z) {
  return Math.abs(x) < .456 && Math.abs(z) < .586;
}

function radius(x, z) {
  return Math.sqrt(x * x + z * z);
}

// Signed distance to the projected stones and the circular lantern plinth,
// in metres. The negative side masks the grains sheltered beneath each.
export function clearance(x, z) {
  const a = x + .14, b = z + .18;
  const c = x - .14, d = z - .06;
  return Math.min(
    radius(.83 * a - .56 * b, (.56 * a + .83 * b) * 1.22) - .14,
    radius(.62 * c + .78 * d, (.62 * d - .78 * c) * 1.14) - .106,
    radius(x + .2, z - .26) - .108
  );
}

// Mizumon around the stones, merging into shallow, wavy parallel lines.
function initial(x, z) {
  const r = Math.min(radius(x + .14, z + .18) - .138, radius(x - .14, z - .06) - .096);
  const merge = Math.min(1, Math.max(0, (r - .053) / .027));
  const lines = Math.cos((z + .024 * Math.sin(x * 7 + z * 2)) * 150);
  const ripple = Math.cos(r * 196.35);
  return Math.round(128 + 78 * (ripple + (lines - ripple) * merge));
}

function restore() {
  try {
    const data = localStorage.getItem(KEY);
    if (data?.length !== WIDTH * DEPTH * 4 / 3) return null;
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(data);
    const binary = atob(data);
    if (binary.length === WIDTH * DEPTH) return Uint8Array.from(binary, c => c.charCodeAt(0));
  } catch { /* Storage can be disabled. Edits still persist across views. */ }
  return null;
}

function save(samples) {
  try {
    if (samples.toBase64) return localStorage.setItem(KEY, samples.toBase64());
    let data = '';
    for (let k = 0; k < samples.length; k += 8192) {
      data += String.fromCharCode(...samples.subarray(k, k + 8192));
    }
    localStorage.setItem(KEY, btoa(data));
  } catch { /* Only the in-memory history is available in restricted frames. */ }
}

// Profiles use distance across the head. The outer shoulders lift the sand
// displaced by the teeth. The broom only partly erases the previous relief.
function profile(tool, across, old) {
  const r = across / tool.radius;
  switch (tool.name) {
    case 'Level': return 128;
    case 'Stylus': return 128 + 48 * Math.exp(-((r - .59) ** 2) * 21) - 110 * Math.exp(-r * r * 11);
    case 'Trowel': return 128 + 124 * Math.exp(-((r - .68) ** 2) * 38) - 122 * Math.exp(-r * r * 8);
    case 'Brush': return 128 + (old - 128) * .28 - 37 * Math.cos(530 * across);
    default: {
      const wave = Math.cos(2 * Math.PI * across / tool.pitch);
      return 128 - (tool.teeth === 7 ? 104 : 84) * (wave + .17 * (2 * wave * wave - 1));
    }
  }
}

function imprint(field, tool, x, z, yaw) {
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  const reach = tool.radius + .007;
  if (clearance(x, z) <= 0) return;
  const lo = Math.max(0, Math.floor((x - reach) / STEP) + HALF_X);
  const hi = Math.min(WIDTH - 1, Math.ceil((x + reach) / STEP) + HALF_X);
  const near = Math.max(0, Math.floor((z - reach) / STEP) + HALF_Z);
  const far = Math.min(DEPTH - 1, Math.ceil((z + reach) / STEP) + HALF_Z);
  for (let j = near; j <= far; j++) {
    const v = (j - HALF_Z) * STEP - z;
    for (let i = lo; i <= hi; i++) {
      const u = (i - HALF_X) * STEP - x;
      const along = Math.abs(u * dx + v * dz);
      if (along > .006) continue;
      const across = Math.abs(u * dz - v * dx);
      const k = j * WIDTH + i;
      if (across > tool.radius || field.blocked[k]) continue;
      const weight = Math.min(1, (.006 - along) / .003, (tool.radius - across) / .005);
      const old = field.samples[k];
      field.samples[k] = Math.round(old + weight * (profile(tool, across, old) - old));
    }
  }
  expand(field, lo, near, hi, far);
}

function expand(field, lo, near, hi, far) {
  const box = field.dirty;
  if (!box) field.dirty = { lo, near, hi, far };
  else {
    box.lo = Math.min(box.lo, lo);
    box.near = Math.min(box.near, near);
    box.hi = Math.max(box.hi, hi);
    box.far = Math.max(box.far, far);
  }
}

function advance(field, tool, from, to) {
  const vx = to.x - from.x, vz = to.z - from.z;
  const length = Math.hypot(vx, vz);
  if (length < STEP) return;
  const angle = Math.atan2(vx, vz);
  if (from.first) from.yaw = angle;
  // A symmetric rake can also be pushed. On reversal keep its orientation
  // instead of drawing a semicircle as the shaft spins through 180 degrees.
  const change = angle - from.yaw;
  const turn = Math.atan2(Math.sin(2 * change), Math.cos(2 * change)) * .5;
  const delta = turn * (1 - Math.exp(-length / .021));
  const steps = Math.ceil((length + Math.abs(delta) * tool.radius) / .005);
  for (let n = from.first ? 0 : 1; n <= steps; n++) {
    const f = n / steps;
    imprint(field, tool, from.x + f * vx, from.z + f * vz, from.yaw + f * delta);
  }
  from.x = to.x;
  from.z = to.z;
  from.yaw += delta;
  from.first = false;
}

export function createSandField() {
  const saved = restore();
  const samples = saved?.length === WIDTH * DEPTH ? saved : new Uint8Array(WIDTH * DEPTH);
  const blocked = new Uint8Array(samples.length);
  for (let k = 0; k < samples.length; k++) {
    const x = (k % WIDTH - HALF_X) * STEP;
    const z = (Math.floor(k / WIDTH) - HALF_Z) * STEP;
    if (samples !== saved) samples[k] = initial(x, z);
    blocked[k] = !onBed(x, z) || clearance(x, z) < 0;
  }
  const history = [];
  let stroke, before;
  function commit() {
    if (!before.some((value, k) => samples[k] !== value)) return;
    history.push(before);
    if (history.length > 12) history.shift();
    save(samples);
  }
  function end() {
    if (!stroke) return;
    if (stroke.first && !stroke.lifted) imprint(field, stroke.tool, stroke.x, stroke.z, stroke.yaw);
    commit();
    before = stroke = null;
  }
  const field = {
    samples,
    blocked,
    get drawing() { return !!stroke; },
    get canUndo() { return history.length > 0; },
    begin(tool, point, yaw) {
      end();
      before = samples.slice();
      stroke = { x: point.x, z: point.z, first: true, yaw, tool };
    },
    move(point) {
      if (!stroke) return;
      if (!point) {
        stroke.lifted = true;
        return stroke.yaw;
      }
      if (stroke.lifted) {
        stroke.x = point.x;
        stroke.z = point.z;
        stroke.first = true;
        stroke.lifted = false;
      }
      advance(field, stroke.tool, stroke, point);
      return stroke.yaw;
    },
    end,
    clear() {
      end();
      before = samples.slice();
      samples.fill(128);
      commit();
      before = null;
      expand(field, 0, 0, WIDTH - 1, DEPTH - 1);
    },
    undo() {
      end();
      if (!history.length) return;
      samples.set(history.pop());
      save(samples);
      expand(field, 0, 0, WIDTH - 1, DEPTH - 1);
    },
  };
  expand(field, 0, 0, WIDTH - 1, DEPTH - 1);
  return field;
}
