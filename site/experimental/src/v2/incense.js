import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { DESK_Y, DESK_Z } from './deskBuilder.js';

const FULL_LENGTH = 0.195,
  STUB_LENGTH = 0.018,
  BURN_SECONDS = 900;
const HALF_LENGTH = 0.155;
const clamp = THREE.MathUtils.clamp;

// The same carved channel supports the resting ash and the moving flakes.
function trayHeight(x, z) {
  const t = x / HALF_LENGTH;
  const s = z / (0.036 * (1 - 0.64 * t * t));
  return 0.01 + 0.022 * t ** 4 + 0.012 * s ** 2;
}

function makeBoat(textures) {
  // Cross-section runs from the channel over a rolled edge to the underside.
  const section = [];
  for (let i = -16; i <= 16; i++) section.push([i / 16, 1, 0]);
  section.push(
    [1.04, 1, -0.002],
    [1.02, 0.74, 0],
    [0.89, 0.74, 0],
    [0.86, 0.67, 0],
    [0.96, 0.58, 0],
    [0.68, 0, 0],
    [-0.68, 0, 0],
    [-0.96, 0.58, 0],
    [-0.86, 0.67, 0],
    [-0.89, 0.74, 0],
    [-1.02, 0.74, 0],
    [-1.04, 1, -0.002]
  );
  const n = section.length,
    count = 80;
  const pos = [],
    uv = [],
    indices = [],
    colors = [];
  for (let i = 0; i <= count; i++) {
    const t = (i / count) * 2 - 1;
    const x = HALF_LENGTH * t;
    const width = 0.036 * (1 - 0.64 * t * t);
    for (let j = 0; j < n; j++) {
      const [s, v, offset] = section[j];
      const z = s * width;
      const y = THREE.MathUtils.lerp(0.012 * t ** 4, trayHeight(x, z), v) + offset;
      const patina = 0.76 - (v === 0.67 ? 0.33 : 0.0) - 0.27 * Math.exp(-s * s * 13) * (1.0 - t * t);
      pos.push(x - 0.008 * t ** 5 * s * s, y, z);
      uv.push((t + 1) * 0.42, 0.45 + z * 5 + y * 2);
      colors.push(patina, patina * 0.87, patina * 0.74);
      if (i === 0) continue;
      const a = (i - 1) * n + j,
        b = (i - 1) * n + ((j + 1) % n);
      indices.push(a, b, a + n, b, b + n, a + n);
    }
  }
  // Fan from just inside each floor, below the concave upper profile.
  for (const end of [0, count]) {
    const center = pos.length / 3;
    pos.push(end === 0 ? -HALF_LENGTH : HALF_LENGTH, 0.025, 0);
    colors.push(0.6, 0.5, 0.45);
    uv.push(end === 0 ? 0 : 0.84, 0.5);
    for (let j = 0; j < n; j++) {
      const a = end * n + j,
        b = end * n + ((j + 1) % n);
      if (end) indices.push(center, a, b);
      else indices.push(center, b, a);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const boat = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      map: textures.wood.map,
      normalMap: textures.wood.normalMap,
      normalScale: new THREE.Vector2(0.44, 0.44),
      roughnessMap: textures.wood.roughnessMap,
      roughness: 0.83,
      color: 0xc29470,
      vertexColors: true,
    })
  );
  boat.name = 'Carved walnut incense boat';
  boat.castShadow = boat.receiveShadow = true;
  const bronze = new THREE.MeshStandardMaterial({ color: 0xb89052, metalness: 0.83, roughness: 0.29 });
  for (const sign of [-1, 1]) {
    const curve = [];
    for (let i = -16; i <= 16; i++) {
      const t = (0.94 * i) / 16;
      const x = t * HALF_LENGTH,
        z = sign * 0.034 * (1 - 0.64 * t * t);
      curve.push(new THREE.Vector3(x, trayHeight(x, z), z));
    }
    boat.add(
      new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curve), 48, 0.00068, 6), bronze)
    );
  }
  // Inlaid leaf pairs follow both cheeks. Keep the relief below a millimetre
  // so their glints survive close examination without breaking the silhouette.
  const leaves = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 6), bronze, 48);
  const leaf = new THREE.Object3D();
  let index = 0;
  for (const side of [-1, 1]) {
    for (let j = 0; j < 12; j++) {
      for (const hand of [-1, 1]) {
        const x = (j - 5.5) * 0.02 + hand * 0.0041;
        const t = x / HALF_LENGTH;
        leaf.position.set(x, 0.0187 + 0.022 * t ** 4, side * 0.0369 * (1 - 0.64 * t * t));
        leaf.scale.set(0.00435, 0.00081, 0.00062);
        leaf.rotation.set(0, side * 0.3 * t, hand * 0.35, 'YXZ');
        leaf.updateMatrix();
        leaves.setMatrixAt(index++, leaf.matrix);
      }
    }
  }
  boat.add(leaves);
  const socket = new THREE.Mesh(
    new THREE.LatheGeometry(
      [
        [0.014, 0],
        [0.015, 0.004],
        [0.014, 0.006],
        [0.009, 0.009],
        [0.008, 0.013],
        [0.01, 0.014],
        [0.01, 0.016],
        [0.0035, 0.017],
        [0.003, 0.009],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      36
    ),
    bronze
  );
  socket.position.set(-0.104, 0.012, 0);
  socket.castShadow = true;
  boat.add(socket);
  return boat;
}

// A small, reusable procedural map gives the ash and stick a granular and
// longitudinal fibre structure without downloading another PBR texture set.
function incenseGrain() {
  const w = 64,
    h = 512,
    data = new Uint8Array(w * h * 4);
  for (let x = 0; x < w; x++) {
    let fibre = 0.5;
    for (let y = 0; y < h; y++) {
      const i = (y * w + x) * 4;
      fibre = fibre * 0.91 + Math.random() * 0.09;
      const fleck = Math.random();
      const shade = Math.min(255, 40 + 108 * fleck + 180 * fibre + (fleck > 0.95 ? 32 : 0));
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
  map.needsUpdate = true;
  return map;
}

function makeSmoke() {
  // Separate Lagrangian particles. A swipe can open a gap in the plume without
  // stretching a strip across it. A shared velocity field keeps the core thin.
  const count = 3510,
    lifetime = 5.4,
    emission = 644;
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const opacity = new Float32Array(count);
  const ages = new Float32Array(count).fill(lifetime);
  const velocity = new Float32Array(count * 3);
  const scatter = new Float32Array(count);
  const seed = Float32Array.from({ length: count }, () => Math.random());
  const geometry = new THREE.BufferGeometry();
  for (const [key, data, size] of [
    ['position', positions, 3],
    ['radius', sizes, 1],
    ['density', opacity, 1],
  ]) {
    geometry.setAttribute(key, new THREE.BufferAttribute(data, size).setUsage(THREE.DynamicDrawUsage));
  }
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uHeight: { value: 900 }, uDay: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float density;
      attribute float radius;
      uniform float uHeight;
      varying float vDensity;
      void main() {
        vec4 cameraPoint = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * cameraPoint;
        float px = radius * uHeight * projectionMatrix[1][1] * length(modelMatrix[0].xyz)
          / max(0.05, -cameraPoint.z);
        gl_PointSize = max(px, 1.5);
        vDensity = density * min(1.0, px / 1.5);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uDay;
      varying float vDensity;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float falloff = max(0., 1. - dot(p, p));
        vec3 color = mix(vec3(0.55, 0.62, 0.71), vec3(1.05, 1.11, 1.19), uDay);
        gl_FragColor = vec4(color, falloff * falloff * vDensity);
      }
    `,
  });
  const points = new THREE.Points(geometry, mat);
  points.name = 'Sandalwood smoke';
  points.frustumCulled = false;
  points.renderOrder = 7;
  const size = new THREE.Vector2();
  points.onBeforeRender = (renderer) => {
    mat.uniforms.uHeight.value = renderer.getRenderTarget()?.height || renderer.getDrawingBufferSize(size).y;
  };

  let cursor = 0,
    carry = 0;
  const strand = new Float32Array(count);
  const v = new THREE.Vector3(),
    radial = new THREE.Vector3(),
    direction = new THREE.Vector3();
  function disturb(ray, delta, isPuff) {
    const magnitude = Math.min(2.4, delta.length() * 23);
    for (let i = 0; i < count; i++) {
      if (ages[i] >= lifetime) continue;
      const j = i * 3;
      v.fromArray(positions, j).sub(ray.origin);
      const along = v.dot(ray.direction);
      if (along <= 0) continue;
      radial.copy(v).addScaledVector(ray.direction, -along);
      const distanceSq = radial.lengthSq();
      const influence = Math.exp(-distanceSq / (isPuff ? 0.009 : 0.0045));
      if (influence < 0.01) continue;
      const kick = influence * (isPuff ? 1.35 : magnitude);
      if (isPuff) direction.copy(ray.direction);
      else direction.copy(delta).normalize();
      direction.addScaledVector(radial, 11);
      velocity[j] += kick * (direction.x + (Math.random() - 0.5) * 0.95);
      velocity[j + 1] += kick * (direction.y + (Math.random() - 0.5) * 0.85);
      velocity[j + 2] += kick * (direction.z + (Math.random() - 0.5) * 0.95);
      scatter[i] = Math.min(1, scatter[i] + kick * 0.68);
    }
  }

  function advance(dt, t, emitter, emitting, air, day, cameraDirection) {
    mat.uniforms.uDay.value = day;
    carry += emitting ? emission * dt : 0;
    while (carry >= 1) {
      carry--;
      const i = cursor,
        j = i * 3;
      cursor = (cursor + 1) % count;
      const fraction = carry / emission;
      // Preserve a common thin core. Advect lighter wisps away from it
      // after buoyancy gives way to turbulence, even in still air.
      strand[i] = seed[i] > 0.75 ? 1 : seed[i] < 0.21 ? -1 : 0;
      ages[i] = 0;
      positions[j] = emitter.x + (seed[i] - 0.5) * 0.0004;
      positions[j + 1] = emitter.y - fraction * 0.24;
      positions[j + 2] = emitter.z;
      velocity[j] = velocity[j + 2] = scatter[i] = 0;
      velocity[j + 1] = 0.24;
    }
    let any = false;
    for (let i = 0; i < count; i++) {
      const age = (ages[i] += dt);
      if (age >= lifetime) {
        opacity[i] = 0;
        continue;
      }
      any = true;
      const j = i * 3;
      const x = positions[j],
        y = positions[j + 1],
        z = positions[j + 2];
      const churn = clamp((age - 0.48 + air * 0.27) / 0.7, 0, 1);
      const eddy = churn * (0.128 + 0.031 * seed[i]);
      const phase = strand[i] * 1.15 * clamp((age - 0.85) / 1.3, 0, 1);
      const a = 20 * x + t * 1.56 + phase;
      const b = 25 * y - t * 3.1 + phase * 0.69;
      const c = 21 * z + t * 1.12 - phase;
      const wind = air * (0.23 + 0.042 * Math.sin(t + age));
      const dx = eddy * (Math.sin(b) + 0.64 * Math.cos(c)) + wind * cameraDirection.x;
      const dy = 0.24 - 0.06 * churn + eddy * (Math.sin(c) - Math.cos(a)) + wind * cameraDirection.y;
      const dz = eddy * (Math.sin(a) - 0.75 * Math.cos(b)) + wind * cameraDirection.z;
      const ease = Math.min(1, dt * (6.5 - scatter[i] * 2.8));
      velocity[j] += (dx - velocity[j]) * ease;
      velocity[j + 1] += (dy - velocity[j + 1]) * ease;
      velocity[j + 2] += (dz - velocity[j + 2]) * ease;
      positions[j] += velocity[j] * dt;
      positions[j + 1] += velocity[j + 1] * dt;
      positions[j + 2] += velocity[j + 2] * dt;
      // A jet from a high viewpoint can strike the desktop and fan out.
      if (positions[j + 1] < 0.005) {
        positions[j + 1] = 0.005;
        velocity[j + 1] = Math.max(0, -velocity[j + 1] * 0.15);
        scatter[i] = Math.max(0.5, scatter[i]);
      }
      const airiness = age / lifetime;
      sizes[i] =
        (0.00265 + 0.00078 * age + churn * (0.0018 + 0.009 * airiness)) * (0.78 + seed[i] * 0.44) +
        scatter[i] * 0.012;
      opacity[i] =
        (0.175 - 0.079 * churn) * (1 - airiness ** 1.7) * Math.min(1, age * 32) * (1 - scatter[i] * 0.9);
    }
    points.visible = any;
    for (const attr of Object.values(geometry.attributes)) attr.needsUpdate = true;
  }
  return {
    points,
    disturb,
    advance,
    reset: () => {
      ages.fill(lifetime);
      carry = 0;
    },
  };
}

export function createIncenseDemo(textures) {
  const group = new THREE.Group();
  group.name = 'demo-04-incense-smoke';
  group.position.set(0, DESK_Y, DESK_Z - 0.05);
  group.visible = false;
  group.add(makeBoat(textures));
  const smoke = makeSmoke();
  group.add(smoke.points);

  const grain = incenseGrain();
  const stick = new THREE.Group();
  stick.position.set(-0.104, 0.026, 0);
  stick.rotation.z = -Math.PI * 0.32;
  group.add(stick);
  const wood = new THREE.MeshStandardMaterial({
    color: 0x825332,
    map: grain,
    bumpMap: grain,
    bumpScale: 0.00012,
    roughness: 0.93,
  });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.0023, 1, 24), wood);
  shaft.castShadow = true;
  stick.add(shaft);
  const coal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0019, 0.00212, 0.0069, 20, 4),
    new THREE.MeshBasicMaterial({ map: grain })
  );
  const coalPos = coal.geometry.attributes.position;
  for (let i = 0; i < coalPos.count; i++) {
    coalPos.setY(i, coalPos.getY(i) + 0.00055 * Math.sin(coalPos.getX(i) * 3300 + coalPos.getZ(i) * 4800));
  }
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
  stick.add(tip);
  const deposits = new THREE.InstancedMesh(ashGeo, ash, 96);
  deposits.count = 0;
  deposits.frustumCulled = false;
  deposits.castShadow = true;
  group.add(deposits);
  const flakes = [];
  const piece = new THREE.Object3D();
  let nextPiece = 0;
  const emitter = new THREE.Vector3(),
    emberWorld = new THREE.Vector3();
  const localCamera = new THREE.Vector3(),
    localRay = new THREE.Ray();
  const inverse = new THREE.Matrix4(),
    push = new THREE.Vector3();
  const position = new THREE.Vector3();
  let seconds = 0,
    stoke = 0,
    ashLength = 0.004,
    fracture = 0.014;
  function updateGeometry(t) {
    const len = FULL_LENGTH - (seconds / BURN_SECONDS) * (FULL_LENGTH - STUB_LENGTH);
    shaft.position.y = len / 2;
    shaft.scale.y = len;
    coal.position.y = len + 0.003;
    halo.position.y = len + 0.003;
    light.position.set(0, len + 0.007, 0);
    stick.localToWorld(light.position);
    const hot = seconds < BURN_SECONDS;
    const fire = (hot ? 1 : 0) * (0.96 + Math.sin(t * 8.1) * 0.1 + Math.sin(t * 17.6) * 0.05 + 2.8 * stoke);
    coal.material.color.setRGB(
      0.048 + 3.4 * fire,
      0.035 + (0.43 + 0.62 * stoke) * fire,
      0.028 + 0.076 * fire
    );
    light.intensity = 0.0023 * fire;
    halo.visible = hot;
    halo.scale.setScalar(0.036 + 0.035 * stoke);
    halo.material.opacity = 0.45 * fire;
    const sag = 0.014 + 0.21 * (ashLength / fracture) ** 2;
    tip.rotation.z = -sag;
    tip.scale.y = Math.max(0.0001, ashLength);
    tip.position.set(0.5 * ashLength * Math.sin(sag), len + 0.006 + 0.5 * ashLength * Math.cos(sag), 0);
    tip.visible = ashLength > 0.00025;
    emitter.copy(coal.position).applyQuaternion(stick.quaternion).add(stick.position);
    emberWorld.copy(emitter).applyMatrix4(group.matrixWorld);
  }
  function releaseAsh() {
    position.copy(tip.position).applyQuaternion(stick.quaternion).add(stick.position);
    const count = 2 + Math.floor(Math.random() * 4);
    for (let j = 0; j < count; j++) {
      const part = j / count - 0.5;
      flakes.push({
        index: nextPiece,
        pos: position.clone().addScaledVector(new THREE.Vector3(0.84, 0.54, 0), part * ashLength),
        velocity: new THREE.Vector3(
          0.05 * (Math.random() - 0.5),
          0,
          0.064 * (Math.random() - 0.5)
        ).addScaledVector(localCamera, 0.045 * stoke),
        spin: (Math.random() - 0.5) * 20,
        length: ashLength / count,
        yaw: 0,
        angle: stick.rotation.z + tip.rotation.z,
      });
      nextPiece = (nextPiece + 1) % deposits.instanceMatrix.count;
      deposits.count = Math.min(deposits.instanceMatrix.count, deposits.count + 1);
    }
    fracture = 0.0075 + 0.012 * Math.random();
    ashLength = 0;
  }

  function updateDeposits(dt) {
    if (!flakes.length) return;
    for (let i = flakes.length - 1; i >= 0; i--) {
      const p = flakes[i];
      p.velocity.y -= 9.81 * dt;
      p.velocity.multiplyScalar(Math.exp(-dt * 3.4));
      p.pos.addScaledVector(p.velocity, dt);
      p.angle += p.spin * dt;
      p.yaw += p.spin * dt * 0.45;
      const floor = trayHeight(p.pos.x, p.pos.z) + 0.00155;
      if (p.pos.y <= floor) {
        p.pos.y = floor;
        p.angle = -Math.PI / 2;
        flakes.splice(i, 1);
      }
      piece.position.copy(p.pos);
      piece.rotation.set(0, p.yaw, p.angle);
      piece.scale.set(0.95, p.length, 0.87);
      piece.updateMatrix();
      deposits.setMatrixAt(p.index, piece.matrix);
    }
    deposits.instanceMatrix.needsUpdate = true;
  }

  function relight() {
    seconds = 0;
    ashLength = 0;
    stoke = 0.35;
  }

  function injectRay(ray, delta) {
    group.updateWorldMatrix(true, false);
    inverse.copy(group.matrixWorld).invert();
    localRay.copy(ray).applyMatrix4(inverse);
    push.copy(delta).transformDirection(inverse).multiplyScalar(delta.length());
    const near = localRay.distanceToPoint(emitter);
    const puff = push.lengthSq() < 1e-8 && near < 0.105;
    if (near < 0.082) {
      if (seconds >= BURN_SECONDS) relight();
      stoke = Math.min(1, stoke + (1 - near / 0.082) * (puff ? 1.42 : 16 * push.length()));
    }
    if (puff || push.lengthSq() > 1e-8) smoke.disturb(localRay, push, puff);
  }

  function update(dt, time, visible, airflow, day, twilight, cameraPos) {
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
    stoke *= Math.exp(-dt * 2.5);
    const elapsed = Math.min(BURN_SECONDS - seconds, dt * (1 + stoke * 5.5));
    seconds += elapsed;
    ashLength += ((FULL_LENGTH - STUB_LENGTH) * elapsed) / BURN_SECONDS;
    updateGeometry(time);
    if (ashLength > fracture * (1 - stoke * 0.72) || (seconds >= BURN_SECONDS && ashLength > 0)) {
      releaseAsh();
      tip.visible = false;
    }
    updateDeposits(dt);
    smoke.advance(dt, time, emitter, seconds < BURN_SECONDS, airflow, day, localCamera);
  }

  group.updateWorldMatrix(true, false);
  updateGeometry(0);
  return {
    group,
    light,
    emberWorld,
    injectRay,
    relight,
    update,
    getStatus: () => ({
      remainingSec: BURN_SECONDS - seconds,
      isLit: seconds < BURN_SECONDS,
      emberStoke: stoke,
    }),
  };
}
