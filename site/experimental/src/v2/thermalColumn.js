// Local particle-in-cell transfer. The moving parcels carry the smoke.
// Their neighbours exchange momentum and heat through a 16 mm grid.
// Leave a one-cell empty halo so a neighbour lookup never wraps across
// the grid. Slot zero is empty. Only occupied slots need moving or clearing.
const width = 34;
const plane = width * width;
const count = plane * 114;
const stride = 8;
const offsets = [0, 1, width, width + 1, plane, plane + 1, plane + width, plane + width + 1];

export class ThermalColumn {
  constructor(maxParcels) {
    // Each parcel can touch at most eight nodes. Pack the occupied ones
    // together for the velocity and curl passes, even after a large gust.
    const capacity = 1 + Math.min(count, 8 * maxParcels);
    this.nodes = new Float32Array(capacity * stride);
    this.slot = new Uint32Array(count);
    this.active = new Uint32Array(capacity);
    this.size = 0;
    this.weights = new Float32Array(8);
  }

  // Same trilinear stencil in both directions. Let smoke outside the
  // mixing volume coast and dissipate rather than wrap to the other side.
  cell(p, j, source) {
    const x = (p[j] - source.x) * 62.5 + 15.5;
    const z = (p[j + 2] - source.z) * 62.5 + 15.5;
    const y = (p[j + 1] - source.y) * 62.5 + 1;
    if (x < 0 || z < 0 || y < 0 || x >= 31 || z >= 31 || y >= 111) return -1;
    const a = Math.floor(x),
      b = Math.floor(z),
      c = Math.floor(y);
    const u = x - a,
      v = z - b,
      w = y - c;
    const k = this.weights;
    k[0] = (1 - u) * (1 - v);
    k[1] = u * (1 - v);
    k[2] = (1 - u) * v;
    k[3] = u * v;
    for (let i = 0; i < 4; i++) {
      k[i + 4] = k[i] * w;
      k[i] *= 1 - w;
    }
    return (a + 1) + (b + 1) * width + (c + 1) * plane;
  }

  deposit(smoke, source) {
    const { slot, active, nodes, weights } = this;
    const { positions, velocity, heat, weight, live } = smoke;
    for (let i = 1; i <= this.size; i++) slot[active[i]] = 0;
    this.size = 0;
    for (let i = 0; i < live; i++) {
      const j = i * 3;
      const base = this.cell(positions, j, source);
      if (base < 0) continue;
      for (let k = 0; k < 8; k++) {
        const cell = base + offsets[k];
        let n = slot[cell];
        if (!n) {
          active[++this.size] = cell;
          n = slot[cell] = this.size * stride;
          nodes.fill(0, n, n + 5);
        }
        const mass = weights[k] * weight[i];
        nodes[n] += mass * velocity[j];
        nodes[n + 1] += mass * velocity[j + 1];
        nodes[n + 2] += mass * velocity[j + 2];
        nodes[n + 3] += mass * heat[i];
        nodes[n + 4] += mass;
      }
    }
    // Normalize once per grid point before taking differences. The mass
    // channel can now be reused for the first component of the curl.
    for (let i = 1; i <= this.size; i++) {
      const n = i * stride;
      if (nodes[n + 4] < 1e-8) slot[active[i]] = 0;
      else {
        const inverse = 1 / nodes[n + 4];
        for (let j = 0; j < 4; j++) nodes[n + j] *= inverse;
      }
    }
    this.curl();
    this.confine();
  }

  // Vorticity confinement, inspired by Pavel Dobryakov's WebGL Fluid
  // Simulation. Here the flow is 3D and lives only where there is smoke.
  // Extrapolate velocity across free edges so a translating puff has no
  // false curl. Grid order is x,z,y while velocities use x,y,z.
  curl() {
    const { slot, active, nodes: v } = this;
    for (let i = 1; i <= this.size; i++) {
      const c = active[i], n = slot[c];
      if (!n) continue;
      const left = slot[c - 1] || n, right = slot[c + 1] || n;
      const below = slot[c - plane] || n, above = slot[c + plane] || n;
      const back = slot[c - width] || n, front = slot[c + width] || n;
      // Store cell width times curl, in m/s.
      const x = 0.5 * (v[above + 2] - v[below + 2] - v[front + 1] + v[back + 1]);
      const y = 0.5 * (v[front] - v[back] - v[right + 2] + v[left + 2]);
      const z = 0.5 * (v[right + 1] - v[left + 1] - v[above] + v[below]);
      v[n + 4] = x;
      v[n + 5] = y;
      v[n + 6] = z;
      v[n + 7] = Math.sqrt(x * x + y * y + z * z);
    }
  }

  // Restore some of the roll lost to trilinear mixing. The gradient of
  // curl magnitude points into an eddy. Its cross product with curl
  // pushes along the rim. Soften weak gradients and limit the correction
  // after a strong swipe. mix() applies the time-dependent relaxation.
  confine() {
    const { slot, active, nodes: v } = this;
    for (let i = 1; i <= this.size; i++) {
      const c = active[i], n = slot[c];
      if (v[n + 7] < 1e-7) continue;
      const dx = v[slot[c + 1] + 7] - v[slot[c - 1] + 7];
      const dy = v[slot[c + plane] + 7] - v[slot[c - plane] + 7];
      const dz = v[slot[c + width] + 7] - v[slot[c - width] + 7];
      const limit = Math.min(1, 0.048 / v[n + 7]);
      const scale = 1.35 * limit / Math.sqrt(1e-6 + dx * dx + dy * dy + dz * dz);
      const x = v[n + 4], y = v[n + 5], z = v[n + 6];
      v[n] += scale * (dy * z - dz * y);
      v[n + 1] += scale * (dz * x - dx * z);
      v[n + 2] += scale * (dx * y - dy * x);
    }
  }

  mix(smoke, i, source, amount) {
    const { nodes, weights, slot } = this;
    const { positions, velocity, heat } = smoke;
    const j = i * 3;
    const base = this.cell(positions, j, source);
    if (base < 0) return;
    let x = 0,
      y = 0,
      z = 0,
      t = 0;
    for (let k = 0; k < 8; k++) {
      const n = slot[base + offsets[k]];
      const w = weights[k];
      x += w * nodes[n];
      y += w * nodes[n + 1];
      z += w * nodes[n + 2];
      t += w * nodes[n + 3];
    }
    velocity[j] += amount * (x - velocity[j]);
    velocity[j + 1] += amount * (y - velocity[j + 1]);
    velocity[j + 2] += amount * (z - velocity[j + 2]);
    heat[i] += amount * (t - heat[i]);
  }
}
