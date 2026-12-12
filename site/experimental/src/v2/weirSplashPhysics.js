import { createStream } from './weirStream.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { DESK_Y, DESK_Z, WEIR_Z } from './deskBuilder.js';
import { addWeirCircuit, DRAIN_X, DRAIN_Z } from './weirCircuit.js';
import { SurfaceFilm, createDroplets } from './weirSurface.js';

const NX = 96;
const NZ = 16;
const TROUGH_W = 1.03;
const TROUGH_D = 0.152;
const TROUGH_HALF_W = TROUGH_W * 0.5;
const TROUGH_HALF_D = TROUGH_D * 0.5;

// Finite volumes. h in metres, face velocities in m/s, all exchanged volumes in cubic metres.
const cells = NX * NZ;
const dx = TROUGH_W / NX,
  dz = TROUGH_D / NZ,
  area = dx * dz;
const bed = DESK_Y - 0.04,
  nominal = 0.025,
  fixedDt = 1 / 180;
const xx = Float64Array.from({ length: NX }, (_, i) => (i + 0.5) * dx - TROUGH_HALF_W);
const zz = Float64Array.from({ length: NZ }, (_, i) => WEIR_Z + (i + 0.5) * dz - TROUGH_HALF_D);
const clamp = THREE.MathUtils.clamp;
const col = (x) => clamp(Math.floor((x + TROUGH_HALF_W) / dx), 0, NX - 1);
const row = (z) => clamp(Math.floor((z - WEIR_Z + TROUGH_HALF_D) / dz), 0, NZ - 1);

function createWaves() {
  const waveBytes = new Uint8Array(NX * NZ * 4);
  for (let i = 0; i < NX * NZ; i++) {
    waveBytes[i * 4 + 0] = 128;
    waveBytes[i * 4 + 1] = 128;
    waveBytes[i * 4 + 2] = 128;
    waveBytes[i * 4 + 3] = 0;
  }
  const waveTex = new THREE.DataTexture(waveBytes, NX, NZ, THREE.RGBAFormat, THREE.UnsignedByteType);
  waveTex.minFilter = THREE.LinearFilter;
  waveTex.magFilter = THREE.LinearFilter;
  waveTex.wrapS = THREE.ClampToEdgeWrapping;
  waveTex.wrapT = THREE.ClampToEdgeWrapping;
  waveTex.needsUpdate = true;
  return { waveTex, waveBytes };
}

class Channel {
  constructor(random, finish) {
    this.random = random;
    this.group = new THREE.Group();
    this.group.name = 'Recirculating water weir';
    this.stream = createStream();
    this.fall = addWeirCircuit(this.group, this.stream, finish);
    this.land = this.deposit.bind(this);
    this.depth = nominal;
    this.allowSpray = false;
    this.h = new Float64Array(cells);
    this.change = new Float64Array(cells);
    this.u = new Float32Array(cells);
    this.w = new Float32Array(cells);
    this.energy = new Float32Array(cells);
    this.solidMask = new Uint8Array(cells);
    this.initial = 0;
    this.incoming = 0;
    this.drained = 0;
    this.spilled = 0;
    this.stone = null;
    this.elapsed = 0;
    this.clock = 0;
    this.dropCursor = 0;
    this.splashCooldown = 0;
    this.totalSplashEnergy = 0;
    this.waves = createWaves();
    this.surface = new SurfaceFilm();
    this.spray = createDroplets(this.group);
    this.drain = this.closestWater(DRAIN_X, DRAIN_Z);
  }

  closestWater(x, z) {
    const { solidMask } = this;
    const i = col(x);
    let j = row(z);
    const direction = z < WEIR_Z ? -1 : 1;
    while (solidMask[j * NX + i]) j += direction;
    return j * NX + i;
  }

  // Update a moving, impermeable ellipse. The fluid displaced by the nose
  // replenishes cells exposed at the tail. Spread any residual over nearby
  // open cells (the amount varies as the ellipse crosses cell boundaries).
  moveStone(next, speed = 0) {
    const { stone, h, solidMask } = this;
    if (next === stone) return;
    const first = stone === null;
    const start = first ? 0 : col(Math.min(next, stone) - 0.093);
    const end = first ? NX - 1 : col(Math.max(next, stone) + 0.093);
    let volume = 0,
      fluid = 0,
      open = 0;
    for (let j = 0; j < NZ; j++) {
      const side = (zz[j] - WEIR_Z) / 0.045;
      for (let i = start; i <= end; i++) {
        const k = j * NX + i;
        const inside = ((xx[i] - next) / 0.054) ** 2 + side * side < 1;
        if (first) {
          h[k] = inside ? 0 : nominal;
          this.initial += h[k] * area;
        } else if (inside) {
          volume += h[k];
          h[k] = 0;
        } else {
          // A provisional depth for the just-exposed wake. Correct below
          // even if the channel is almost drained after repeated splashes.
          if (solidMask[k]) {
            const exposed = nominal * (1 - Math.min(0.65, Math.abs(speed) * 0.32));
            h[k] = exposed;
            volume -= exposed;
          }
          fluid += h[k];
          open++;
        }
        solidMask[k] = inside;
      }
    }
    if (!first) this.displace(next, speed, start, end, volume, fluid, open);
    this.stone = next;
  }

  displace(next, speed, start, end, volume, fluid, open) {
    const { h, solidMask, u, w } = this;
    const scale = volume < 0 && fluid > 0 ? Math.max(0, 1 + volume / fluid) : 1;
    const fill = Math.max(0, volume) / open;
    const push = clamp(speed, -1.8, 1.8);
    for (let j = 0; j < NZ; j++) {
      for (let i = start; i <= end; i++) {
        const k = j * NX + i;
        if (solidMask[k]) continue;
        h[k] = h[k] * scale + fill;
        // Drag along the moving boundary, with stronger pressure on the
        // leading side. Tangential velocity can flow past the stone.
        const sx = (xx[i] - next) / 0.054,
          sz = (zz[j] - WEIR_Z) / 0.045;
        const impact = Math.max(0, push * sx) * Math.max(0, 1.65 - sx * sx - sz * sz);
        u[k] += (push * 0.7 - u[k]) * impact * 0.28;
        w[k] += (sz * Math.abs(push) - w[k]) * impact * 0.2;
      }
    }
  }

  // A droplet carries the exact volume removed from its source cell.
  eject(k, vx, vy, vz, radius) {
    const { h, energy } = this;
    const { drops } = this.spray;
    if (h[k] < 0.003) return;
    const d = drops[this.dropCursor];
    if (d.active) return;
    const volume = Math.min(((4 * Math.PI) / 3) * radius ** 3, 0.32 * area * h[k]);
    d.active = true;
    d.x = xx[k % NX] + dx * (this.random() - 0.5);
    d.z = zz[Math.floor(k / NX)] + dz * (this.random() - 0.5);
    d.y = bed + h[k];
    d.vx = vx;
    d.vy = vy;
    d.vz = vz;
    d.r = Math.cbrt((volume * 3) / (4 * Math.PI)) / 0.0046;
    d.volume = volume;
    d.age = 0;
    h[k] -= volume / area;
    energy[k] = 1;
    this.dropCursor = (this.dropCursor + 1) % drops.length;
  }

  injectImpulse(x, z, vx = 0, vz = 0, strength = 1) {
    const { u, w, energy } = this;
    if (this.stone === null) return;
    const power = clamp(strength, 0, 1.6);
    const speed = Math.min(3, Math.hypot(vx, vz));
    const radius = 0.024 + 0.012 * power;
    for (let j = row(z - radius); j <= row(z + radius); j++) {
      for (let i = col(x - radius); i <= col(x + radius); i++) {
        const k = j * NX + i;
        const sx = (xx[i] - x) / radius,
          sz = (zz[j] - z) / radius;
        const gain = Math.max(0, 1 - sx * sx - sz * sz) * power;
        u[k] += gain * (0.9 * (sx + (dx / radius) * 0.5) + vx * 0.22);
        w[k] += gain * (0.9 * (sz + (dz / radius) * 0.5) + vz * 0.22);
        energy[k] += gain * 0.72;
      }
    }
    this.totalSplashEnergy = Math.min(1, this.totalSplashEnergy + power * 0.45);
    if (this.splashCooldown > 0) return;
    this.splashCooldown = 0.032;
    const burst = Math.floor((6 + speed * 6 + this.random() * 9) * power);
    const direction = Math.atan2(vz, vx) + (this.random() - 0.5) * 0.7;
    for (let i = 0; i < burst; i++) {
      const angle = direction + (this.random() - 0.5) * (6.28 - 1.25 * speed);
      const ax = Math.cos(angle),
        az = Math.sin(angle);
      const k = this.closestWater(x + ax * radius * this.random(), z + az * radius * this.random());
      const r = 0.0011 + 0.0053 * this.random() ** 1.7;
      const impulse = (0.22 + 0.5 * this.random()) * (1.3 - 84 * r) * power;
      this.eject(k, ax * impulse + vx * 0.27, 0.35 + impulse + speed * 0.21, az * impulse + vz * 0.27, r);
    }
  }

  // Divert a small part of an intercepted lane into a free bead. It
  // rejoins the channel (or the desk) through the normal flight solver.
  bead({ strike, direction }, volume) {
    const { drops } = this.spray;
    const drop = drops[this.dropCursor];
    if (drop.active || this.random() > 0.006) return 0;
    const amount = volume * (.12 + .59 * this.random());
    drop.active = true;
    drop.x = strike.x;
    drop.y = DESK_Y + strike.y + .001;
    drop.z = WEIR_Z + strike.z;
    drop.vx = direction.x * .59 + .07 * (this.random() - .5);
    drop.vy = .072 + this.random() * .17;
    drop.vz = direction.z * .76 + Math.sign(strike.z) * .07;
    drop.r = Math.cbrt(amount * .75 / Math.PI) / .0046;
    drop.volume = amount;
    drop.age = 0;
    this.dropCursor = (this.dropCursor + 1) % drops.length;
    return amount;
  }

  deposit(p, v, share, contact) {
    const k = this.closestWater(p.x, WEIR_Z + p.z);
    const volume = this.feed * share;
    const free = contact && this.allowSpray ? this.bead(contact, volume) : 0;
    const depth = (volume - free) / area;
    this.landingDepth += this.h[k] * share;
    this.h[k] += depth;
    const mix = depth / Math.max(0.01, this.h[k]);
    this.u[k] += mix * (v.x - this.u[k]);
    this.w[k] += mix * (v.z - this.w[k]);
    if (contact) this.fall.uIntercepted.value += share;
    this.energy[k] = Math.max(this.energy[k], contact ? 0.43 : 0.58);
  }

  exchange(dt, velocity, draw) {
    const { h, drain } = this;
    // A 52 mL/s feed and a head-dependent drain.
    const feed = 0.000052 * dt * (1 + 0.036 * Math.sin(12 * this.clock));
    this.incoming += feed;
    this.feed = feed;
    this.landingDepth = 0;
    this.fall.uIntercepted.value = 0;
    this.stream.solve(this.stone, velocity, this.clock, this.depth - 0.046, this.land, draw);
    this.depth += (this.landingDepth - this.depth) * 0.2;
    const mean = (h[drain] + h[drain - 1] + h[drain - NX] + h[drain - NX - 1]) * 0.25;
    const out = 0.000052 * dt * Math.pow(Math.max(0, (mean - 0.015) / 0.0094), 1.5);
    for (let n = 0; n < 4; n++) {
      const b = drain - (n & 1) - (n >> 1) * NX;
      const flux = Math.min(h[b] * area * 0.3, out * 0.25);
      h[b] -= flux / area;
      this.drained += flux;
    }
  }

  transport(dt, tiltX, tiltZ) {
    const { h, u, w, change, solidMask } = this;
    change.fill(0);
    const fric = Math.exp(-dt * 1.9);
    const gx = (9.81 * dt) / dx,
      gz = (9.81 * dt) / dz;
    for (let j = 0; j < NZ; j++) {
      for (let i = 0; i < NX; i++) {
        const k = j * NX + i;
        if (solidMask[k]) {
          u[k] = 0;
          w[k] = 0;
          continue;
        }
        // Each face transfers at most 1/4 of its donor volume. Preserve
        // nonnegative depths at all speeds without ever clipping mass.
        if (i < NX - 1 && !solidMask[k + 1]) {
          const vel = (u[k] = clamp((u[k] + gx * (h[k] - h[k + 1]) - dt * tiltX * 0.27) * fric, -0.95, 0.95));
          const flux = clamp((vel * dt) / dx, -0.24, 0.24) * (vel > 0 ? h[k] : h[k + 1]);
          change[k] -= flux;
          change[k + 1] += flux;
        } else u[k] = 0;
        if (j < NZ - 1 && !solidMask[k + NX]) {
          const vel = (w[k] = clamp(
            (w[k] + gz * (h[k] - h[k + NX]) - dt * tiltZ * 0.27) * fric,
            -0.95,
            0.95
          ));
          const flux = clamp((vel * dt) / dz, -0.24, 0.24) * (vel > 0 ? h[k] : h[k + NX]);
          change[k] -= flux;
          change[k + NX] += flux;
        } else w[k] = 0;
      }
    }
  }

  overflow(k, i, j) {
    const { h } = this;
    const atEdge = !i || i === NX - 1 || !j || j === NZ - 1;
    if (atEdge && h[k] > 0.045) {
      const spill = (h[k] - 0.045) * 0.47;
      h[k] -= spill;
      this.spilled += spill * area;
      this.surface.film(
        xx[i] + (i === 0 ? -0.026 : i === NX - 1 ? 0.026 : 0),
        zz[j] + (j === 0 ? -0.031 : j === NZ - 1 ? 0.031 : 0),
        0.023,
        spill * area
      );
    }
  }

  breakCrests(dt, vx) {
    const { h, change, energy, u, w } = this;
    for (let k = 0; k < cells; k++) {
      h[k] += change[k];
      energy[k] *= 0.966;
      if (h[k] < 0.033) continue;
      const i = k % NX,
        j = (k / NX) | 0;
      const breaking = (h[k] - 0.033) * 80 + Math.max(0, change[k] / dt) * 0.25;
      this.overflow(k, i, j);
      if (change[k] <= 0 || this.random() > Math.min(0.65, breaking * 0.34)) continue;
      const side = Math.sign(zz[j] - WEIR_Z);
      const drive = Math.abs(xx[i] - this.stone) < 0.09 ? clamp(vx, -3, 3) : 0;
      const kick = Math.min(1.6, 0.44 + 0.41 * breaking + 0.23 * Math.abs(drive));
      const r = Math.min(0.007, 0.0013 + this.random() ** 1.6 * 0.0058 * kick);
      this.eject(
        k,
        u[k] + drive * 0.28 + (this.random() - 0.5) * 0.3,
        kick * (0.58 + this.random() * 0.63),
        w[k] + side * (this.random() * 0.58 + 0.1) * kick,
        r
      );
    }
  }

  sprayFromStone(vx) {
    const { u, w } = this;
    const moving = Math.abs(vx);
    if (moving > 0.37 && this.splashCooldown <= 0) {
      const impulse = Math.min(2, (moving - 0.28) * 0.78);
      const sideBias = this.random();
      const sign = Math.sign(vx);
      const count = Math.floor((4 + this.random() * 8) * impulse * clamp(moving / 3, 1, 2.25));
      for (let i = 0; i < count; i++) {
        const side = this.random() < sideBias ? 1 : -1;
        const k = this.closestWater(
          this.stone + sign * (0.035 + this.random() * 0.026),
          WEIR_Z + side * (0.028 + this.random() * 0.026)
        );
        const r = 0.0014 + this.random() ** 1.4 * (0.0032 + 0.0016 * impulse);
        const kick = (1.08 - r * 60) * (0.45 + impulse * 0.51);
        this.eject(
          k,
          u[k] + sign * kick * (0.21 + this.random()),
          kick * (0.39 + 1.14 * this.random()),
          w[k] + side * kick * (0.22 + this.random() * 0.89),
          r
        );
      }
      this.splashCooldown = Math.max(0.016, 0.042 - impulse * 0.011);
      this.totalSplashEnergy = Math.min(1, this.totalSplashEnergy + impulse * 0.21);
    }
  }

  fly(dt) {
    const { h, u, w, energy } = this;
    const { drops } = this.spray;
    for (const d of drops) {
      if (!d.active) continue;
      d.age += dt;
      d.vy -= 9.81 * dt;
      const drag = Math.exp(-dt * (0.34 + 0.3 / d.r));
      d.vx *= drag;
      d.vz *= drag;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      this.stream.collide(d, DESK_Y, WEIR_Z);
      if (d.vy > 0) continue;
      const inside = Math.abs(d.x) < TROUGH_HALF_W && Math.abs(d.z - WEIR_Z) < TROUGH_HALF_D;
      if (inside) {
        const k = this.closestWater(d.x, d.z);
        if (d.y > bed + h[k]) continue;
        h[k] += d.volume / area;
        u[k] += 0.09 * d.vx * d.r;
        w[k] += 0.09 * d.vz * d.r;
        energy[k] = Math.min(1, energy[k] + d.r * 0.35);
      } else {
        const desk = Math.abs(d.x) <= 0.78 && Math.abs(d.z - DESK_Z) <= 0.41;
        if (d.y > (desk ? DESK_Y : 0.065)) continue;
        this.spilled += d.volume;
        this.surface.film(d.x, d.z, 0.009 + d.r * 0.017, d.volume * 0.88);
        this.surface.film(d.x + d.vx * 0.023, d.z + d.vz * 0.023, 0.011, d.volume * 0.12);
      }
      d.active = false;
    }
  }

  uploadWaves() {
    const { h, energy, solidMask } = this;
    const { waveBytes, waveTex } = this.waves;
    for (let j = 0; j < NZ; j++) {
      for (let i = 0; i < NX; i++) {
        const k = j * NX + i;
        const left = i && !solidMask[k - 1] ? h[k - 1] : h[k];
        const right = i < NX - 1 && !solidMask[k + 1] ? h[k + 1] : h[k];
        const back = j && !solidMask[k - NX] ? h[k - NX] : h[k];
        const front = j < NZ - 1 && !solidMask[k + NX] ? h[k + NX] : h[k];
        const p = k * 4;
        const height = solidMask[k] ? nominal : h[k];
        waveBytes[p] = clamp(Math.round(((height - nominal) * 127) / 0.03 + 128), 0, 255);
        waveBytes[p + 1] = clamp(Math.round(((right - left) * 63.5) / dx + 128), 0, 255);
        waveBytes[p + 2] = clamp(Math.round(((front - back) * 63.5) / dz + 128), 0, 255);
        waveBytes[p + 3] = Math.min(255, Math.round(energy[k] * 255));
      }
    }
    waveTex.needsUpdate = true;
  }

  step(dt, weirX, weirVel = 0, tiltX = 0, tiltZ = 0, day = 0, quiet = false) {
    const target = clamp(weirX, -0.44, 0.44);
    this.allowSpray = !quiet;
    if (this.stone === null) this.moveStone(target);
    const start = this.stone;
    this.elapsed += clamp(dt, 0, 0.1);
    const count = Math.floor(this.elapsed / fixedDt);
    if (!count) return;
    this.elapsed -= fixedDt * count;
    // Derive physical speed from the actual swept distance, independent of how
    // many pointer events or normalized slider increments arrived this frame.
    // Programmatic changes of demonstration are eased hydraulically so
    // switching drawers does not douse the desk.
    const travel = (target - start) / (count * fixedDt);
    const velocity = quiet ? clamp(travel, -0.24, 0.24) : travel;
    for (let n = 1; n <= count; n++) {
      this.clock += fixedDt;
      this.splashCooldown -= fixedDt;
      this.totalSplashEnergy *= Math.exp(-fixedDt * 4.5);
      this.moveStone(start + ((target - start) * n) / count, velocity);
      this.exchange(fixedDt, weirVel, n === count);
      this.transport(fixedDt, tiltX, tiltZ);
      this.breakCrests(fixedDt, velocity);
      this.sprayFromStone(velocity);
      this.fly(fixedDt);
    }
    this.surface.evaporate(count * fixedDt);
    this.stream.film.update(count * fixedDt);
    this.fall.uTime.value = this.clock % 1000;
    this.fall.uDay.value = day;
    this.uploadWaves();
    this.spray.upload(day);
  }

  getVolumes() {
    const { h, solidMask, initial, incoming, drained, spilled } = this;
    const { evaporated, absorbed } = this.surface;
    const { drops } = this.spray;
    // All fields are in cubic metres except meanDepth (m). Spilled includes water that
    // left the desk. Evaporated and absorbed are subsets of that spill.
    let basin = 0,
      airborne = 0,
      open = 0;
    for (let k = 0; k < cells; k++) {
      basin += h[k] * area;
      if (!solidMask[k]) open++;
    }
    for (const d of drops) if (d.active) airborne += d.volume;
    return {
      initial,
      incoming,
      drained,
      spilled,
      airborne,
      basin,
      evaporated,
      absorbed,
      meanDepth: basin / (open * area || 1),
    };
  }
}

export function createWeirSplashSystem(random = Math.random, finish) {
  const channel = new Channel(random, finish);
  const { surface } = channel;
  return {
    group: channel.group,
    waveTex: channel.waves.waveTex,
    runoff: channel.stream.film.texture,
    impacts: channel.stream.impacts,
    get intercepted() {
      return channel.fall.uIntercepted.value;
    },
    shareOptics(uniforms) {
      for (const key of ['uWindowMap', 'uResolution', 'uHasRefract', 'uRefractTex']) {
        channel.fall[key] = uniforms[key];
      }
    },
    wetTex: surface.wetTex,
    get wet() {
      return surface.wetActive;
    },
    injectImpulse: channel.injectImpulse.bind(channel),
    addSplash: surface.addSplash.bind(surface),
    sampleWetness: surface.sampleWetness.bind(surface),
    wipe: surface.wipe.bind(surface),
    step: channel.step.bind(channel),
    getVolumes: channel.getVolumes.bind(channel),
    getSplashEnergy: () => channel.totalSplashEnergy,
  };
}
