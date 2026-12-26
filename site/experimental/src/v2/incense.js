import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { DESK_Y, DESK_Z } from './deskBuilder.js';
import { makeBoat, trayHeight, STICK_X, STICK_TILT } from './incenseBoat.js';
import { finishIncense } from './incenseFinish.js';
import { makeSmoke } from './incenseSmoke.js';

const FULL_LENGTH = 0.195,
  STUB_LENGTH = 0.018,
  BURN_SECONDS = 900;

// A small, reusable procedural map gives the ash and stick a granular and
// longitudinal fibre structure without downloading another PBR texture set.
function incenseGrain() {
  // Roughly 0.1 mm per texel around and along the full 195 mm stick.
  const w = 128,
    h = 2048,
    data = new Uint8Array(w * h * 4);
  let seed = 0x39cb;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let x = 0; x < w; x++) {
    let fibre = random(), powder = random();
    for (let y = 0; y < h; y++) {
      const i = (y * w + x) * 4;
      fibre = fibre * 0.966 + random() * 0.034;
      powder = powder * 0.64 + random() * 0.36;
      const fleck = random();
      const shade = THREE.MathUtils.clamp(2 + 76 * fleck + 154 * fibre + 126 * powder + (fleck > 0.96 ? 43 : 0), 0, 255);
      data[i] = shade;
      data[i + 1] = shade * 0.96;
      data[i + 2] = shade * 0.89;
      data[i + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(data, w, h);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.userData.mipmappedFinish = true;
  map.needsUpdate = true;
  return map;
}

function makeStick(group, grain) {
  const stick = new THREE.Group();
  stick.position.set(STICK_X, 0.026, 0);
  stick.rotation.z = STICK_TILT;
  group.add(stick);
  const wood = new THREE.MeshStandardMaterial({
    color: 0x825332,
    map: grain,
    bumpMap: grain,
    bumpScale: 0.00012,
    roughness: 0.93,
  });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.00225, 1, 22, 32), wood);
  const grainPos = shaft.geometry.attributes.position;
  for (let i = 0; i < grainPos.count; i++) {
    const x = grainPos.getX(i),
      y = grainPos.getY(i),
      z = grainPos.getZ(i);
    const variation = 1 + 0.018 * Math.sin(x * 3810 + y * 162 + z * 1430);
    grainPos.setXYZ(i, x * variation, y, z * variation);
  }
  shaft.geometry.computeVertexNormals();
  shaft.castShadow = shaft.receiveShadow = true;
  stick.add(shaft);
  const coal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.00189, 0.00215, 0.0069, 27, 8),
    new THREE.MeshBasicMaterial({ map: grain })
  );
  const coalPos = coal.geometry.attributes.position;
  for (let i = 0; i < coalPos.count; i++) {
    const x = coalPos.getX(i),
      y = coalPos.getY(i),
      z = coalPos.getZ(i);
    const r = 1 + 0.071 * Math.sin(x * 4610 - y * 2430 + z * 1690);
    coalPos.setXYZ(i, r * x, y + 0.00041 * Math.sin(x * 3300 + z * 4800), r * z);
  }
  coal.castShadow = true;
  stick.add(coal);
  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      color: 0xff5013,
    })
  );
  const glowBytes = new Uint8Array(32 * 32 * 4).fill(255);
  for (let i = 0; i < 1024; i++) {
    glowBytes[4 * i + 3] = 255 * Math.exp(-(((i % 32) - 15.5) ** 2 + ((i >> 5) - 15.5) ** 2) / 37);
  }
  halo.material.map = new THREE.DataTexture(glowBytes, 32, 32);
  halo.material.map.magFilter = THREE.LinearFilter;
  halo.material.map.needsUpdate = true;
  halo.renderOrder = 6;
  stick.add(halo);
  const light = new THREE.PointLight(0xff681b, 0, 0.28, 2);

  return { stick, shaft, coal, halo, light };
}

function makeAsh(group, stick, grain) {
  const ash = new THREE.MeshStandardMaterial({
    color: 0xbcb5aa,
    map: grain,
    bumpMap: grain,
    bumpScale: 0.00019,
    roughness: 1,
  });
  const ashGeo = new THREE.CylinderGeometry(0.00156, 0.00198, 1, 14, 8);
  const ashVertices = ashGeo.attributes.position;
  for (let i = 0; i < ashVertices.count; i++) {
    const y = ashVertices.getY(i);
    const r = 1 + 0.09 * Math.sin(y * 39 + ashVertices.getX(i) * 5200);
    ashVertices.setXYZ(i, ashVertices.getX(i) * r, y, ashVertices.getZ(i) * r);
  }
  ashGeo.computeVertexNormals();
  const tip = new THREE.Mesh(ashGeo, ash);
  tip.castShadow = tip.receiveShadow = true;
  stick.add(tip);
  const deposits = new THREE.InstancedMesh(ashGeo, ash, 96);
  deposits.count = 0;
  deposits.frustumCulled = false;
  deposits.castShadow = deposits.receiveShadow = true;
  group.add(deposits);
  return { deposits, tip };
}

class Incense {
  constructor(textures) {
    const group = new THREE.Group();
    group.name = 'demo-04-incense-smoke';
    group.position.set(0, DESK_Y, DESK_Z - 0.05);
    group.visible = false;
    group.add(makeBoat(textures));
    const smoke = makeSmoke();
    group.add(smoke.points);

    const grain = incenseGrain();
    const parts = makeStick(group, grain);
    const ash = makeAsh(group, parts.stick, grain);
    this.burn = new THREE.Vector3();
    finishIncense(parts, ash.tip, this.burn);
    Object.assign(this, { group, smoke, ...parts, ...ash });
    this.flakes = [];
    this.piece = new THREE.Object3D();
    this.nextPiece = 0;
    this.emitter = new THREE.Vector3();
    this.emberWorld = new THREE.Vector3();
    smoke.points.material.uniforms.uEmber.value = this.emberWorld;
    this.localCamera = new THREE.Vector3();
    this.localRay = new THREE.Ray();
    this.inverse = new THREE.Matrix4();
    this.push = new THREE.Vector3();
    this.position = new THREE.Vector3();
    this.seconds = 0;
    this.stoke = 0;
    this.ashLength = 0.004;
    this.fracture = 0.014;
    group.updateWorldMatrix(true, false);
    this.updateGeometry(0);
  }

  updateGeometry(t) {
    const { group, shaft, coal, halo, light, stick, tip, emitter, emberWorld } = this;
    const len = FULL_LENGTH - (this.seconds / BURN_SECONDS) * (FULL_LENGTH - STUB_LENGTH);
    this.burn.set(len, t % 628.31853, this.stoke);
    shaft.position.y = len / 2;
    shaft.scale.y = len;
    coal.position.y = len + 0.003;
    halo.position.y = len + 0.003;
    light.position.set(0, len + 0.007, 0);
    stick.localToWorld(light.position);
    const hot = this.seconds < BURN_SECONDS;
    const fire =
      (hot ? 1 : 0) * (0.96 + Math.sin(t * 8.1) * 0.1 + Math.sin(t * 17.6) * 0.05 + 2.8 * this.stoke);
    coal.material.color.setRGB(
      0.048 + 3.4 * fire,
      0.035 + (0.43 + 0.62 * this.stoke) * fire,
      0.028 + 0.076 * fire
    );
    light.intensity = 0.0023 * fire;
    this.smoke.points.material.uniforms.uHeat.value = light.intensity;
    halo.visible = hot;
    halo.scale.setScalar(0.032 + 0.023 * this.stoke);
    halo.material.opacity = 0.36 * fire;
    const sag = 0.014 + 0.21 * (this.ashLength / this.fracture) ** 2;
    tip.rotation.z = -sag;
    tip.scale.y = Math.max(0.0001, this.ashLength);
    tip.position.set(
      0.5 * this.ashLength * Math.sin(sag),
      len + 0.006 + 0.5 * this.ashLength * Math.cos(sag),
      0
    );
    tip.visible = this.ashLength > 0.00025;
    emitter.copy(coal.position).applyQuaternion(stick.quaternion).add(stick.position);
    emberWorld.copy(emitter).applyMatrix4(group.matrixWorld);
  }

  releaseAsh() {
    const { position, tip, stick, flakes, localCamera, deposits } = this;
    position.copy(tip.position).applyQuaternion(stick.quaternion).add(stick.position);
    const count = 3 + Math.floor(Math.random() * 4);
    const angle = stick.rotation.z + tip.rotation.z;
    const axis = this.push.set(-Math.sin(angle), Math.cos(angle), 0);
    for (let j = 0; j < count; j++) {
      const part = (j + 0.5) / count - 0.5;
      const radius = j === 0 ? 1 : 0.29 + Math.random() * 0.59;
      flakes.push({
        index: this.nextPiece,
        pos: position.clone().addScaledVector(axis, part * this.ashLength),
        velocity: new THREE.Vector3(
          0.05 * (Math.random() - 0.5),
          0,
          0.064 * (Math.random() - 0.5)
        ).addScaledVector(localCamera, 0.045 * this.stoke),
        spin: (Math.random() - 0.5) * 20,
        length: this.ashLength / count,
        yaw: 0,
        angle,
        radius,
      });
      this.nextPiece = (this.nextPiece + 1) % deposits.instanceMatrix.count;
      deposits.count = Math.min(deposits.instanceMatrix.count, deposits.count + 1);
    }
    this.fracture = 0.0075 + 0.012 * Math.random();
    this.ashLength = 0;
  }

  updateDeposits(dt) {
    const { flakes, piece, deposits } = this;
    if (!flakes.length) return;
    for (let i = flakes.length - 1; i >= 0; i--) {
      const p = flakes[i];
      p.velocity.y -= 9.81 * dt;
      p.velocity.multiplyScalar(Math.exp(-dt * 3.4));
      p.pos.addScaledVector(p.velocity, dt);
      p.angle += p.spin * dt;
      p.yaw += p.spin * dt * 0.45;
      const floor = trayHeight(p.pos.x, p.pos.z) + 0.00157 * p.radius;
      if (p.pos.y <= floor) {
        p.pos.y = floor;
        p.angle = -Math.PI / 2;
        flakes.splice(i, 1);
      }
      piece.position.copy(p.pos);
      piece.rotation.set(0, p.yaw, p.angle);
      piece.scale.set(0.95 * p.radius, p.length, 0.87 * p.radius);
      piece.updateMatrix();
      deposits.setMatrixAt(p.index, piece.matrix);
    }
    deposits.instanceMatrix.needsUpdate = true;
  }

  relight() {
    this.seconds = 0;
    this.ashLength = 0;
    this.stoke = 0.35;
  }

  injectRay(ray, delta) {
    const { group, inverse, localRay, push, emitter, smoke } = this;
    group.updateWorldMatrix(true, false);
    inverse.copy(group.matrixWorld).invert();
    localRay.copy(ray).applyMatrix4(inverse);
    push.copy(delta).transformDirection(inverse).multiplyScalar(delta.length());
    const near = localRay.distanceToPoint(emitter);
    const puff = push.lengthSq() < 1e-8 && near < 0.105;
    if (near < 0.082) {
      if (this.seconds >= BURN_SECONDS) this.relight();
      this.stoke = Math.min(1, this.stoke + (1 - near / 0.082) * (puff ? 1.42 : 16 * push.length()));
    }
    if (puff || push.lengthSq() > 1e-8) smoke.disturb(localRay, push, puff);
  }

  update(dt, time, visible, airflow, day, wind, cameraPos) {
    const { group, light, smoke, localCamera, inverse, emitter, tip } = this;
    group.visible = visible > 0.012;
    if (!group.visible) {
      light.intensity = 0;
      smoke.reset();
      return;
    }
    group.updateWorldMatrix(true, false);
    dt = Math.min(dt, 0.1);
    localCamera.copy(cameraPos).applyMatrix4(inverse.copy(group.matrixWorld).invert());
    localCamera.subVectors(emitter, localCamera).normalize();
    // Use the same filtered window draught as the terminal shoots. Only
    // the plume drifts. The user's breath still arrives from the lens.
    smoke.draft
      .set(1, 0, 0.34)
      .transformDirection(inverse)
      .multiplyScalar(THREE.MathUtils.clamp(wind || 0, -7, 7) * 0.008);
    this.stoke *= Math.exp(-dt * 2.5);
    const elapsed = Math.min(BURN_SECONDS - this.seconds, dt * (1 + this.stoke * 5.5));
    this.seconds += elapsed;
    this.ashLength += ((FULL_LENGTH - STUB_LENGTH) * elapsed) / BURN_SECONDS;
    this.updateGeometry(time);
    if (
      this.ashLength > this.fracture * (1 - this.stoke * 0.72) ||
      (this.seconds >= BURN_SECONDS && this.ashLength > 0)
    ) {
      this.releaseAsh();
      tip.visible = false;
    }
    this.updateDeposits(dt);
    smoke.advance(dt, time, emitter, this.seconds < BURN_SECONDS, airflow, day, localCamera);
  }

  getStatus() {
    return {
      remainingSec: BURN_SECONDS - this.seconds,
      isLit: this.seconds < BURN_SECONDS,
      emberStoke: this.stoke,
    };
  }
}

export function createIncenseDemo(textures) {
  const incense = new Incense(textures);
  return {
    group: incense.group,
    light: incense.light,
    emberWorld: incense.emberWorld,
    smokeLight: incense.smoke.points.material.uniforms,
    // The smoke has its own continuously updated transmission pass. Refresh
    // opaque room depths only for moving ash or a half millimetre of burn.
    get shadowRevision() {
      return Math.round(incense.burn.x * 2000) + '/' + incense.deposits.instanceMatrix.version;
    },
    setDetail: incense.smoke.setDetail.bind(incense.smoke),
    injectRay: incense.injectRay.bind(incense),
    relight: incense.relight.bind(incense),
    update: incense.update.bind(incense),
    getStatus: incense.getStatus.bind(incense),
  };
}
