// Emit Cycles camera poses in Three.js metres. Keep the test paths out of
// the training data so close-up comparisons use genuinely unseen views.
import { writeFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { constrainCamera, furniture, tripodHulls } from '../site/experimental/src/v2/roomNavigation.js';

const start = new Vector3(0, 0.98, 1.446);
const training = [],
  validation = [];
const poses = new Set();
let seed = 1628;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function add(set, eye, target, region, previous = start) {
  const p = constrainCamera(previous, eye, false, [], new Vector3());
  if (p.distanceTo(eye) > 0.02 || p.distanceTo(target) < 0.21) return false;
  for (const [a, b, c, d, top, bottom] of [...furniture, ...tripodHulls]) {
    if (
      p.x > a - 0.094 &&
      p.x < b + 0.094 &&
      p.z > c - 0.094 &&
      p.z < d + 0.094 &&
      p.y > bottom - 0.094 &&
      p.y < top + 0.094
    )
      return false;
  }
  const key = [...p.toArray(), ...target.toArray()].map((n) => Math.round(n * 1000)).join(',');
  if (poses.has(key)) return false;
  poses.add(key);
  set.push({ eye: p.toArray(), target: target.toArray(), region });
  return true;
}

const regions = [
  // Label, count, focus, near radius, far radius, horizontal and vertical spread.
  ['redwood', 72, [-1.28, 0.69, -0.78], 0.48, 1.32, 0.34, 0.42],
  ['plaque and moss', 38, [-1.17, 0.36, -0.59], 0.4, 0.88, 0.25, 0.14],
  ['lamp', 20, [-1.27, 1.1, -0.18], 0.4, 1.48, 0.26, 0.49],
  ['zen garden', 44, [-1.17, 0.27, 1.04], 0.57, 1.61, 0.63, 0.25],
  ['kotatsu', 32, [0.72, 0.31, 1.12], 0.51, 1.58, 0.58, 0.24],
  ['floor and cushion', 46, [0, 0.09, 0.17], 0.45, 1.53, 1.15, 0.08],
  ['window', 24, [0, 1.22, -1.81], 0.9, 2.5, 1.46, 1.15],
  ['hall', 28, [1.8, 1.19, 0.41], 0.58, 2.5, 1.34, 1.1],
  ['walls', 24, [0, 1.4, 1.8], 0.62, 2.55, 1.61, 1.2],
  ['ceiling', 8, [0, 2.9, 0], 1.55, 2.65, 1.53, 0.18],
];
for (const [name, count, focus, near, far, dx, dy] of regions) {
  let accepted = 0;
  for (let i = 0; accepted < count; i++) {
    if (i > count * 400) throw new Error('Insufficient reachable poses at ' + name);
    const angle = i * 2.39996323,
      radius = near + (far - near) * random();
    const target = new Vector3(...focus);
    target[name === 'hall' ? 'z' : 'x'] += (2 * random() - 1) * dx;
    target.y += (2 * random() - 1) * dy;
    const eye = new Vector3(
      target.x + radius * Math.sin(angle),
      name === 'ceiling' ? 0.65 + random() : Math.max(0.35, target.y + radius * (random() * 1.16 - 0.31)),
      target.z + radius * Math.cos(angle)
    );
    if (add(training, eye, target, name)) accepted++;
  }
}
for (const [name, from, to, target] of [
  ['bonsai approach', [-0.35, 0.98, 0.48], [-0.99, 0.72, -0.12], [-1.26, 0.59, -0.76]],
  ['low garden pan', [-0.31, 0.72, 0.54], [-0.34, 0.75, 0.99], [-1.28, 0.24, 1.13]],
  ['behind desk', [1.22, 1.28, -1.4], [-0.58, 1.25, -1.4], [0, 0.6, 1.02]],
  ['window approach', [1.2, 1.32, 0.36], [1.2, 1.32, -1.37], [0, 1.22, -1.78]],
]) {
  // Leave the docking rail before descending. Test the continuous path
  // between consecutive views, including clearance around the tripod.
  let previous = new Vector3(0, 0.98, 0.48);
  for (let i = 0; i < 8; i++) {
    const eye = new Vector3(...from).lerp(new Vector3(...to), i / 7);
    if (!add(validation, eye, new Vector3(...target), name, previous))
      throw new Error('Blocked validation view at ' + name + ' frame ' + i);
    previous = eye;
  }
}
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify({ training, validation }, null, 2));
console.log(training.length + ' capture poses, ' + validation.length + ' withheld validation poses.');
