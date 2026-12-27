// Cross sections shared by collision, fluid displacement and the rendered
// meshes. All inputs and outputs are in local metres except unit directions.
export const BASALT_X = .039, BASALT_Y = .0343, BASALT_Z = .034;
export const BOAT_X = .065;
export const ROOF_X = -.015, ROOF_HALF = .022, ROOF_Z = .0186;

export function basaltRadius(u, w) {
  return 1 + .082 * Math.sin(3.39 * u + .7) * Math.cos(3.62 * w - .1)
    + .044 * Math.sin(5.27 * w - 3.63 * u + .27)
    - .038 * Math.cos(6.21 * u + 1.73 * w) - .031 * u;
}

// The stern rounds off, while the stem rises sharply and ends in a point.
export function boatDeck(x) {
  const u = x / BOAT_X;
  return .008 + .005 * u * u + .011 * Math.max(0, u) ** 4;
}

export function boatKeel(x) {
  const u = x / BOAT_X;
  return -.036 + .018 * u * u + .009 * Math.max(0, u) ** 5;
}

export function boatBeam(x) {
  const u = x / BOAT_X;
  return Math.abs(u) < 1 ? .026 * (1 - u) * Math.sqrt(1 + u) : 0;
}

// Elliptical bilges retain a little fullness below the waterline.
export function boatWidth(x, y) {
  if (Math.abs(x) >= BOAT_X) return 0;
  const top = boatDeck(x);
  const t = (top - y) / (top - boatKeel(x));
  return t < 0 || t >= 1 ? 0 : boatBeam(x) * Math.sqrt(1 - t * t);
}

// A slightly cambered woven awning over the aft half.
export function boatCanopy(x, z) {
  const u = (x - ROOF_X) / ROOF_HALF;
  const v = z / ROOF_Z;
  if (Math.abs(u) > 1.000001 || Math.abs(v) > 1.000001) return -Infinity;
  return .012 + .025 * Math.sqrt(Math.max(.04, 1 - .96 * v * v)) - .0012 * u * u;
}
