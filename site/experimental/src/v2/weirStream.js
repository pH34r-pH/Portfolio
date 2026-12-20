import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { deflect, stoneRoll } from './weirStone.js';

import { LIP, HEIGHT, WIDTH } from './weirFaucet.js';
export { LIP, HEIGHT, WIDTH };
const count = 24,
  rows = 82,
  dt = 0.0055;
// Both axes leave the rectangular outlet at 45 degrees. Solve the
// ballistic time to the nominal surface for lateral sheet contraction.
const gravity = 9.81, speedX = .57;
const flight = (Math.sqrt(speedX**2 + 2*gravity*(HEIGHT+.015))-speedX)/gravity;
const clamp = THREE.MathUtils.clamp;

// Store the history of the splash in local coordinates so it stays on the
// stone when dragged. Each texel covers about 2.7 mm.
function wetStone() {
  const size = 48;
  const water = new Uint8Array(size * size);
  const texture = new THREE.DataTexture(water, size, size, THREE.RedFormat);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  let remaining = 0,
    elapsed = 0;
  return {
    texture,
    clear() {
      water.fill(0);
      remaining = elapsed = 0;
      texture.needsUpdate = true;
    },
    mark(x, z) {
      const index = Math.floor(size * (0.5 + z / 0.132)) * size + Math.floor(size * (0.5 + x / 0.132));
      water[index] = remaining = 255;
    },
    update(seconds) {
      if (!remaining) return;
      elapsed += seconds * 23;
      const loss = Math.floor(elapsed);
      elapsed -= loss;
      remaining = Math.max(0, remaining - loss);
      for (let i = 0; i < water.length; i++) water[i] = Math.max(0, water[i] - loss);
      texture.needsUpdate = true;
    },
  };
}

function ribbonMesh() {
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array(count * rows * 6), 3);
  positions.setUsage(THREE.DynamicDrawUsage);
  const uv = new THREE.BufferAttribute(new Float32Array(count * rows * 4), 2);
  const indices = [];
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < rows; j++) {
      const k = (i * rows + j) * 2;
      uv.setXY(k, i / count, j * dt);
      uv.setXY(k + 1, (i + 1) / count, j * dt);
      if (j) indices.push(k - 2, k - 1, k, k, k - 1, k + 1);
    }
  }
  geometry.setIndex(indices);
  geometry.setAttribute('position', positions);
  geometry.setAttribute('uv', uv);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(-0.43, 0, 0), 0.19);
  return geometry;
}

// Share the edge with the adjacent streamline while the film is continuous.
// Limit the bridge width when the flow splits over opposite sides of the rock.
function edges(path, positions) {
  for (let k = 0; k < path.length; k++) {
    const p = path[k];
    for (let side = -1; side <= 1; side += 2) {
      const other = path[k + side * rows] || p;
      const scale = Math.min(0.5, 0.000034 / Math.max(1e-8, p.distanceToSquared(other)));
      positions.setXYZ(
        k * 2 + (side + 1) / 2,
        p.x + (other.x - p.x) * scale,
        p.y + (other.y - p.y) * scale,
        p.z + (other.z - p.z) * scale
      );
    }
  }
  positions.needsUpdate = true;
}

// Share normals where the traced ribbons touch. Never average across
// the two sheets that part on opposite sides of a moving object.
function smoothSheet(mesh, path) {
  const {position} = mesh.attributes;
  edges(path,position);
  mesh.computeVertexNormals();
  const {normal} = mesh.attributes;
  for (let k=rows; k<path.length; k++) {
    if (path[k].distanceToSquared(path[k-rows])>.000068) continue;
    const a = 2*k, b = 2*(k-rows)+1;
    const x = normal.getX(a)+normal.getX(b);
    const y = normal.getY(a)+normal.getY(b);
    const z = normal.getZ(a)+normal.getZ(b);
    const len = Math.sqrt(x*x+y*y+z*z);
    if (len<1.15) continue;
    normal.setXYZ(a,x/len,y/len,z/len);
    normal.setXYZ(b,x/len,y/len,z/len);
  }
}

function guide(p, v, across) {
  // Neighbouring lanes push a stalled crest sideways. Stop at the
  // inside of the channel lip, allowing the film to run down its face.
  if (Math.abs(v.z) < 0.115 && Math.abs(v.x) < 0.27) v.z = Math.sign(across) * 0.115;
  if (p.x < -.515) {
    p.x = -.515;
    v.x = Math.abs(v.x)*.19;
  }
  if (Math.abs(p.z) > 0.073) {
    p.z = Math.sign(p.z) * 0.073;
    v.z *= -0.22;
  }
}

function trace(path, i, body, time, level, film, draw) {
  const { p, v } = body;
  const across = i / (count - 1) - 0.5;
  const wave = Math.sin(time * 22 + 3.6 * across);
  const speed = speedX + 0.009 * wave;
  const z = WIDTH * across;
  p.set(LIP, HEIGHT, z);
  v.set(speed, -speed, 0);
  if (draw) path[i * rows].copy(p);
  let touched = false;
  for (let j = 1; j < rows; j++) {
    if (p.y > level) {
      const age = j * dt;
      p.addScaledVector(v, dt);
      p.y -= 0.5 * gravity * dt * dt;
      v.y -= gravity * dt;
      if (!touched) {
        p.z = z * (1 - 0.26 * (age / flight) ** 2);
        v.z = (-0.52 * z * age) / (flight * flight);
      }
      if (body.x < -0.33 && deflect(p, v, body, film) && !touched) {
        // The incident sheet fans sideways as the normal velocity is lost.
        const fan = Math.min(0.3, age * 3.6);
        v.z += fan * Math.tanh(4 * across + 0.09 * wave);
        // Keep the dividing streamline attached to the crown. Tiny
        // inlet fluctuations must not send a whole lane across the crest.
        const side = Math.sign(across);
        v.z = side * Math.max(0.09, side * v.z);
        body.strike.copy(p);
        body.direction.copy(v);
        touched = true;
      }
      if (touched) guide(p, v, across);
    }
    if (draw) path[i * rows + j].copy(p);
    else if (p.y <= level) break;
  }
  return touched;
}

export function createStream() {
  const path = Array.from({ length: count * rows }, () => new THREE.Vector3());
  const body = {
    p: new THREE.Vector3(),
    v: new THREE.Vector3(),
    strike: new THREE.Vector3(),
    direction: new THREE.Vector3(),
  };
  const film = wetStone();
  const mesh = ribbonMesh();
  const impacts = new THREE.Vector4();
  function solve(x, velocity, time, level, land, draw, model) {
    const index = model?.index ?? 0;
    if (index !== body.index) film.clear();
    body.index = index;
    body.lift = model?.lift ?? 0;
    const roll = stoneRoll(velocity);
    body.x = x;
    body.c = Math.cos(roll);
    body.s = Math.sin(roll);
    body.speed = clamp(velocity, -0.34, 0.34);
    impacts.set(0, 0, 0, 0);
    for (let i = 0; i < count; i++) {
      const hit = trace(path, i, body, time, level, film, draw);
      const { p, v } = body;
      land(p, v, 1 / count, hit ? body : null);
      const j = i < count / 2 ? 0 : 2;
      impacts.setComponent(j, impacts.getComponent(j) + (p.x * 2) / count);
      impacts.setComponent(j + 1, impacts.getComponent(j + 1) + (p.z * 2) / count);
    }
    if (draw) smoothSheet(mesh,path);
  }
  // Reuse the same transform and contact normal for the free beads.
  function collide(d, y, z) {
    const { p, v } = body;
    if (Math.abs(d.x-body.x) > .072 || d.y-y > .048+body.lift) return;
    p.set(d.x, d.y - y, d.z - z);
    v.set(d.vx, d.vy, d.vz);
    if (!deflect(p, v, body, film)) return;
    d.x = p.x;
    d.y = p.y + y;
    d.z = p.z + z;
    d.vx = v.x;
    d.vy = v.y;
    d.vz = v.z;
  }
  return { mesh, impacts, film, solve, collide };
}
