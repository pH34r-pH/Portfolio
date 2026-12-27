// Single source of truth for the static Sanctuary office: room shell,
// window aperture, emitters, stationary blockers and diffuse reflectance.
// The renderer (roomBuilder, roomSources, roomLighting, indirectLight,
// propLighting, roomAir) and the three bakes (bake_sanctuary_light.py,
// bake-room-sources.mjs, bake_office_probes.mjs) read these values. No
// imports, so Node and Blender (through `node -e`) can evaluate it alone.
//
// Coordinates are Three.js metres: +x toward the hallway, +y up and +z
// toward the lounge. The window lies at z = -1.83.

const { cos, sin, PI, hypot, atan2 } = Math;

export const ROOM = Object.freeze({ width: 3.66, depth: 3.66, height: 2.95, halfWidth: 1.83 });

// Curtain wall. Glass plane, reveal depths and the two mullions that split
// the three lights. windowSun() projects the solar disk through this frame.
export const WINDOW = Object.freeze({
  glassZ: -1.81,
  centreY: 1.46,
  halfWidth: 1.759,
  halfHeight: 1.37,
  revealX: 0.055,
  revealY: 0.07,
  mullionX: 1.16,
  mullionHalf: 0.031,
  mullionReveal: 0.055,
  sill: 0.09,
  head: 2.83,
  // Solar half-angle in radians (0.266 degrees).
  solarHalfAngle: 0.00465,
});

// The frosted hallway light, seen from the office through acid-etched
// glass. The pane is a single rectangular emitter. Its radiance is brighter
// toward the troffers and leaves the pane with a forward-scattered lobe.
export const HALL = Object.freeze({
  x: 1.826,
  z: 0.19,
  width: 1.16,
  bottom: 0.04,
  top: 2.91,
  // Relative radiance at the bottom and top halves of the pane.
  gradient: [0.84, 1.16],
  // Fraction of the transmitted radiance in the cosine-weighted lobe.
  // Zero would be a Lambertian diffuser, one a pure cosine lobe.
  roughTransmission: 0.32,
  spot: [2.05, 2.02, 0.19],
  spill: [1.59, 0.98, 0.19],
  // Hall intensity at night in sourceBalance (146 / 65). The visible pane
  // and every emissive trim were authored at this exposure.
  nightIntensity: 146 / 65,
});

export const LAMP = Object.freeze({
  position: [-1.24, 1.18, -0.18],
  target: [0.05, 0.36, -0.58],
  angle: 0.34 * PI,
  penumbra: 0.8,
  diffuserRadius: 0.1,
  // Depth range of its shadow map. Three takes the far plane from `reach`.
  near: 0.22,
  reach: 6.2,
});

export const OIL = Object.freeze({
  position: [-1.38, 0.384, 1.3],
  // Raked sand around the lantern, the main oil-lit reflector.
  sand: { centre: [-1.18, 0.0115, 1.04], size: [0.96, 1.22], reflectance: 0.42 },
  // Mean fraction of the flame that escapes between the six pillars.
  escape: 0.22,
});

export const DESK = Object.freeze({ y: 0.42, z: -0.58, top: [1.55, 0.048, 0.82] });

// Diffuse reflectance per material class. `measured` is the decoded linear
// albedo texture mean multiplied by the rendered material colour (and the
// shader tint where a finish rescales it). `range` is the plausible span for
// the real finish described by the scene. Bakes use `bake`, the measured
// value clamped into that range: the scans are under-exposed charcoal, but
// no real carpet or plaster is darker than a few percent.
function finish(measured, range) {
  const bake = measured.map((v) => Math.min(range[1], Math.max(range[0], v)));
  return Object.freeze({ measured: Object.freeze(measured), range: Object.freeze(range), bake: Object.freeze(bake) });
}
export const REFLECTANCE = Object.freeze({
  // carpet_albedo (.0067,.0073,.0086) through textileFinish's tint.
  carpet: finish([0.0073, 0.0084, 0.0113], [0.025, 0.06]),
  // wall_albedo (.0142,.0157,.0179) x (.76,.75,.72).
  plaster: finish([0.0108, 0.0118, 0.0129], [0.04, 0.1]),
  ceiling: finish([0.0087, 0.0096, 0.0107], [0.04, 0.1]),
  // walnut_albedo (.267,.191,.130) x 0x644836.
  walnut: finish([0.034, 0.0124, 0.0048], [0.03, 0.12]),
  // grey_slate_albedo (.020,.023,.028) x 0x818687.
  slate: finish([0.0044, 0.0056, 0.0067], [0.04, 0.09]),
  granite: finish([0.06, 0.062, 0.066], [0.05, 0.14]),
  foliage: finish([0.05, 0.107, 0.03], [0.03, 0.12]),
  quilt: finish([0.154, 0.154, 0.132], [0.1, 0.35]),
  sand: finish([0.42, 0.4, 0.36], [0.3, 0.55]),
  steel: finish([0.04, 0.045, 0.05], [0.03, 0.12]),
});

// The scans are photographs of dark samples, far below the reflectance of the
// finish itself. The native renderer applies these gains, which keep the hue
// and the relative stain of every piece that shares a scan. The carpet's own
// charcoal tint multiplies its scan, hence the large number.
export const SCAN_GAIN = Object.freeze({
  'carpet_albedo.webp': 320,
  'wall_albedo.webp': 6,
  'walnut_albedo.webp': 2.3,
  'grey_slate_albedo.webp': 3.2,
});

// Reflectances used by the legacy Cycles atlas before this calibration.
// The runtime scales an old atlas by the ratio, the new bake needs none.
export const LEGACY_BAKE = Object.freeze({ plaster: 0.5, carpet: 0.19, walnut: 0.1, slate: 0.13 });

export function luminance([r, g, b]) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// Average reflectance seen by a bounce in the room: weighted by the area
// of the shell, floor and furniture in a 3.66 m room.
export function legacyBounceScale() {
  const walls = luminance(REFLECTANCE.plaster.bake) / LEGACY_BAKE.plaster;
  const floor = luminance(REFLECTANCE.carpet.bake) / LEGACY_BAKE.carpet;
  return 0.62 * walls + 0.26 * floor + 0.12 * (luminance(REFLECTANCE.walnut.bake) / LEGACY_BAKE.walnut);
}

// Stationary convex blockers. [x, y, z] centre, [w, h, d] size, yaw about
// +y in Three's Object3D convention. `major` blockers receive an analytic
// solar penumbra in the room shaders. `cycles` marks boxes included in the
// Cycles bake, `probe` those in the CPU probe bake. Keep animated drawers,
// props, the live redwood and the camera out of this list.
function blocker(id, centre, size, options = {}) {
  const { yaw = 0, rho = 'walnut', major = false, cycles = true, probe = false, visibility = true } = options;
  return Object.freeze({ id, centre, size, yaw, rho, major, cycles, probe, visibility });
}

const STAND_YAW = 0.33;
const standLegs = [];
for (const x of [-0.26, 0.26]) {
  for (const z of [-0.2, 0.2]) {
    standLegs.push(
      blocker(
        'stand-leg',
        [-1.32 + x * cos(STAND_YAW) + z * sin(STAND_YAW), 0.12, -0.78 + z * cos(STAND_YAW) - x * sin(STAND_YAW)],
        [0.036, 0.24, 0.036],
        { yaw: STAND_YAW, rho: 'steel', cycles: false }
      )
    );
  }
}

export const BOOKCASE = Object.freeze({ x: 1.66, z: -1.12, width: 1.12, height: 2.48, depth: 0.3, toe: 0.036 });
export const STAND = Object.freeze({ x: -1.32, z: -0.78, yaw: STAND_YAW, top: [0.64, 0.044, 0.5], topY: 0.26, legHeight: 0.24 });
// The sun blocker follows the top of the walnut, not the taller walk hull.
// Its footprint includes the quilt. The heater sees only the solid slab.
export const KOTATSU = Object.freeze({
  x: 0.72, z: 1.12, size: 1.044, height: 0.373,
  halfWidth: 0.34, thickness: 0.036, heaterY: 0.14,
});

export const BLOCKERS = Object.freeze([
  blocker('desk-top', [0, 0.396, -0.58], [1.55, 0.048, 0.82], { rho: 'slate', major: true, probe: true }),
  blocker('desk-panel', [0, 0.2, -0.911], [0.62, 0.284, 0.038], { rho: 'slate', major: true, probe: true }),
  blocker('desk-frame-top', [0, 0.357, -0.917], [0.62, 0.03, 0.055], { cycles: false }),
  blocker('desk-frame-bottom', [0, 0.047, -0.917], [0.62, 0.022, 0.055], { cycles: false }),
  blocker('reading-stack', [-0.65, 0.446, -0.878], [0.19, 0.052, 0.16], { yaw: 0.08, rho: 'quilt', cycles: false, probe: true }),
  blocker('pedestal-left', [-0.53, 0.196, -0.58], [0.444, 0.352, 0.74], { major: true, probe: true }),
  blocker('pedestal-right', [0.53, 0.196, -0.58], [0.444, 0.352, 0.74], { major: true, probe: true }),
  blocker('plinth-left', [-0.53, 0.018, -0.58], [0.48, 0.036, 0.78], { cycles: false }),
  blocker('plinth-right', [0.53, 0.018, -0.58], [0.48, 0.036, 0.78], { cycles: false }),
  blocker('zabuton', [0, 0.045, 0.14], [0.51, 0.09, 0.47], { yaw: 0.04, rho: 'quilt' }),
  blocker(
    'bookcase',
    [BOOKCASE.x, (BOOKCASE.height + BOOKCASE.toe) / 2, BOOKCASE.z],
    [BOOKCASE.depth, BOOKCASE.height - BOOKCASE.toe, BOOKCASE.width],
    { major: true, probe: true }
  ),
  blocker('bookcase-foot-front', [BOOKCASE.x, 0.025, -1.662], [0.3, 0.05, 0.036], { cycles: false }),
  blocker('bookcase-foot-rear', [BOOKCASE.x, 0.025, -0.578], [0.3, 0.05, 0.036], { cycles: false }),
  blocker('kotatsu', [KOTATSU.x, KOTATSU.height / 2, KOTATSU.z], [KOTATSU.size, KOTATSU.height, KOTATSU.size], {
    rho: 'quilt',
    major: true,
    probe: true,
  }),
  blocker('kotatsu-skirt', [KOTATSU.x, 0.066, KOTATSU.z], [1.19, 0.132, 1.19], { rho: 'quilt', cycles: false }),
  blocker('cushion-west', [0.1, 0.035, 1.12], [0.43, 0.07, 0.4], { yaw: 0.14, rho: 'quilt', cycles: false }),
  blocker('cushion-south', [0.74, 0.035, 0.52], [0.43, 0.07, 0.4], { yaw: 0.05, rho: 'quilt', cycles: false }),
  blocker('cushion-east', [1.3, 0.035, 1.16], [0.43, 0.07, 0.4], { yaw: -0.12, rho: 'quilt', cycles: false }),
  blocker('gallery-frame', [-1.815, 1.34, 0.92], [0.028, 0.68, 0.54], { cycles: false }),
  blocker('side-table', [-1.58, 0.696, 0.209], [0.22, 0.36, 0.24], { yaw: 0.44 * PI, cycles: false }),
  blocker('side-table-base', [-1.58, 0.018, 0.209], [0.26, 0.018, 0.28], { yaw: 0.44 * PI, cycles: false }),
  blocker('side-table-post-a', [-1.58, 0.264, 0.149], [0.03, 0.48, 0.03], { cycles: false }),
  blocker('side-table-post-b', [-1.58, 0.264, 0.269], [0.03, 0.48, 0.03], { cycles: false }),
  blocker('speaker', [-1.46, 0.21, -0.18], [0.26, 0.42, 0.26], { rho: 'steel', major: true, probe: true }),
  blocker('stand-top', [STAND.x, STAND.topY, STAND.z], STAND.top, { yaw: STAND_YAW, rho: 'slate', major: true, probe: true }),
  ...standLegs,
  blocker('garden-bed', [-1.18, 0.06, 1.04], [1.075, 0.12, 1.335], { rho: 'sand', visibility: false, probe: true }),
  blocker('rock-large', [-1.32, 0.067, 0.86], [0.235, 0.134, 0.185], { yaw: 0.6, rho: 'granite', cycles: false }),
  blocker('rock-small', [-1.04, 0.045, 1.1], [0.17, 0.09, 0.15], { yaw: -0.9, rho: 'granite', cycles: false }),
  // Cycles only: a soft proxy for the redwood crown. The live tree casts
  // its own projected shadows, so it never enters the visibility map.
  blocker('redwood-crown', [STAND.x, 0.7, STAND.z], [0.41, 0.59, 0.39], { rho: 'foliage', visibility: false }),
]);

// Eight corners of an oriented box, as [x, y, z].
export function blockerCorners({ centre: [x, y, z], size: [w, h, d], yaw }) {
  const points = [];
  for (const a of [-w / 2, w / 2]) {
    for (const b of [-d / 2, d / 2]) {
      const u = x + a * cos(yaw) + b * sin(yaw),
        v = z + b * cos(yaw) - a * sin(yaw);
      points.push([u, y - h / 2, v], [u, y + h / 2, v]);
    }
  }
  return points;
}

// The solar track used by main.js (sunLight position against its target).
// Mirror it here so the bakes can place directional sun samples on it.
export const SUN_TARGET = Object.freeze([-0.15, 0.35, -0.35]);
export function solarPosition(hour) {
  const h = Math.min(20, Math.max(5.5, hour));
  const azimuth = (h - 11) * 0.207;
  return [4.86 * sin(azimuth), 1.18 + 2.24 * sin(((h - 5.5) * PI) / 14.5), -5.02];
}
export function solarDirection(hour) {
  const p = solarPosition(hour);
  const d = p.map((v, k) => v - SUN_TARGET[k]);
  const length = hypot(...d);
  return d.map((v) => v / length);
}

// Directional sun bounce samples. The runtime interpolates between them by
// the horizontal slope of the live sun, which rises monotonically with the
// hour on this track.
export const SUN_SAMPLE_HOURS = Object.freeze([7.5, 10.5, 13.5, 17]);
export const SUN_SAMPLES = Object.freeze(
  SUN_SAMPLE_HOURS.map((hour) => {
    const direction = solarDirection(hour);
    return Object.freeze({ hour, direction, slope: direction[0] / -direction[2], azimuth: atan2(direction[0], -direction[2]) });
  })
);

// Piecewise-linear weights on the sample slopes. Clamped at both ends.
export function sunSampleWeights(direction) {
  const slope = direction[0] / Math.max(1e-4, -direction[2]);
  const s = SUN_SAMPLES.map((x) => x.slope);
  const w = [0, 0, 0, 0];
  if (slope <= s[0]) w[0] = 1;
  else if (slope >= s[3]) w[3] = 1;
  else {
    for (let i = 0; i < 3; i++) {
      if (slope <= s[i + 1]) {
        const t = (slope - s[i]) / (s[i + 1] - s[i]);
        w[i] = 1 - t;
        w[i + 1] = t;
        break;
      }
    }
  }
  return w;
}

const f = (v) => {
  const s = Number(v).toPrecision(7);
  return s.includes('.') || s.includes('e') ? s : s + '.';
};

// GLSL twin of sunSampleWeights(). `toSun` is a world-space direction.
export const sunSampleGLSL = /* glsl */ `
  vec4 sunSampleWeights(vec3 toSun) {
    float slope = toSun.x / max(1e-4, -toSun.z);
    vec4 s = vec4(${SUN_SAMPLES.map((x) => f(x.slope)).join(',')});
    vec3 t = clamp((vec3(slope) - s.xyz) / (s.yzw - s.xyz), 0., 1.);
    return vec4(1.-t.x, t.x*(1.-t.y), t.y*(1.-t.z), t.z);
  }
`;

// Solar-disk projection through both faces of the steel frame. The
// half-angle is 0.266 degrees. Grazing incidence stretches the disk.
export function windowSunGLSL(name = 'windowSun') {
  const w = WINDOW;
  return /* glsl */ `
  float ${name}(vec3 P, vec3 toSun) {
    if (toSun.z >= -.001) return 0.;
    vec2 slope = toSun.xy / -toSun.z;
    float distanceToGlass = max(0., P.z + ${f(-w.glassZ)});
    vec2 ray = P.xy + slope * distanceToGlass;
    vec2 jamb = abs(ray - vec2(0.,${f(w.centreY)})) + abs(slope) * vec2(${f(w.revealX)},${f(w.revealY)});
    vec2 edge = vec2(${f(w.halfWidth)},${f(w.halfHeight)}) - jamb;
    vec2 disk = max(vec2(.0008), ${f(w.solarHalfAngle)} * distanceToGlass / -toSun.z * sqrt(1.+slope*slope));
    edge.x = min(edge.x, abs(abs(ray.x)-${f(w.mullionX)}) - ${f(w.mullionHalf)} - ${f(w.mullionReveal)}*abs(slope.x));
    vec2 light = smoothstep(-disk, disk, edge);
    return light.x * light.y;
  }
`;
}

// JS twin of windowSun(), for tests and the dust integrator.
export function windowSun([px, py, pz], [sx, sy, sz]) {
  if (sz >= -0.001) return 0;
  const w = WINDOW;
  const slope = [sx / -sz, sy / -sz];
  const distanceToGlass = Math.max(0, pz - w.glassZ);
  const ray = [px + slope[0] * distanceToGlass, py + slope[1] * distanceToGlass];
  let ex = w.halfWidth - (Math.abs(ray[0]) + Math.abs(slope[0]) * w.revealX);
  const ey = w.halfHeight - (Math.abs(ray[1] - w.centreY) + Math.abs(slope[1]) * w.revealY);
  const disk = slope.map((s) => Math.max(0.0008, ((w.solarHalfAngle * distanceToGlass) / -sz) * Math.sqrt(1 + s * s)));
  ex = Math.min(ex, Math.abs(Math.abs(ray[0]) - w.mullionX) - w.mullionHalf - w.mullionReveal * Math.abs(slope[0]));
  return smoothstep(-disk[0], disk[0], ex) * smoothstep(-disk[1], disk[1], ey);
}

export function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Analytic solar penumbra of the major blockers. The ray toward the sun
// leaves each oriented box through a slab interval. The signed gap between
// entry and exit, measured across the ray, becomes a smooth edge whose half
// width is the solar half-angle times the blocker-to-receiver distance.
// Returns [visibility, weight]; weight is one inside any major penumbra or
// umbra, where the analytic result replaces the fixed-width shadow map.
export const MAJOR_BLOCKERS = BLOCKERS.filter((b) => b.major);

const SELF_OFFSET = 0.006;
export function majorSunShadow(point, toSun) {
  const P = point.map((v, k) => v + toSun[k] * SELF_OFFSET);
  let visibility = 1,
    weight = 0;
  for (const b of MAJOR_BLOCKERS) {
    const [vis, band] = boxPenumbra(P, toSun, b);
    visibility = Math.min(visibility, vis);
    weight = Math.max(weight, band);
  }
  return [visibility, weight];
}

export function boxPenumbra(P, toSun, { centre, size, yaw }) {
  const c = cos(yaw),
    s = sin(yaw);
  // Into the box frame (inverse of the yaw rotation).
  const rx = P[0] - centre[0],
    ry = P[1] - centre[1],
    rz = P[2] - centre[2];
  const o = [rx * c - rz * s, ry, rx * s + rz * c];
  const d = [toSun[0] * c - toSun[2] * s, toSun[1], toSun[0] * s + toSun[2] * c];
  const halfSize = size.map((v) => v / 2);
  let enter = 0,
    exit = 1e3,
    gap = -1e3;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]) < 1e-6) {
      gap = Math.max(gap, Math.abs(o[k]) - halfSize[k]);
      continue;
    }
    const t1 = (-halfSize[k] - o[k]) / d[k],
      t2 = (halfSize[k] - o[k]) / d[k];
    enter = Math.max(enter, Math.min(t1, t2));
    exit = Math.min(exit, Math.max(t1, t2));
  }
  // Positive when the ray misses. Convert the parametric gap to metres.
  gap = Math.max(gap, enter - exit);
  const distance = Math.max(enter, 0);
  const width = Math.max(0.0012, WINDOW.solarHalfAngle * distance);
  if (exit <= 0) return [1, 0];
  const visibility = smoothstep(-width, width, gap);
  const band = 1 - smoothstep(width, 2 * width, gap);
  return [visibility, band];
}

export function majorShadowGLSL() {
  // The bookcase is the only tall blocker. Once an ascending ray starts
  // above the other tops, even a grazing hit on their sides has exit <= 0.
  // A miss there has no penumbra in boxPenumbra either.
  const top = ({ centre, size }) => centre[1] + size[1] / 2;
  const low = MAJOR_BLOCKERS.filter((box) => top(box) <= 0.5);
  const high = MAJOR_BLOCKERS.filter((box) => top(box) > 0.5);
  const maxY = Math.max(0, ...low.map(top)) + 0.000001; // cover GLSL literal rounding
  const trace = ({ centre, size, yaw }) => {
    const extent = size.map((v) => f(v / 2)).join(',');
    const turn = [cos(yaw), sin(yaw)].map(f).join(',');
    return `roomPenumbra(P, toSun, vec3(${centre.map(f).join(',')}), vec3(${extent}), vec2(${turn}), shade);`;
  };
  return /* glsl */ `
  void roomPenumbra(vec3 P, vec3 toSun, vec3 centre, vec3 halfSize, vec2 cs, inout vec2 shade) {
    vec3 r = P - centre;
    vec3 o = vec3(r.x*cs.x - r.z*cs.y, r.y, r.x*cs.y + r.z*cs.x);
    vec3 d = vec3(toSun.x*cs.x - toSun.z*cs.y, toSun.y, toSun.x*cs.y + toSun.z*cs.x);
    vec3 inv = 1. / (d + step(abs(d), vec3(1e-6)) * 1e-6);
    vec3 t1 = (-halfSize - o) * inv, t2 = (halfSize - o) * inv;
    vec3 lo = min(t1, t2), hi = max(t1, t2);
    float enter = max(max(lo.x, lo.y), max(lo.z, 0.));
    float exit = min(min(hi.x, hi.y), hi.z);
    if (exit <= 0.) return;
    float width = max(.0012, ${f(WINDOW.solarHalfAngle)} * enter);
    float gap = enter - exit;
    shade.x = min(shade.x, smoothstep(-width, width, gap));
    shade.y = max(shade.y, 1. - smoothstep(width, 2.*width, gap));
  }
  vec2 majorSunShadow(vec3 P, vec3 toSun) {
    vec2 shade = vec2(1., 0.);
    // Leave the lit faces of the blockers themselves outside their boxes.
    P += toSun * ${f(SELF_OFFSET)};
    ${high.map(trace).join('\n    ')}
    if (toSun.y < 0. || P.y <= ${f(maxY)}) {
      ${low.map(trace).join('\n      ')}
    }
    return shade;
  }
`;
}

// Irradiance from a uniform rectangle by Lambert's polygon formula. The
// vector form factor F gives E = L * dot(N, F) for an unclipped emitter.
export function rectangleFormFactor(P, corners) {
  const v = corners.map((c) => {
    const d = c.map((x, k) => x - P[k]);
    const l = hypot(...d);
    return d.map((x) => x / l);
  });
  const F = [0, 0, 0];
  for (let i = 0; i < 4; i++) {
    const a = v[i],
      b = v[(i + 1) % 4];
    const cross = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const length = hypot(...cross);
    if (length < 1e-9) continue;
    const angle = Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
    for (let k = 0; k < 3; k++) F[k] += (0.5 * angle * cross[k]) / length;
  }
  return F;
}

// The hall pane split at mid-height, so the troffer gradient is resolved.
export function hallCorners(upper) {
  const { x, z, width, bottom, top } = HALL;
  const mid = (bottom + top) / 2;
  const [y0, y1] = upper ? [mid, top] : [bottom, mid];
  // Wound so that F points from the receiver toward the pane (+x).
  return [
    [x, y0, z - width / 2],
    [x, y1, z - width / 2],
    [x, y1, z + width / 2],
    [x, y0, z + width / 2],
  ];
}

export function hallAreaGLSL() {
  const corner = (upper) =>
    hallCorners(upper)
      .map((c) => `vec3(${c.map(f).join(',')})`)
      .join(', ');
  return /* glsl */ `
  vec3 rectFormFactor(vec3 P, vec3 a, vec3 b, vec3 c, vec3 d) {
    vec3 v0 = normalize(a-P), v1 = normalize(b-P), v2 = normalize(c-P), v3 = normalize(d-P);
    vec3 F = vec3(0.);
    F += acos(clamp(dot(v0,v1),-1.,1.)) * normalize(cross(v0,v1) + 1e-9);
    F += acos(clamp(dot(v1,v2),-1.,1.)) * normalize(cross(v1,v2) + 1e-9);
    F += acos(clamp(dot(v2,v3),-1.,1.)) * normalize(cross(v2,v3) + 1e-9);
    F += acos(clamp(dot(v3,v0),-1.,1.)) * normalize(cross(v3,v0) + 1e-9);
    return .5 * F;
  }
  // Irradiance vector per unit hall radiance, including the troffer
  // gradient and the forward lobe of the rough transmission.
  vec3 hallIrradiance(vec3 P) {
    vec3 low = rectFormFactor(P, ${corner(false)});
    vec3 high = rectFormFactor(P, ${corner(true)});
    vec3 F = ${f(HALL.gradient[0])} * low + ${f(HALL.gradient[1])} * high;
    // Light leaving at grazing angles to the pane loses part of the lobe.
    float exitCos = clamp(normalize(F + 1e-6).x, 0., 1.);
    return F * (1. - ${f(HALL.roughTransmission)} + ${f(HALL.roughTransmission)} * exitCos);
  }
`;
}

// The pane's radiance for a given hall spot intensity. A Lambertian
// rectangle of radiance L has on-axis intensity L * area.
export function hallRadiance(spotIntensity) {
  return spotIntensity / (HALL.width * (HALL.top - HALL.bottom));
}

// Inputs for the Cycles bake, as plain JSON for Blender's Python.
export function bakeInputs() {
  return {
    room: ROOM,
    window: WINDOW,
    hall: HALL,
    lamp: LAMP,
    oil: OIL,
    reflectance: Object.fromEntries(Object.entries(REFLECTANCE).map(([k, v]) => [k, v.bake])),
    blockers: BLOCKERS.filter((b) => b.cycles),
    sunSamples: SUN_SAMPLES.map(({ hour, direction }) => ({ hour, position: solarPosition(hour), direction })),
    sunTarget: SUN_TARGET,
  };
}
