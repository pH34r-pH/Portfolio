/**
 * Slow, Calm 2D Shallow-Water Wave PDE Solver (128 x 32) for the Zen stone channel.
 * Tuned for realistic tranquil flow: slow wave propagation, gentle viscous damping,
 * and subtle laminar wakes around the weir stone instead of rapid choppy splashing.
 */

export class WaterChannelSim {
  constructor(gl, nx = 128, nz = 32) {
    this.gl = gl;
    this.nx = nx;
    this.nz = nz;
    const n = nx * nz;
    this.prev = new Float32Array(n);
    this.curr = new Float32Array(n);
    this.next = new Float32Array(n);
    this.uploadBuf = new Uint8Array(n);
    this.accum = 0;

    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, nx, nz, 0, gl.RED, gl.UNSIGNED_BYTE, this.uploadBuf);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** Inject a calm circular ripple at normalized channel UV (u, v in [0, 1]). */
  addRipple(u, v, strength = 0.38, radiusCells = 3.6) {
    const cx = Math.floor(u * (this.nx - 1));
    const cz = Math.floor(v * (this.nz - 1));
    const r = Math.ceil(radiusCells);
    for (let dz = -r; dz <= r; dz++) {
      const z = cz + dz;
      if (z <= 0 || z >= this.nz - 1) continue;
      for (let dx = -r; dx <= r; dx++) {
        const x = cx + dx;
        if (x <= 0 || x >= this.nx - 1) continue;
        const d2 = (dx * dx + dz * dz) / (radiusCells * radiusCells);
        if (d2 < 1.0) {
          const w = Math.cos(Math.sqrt(d2) * Math.PI * 0.5);
          this.curr[z * this.nx + x] += strength * w * w;
        }
      }
    }
  }

  /** Step slow shallow-water equation (~30 Hz internal cadence for calm physical speed). */
  step(weirU, weirVel, time, dt = 0.016) {
    this.accum += Math.min(dt, 0.05);
    const fixedStep = 1 / 32; // Slow, meditative water propagation
    if (this.accum < fixedStep) return;
    this.accum -= fixedStep;

    const { nx, nz, prev, curr, next } = this;

    // Very subtle laminar wake around the stone weir (intensifies gently only when actively dragged)
    const speed = Math.abs(weirVel);
    const calmWake = 0.014 + Math.min(speed * 0.24, 0.28);
    const shedPhase = Math.sin(time * 2.4) * 0.12;
    this.addRipple(weirU + 0.03, 0.5 + shedPhase, calmWake * 0.45, 3.4);
    if (speed > 0.06) {
      this.addRipple(
        weirU - Math.sign(weirVel) * 0.02,
        0.5,
        -Math.sign(weirVel) * Math.min(speed * 0.22, 0.24),
        3.8
      );
    }

    // Slow gentle inflow breath on left end
    const inletZ = Math.floor((0.5 + 0.22 * Math.sin(time * 0.65)) * (nz - 3)) + 1;
    curr[inletZ * nx + 2] += Math.sin(time * 1.6) * 0.014;

    const c2 = 0.085;    // Slow, weighty wave speed
    const damp = 0.974;  // Long smooth settling rings

    for (let z = 1; z < nz - 1; z++) {
      const row = z * nx;
      for (let x = 1; x < nx - 1; x++) {
        const i = row + x;
        const lap = curr[i - 1] + curr[i + 1] + curr[i - nx] + curr[i + nx] - 4.0 * curr[i];
        // Gentle downstream drift along +X
        const adv = (curr[i - 1] - curr[i]) * 0.010;
        let h = (2.0 * curr[i] - prev[i] + c2 * lap + adv) * damp;
        if (h > 1.0) h = 1.0;
        else if (h < -1.0) h = -1.0;
        next[i] = h;
      }
    }

    for (let x = 0; x < nx; x++) {
      next[x] = next[nx + x] * 0.88;
      next[(nz - 1) * nx + x] = next[(nz - 2) * nx + x] * 0.88;
    }
    for (let z = 0; z < nz; z++) {
      next[z * nx] = 0;
      next[z * nx + nx - 1] = next[z * nx + nx - 2] * 0.6;
    }

    this.prev = curr;
    this.curr = next;
    this.next = prev;

    const buf = this.uploadBuf;
    const c = this.curr;
    for (let i = 0; i < buf.length; i++) {
      const v = Math.round((c[i] * 0.5 + 0.5) * 255);
      buf[i] = v < 0 ? 0 : v > 255 ? 255 : v;
    }

    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, nx, nz, gl.RED, gl.UNSIGNED_BYTE, buf);
  }

  sampleHeightAt(u, v) {
    const x = Math.max(0, Math.min(this.nx - 1, Math.round(u * (this.nx - 1))));
    const z = Math.max(0, Math.min(this.nz - 1, Math.round(v * (this.nz - 1))));
    return this.curr[z * this.nx + x];
  }
}
