import * as THREE from 'three';

const KEY = 'sanctuary.pencil.v1';
const HEIGHT = .01645;

// Continue the occlusion from the stone onto the paper. The height above
// each receiver widens and weakens the shadow when a shaft bridges an edge.
export const pencilContact = /* glsl */ `
  uniform vec3 pencilBase, pencilShaft;
  float pencilLight(vec3 p) {
    vec2 delta = p.xz - pencilBase.xz;
    float t = clamp(dot(delta,pencilShaft.xz), -.073, .089);
    float gap = max(0., pencilBase.y + pencilShaft.y*t - .005 - p.y);
    float taper = smoothstep(.074,.093,t);
    float r = length(delta-t*pencilShaft.xz);
    float width = .0046 + gap*.62;
    return 1.-.78*exp2(-r/width)*(1.-.87*taper)/ (1.+gap*140.);
  }
`;

function restore() {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY));
    if (Array.isArray(stored) && stored.length === 3 && stored.every(Number.isFinite)) return stored;
  } catch { /* Retain the initial layout in restricted frames. */ }
  return [.617, -.617, 0];
}

// Clip the shaft against the pad in the pad's own basis. With the centre
// of mass beyond the edge it rests on one end and the edge of the pad.
function support(pencil, book) {
  const delta = pencil.position.clone().sub(book.position);
  const x = new THREE.Vector2(delta.x, delta.z);
  const b = book.userData.axis;
  const d = pencil.userData.axis;
  const u = b.dot(x), v = b.cross(x);
  const du = b.dot(d), dv = b.cross(d);
  // This pencil runs from lower left to upper right on the pad.
  const left = Math.max((-.079 - u) / du, (.105 - v) / dv);
  const right = Math.min((.079 - u) / du, (-.105 - v) / dv);
  if (right < -.074 || left > .093 || right < left) return { height: 0, slope: 0 };
  const edge = THREE.MathUtils.clamp(0, left, right);
  const end = edge > 0 ? -.072 : .074;
  const slope = edge ? HEIGHT / (edge - end) : 0;
  const height = HEIGHT - slope * edge;
  // A weighted sheet can turn only past the leading edge of the pencil.
  const pin = (pageX) => v + (pageX - u) * dv / du + .009;
  return { height, slope, pin };
}

export function restPencil(pencil, book, contacts) {
  const angle = .31;
  const axis = new THREE.Vector2(Math.cos(angle), -Math.sin(angle));
  pencil.userData.axis = axis;
  const shaft = new THREE.Vector3();
  contacts.pencilBase.value = pencil.position;
  contacts.pencilShaft = { value: shaft };
  contacts.padBase = { value: book.position };
  contacts.padAxis = { value: book.userData.axis };
  const p = pencil.position;
  const grab = new THREE.Vector3();
  const point = new THREE.Vector3();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0));
  let pin;
  function place(x, z, roll) {
    // Keep both ends inside the slab, in front of the enlarged instruments
    // and behind the trough, including when the user swipes off the canvas.
    x = THREE.MathUtils.clamp(x, -.672, .672);
    const rear = -.552 - .11 * THREE.MathUtils.smoothstep(x, .46, .59);
    z = THREE.MathUtils.clamp(z, rear, -.418);
    // Only displacement across the shaft rolls the pencil. Swiping past
    // the slab with a stationary pencil must not spin it on the spot.
    const travel = axis.x * (z - p.z) - axis.y * (x - p.x);
    roll ??= pencil.rotation.x + travel / .005;
    p.x = x;
    p.z = z;
    const rest = support(pencil, book);
    p.y = book.position.y + .0055 + rest.height;
    shaft.set(axis.x, rest.slope, axis.y);
    pencil.rotation.set(roll % (2 * Math.PI), angle, Math.atan(rest.slope), 'YZX');
    pin = rest.pin;
  }
  place(...restore());
  return {
    get pin() { return pin; },
    move(ray, start) {
      if (start) plane.constant = -p.y;
      if (!ray.intersectPlane(plane, point)) return;
      if (start) {
        grab.subVectors(p, point);
        return;
      }
      point.add(grab);
      place(point.x, point.z);
    },
    save() {
      try {
        localStorage.setItem(KEY, JSON.stringify([p.x, p.z, pencil.rotation.x]));
      } catch { /* Moving the pencil still works when storage is disabled. */ }
    },
  };
}
