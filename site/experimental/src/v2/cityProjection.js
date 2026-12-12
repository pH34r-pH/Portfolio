// Metric pinhole fit to eight architectural landmarks in the source
// photograph. The 2048 × 1536 coordinates also index the 2x detail plate.
// East/north are PLATEAU offsets from 35.69255 N, 139.69110 E.
export const CITY = {
  east: -3.39, north: 42.49, azimuth: 36.2144,
  focal: 1444.52, horizon: 705, width: 2048, height: 1536,
  eye: 1.34, pane: -1.8, drop: 102, far: 7200,
};
const angle = CITY.azimuth * Math.PI / 180;
const c = Math.cos(angle), s = Math.sin(angle);

export function mapPoint(east, north, height = 0) {
  const e = east - CITY.east, n = north - CITY.north;
  return [-s*e - c*n, CITY.eye - CITY.drop + height, CITY.pane - c*e + s*n];
}

// Depth is measured along the optical axis, not around a vertical tube.
export function landmarkPoint(u, v, depthM) {
  const x = (u-.5) * CITY.width * depthM / CITY.focal;
  const y = CITY.eye + (CITY.horizon - v*CITY.height) * depthM / CITY.focal;
  return { x, y, z: CITY.pane - depthM, theta: Math.atan2(x,-depthM) };
}

export function streetPoint(u,v) {
  const slope = (v*CITY.height - CITY.horizon) / CITY.focal;
  if (slope <= 0) throw new RangeError('A street must be below the optical horizon');
  return landmarkPoint(u, v, CITY.drop / slope);
}

export function platePixel([x,y,z]) {
  const f = CITY.focal / (CITY.pane-z);
  return [CITY.width/2 + x*f, CITY.horizon - (y-CITY.eye)*f];
}
