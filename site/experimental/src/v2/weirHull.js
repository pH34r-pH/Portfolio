import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { RX, RY, RZ, CENTRE, stoneRadius, stoneRoll } from './weirStone.js';
import { BASALT_X, BASALT_Y, BASALT_Z, basaltRadius, boatWidth } from './weirProfiles.js';

export const FORMS = ['River stone', 'Basalt', 'Jade boat'];
// Signed port and starboard extents on sections through the actual models.
// Millimetre spacing. A single lookup serves both the waterline and the
// volume integrator. The hull rotates in XY, leaving section Z unchanged.
const width = 145, height = 97, half = .072;
const sections = [];

function radiusAt(x, y, side, index) {
  const radius = index === 0 ? stoneRadius : basaltRadius;
  const a = x / (index === 0 ? RX : BASALT_X);
  const b = y / (index === 0 ? RY : BASALT_Y);
  const d2 = a*a + b*b;
  if (d2 > 1.44) return 0;
  let lo = 0, hi = 1.2;
  for (let n = 0; n < 13; n++) {
    const v = .5 * (lo + hi);
    const r = Math.sqrt(d2 + v*v);
    if (r < radius(a/r, v*side/r)) lo = v;
    else hi = v;
  }
  return lo * (index === 0 ? RZ : BASALT_Z);
}

export function hullSection(index) {
  if (sections[index]) return sections[index];
  const data = new Uint8Array(width * height * 2);
  for (let row = 0; row < height; row++) {
    const y = (row - 48) * .001;
    if (y < -.036) continue;
    for (let col = 0; col < width; col++) {
      const x = (col - 72) * .001, k = 2 * (row * width + col);
      for (let side = 0; side < 2; side++) {
        const span = index === 2 ? boatWidth(x,y) : radiusAt(x,y,side ? 1 : -1,index);
        data[k+side] = Math.round(span * 4000);
      }
    }
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RGFormat);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  sections[index] = texture;
  return texture;
}

function sample(data, x, y, c, s, side) {
  const a = (c*x + s*y)*1000 + 72;
  const b = (c*y - s*x)*1000 + 48;
  if (a < 0 || a >= width-1 || b < 0 || b >= height-1) return 0;
  const i = a|0, j = b|0, fx = a-i, fy = b-j;
  const k = 2 * (j*width + i) + side, m = k + 2*width;
  return ((data[k]*(1-fx)+data[k+2]*fx)*(1-fy)+(data[m]*(1-fx)+data[m+2]*fx)*fy)/4000;
}

export class WeirBody {
  constructor() {
    this.index = this.next = 0;
    this.section = hullSection(0);
    this.x = this.roll = this.lift = this.verticalSpeed = 0;
    this.c = 1;
    this.s = 0;
    this.carry = 0;
    this.age = Infinity;
    this.extents = new Float32Array(10);
    this.pose = new THREE.Vector4(0,CENTRE,1,0);
  }

  drop(index) {
    if (this.age < .75 || !Number.isInteger(index) || !FORMS[index]) return false;
    this.next = index;
    this.age = 0;
    return true;
  }

  advance(dt, x, velocity) {
    const last = this.lift;
    this.age += dt;
    // Raise by hand, exchange above the trough and release in free fall.
    // Ease away from the overhanging brass outlet as the hand lifts.
    const t = Math.min(1,this.age/.36);
    const fall = Math.max(0,this.age-.56);
    const reach = Math.max(0, -.39-x);
    const rise = t*t*(3-2*t);
    this.lift = Math.max(0,.116*rise-4.905*fall*fall);
    // Lift the outgoing model out of the inspection frame, then bring
    // the next one down to the same release height before letting go.
    const arc = Math.max(0,1-Math.abs(this.age-.36)/.19);
    this.carry = 1.35*arc*arc*arc*(10.+arc*(6.*arc-15.));
    this.x = x + reach*THREE.MathUtils.smoothstep(this.lift,0,.023);
    this.verticalSpeed = (this.lift-last)/dt;
    if (t === 1 && this.index !== this.next) {
      this.index = this.next;
      this.section = hullSection(this.index);
    }
    this.roll = stoneRoll(velocity);
    this.c = Math.cos(this.roll);
    this.s = Math.sin(this.roll);
    this.pose.set(this.x,CENTRE+this.lift,this.c,this.s);
  }

  // Integrate four horizontal slices below the reference waterline. Reuse
  // each X column for every row. The last sample locates the free surface.
  column(x, depth) {
    const { c, s, section, pose, extents } = this;
    x -= this.x;
    for (let n=0; n<5; n++) {
      const y = depth * (n === 4 ? 1 : (n+.5)/4) - .04 - pose.y;
      for (let side=0; side<2; side++) {
        extents[2*n+side] = Math.abs(x) > half ? 0 : sample(section.image.data,x,y,c,s,side);
      }
    }
    return extents;
  }
}
