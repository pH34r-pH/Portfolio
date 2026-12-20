// Metres. Mirroring across the worktop lets the two 101B bases share a
// contact profile. The shaft is level and the front of each glass is +Z.
export const MOUNT = Object.freeze({
  x: 0.403, z: -0.89, yaw: 0.24, axisHeight: 0.114,
  halfWidth: 0.12065, halfDepth: 0.05335, radius: 0.069,
});
const c = Math.cos(MOUNT.yaw), s = Math.sin(MOUNT.yaw);

export function instrumentHull(side, surface) {
  const { x,z,halfWidth,halfDepth,radius,axisHeight } = MOUNT;
  const dx = c*halfWidth + s*halfDepth, dz = c*halfDepth + s*halfWidth;
  return [side*x-dx, side*x+dx, z-dz, z+dz, surface+axisHeight+radius, surface];
}

// Project against the nearest side in the cradle's frame. Use the lower
// plinth, saddle and barrel widths separately so a high fold can pass over it.
export function clearInstrument(a, k, dial, side) {
  if (!dial) return;
  const x = side * (a[k] - dial.position.x);
  const z = a[k + 2] - dial.position.z;
  const h = a[k + 1] - dial.position.y;
  if (x < -0.15 || h > MOUNT.radius + 0.009 || Math.abs(z) > 0.1) return;
  const u = c*x + s*z, v = c*z - s*x;
  const foot = h < -0.085;
  const width = foot ? MOUNT.halfWidth : h < -0.011 ? 0.097 : MOUNT.radius;
  const du = width + 0.009 - Math.abs(u);
  const dv = (foot ? MOUNT.halfDepth : 0.042) + 0.009 - Math.abs(v);
  if (du <= 0 || dv <= 0) return;
  const pushU = du < dv ? (u > 0 ? du : -du) : 0;
  const pushV = du < dv ? 0 : (v < 0 ? -dv : dv);
  a[k] += side * (c*pushU - s*pushV);
  a[k + 2] += s*pushU + c*pushV;
}

export function cradleFootprint(vec) {
  return `${vec}(${MOUNT.halfWidth},${MOUNT.halfDepth}), ${vec}(${c},${s})`;
}
