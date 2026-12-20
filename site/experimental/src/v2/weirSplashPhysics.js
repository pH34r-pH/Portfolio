import { distanceField } from './weirDistance.js';
import { createBubbles } from './weirBubbles.js';
import { createStream } from './weirStream.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { DESK_Y, DESK_Z, WEIR_Z } from './deskBuilder.js';
import { addWeirCircuit, DRAIN_X, DRAIN_Z } from './weirCircuit.js';
import { SurfaceFilm, createDroplets } from './weirSurface.js';

import { Hydraulics, NX, NZ, dx, dz, cells, area, TROUGH_W, TROUGH_D,
  nominal, fixedDt, xx, zz, col, row } from './weirHydraulics.js';
import { createWaves, confine } from './weirWaves.js';

const TROUGH_HALF_W = TROUGH_W / 2, TROUGH_HALF_D = TROUGH_D / 2;
const bed = DESK_Y - .04, clamp = THREE.MathUtils.clamp;

class Channel extends Hydraulics {
  constructor(random, finish) {
    super();
    this.random = random;
    this.group = new THREE.Group();
    this.group.name = 'Recirculating water weir';
    this.stream = createStream();
    this.fall = addWeirCircuit(this.group, this.stream, finish);
    this.land = this.deposit.bind(this);
    this.depth = nominal;
    this.allowSpray = false;
    this.incoming = 0;
    this.drained = 0;
    this.spilled = 0;
    this.stone = null;
    this.elapsed = 0;
    this.clock = 0;
    this.dropCursor = 0;
    this.sprayFraction = 0;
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
    d.y = bed + h[k] + this.occupied[k];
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
    this.waves.ripple(x,z,this.clock,power);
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
    this.landingDepth += (this.h[k]+this.occupied[k]) * share;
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
    this.stream.solve(this.body.x, velocity, this.clock, this.depth - 0.046, this.land, draw, this.body);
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
      if (h[k]+this.occupied[k] < 0.033 || this.solidMask[k]) continue;
      const i = k % NX,
        j = (k / NX) | 0;
      const breaking = (h[k]+this.occupied[k] - 0.033) * 80 + Math.max(0, change[k] / dt) * 0.25;
      this.overflow(k, i, j);
      if (!this.allowSpray || change[k] <= 0 || this.random() > Math.min(0.65, breaking * 0.34)) continue;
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

  // Sample the instantaneous waterline. The projected area swept per
  // second sets the spray budget. No per-model splash presets.
  sprayFromStone(vx) {
    const { body, displaced, entryRate } = this;
    const moving = Math.abs(vx);
    const falling = body.verticalSpeed < -.08;
    if (body.verticalSpeed > 0) this.sprayFraction = 0;
    // Entry lasts only a few substeps. Integrate displaced volume over
    // the whole strike instead of letting a surface graze use up the
    // cooldown for a lateral sweep.
    if (falling ? !entryRate : this.splashCooldown > 0 || moving < .37) return;
    const rate = falling ? entryRate*.36 : (moving-.28)*displaced/.087;
    const impulse = Math.min(2,rate*448);
    let count;
    if (falling) {
      this.sprayFraction += 145000*entryRate*fixedDt*Math.min(1.4,-body.verticalSpeed);
      count = Math.floor(this.sprayFraction);
      this.sprayFraction -= count;
    } else count = Math.floor((5+this.random()*8)*impulse);
    if (!count) return;
    this.sprayRim(count, impulse, falling, vx);
    this.waves.ripple(body.x,WEIR_Z,this.clock,impulse);
    this.splashCooldown = Math.max(.016, .042-impulse*.011);
    this.totalSplashEnergy = Math.min(1,this.totalSplashEnergy+impulse*.21);
  }

  sprayRim(count, impulse, falling, vx) {
    const { body, u, w } = this;
    const sign = Math.sign(vx), sideBias = .22+this.random()*.56;
    for (let i=0; i<count; i++) {
      const side = this.random() < sideBias ? 1 : -1;
      const t = falling ? this.random()*2-1 : sign*this.random();
      let x = body.x + .064*t;
      const edge = side < 0 ? 8 : 9;
      let span = body.column(x,nominal)[edge];
      // A narrow keel can intersect only the centre for the first few
      // millimetres. Move the sample toward it until a wet flank is found.
      for (let j=0; !span && j<4; j++) {
        x = (body.x+x)*.5;
        span = body.column(x,nominal)[edge];
      }
      if (!span) continue;
      const z = WEIR_Z + side*(span+.004+this.random()*.009);
      const k = this.closestWater(x,z);
      const r = .0011 + this.random()**1.55*(.0032+.0016*impulse);
      const kick = (1.08-r*60)*(.45+impulse*.51);
      this.eject(k,u[k]+t*kick*(.21+this.random()),kick*(.39+1.14*this.random()),
        w[k]+side*kick*(.22+this.random()*.89),r);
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
      confine(d,DESK_Y,WEIR_Z,TROUGH_HALF_W,TROUGH_HALF_D,dt);
      if (d.vy > 0) continue;
      const inside = Math.abs(d.x) < TROUGH_HALF_W && Math.abs(d.z - WEIR_Z) < TROUGH_HALF_D;
      if (inside) {
        const k = this.closestWater(d.x, d.z);
        if (d.y > bed + h[k]+this.occupied[k]) continue;
        if (d.r>.44) {
          this.waves.ripple(d.x,d.z,this.clock,d.r*.39);
          this.bubbles?.emit(d.x,d.z-WEIR_Z,.007);
        }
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

  step(dt, weirX, weirVel = 0, tiltX = 0, tiltZ = 0, day = 0, quiet = false) {
    const target = clamp(weirX, -0.44, 0.44);
    this.allowSpray = !quiet || this.body.age < .82;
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
      this.moveStone(start + ((target - start) * n) / count, velocity, weirVel);
      this.exchange(fixedDt, weirVel, n === count);
      this.transport(fixedDt, tiltX, tiltZ);
      this.breakCrests(fixedDt, velocity);
      if (this.allowSpray) this.sprayFromStone(velocity);
      this.fly(fixedDt);
    }
    this.surface.evaporate(count * fixedDt);
    this.stream.film.update(count * fixedDt);
    this.fall.uTime.value = this.clock % 1000;
    this.fall.uDay.value = day;
    this.waves.upload(this);
    if (this.optics) this.optics.uWaterPhase.value = this.clock;
    this.spray.upload(day);
    this.bubbles?.upload(this,count*fixedDt);
  }

  getVolumes() {
    const { h, displaced, initial, incoming, drained, spilled } = this;
    const { evaporated, absorbed } = this.surface;
    const { drops } = this.spray;
    // All fields are in cubic metres except meanDepth (m). Spilled includes water that
    // left the desk. Evaporated and absorbed are subsets of that spill.
    let basin = 0,
      airborne = 0;
    for (let k = 0; k < cells; k++) {
      basin += h[k] * area;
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
      displaced,
      meanDepth: (basin+displaced) / (cells*area),
    };
  }
}

export function createWeirSplashSystem(random = Math.random, finish) {
  const channel = new Channel(random, finish);
  const { surface } = channel;
  return {
    group: channel.group,
    body: channel.body,
    drop: index => channel.body.drop(index),
    waveTex: channel.waves.waveTex,
    runoff: channel.stream.film.texture,
    impacts: channel.stream.impacts,
    get intercepted() {
      return channel.fall.uIntercepted.value;
    },
    shareOptics(uniforms) {
      channel.optics = uniforms;
      channel.fall.uBasinTex = { value: channel.waves.waveTex };
      channel.bubbles = createBubbles(channel.group);
      channel.bubbles.uniforms.uDayFactor = uniforms.uDayFactor;
      channel.bubbles.uniforms.uResolution = uniforms.uResolution;
      for (const key of ['uHasRefract','uRefractTex','uResolution','uLamp','uSunDir','uSunPower','uRing']) {
        channel.spray.uniforms[key] = uniforms[key];
      }
      uniforms.uPose = { value: channel.body.pose };
      uniforms.uHull = { get value() { return distanceField(channel.body.section); } };
      uniforms.uHits = { value: channel.waves.hits };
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
    dryDesk: dt => surface.evaporate(dt, true),
    step: channel.step.bind(channel),
    getVolumes: channel.getVolumes.bind(channel),
    getSplashEnergy: () => channel.totalSplashEnergy,
  };
}
