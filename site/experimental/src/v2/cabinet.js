import * as THREE from 'three';
import { SplatMesh } from '@sparkjsdev/spark';
import { createBeveledBox } from './geoUtils.js';
import { DESK_Y, DESK_Z } from './deskBuilder.js';

const names = ['Linen', 'Ferrofluid', 'Gems', 'Incense'];
const engravings = [
  'M14 31 L45 12 L81 31 L51 54 Z M14 41 L51 65 L81 41 M51 54 L45 12',
  'M9 61 Q23 59 23 30 Q36 70 47 9 Q58 70 70 30 Q73 59 87 61 Z',
  'M12 30 L30 12 H66 L84 30 L48 68 Z M12 30 H84 M30 12 L48 68 L66 12',
  'M13 64 H83 M35 58 Q57 48 37 34 Q20 22 42 10 M54 55 Q74 47 56 30 Q45 21 61 11',
];
const clamp = (x) => Math.max(0, Math.min(1, x));
// Minimum-jerk timing at the ends of each supported motion.
function ease(x) {
  x = clamp(x);
  return x * x * x * (10 + x * (6 * x - 15));
}

function badge(index) {
  const c = document.createElement('canvas');
  c.width = 384;
  c.height = 320;
  const ctx = c.getContext('2d');
  ctx.scale(4, 4);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.stroke(new Path2D(engravings[index]));
  const map = new THREE.CanvasTexture(c);
  map.anisotropy = 4;
  return new THREE.Mesh(
    new THREE.PlaneGeometry(0.055, 0.046),
    new THREE.MeshStandardMaterial({
      map,
      color: 0xffdb88,
      roughness: 0.3,
      metalness: 0.58,
      alphaTest: 0.26,
      emissive: 0xaf8034,
      emissiveIntensity: 0.38,
    })
  );
}

export function createCabinet(desk, hero, cloth, onChange, click) {
  const { woodTrimMat: wood, brassMat: brass } = desk;
  const lining = new THREE.MeshStandardMaterial({ color: 0x15222e, roughness: 0.98 });
  const proxies = [],
    cuts = [],
    drawers = [],
    skins = [];
  function part(parent, geo, mat, x, y, z) {
    const obj = new THREE.Mesh(geo, mat);
    obj.castShadow = obj.receiveShadow = true;
    obj.position.set(x, y, z);
    parent.add(obj);
    return obj;
  }
  function timber(parent, w, h, d, x, y, z, mat = wood) {
    return part(parent, createBeveledBox(w, h, d, 0.002, 2), mat, x, y, z);
  }
  const tray = new THREE.Group();
  timber(tray, 0.364, 0.01, 0.48, 0, -0.05, -0.24);
  timber(tray, 0.34, 0.004, 0.45, 0, -0.043, -0.24, lining);
  timber(tray, 0.363, 0.082, 0.009, 0, -0.004, -0.476);
  for (const side of [-1, 1]) {
    timber(tray, 0.012, 0.081, 0.466, 0.175 * side, -0.004, -0.236);
    timber(tray, 0.004, 0.004, 0.462, 0.175 * side, 0.037, -0.236, brass);
    part(
      tray,
      new THREE.CylinderGeometry(0.006, 0.007, 0.026, 12),
      brass,
      0.046 * side,
      0,
      0.031
    ).rotation.x = Math.PI / 2;
  }
  const handle = part(tray, new THREE.CylinderGeometry(0.005, 0.005, 0.115, 20), brass, 0, 0, 0.044);
  handle.name = 'brass pull';
  handle.rotation.z = Math.PI / 2;
  // Recessed solid backer writes depth and closes gaps at grazing angles.
  timber(tray, 0.368, 0.123, 0.013, 0, 0, -0.002);
  for (let i = 0; i < 4; i++) {
    const group = tray.clone();
    group.name = names[i] + ' drawer';
    group.position.set(i < 2 ? -0.53 : 0.53, i % 2 ? 0.118 : 0.268, DESK_Z + 0.37);
    const proxy = part(
      group,
      new THREE.BoxGeometry(0.37, 0.125, 0.051),
      new THREE.MeshBasicMaterial({ visible: false }),
      0,
      0,
      0.024
    );
    proxy.castShadow = proxy.receiveShadow = false;
    proxy.userData = { kind: 'drawer', index: i, label: names[i] };
    proxies.push(proxy);
    const plate = badge(i);
    plate.position.set(-0.109, 0, 0.025);
    group.add(plate);
    const fallback = timber(group, 0.318, 0.085, 0.014, 0, 0, 0.012);
    drawers.push({ group, plate, fallback, pull: group.getObjectByName('brass pull') });
    desk.group.add(group);
  }

  // One decoded source, four independent transforms. The raycaster never
  // traverses the splats. All movement is relative to the tray's local origin.
  const first = new SplatMesh({
    url: new URL('../../assets/v14_splats/walnut.spz', import.meta.url).href,
    raycastable: false,
  });
  first.initialized
    .then(() => {
      drawers.forEach(({ group, fallback }, i) => {
        const panel = i === 0 ? first : new SplatMesh({ splats: first.splats, raycastable: false });
        group.add(panel);
        drawers[i].skin = panel;
        skins.push(panel);
        fallback.visible = false;
      });
    })
    .catch((err) => console.warn('Using solid drawer panels', err));

  const sample = new THREE.MeshPhysicalMaterial({
    color: 0xaccdf2,
    metalness: 0.45,
    roughness: 0.09,
    clearcoat: 0.8,
  });
  for (let i = 0; i < 3; i++) {
    const gem = part(drawers[2].group, hero.optics.cutGeometry(i), sample, (i - 1) * 0.105, -0.012, -0.184);
    gem.geometry.computeBoundingBox();
    const size = gem.geometry.boundingBox.getSize(new THREE.Vector3());
    gem.scale.setScalar(0.076 / Math.max(size.x, size.y, size.z));
    gem.rotation.x = Math.PI / 2;
    gem.userData = { kind: 'cut', index: i };
    cuts.push(gem);
  }

  const origin = new THREE.Vector3(),
    place = new THREE.Vector3();
  let active = 0,
    cut = 0,
    requested = 0,
    requestedCut = 0;
  let mode = 'taking',
    time = 0,
    lift = 0;
  const openness = [0, 0, 0, 0];
  const dock = new THREE.Vector3(0, DESK_Y, DESK_Z - 0.05);
  function select(index, nextCut = cut) {
    requested = index;
    requestedCut = nextCut;
    // Tapping linen again replays the drop. Ignore queued duplicate requests.
    if (mode === 'idle' && (index !== active || (index === 2 && cut !== nextCut) || index === 0)) {
      mode = 'returning';
      time = 0;
      click(active);
    }
  }

  // Carry the displayed pose into the drawer without modifying the cloth
  // solver, gem cut or burn clock. Reverse the same path on an early return.
  let travel = 0;
  const anchor = new THREE.Vector3();
  const path = new THREE.Vector3();
  const cover = timber(desk.group, 1.07, 0.009, 0.175, 0, DESK_Y + 0.011, DESK_Z + 0.285, desk.graniteMat);
  cover.visible = false;
  function park(away, elapsed) {
    if (!away && !travel) return;
    if (travel === 0) {
      const subject = [
        cloth.center,
        hero.ferroMesh.position,
        hero.prismGroup.position,
        hero.incense.group.position,
      ][active];
      anchor.copy(subject);
    }
    travel = clamp(travel + ((away ? 1 : -1) * Math.min(elapsed, 0.1)) / 0.92);
    const open = ease(travel / 0.29),
      close = ease((travel - 0.74) / 0.26);
    for (let i = 0; i < 4; i++) {
      const amount = THREE.MathUtils.lerp(openness[i], i === active ? 1 : 0, open) * (1 - close);
      drawers[i].group.position.z = DESK_Z + 0.37 + 0.36 * ease(amount);
      drawers[i].plate.material.emissiveIntensity = i === active ? 1.4 - 1.08 * open : 0.32;
    }
    const tray = drawers[active].group.position;
    const cross = ease((travel - 0.23) / 0.36);
    const lower = ease((travel - 0.56) / 0.18);
    const scale = 1 - 0.91 * ease((travel - 0.1) / 0.47);
    path.set(tray.x + (active === 2 ? (cut - 1) * 0.105 : 0), tray.y - 0.01, tray.z - 0.12);
    const height = THREE.MathUtils.lerp(
      anchor.y,
      Math.max(0.65, anchor.y + 0.09),
      ease((travel - 0.06) / 0.28)
    );
    path.lerpVectors(anchor, path, cross);
    path.y = THREE.MathUtils.lerp(height, tray.y - 0.01, lower);
    const group = active === 0 ? cloth.group : hero.group;
    group.position.copy(path).addScaledVector(anchor, -scale);
    group.scale.setScalar(scale);
    hero.group.visible = travel < 0.74;
    if (active === 0) cloth.group.visible = travel < 0.74;
    if (active === 0) cloth.shadow.visible = travel === 0;
    cover.visible = travel > 0.001;
    cover.scale.x = Math.max(0.001, ease(travel / 0.45));
    for (const [i, gem] of cuts.entries()) gem.visible = travel < 0.96 && (active !== 2 || i !== cut);
  }

  function update(dt, finish) {
    time += dt;
    if (mode === 'returning' && time >= 1.23) {
      active = requested;
      cut = requestedCut;
      if (active === 2) hero.optics.setCut(cut);
      if (active === 0) cloth.reset();
      mode = 'taking';
      time = 0;
      onChange(active);
    }
    if (mode === 'taking' && time >= 1.36) {
      mode = 'idle';
      time = 0;
      if (active === 0) cloth.reset();
      if (requested !== active || requestedCut !== cut) select(requested, requestedCut);
    }
    lift =
      mode === 'returning'
        ? 1 - ease((time - (active === 2 ? 0 : 0.36)) / 0.82)
        : mode === 'taking'
          ? ease((time - 0.39) / 0.95)
          : 1;
    for (let i = 0; i < 4; i++) {
      const drawer = drawers[i];
      const open = active === i && (mode !== 'idle' || i === 2);
      openness[i] = clamp(openness[i] + dt * (open ? 2.5 : -2.0));
      drawer.pull.position.z = 0.044 + 0.003 * Math.sin(Math.PI * openness[i]);
      drawer.group.position.z = DESK_Z + 0.37 + 0.36 * ease(openness[i]);
      drawer.plate.material.emissiveIntensity = active === i ? 1.4 : 0.32;
    }
    origin.copy(drawers[active].group.position);
    origin.x += active === 2 ? (cut - 1) * 0.105 : 0;
    origin.z -= active === 2 ? 0.184 : 0.119;
    origin.y -= 0.04;
    cloth.group.visible = active === 0;
    if (active === 0) {
      if (mode === 'idle') cloth.update(dt, 1, finish);
      else cloth.setLift(lift, origin);
    }
    cuts.forEach((obj, i) => {
      obj.visible = active !== 2 || i !== cut;
    });
  }

  function pose(obj, target, minScale) {
    // Rise clear of the front panel before crossing the rim. Overlap the
    // motions slightly to avoid a pause at the apex.
    const cross = ease((lift - 0.24) / 0.76);
    place.copy(origin).lerp(target, cross);
    place.y =
      THREE.MathUtils.lerp(origin.y + minScale * 0.22, target.y + 0.115, ease(lift / 0.74)) -
      0.115 * ease((lift - 0.74) / 0.26);
    place.x += (active === 1 ? 0.045 : -0.045) * Math.sin(cross * Math.PI);
    obj.position.copy(place);
    obj.scale.setScalar(minScale + (1 - minScale) * ease((lift - 0.23) / 0.77));
  }

  function apply(day, ring) {
    if (!travel && active === 1)
      pose(hero.ferroMesh, new THREE.Vector3(0, DESK_Y + 0.268, DESK_Z - 0.05), 0.16);
    if (!travel && active === 2) {
      pose(hero.prismGroup, new THREE.Vector3(0, DESK_Y + 0.288, DESK_Z - 0.05), 0.13);
      hero.prismGroup.rotation.x += (Math.PI * 0.5 - hero.prismGroup.rotation.x) * (1 - lift);
    }
    if (!travel && active === 3) pose(hero.incense.group, dock, 0.18);
    for (const skin of skins) {
      const brightness =
        0.37 + 0.24 * day + 0.135 * ring + 0.073 * ease((skin.parent.position.z + 0.21) / 0.36);
      skin.recolor.setRGB(brightness, brightness * (0.9 + 0.1 * day), brightness * (0.82 + 0.18 * day));
    }
  }
  return {
    drawers,
    proxies,
    cuts,
    select,
    park,
    get parked() {
      return travel === 1;
    },
    get paused() {
      return travel > 0;
    },
    update,
    apply,
    get active() {
      return active;
    },
    get lift() {
      return lift;
    },
    get cut() {
      return cut;
    },
    get busy() {
      return mode !== 'idle' || travel > 0;
    },
    get mode() {
      return mode;
    },
  };
}
