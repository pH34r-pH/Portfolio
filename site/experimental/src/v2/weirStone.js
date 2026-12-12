import { BASALT_X, BASALT_Y, BASALT_Z, basaltRadius, boatBeam, boatCanopy,
  boatDeck, boatKeel, boatWidth, BOAT_X } from './weirProfiles.js';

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
  const { c, s, x, index } = body;
  const centre = CENTRE + (body.lift || 0);
  const dx = p.x-x, dy = p.y-centre;
  if (Math.abs(dx) > .072 || Math.abs(dy) > .052 || Math.abs(p.z) > .054) return false;
  if (index === 2) return deflectHull(p,v,body,film,centre);
  const basalt = index === 1;
  const radius = basalt ? basaltRadius : stoneRadius;
  const rx = basalt ? BASALT_X : RX, ry = basalt ? BASALT_Y : RY, rz = basalt ? BASALT_Z : RZ;
  const a = (dx * c + dy * s) / rx;
  const b = (dy * c - dx * s) / ry;
  const d = p.z / rz;
  const r = Math.sqrt(a * a + b * b + d * d);
  // A teleported stone can engulf a free bead, even at its centre.
  if (r < 1e-8) {
    p.y = centre + ry * 1.14;
    v.y = 0;
    return true;
  }
  const u = a / r,
    w = d / r;
  const boundary = radius(u, w) + 0.017; // thin adhered layer
  if (r >= boundary) return false;
  const localX = rx * u * boundary;
  const localY = ((ry * b) / r) * boundary;
  p.set(x + localX * c - localY * s, centre + localX * s + localY * c, rz * w * boundary);
  if (film) film.mark(localX, p.z);
  const h = 0.0001;
  const du = (radius(u + h, w) - radius(u - h, w)) / (2 * h);
  const dw = (radius(u, w + h) - radius(u, w - h)) / (2 * h);
  const m = r + u * du + w * dw;
  const gx = (u * m - du) / rx,
    gy = ((b / r) * m) / ry;
  const nx = gx * c - gy * s,
    ny = gx * s + gy * c,
    nz = (w * m - dw) / rz;
  return slide(v,body,nx,ny,nz);
}

function slide(v,body,nx,ny,nz) {
  const {speed} = body;
  const inward = (v.x - speed) * nx + v.y * ny + v.z * nz;
  const impulse = Math.min(0, inward) / (nx * nx + ny * ny + nz * nz);
  v.x -= impulse * nx;
  v.y -= impulse * ny;
  v.z -= impulse * nz;
  return true;
}

// The moving sheet meets a cambered roof, two carved deck details and
// finally the flared sides. Use the local contact plane for the runoff.
function deckHeight(x,z) {
  const hat = Math.hypot(x+.0505,z+.003);
  const creel = Math.hypot(x-.019,z+.0043);
  return Math.max(boatDeck(x),boatCanopy(x,z),.0185-hat*.69,.0207-Math.max(0,creel-.005)*4);
}

function deflectHull(p,v,body,film,centre) {
  const { c,s } = body;
  const dx = p.x-body.x, dy = p.y-centre;
  const x = dx*c+dy*s, y = dy*c-dx*s;
  if (Math.abs(x) >= BOAT_X || y < boatKeel(x)) return false;
  const side = Math.sign(p.z) || 1, h=.0002;
  let px=x, py=y, nx, ny, nz;
  if (y < boatDeck(x)-.0006) {
    const width = boatWidth(x,y);
    if (Math.abs(p.z) >= width+.0006) return false;
    p.z = side*(width+.0006);
    nx = (boatWidth(x-h,y)-boatWidth(x+h,y))/(2*h);
    ny = (boatWidth(x,y-h)-boatWidth(x,y+h))/(2*h);
    nz = side;
  } else {
    const z = p.z, top = deckHeight(x,z);
    if (Math.abs(z)>boatBeam(x) || y >= top+.00065) return false;
    py = top+.00065;
    nx = (deckHeight(x-h,z)-deckHeight(x+h,z))/(2*h);
    ny = 1;
    nz = (deckHeight(x,z-h)-deckHeight(x,z+h))/(2*h);
  }
  p.set(body.x+px*c-py*s,centre+px*s+py*c,p.z);
  if (film) film.mark(px,p.z);
  return slide(v,body,nx*c-ny*s,nx*s+ny*c,nz);
}
