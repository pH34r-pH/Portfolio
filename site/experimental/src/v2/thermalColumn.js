// Local particle-in-cell transfer. The moving parcels carry the smoke.
// Their neighbours exchange momentum and heat through a 16 mm grid.
// Stamp only occupied nodes, so a straight plume costs a few hundred
// cells and an occasional swipe can spread freely in all three axes.
const width = 32;
const plane = width * width;
const count = plane * 112;
const offsets = [0, 1, width, width + 1, plane, plane + 1, plane + width, plane + width + 1];

export class ThermalColumn {
  constructor() {
    this.nodes = new Float32Array(count * 5);
    this.stamp = new Uint32Array(count);
    this.frame = 0;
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
    return a + b * width + c * plane;
  }

  deposit(smoke, source) {
    const { stamp, nodes, weights } = this;
    const { positions, velocity, heat, weight, live } = smoke;
    const frame = ++this.frame;
    for (let i = 0; i < live; i++) {
      const j = i * 3;
      const base = this.cell(positions, j, source);
      if (base < 0) continue;
      for (let k = 0; k < 8; k++) {
        const cell = base + offsets[k];
        const n = 5 * cell;
        if (stamp[cell] !== frame) {
          stamp[cell] = frame;
          nodes.fill(0, n, n + 5);
        }
        const mass = weights[k] * weight[i];
        nodes[n] += mass;
        nodes[n + 1] += mass * velocity[j];
        nodes[n + 2] += mass * velocity[j + 1];
        nodes[n + 3] += mass * velocity[j + 2];
        nodes[n + 4] += mass * heat[i];
      }
    }
  }

  mix(smoke, i, source, amount) {
    const { nodes, weights } = this;
    const { positions, velocity, heat } = smoke;
    const j = i * 3;
    const base = this.cell(positions, j, source);
    if (base < 0) return;
    let x = 0,
      y = 0,
      z = 0,
      t = 0;
    for (let k = 0; k < 8; k++) {
      const n = 5 * (base + offsets[k]);
      const w = weights[k] / Math.max(1e-8, nodes[n]);
      x += w * nodes[n + 1];
      y += w * nodes[n + 2];
      z += w * nodes[n + 3];
      t += w * nodes[n + 4];
    }
    velocity[j] += amount * (x - velocity[j]);
    velocity[j + 1] += amount * (y - velocity[j + 1]);
    velocity[j + 2] += amount * (z - velocity[j + 2]);
    heat[i] += amount * (t - heat[i]);
  }
}
