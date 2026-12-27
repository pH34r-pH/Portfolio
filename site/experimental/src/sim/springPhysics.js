/**
 * Tactile Spring-Damper Physics for levitating river stones, weir slider, and glass panes.
 */

export class Spring1D {
  constructor(initial = 0, stiffness = 180, damping = 18) {
    this.value = initial;
    this.target = initial;
    this.velocity = 0;
    this.stiffness = stiffness;
    this.damping = damping;
  }

  impulse(v) {
    this.velocity += v;
  }

  step(dt) {
    const clampedDt = Math.min(dt, 0.033);
    const force = (this.target - this.value) * this.stiffness;
    const damp = -this.velocity * this.damping;
    this.velocity += (force + damp) * clampedDt;
    this.value += this.velocity * clampedDt;
    return this.value;
  }
}

export class InteractiveStone {
  constructor({ id, label, sublabel, basePos, radius, seed, isToggle = false }) {
    this.id = id;
    this.label = label;
    this.sublabel = sublabel;
    this.basePos = [...basePos];
    this.radius = radius;
    this.seed = seed;
    this.isToggle = isToggle;

    this.hover = false;
    this.active = false;

    this.lift = new Spring1D(0, 190, 17);
    this.tiltX = new Spring1D(0, 140, 14);
    this.tiltZ = new Spring1D(0, 140, 14);
    this.hoverGlow = new Spring1D(0, 120, 18);
    this.activeGlow = new Spring1D(0, 110, 16);
    this.spin = seed * 1.3;
  }

  press() {
    // Crisp physical downward impulse followed by tactile rebound
    this.lift.impulse(-1.45);
    this.tiltX.impulse((Math.random() - 0.5) * 2.2);
    this.tiltZ.impulse((Math.random() - 0.5) * 2.2);
  }

  update(dt, time) {
    const hoverLev = this.hover ? 0.095 : 0.0;
    const activeLev = this.active ? 0.045 : 0.0;
    const idleFloat = (this.hover || this.active) ? Math.sin(time * 2.6 + this.seed) * 0.012 : 0.0;

    this.lift.target = hoverLev + activeLev + idleFloat;
    this.hoverGlow.target = this.hover ? 1.0 : 0.0;
    this.activeGlow.target = this.active ? 1.0 : 0.0;

    if (this.hover || this.active) {
      this.tiltX.target = Math.sin(time * 1.9 + this.seed) * 0.07;
      this.tiltZ.target = Math.cos(time * 1.5 + this.seed) * 0.07;
    } else {
      this.tiltX.target = 0;
      this.tiltZ.target = 0;
    }

    this.lift.step(dt);
    this.tiltX.step(dt);
    this.tiltZ.step(dt);
    this.hoverGlow.step(dt);
    this.activeGlow.step(dt);
  }

  getWorldPos() {
    return [
      this.basePos[0],
      this.basePos[1] + this.lift.value,
      this.basePos[2],
    ];
  }
}
