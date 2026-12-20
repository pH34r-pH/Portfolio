// Same metric, fixed-step simulation for the recorded drop and the live handoff.
// The renderer subdivides this cage. No RGB video quantisation or readback is needed.
export const N = 25,
  COUNT = N * N,
  MID = (COUNT - 1) / 2;
export const SIDE = 0.46,
  DS = SIDE / (N - 1),
  // At 180 Hz a fast grip moves under half a cell per projection.
  H = 1 / 180;
export const PIN_Y = 1.08,
  CENTER_Z = -0.657;
export const HOLD = 0.37,
  DROP = 1.6,
  NUM_FRAMES = 41;

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// A gently twisted cone with uneven radial pleats. The bake relaxes this under
// gravity while holding the middle. It also serves as a network-free fallback.
function drape(p) {
  for (let i = 0; i < COUNT; i++) {
    const u = ((i % N) - (N - 1) / 2) * DS;
    const v = (Math.floor(i / N) - (N - 1) / 2) * DS;
    const a = Math.atan2(v, u),
      r = Math.hypot(u, v);
    const b = a * 7 + 0.6 * Math.sin(a * 3 + 1.7) + 2.8 * r;
    const radial = 0.51 + 0.151 * Math.cos(b) + 0.023 * Math.cos(3 * a);
    const phi = a + 0.016 * Math.sin(b) + 1.05 * r + 0.3;
    p[3 * i] = r * radial * Math.cos(phi);
    p[3 * i + 1] = PIN_Y - r * Math.sqrt(1 - radial * radial);
    p[3 * i + 2] = CENTER_Z + r * radial * Math.sin(phi);
  }
}

function createWeave(p, massInv) {
  const edges = [],
    axial = [];
  function seam(a, b, length, compliance) {
    if (length === 1) axial.push(a, b);
    edges.push(a, b, DS * length, compliance);
  }
  for (let i = 0; i < COUNT; i++) {
    const x = i % N,
      y = Math.floor(i / N);
    // Compliance includes the inverse squared time step. Woven yarn resists
    // extension more strongly than shear on the bias or bending across a fold.
    if (x) seam(i, i - 1, 1, 0.002);
    if (y) seam(i, i - N, 1, 0.002);
    if (x && y) {
      seam(i, i - N - 1, Math.SQRT2, 0.64);
      seam(i - 1, i - N, Math.SQRT2, 0.64);
    }
    // Washed cotton buckles easily even though the individual yarns
    // barely stretch. A turned hem still resists a sharp fold.
    if (x >= 2) seam(i, i - 2, 2, y === 0 || y === N - 1 ? 40 : 120);
    if (y >= 2) seam(i, i - 2 * N, 2, x === 0 || x === N - 1 ? 40 : 120);
  }
  const constraints = new Float32Array(edges);
  const yarn = new Uint16Array(axial);
  const lambda = new Float32Array(edges.length / 4);
  function displace(i, j, x, y, z, wa, wb) {
    p[i] += x * wa;
    p[i + 1] += y * wa;
    p[i + 2] += z * wa;
    p[j] -= x * wb;
    p[j + 1] -= y * wb;
    p[j + 2] -= z * wb;
  }

  function solve(reverse) {
    const end = reverse ? -4 : constraints.length;
    for (let k = reverse ? constraints.length - 4 : 0; k !== end; k += reverse ? -4 : 4) {
      const a = constraints[k],
        b = constraints[k + 1],
        c = constraints[k + 3];
      const i = a * 3,
        j = b * 3;
      const x = p[j] - p[i],
        y = p[j + 1] - p[i + 1],
        z = p[j + 2] - p[i + 2];
      const len = Math.sqrt(x * x + y * y + z * z + 1e-15);
      const d = (len - constraints[k + 2] - c * lambda[k >> 2]) / (massInv[a] + massInv[b] + c);
      lambda[k >> 2] += d;
      const wa = (massInv[a] * d) / len,
        wb = (massInv[b] * d) / len;
      displace(i, j, x, y, z, wa, wb);
    }
  }
  // Contact separation can stretch a seam after the last weave pass.
  // Only take up excess length. Pushing a compressed fold open here
  // creates a visible spring. Leave diagonal shear free to move.
  function limitStretch(reverse = false) {
    const limit = DS * 1.04;
    const end = reverse ? -2 : yarn.length;
    for (let k = reverse ? yarn.length - 2 : 0; k !== end; k += reverse ? -2 : 2) {
      const a = yarn[k],
        b = yarn[k + 1],
        i = 3 * a,
        j = 3 * b;
      const dx = p[j] - p[i],
        dy = p[j + 1] - p[i + 1],
        dz = p[j + 2] - p[i + 2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 <= limit * limit) continue;
      const scale = (1 - limit / Math.sqrt(d2)) / (massInv[a] + massInv[b]);
      displace(i, j, dx, dy, dz, scale * massInv[a], scale * massInv[b]);
    }
  }

  return { solve, lambda, limitStretch };
}

// The cell width is twice the contact distance, so eight lookups cover
// each sphere. Distant cells can share a bin as we test actual separation.
function bucket(x, y, z) {
  return (x & 31) | ((y & 15) << 5) | ((z & 15) << 9);
}

function createSelfContact(p, prev, massInv, water) {
  const heads = new Int16Array(8192),
    links = new Int16Array(COUNT);

  function processBucket(a, first, distance) {
    const i = a * 3;
    for (let b = first; b !== -1; b = links[b]) {
      // Immediate cloth neighbours already share an inextensible seam.
      // Allow the larger contact radius to protect diagonal gaps without
      // stretching every edge. Only earlier indices are in the buckets.
      const j = b * 3;
      if (a - b === N || (a - b === 1 && a % N !== 0)) continue;
      const dx = p[j] - p[i],
        dy = p[j + 1] - p[i + 1],
        dz = p[j + 2] - p[i + 2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= distance * distance || d2 < 1e-14) continue;
      const d = Math.sqrt(d2);
      const overlap = distance - d;
      const ux = prev[j] - prev[i],
        uy = prev[j + 1] - prev[i + 1],
        uz = prev[j + 2] - prev[i + 2];
      // Project previous relative position into the current tangent plane.
      // This cancels relative travel only, so folded layers can move together.
      const dot = (dx * ux + dy * uy + dz * uz) / d2;
      const tx = ux - dot * dx,
        ty = uy - dot * dy,
        tz = uz - dot * dz;
      const slip = Math.sqrt(tx * tx + ty * ty + tz * tz);
      // Static contact sticks until the Coulomb limit. Sliding fibres retain
      // kinetic friction and damp yarn grips a little harder.
      const grip = overlap * (0.4 + 0.08 * (water[a] + water[b]));
      const friction = slip <= grip ? 1 : (grip * 0.63) / slip;
      const s = overlap / d;
      const x = dx * s + tx * friction,
        y = dy * s + ty * friction,
        z = dz * s + tz * friction;
      const wa = massInv[a] / (massInv[a] + massInv[b]),
        wb = 1 - wa;
      p[i] -= x * wa;
      p[i + 1] -= y * wa;
      p[i + 2] -= z * wa;
      p[j] += x * wb;
      p[j + 1] += y * wb;
      p[j + 2] += z * wb;
    }
  }

  function separate() {
    heads.fill(-1);
    // The cage represents patches, so cover the diagonal gaps as the
    // folded sheet shears. The rendered hem keeps its own thickness.
    const distance = DS * 1.065,
      scale = 0.5 / distance;
    for (let a = 0; a < COUNT; a++) {
      const i = a * 3;
      const xx = p[i] * scale,
        yy = p[i + 1] * scale,
        zz = p[i + 2] * scale;
      const x0 = Math.floor(xx - 0.5),
        y0 = Math.floor(yy - 0.5),
        z0 = Math.floor(zz - 0.5);
      for (let u = 0; u < 8; u++) {
        const bin = bucket(x0 + (u >> 2), y0 + ((u >> 1) & 1), z0 + (u & 1));
        if (heads[bin] !== -1) processBucket(a, heads[bin], distance);
      }
      const key = bucket(Math.floor(xx), Math.floor(yy), Math.floor(zz));
      links[a] = heads[key];
      heads[key] = a;
    }
  }
  return separate;
}

// The collision cage separates layers by ~20 mm to cover the holes between
// particles. Compress this clearance next to a supporting surface. The curve
// stays monotonic so overlapping hems cannot exchange their depth order.
export const FREE_GAP = 0.204;
export function settledGap(gap) {
  const t = clamp((gap - 0.03) / (FREE_GAP - 0.03), 0, 1);
  return gap * (0.21 + 0.79 * t * t * (3 - 2 * t));
}

function createPropContact(p, floor) {
  let clock, barometer, pencil, shaft;
  function setProps(desk, items) {
    clock = desk.clockGroup;
    barometer = desk.baroGroup;
    pencil = items.find((item) => item.userData.kind === 'pencil');
    shaft = desk.graniteMat?.userData?.contacts?.pencilShaft?.value;
  }

  // A rounded ridge under the coarse grid bridges the pencil between
  // samples. Measure in its local frame, including the tilt off the pad.
  function support(x, z) {
    if (!pencil) return floor;
    const dx = x - pencil.position.x;
    const dz = z - pencil.position.z;
    if (Math.abs(dx) > 0.124 || Math.abs(dz) > 0.124) return floor;
    const u = shaft?.x ?? pencil.userData.axis?.x ?? 1;
    const v = shaft?.z ?? pencil.userData.axis?.y ?? 0;
    const s = clamp(dx * u + dz * v, -0.074, 0.092);
    const d2 = (dx - s * u) ** 2 + (dz - s * v) ** 2;
    const ridge = (pencil.position.y ?? floor + 0.0015) + s * (shaft?.y || 0) - floor + 0.0104;
    return floor + ridge * Math.max(0, 1 - d2 / 0.0009);
  }
  // Keep the hem inside the two dials with clearance for the beveled stands.
  // A moving pencil raises the sheet locally along the length of its shaft.
  function avoidProps(a, k) {
    const dial = a[k] < 0 ? barometer : clock;
    if (dial && Math.abs(a[k]) > Math.abs(dial.position.x) - .087 * dial.scale.x) {
      const size = dial.scale.x;
      const dz = Math.abs(a[k + 2] - dial.position.z);
      const over = a[k + 1] - dial.position.y;
      if (dz < 0.083 * size && over < 0.09 * size) {
        const inset = Math.min(0.087 * size, (0.083 * size - dz) * 5, (0.09 * size - over) * 6);
        a[k] =
          dial === clock ? Math.min(a[k], dial.position.x - inset) : Math.max(a[k], dial.position.x + inset);
      }
    }
    if (pencil && a[k + 1] < floor + 0.04) a[k + 1] = Math.max(a[k + 1], support(a[k], a[k + 2]));
  }
  function contacts(points = p, recorded = false) {
    for (let k = 0; k < points.length; k += 3) {
      // The clip was solved on bare stone. Lift the whole stack above a
      // pencil in playback instead of clamping multiple layers to one point.
      if (recorded && pencil && points[k + 1] < floor + FREE_GAP) {
        const falloff = 1 - (points[k + 1] - floor) / FREE_GAP;
        points[k + 1] += (support(points[k], points[k + 2]) - floor) * falloff;
      }
      avoidProps(points, k);
    }
  }
  return { contacts, setProps, avoidProps, support };
}

function createGrip(p, avoidProps, floor) {
  let grip = -1;
  const handle = new Float32Array(3),
    target = new Float32Array(3),
    tether = new Float32Array(COUNT);
  function catchAt(index) {
    grip = index;
    const offset = grip * 3;
    for (let j = 0; j < 3; j++) handle[j] = target[j] = p[offset + j];
    for (let i = 0; i < COUNT; i++) {
      tether[i] = 1.012 * DS * Math.hypot((i % N) - (grip % N), Math.floor(i / N) - Math.floor(grip / N));
    }
  }
  function release() {
    grip = -1;
  }
  function moveHandle() {
    const x = target[0] - handle[0],
      y = target[1] - handle[1],
      z = target[2] - handle[2];
    // A wipe works against the desk. Ease back to full speed as the pinch lifts.
    const speed = 1.15 + 0.5 * clamp((handle[1] - floor) / 0.07, 0, 1);
    const s = Math.min(0.22, (speed * H) / (1e-9 + Math.sqrt(x * x + y * y + z * z)));
    handle[0] += s * x;
    handle[1] += s * y;
    handle[2] += s * z;
    avoidProps(handle, 0);
    p.set(handle, grip * 3);
  }
  // Inextensible long-range tethers keep a fast fingertip from stretching the
  // fabric while the local weave constraints converge across the sheet.
  function restrict() {
    for (let i = 0; i < COUNT; i++) {
      if (i === grip) continue;
      const k = i * 3;
      const x = p[k] - handle[0],
        y = p[k + 1] - handle[1],
        z = p[k + 2] - handle[2];
      const d2 = x * x + y * y + z * z;
      if (d2 <= tether[i] * tether[i]) continue;
      const s = 1 - tether[i] / Math.sqrt(d2);
      p[k] -= x * s;
      p[k + 1] -= y * s;
      p[k + 2] -= z * s;
    }
  }
  return {
    target,
    catchAt,
    release,
    moveHandle,
    restrict,
    get index() {
      return grip;
    },
  };
}

// Estimate the air trapped in a gathered, falling canopy from the downward
// speed and horizontal spread of the sheet. The pocket vents as the folds
// open, or when they reach the table. This is evaluated on each free drop.
function trappedAir(p, prev, water, floor) {
  let cx = 0,
    cy = 0,
    cz = 0,
    speed = 0,
    radial = 0;
  for (let i = 0; i < p.length; i += 3) {
    cx += p[i];
    cy += p[i + 1];
    cz += p[i + 2];
    speed += prev[i + 1] - p[i + 1];
    radial += p[i] * p[i] + p[i + 2] * p[i + 2];
  }
  if (speed <= 0) return;
  cx /= COUNT;
  cy /= COUNT;
  cz /= COUNT;
  speed /= COUNT * H;
  const spread = Math.sqrt(Math.max(0, radial / COUNT - cx * cx - cz * cz));
  const pocket = clamp((0.17 - spread) * 11, 0, 1) * clamp((cy - floor - 0.03) * 8, 0, 1);
  const impulse = H * H * Math.min(19, speed * speed * 12.6) * pocket;
  if (impulse <= 0) return;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i] - cx,
      z = p[i + 2] - cz;
    const rim = clamp(0.72 + (cy - p[i + 1]) * 3, 0.3, 1.15);
    const lift = (impulse * rim) / (1 + water[i / 3] * 0.7);
    // Air pressure supports the canopy mostly vertically. A strong radial
    // impulse would pull even the interior creases taut before landing.
    const side = (0.3 * lift) / Math.sqrt(0.0004 + x * x + z * z);
    prev[i] -= side * x;
    prev[i + 1] -= 0.87 * lift;
    prev[i + 2] -= side * z;
  }
}

function computeNormals(p, normal) {
  // Project relative air speed onto the material normal. A cupped patch gets
  // lift, while the hanging folds feel little resistance until they unfurl.
  for (let i = 0; i < COUNT; i++) {
    const col = i % N,
      k = i * 3;
    const a = col === 0 ? k : k - 3,
      b = col === N - 1 ? k : k + 3;
    const c = i < N ? k : k - 3 * N,
      d = i >= COUNT - N ? k : k + 3 * N;
    const ux = p[b] - p[a],
      uy = p[b + 1] - p[a + 1],
      uz = p[b + 2] - p[a + 2];
    const vx = p[d] - p[c],
      vy = p[d + 1] - p[c + 1],
      vz = p[d + 2] - p[c + 2];
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const il = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + 1e-13);
    normal[k] = nx * il;
    normal[k + 1] = ny * il;
    normal[k + 2] = nz * il;
  }
}

function integrate(p, prev, water, massInv, normal, grip) {
  for (let i = 0; i < COUNT; i++) {
    const k = 3 * i;
    const weight = 1 / (1 + 0.65 * water[i]);
    massInv[i] = i === grip ? 0 : weight;
    const dx = p[k] - prev[k],
      dy = p[k + 1] - prev[k + 1],
      dz = p[k + 2] - prev[k + 2];
    const nx = normal[k],
      ny = normal[k + 1],
      nz = normal[k + 2];
    const dot = dx * nx + dy * ny + dz * nz;
    const pressure = dot * Math.min(0.6, 14.3 * Math.abs(dot) * weight);
    const drag = 0.99 - 0.008 * water[i];
    prev[k] = p[k];
    prev[k + 1] = p[k + 1];
    prev[k + 2] = p[k + 2];
    p[k] += dx * drag - pressure * nx;
    p[k + 1] += dy * drag - pressure * ny - 9.81 * H * H;
    p[k + 2] += dz * drag - pressure * nz;
  }
}

// Keep the normal corrections from every weave pass. A fold can be
// supported on the first pass even if the last one barely clears the stone.
function createDeskContact(p, prev, water, floor, massInv) {
  const load = new Float32Array(COUNT);
  function resistSlip(i, k) {
    const dx = p[k] - prev[k],
      dz = p[k + 2] - prev[k + 2];
    const slip = Math.sqrt(dx * dx + dz * dz);
    const grip = load[i] * (0.76 + 0.24 * water[i]);
    // A resting patch sticks. A pull above breakaway can still gather
    // the cloth. Dissipate residual sliding speed just once per step.
    const slide = slip <= grip ? 0 : 1 - 0.72 * grip / slip;
    const retained = slide * (0.72 - 0.14 * water[i]);
    p[k] = prev[k] + dx * slide;
    p[k + 2] = prev[k + 2] + dz * slide;
    prev[k] = p[k] - dx * retained;
    prev[k + 2] = p[k + 2] - dz * retained;
    prev[k + 1] = Math.min(prev[k + 1], p[k + 1]);
  }
  return function constrainToDesk(first, last) {
    if (first) load.fill(0);
    let contacts = 0;
    for (let i = 0; i < COUNT; i++) {
      const k = i * 3;
      p[k] = clamp(p[k], -0.465, 0.465);
      p[k + 2] = clamp(p[k + 2], -0.975, -0.384);
      if (p[k + 1] < floor) {
        load[i] += floor - p[k + 1];
        p[k + 1] = floor;
      }
      if (last && load[i] > 0 && massInv[i]) {
        contacts++;
        resistSlip(i, k);
      }
    }
    if (contacts) dampFolds(Math.min(1, (5 * contacts) / COUNT));
  };
  // The lowest three cage layers represent about 15 mm of compressed
  // fabric. Transfer some shear loss through the stack in proportion to
  // the supported area. No drag in flight or on the upper part of a lift.
  function dampFolds(weight) {
    for (let k = 0; k < p.length; k += 3) {
      const t = (p[k + 1] - floor) / (3 * DS);
      if (t >= 1) continue;
      const loss = 0.14 * (1 - t) * weight;
      prev[k] += (p[k] - prev[k]) * loss;
      prev[k + 2] += (p[k + 2] - prev[k + 2]) * loss;
    }
  }
}

export function createClothSolver(floor) {
  const p = new Float32Array(3 * COUNT),
    prev = new Float32Array(p.length);
  drape(p);
  prev.set(p);
  const water = new Float32Array(COUNT),
    massInv = new Float32Array(COUNT);
  const normal = new Float32Array(p.length);
  const { solve, lambda, limitStretch } = createWeave(p, massInv);
  const constrainToDesk = createDeskContact(p, prev, water, floor, massInv);
  const separate = createSelfContact(p, prev, massInv, water);
  const { contacts, setProps, avoidProps, support } = createPropContact(p, floor);
  const grip = createGrip(p, avoidProps, floor);

  function collisionPass(iter, iterations) {
    return iter === 0 || iter === iterations - 1 ||
      (iterations > 6 && (iter === 4 || iter === iterations - 2));
  }

  function step(iterations = 3, captureAir = true) {
    const pinned = grip.index !== -1;
    if (captureAir && !pinned) trappedAir(p, prev, water, floor);
    computeNormals(p, normal);
    integrate(p, prev, water, massInv, normal, grip.index);
    if (pinned) grip.moveHandle();
    lambda.fill(0);
    for (let iter = 0; iter < iterations; iter++) {
      if (pinned) grip.restrict();
      solve(iter & 1);
      if (collisionPass(iter, iterations)) separate();
      if (iter === iterations - 1) {
        limitStretch();
        // A fast lift can pull a softened crease taut in one step. Also
        // propagate tension back towards the opposite edge of the grip.
        if (pinned && iterations <= 3) limitStretch(true);
      }
      constrainToDesk(iter === 0, iter === iterations - 1);
    }
    contacts();
  }

  const { target, catchAt, release } = grip;
  return { p, prev, water, target, step, catchAt, release, setProps, contacts, support };
}
