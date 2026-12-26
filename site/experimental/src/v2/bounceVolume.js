// Soft light in the room: skylight, the corridor pane, small fittings and
// everything that arrives after a bounce. scripts/bake-room-bounce.mjs traces
// it through the furnished room, one source at a time. The renderer blends
// the sources as the hour, weather and lamps change.
//
// No imports beyond the room spec, so Node can evaluate it alone.
import { ROOM, solarDirection } from './roomGeometrySpec.js';

export const BOUNCE_GRID = Object.freeze([18, 15, 18]);
export const BOUNCE_MIN = Object.freeze([-ROOM.halfWidth, 0, -ROOM.halfWidth]);
export const BOUNCE_SIZE = Object.freeze([ROOM.width, ROOM.height, ROOM.depth]);
// Half-hour nodes cover the whole solar arc. The WebGL surface atlas
// keeps its independent four-channel sun basis in roomGeometrySpec.js.
export const BOUNCE_SUN = Object.freeze(Array.from({ length: 30 }, (_, i) => {
  const hour = 5.5 + i / 2;
  return { hour, direction: solarDirection(hour) };
}));
export const BOUNCE_SOURCES = Object.freeze([
  'sky', ...BOUNCE_SUN.map((_, i) => 'sun' + i), 'lamp', 'hall', 'trim', 'skyLeft', 'skyRight', 'city',
]);
// Per cell and source: mean radiance and its first moment along x, y and z,
// in half floats, for red, then green, then blue.
export const BOUNCE_FLOATS = 12;
export const BOUNCE_BYTES = BOUNCE_GRID.reduce((n, size) => n * size, BOUNCE_SOURCES.length * BOUNCE_FLOATS * 2);

// Radiance of the lit corridor pane at night. Measured from the finished
// picture, so the glass casts the light it appears to give off.
export const PANE = Object.freeze([0.18, 0.2, 0.24]);
// Likewise the lit city after dark, as radiance and relative to noon skylight.
export const CITY = Object.freeze([0.019, 0.021, 0.029]);
const CITY_LIGHT = CITY.map((c) => c / 0.8);
const DUSK_SKY = [1.25, 0.7, 0.6];
const CLOUD_SKY = [1.16, 0.99, 0.86];

const grey = (value) => [value, value, value];
const mix = (a, b, t) => a + (b - a) * t;

// The sun's horizontal slope turns back on itself before sunset. Project
// onto the nearest chord in 3D so the falling arc remains distinguishable.
export function bounceSunWeights([x, y, z]) {
  const weights = Array(BOUNCE_SUN.length).fill(0);
  let distance = Infinity, best = 0, along = 0;
  for (let i = 1; i < BOUNCE_SUN.length; ++i) {
    const a = BOUNCE_SUN[i - 1].direction, b = BOUNCE_SUN[i].direction;
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const u = x - a[0], v = y - a[1], w = z - a[2];
    const ratio = (u * dx + v * dy + w * dz) / (dx * dx + dy * dy + dz * dz);
    const t = Math.min(1, Math.max(0, ratio));
    const d = (u - t * dx) ** 2 + (v - t * dy) ** 2 + (w - t * dz) ** 2;
    if (d < distance) {
      distance = d;
      best = i - 1;
      along = t;
    }
  }
  weights[best] = 1 - along;
  weights[best + 1] = along;
  return weights;
}

/**
 * Linear RGB power of every source, in the order of BOUNCE_SOURCES.
 * `sky`, `flash` and the intensities come straight from the light rig.
 */
export function bouncePowers(rig) {
  const { sky, flash = 0, dayFactor = 1, twilight = 0, cloud = 0, sun, aperture = 1, lamp, artificial } = rig;
  const day = (sky + flash) || 0;
  const skylight = DUSK_SKY.map((dusk, k) =>
    day * mix(mix(1, CLOUD_SKY[k], cloud), dusk, twilight) + (1 - dayFactor) * CITY_LIGHT[k]);
  const beam = bounceSunWeights(sun.direction).map((weight) =>
    sun.color.map((c) => c * weight * sun.intensity * aperture));
  // The tracer partitions rays exactly once at the window. A low clear sun
  // brightens the corresponding horizon. Overcast spreads that energy evenly.
  const shift = sun.direction[0] * (.29 + .25 * twilight) * (1 - cloud) * dayFactor;
  const horizon = [-1, 1].map((side) => skylight.map((v) => v * (1 + side * shift)));
  const city = skylight.map((v) => v * (1 + .32 * (1 - dayFactor)));
  return [skylight, ...beam, lamp.color.map((c) => c * lamp.intensity),
    PANE.map((c) => c * artificial), grey(artificial), ...horizon, city];
}

// Radiant exitance over pi on a surface facing `n`, from one cell and channel.
// A first-order fit clamped at zero loses the direction of a small source.
// Geomerics' non-linear form stays positive and is exact for both perfectly
// even light and a single distant source.
export function bounceIrradiance([mean, x, y, z], n) {
  if (mean <= 0) return 0;
  const length = Math.hypot(x, y, z);
  const focus = Math.min(1, length / mean);
  const facing = Math.max(0, 0.5 + (0.5 * (x * n[0] + y * n[1] + z * n[2])) / Math.max(length, 1e-9));
  const power = 1 + 2 * focus;
  const even = (1 - focus) / (1 + focus);
  return mean * (even + (1 - even) * (power + 1) * facing ** power);
}

const v3 = (v) => `vec3f(${v.map((x) => x.toFixed(4)).join(',')})`;

export const bounceWGSL = /* wgsl */ `
@group(2) @binding(6) var bounceRed:texture_3d<f32>;
@group(2) @binding(7) var bounceGreen:texture_3d<f32>;
@group(2) @binding(8) var bounceBlue:texture_3d<f32>;
struct Bounce { mean:vec3f, red:vec3f, green:vec3f, blue:vec3f }
fn bounceAt(p:vec3f)->Bounce {
  let uvw=saturate((p-${v3(BOUNCE_MIN)})/${v3(BOUNCE_SIZE)});
  let r=textureSampleLevel(bounceRed,clampSampler,uvw,0.);
  let g=textureSampleLevel(bounceGreen,clampSampler,uvw,0.);
  let b=textureSampleLevel(bounceBlue,clampSampler,uvw,0.);
  return Bounce(max(vec3f(r.x,g.x,b.x),vec3f(1e-6)),r.yzw,g.yzw,b.yzw);
}
// Match bounceIrradiance() in bounceVolume.js.
fn bounceFill(b:Bounce,n:vec3f)->vec3f {
  let len=max(vec3f(length(b.red),length(b.green),length(b.blue)),vec3f(1e-9));
  let focus=min(len/b.mean,vec3f(1.));
  // Rounding can push this just below zero, and pow() of that is not a number.
  let facing=max(.5+.5*vec3f(dot(b.red,n),dot(b.green,n),dot(b.blue,n))/len,vec3f(0.));
  let power=1.+2.*focus;
  let even=(1.-focus)/(1.+focus);
  return b.mean*(even+(1.-even)*(power+1.)*pow(facing,power));
}
// Blurred view along a ray, for the reflections of rough surfaces.
fn bounceView(b:Bounce,d:vec3f)->vec3f {
  return max(.08*b.mean,b.mean+2.4*vec3f(dot(b.red,d),dot(b.green,d),dot(b.blue,d)));
}
`;
