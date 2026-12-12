// Shape in metres, centred 4 mm below the desk. The surface is a radial
// perturbation of a unit sphere before anisotropic scaling and rolling.
export const RX = 0.056,
  RY = 0.042,
  RZ = 0.046,
  CENTRE = -0.004;

export function stoneRadius(x, z) {
  return (
    1 +
    Math.sin(x * 3.1 + 9.4) * Math.cos(z * 2.7 - 9.4 * 0.6) * 0.09 +
    Math.sin((x + z) * 5.2 + 9.4 * 1.4) * 0.04
  );
}

export const stoneRoll = (velocity) => Math.max(-0.14, Math.min(0.14, -velocity * 0.04));

// Resolve against the moving surface in stone space. Compute the gradient
// of |p| - radius(p/|p|), including the uneven shoulders and the scale.
// Position is relative to the trough centreline and the desktop.
export function deflect(p, v, body, film) {
  const { c, s, x, speed } = body;
  const dx = p.x - x,
    dy = p.y - CENTRE;
  if (Math.abs(dx) > 0.065 || dy > 0.05 || Math.abs(p.z) > 0.054) return false;
  const a = (dx * c + dy * s) / RX;
  const b = (dy * c - dx * s) / RY;
  const d = p.z / RZ;
  const r = Math.sqrt(a * a + b * b + d * d);
  // A teleported stone can engulf a free bead, even at its centre.
  if (r < 1e-8) {
    p.y = CENTRE + RY * 1.14;
    v.y = 0;
    return true;
  }
  const u = a / r,
    w = d / r;
  const boundary = stoneRadius(u, w) + 0.017; // thin adhered layer
  if (r >= boundary) return false;
  const localX = RX * u * boundary;
  const localY = ((RY * b) / r) * boundary;
  p.set(x + localX * c - localY * s, CENTRE + localX * s + localY * c, RZ * w * boundary);
  if (film) film.mark(localX, p.z);
  const h = 0.0001;
  const du = (stoneRadius(u + h, w) - stoneRadius(u - h, w)) / (2 * h);
  const dw = (stoneRadius(u, w + h) - stoneRadius(u, w - h)) / (2 * h);
  const m = r + u * du + w * dw;
  const gx = (u * m - du) / RX,
    gy = ((b / r) * m) / RY;
  const nx = gx * c - gy * s,
    ny = gx * s + gy * c,
    nz = (w * m - dw) / RZ;
  const inward = (v.x - speed) * nx + v.y * ny + v.z * nz;
  const impulse = Math.min(0, inward) / (nx * nx + ny * ny + nz * nz);
  v.x -= impulse * nx;
  v.y -= impulse * ny;
  v.z -= impulse * nz;
  return true;
}
