import * as THREE from 'three';
import { SplatMesh } from '@sparkjsdev/spark';
import { createWeirLid } from './stoneSlab.js';
import { fitTray } from './fittedFurniture.js';
import { DRAWER } from './drawerLayout.js';
import { cuts as walnutCuts, finishDrawer } from './drawerFinish.js';
import { drawerReliefs } from './drawerRelief.js';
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
const closed = DESK_Z + DRAWER.closedZ;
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

function part(parent, geo, mat, x, y, z) {
  const obj = new THREE.Mesh(geo, mat);
  obj.castShadow = obj.receiveShadow = true;
  obj.position.set(x, y, z);
  parent.add(obj);
  return obj;
}
function timber(parent, size, position, mat) {
  return part(parent, createBeveledBox(...size, 0.002, 2), mat, ...position);
}
function makeTray(wood, brass) {
  const lining = new THREE.MeshStandardMaterial({ color: 0x15222e, roughness: 0.98 });
  const tray = new THREE.Group();
  fitTray(tray, wood, brass, lining);
  // The grip has turned ends and two narrow lathe grooves. Its entire
  // profile moves with the user while the rosettes stay on the face.
  const end = [[5, 50], [4.55, 50.5], [4.55, 51.2], [5.4, 51.8], [5.4, 56], [4.4, 57.5], [0, 57.5]];
  const profile = [...end.map(([r, h]) => [r, -h]).reverse(), ...end];
  const points = profile.map(([r, h]) => new THREE.Vector2(r / 1000, h / 1000));
  const handle = part(tray, new THREE.LatheGeometry(points, 20), brass, 0, 0, .044);
  handle.name = 'brass pull';
  handle.rotation.z = Math.PI / 2;
  return tray;
}
function buildDrawers(desk) {
  const { woodTrimMat: wood, brassMat: brass } = desk;
  const tray = makeTray(wood, brass);
  const proxies = [],
    drawers = [];
  for (let i = 0; i < 4; i++) {
    const group = tray.clone();
    group.name = names[i] + ' drawer';
    group.userData.drawerNumber = i + 1;
    group.position.set(i < 2 ? -DRAWER.pedestalX : DRAWER.pedestalX, DRAWER.levels[i % 2], closed);
    const proxy = part(
      group,
      new THREE.BoxGeometry(DRAWER.faceWidth, DRAWER.faceHeight, DRAWER.pullTip - DRAWER.backOfFace),
      new THREE.MeshBasicMaterial({ visible: false }),
      0,
      0,
      (DRAWER.pullTip + DRAWER.backOfFace) / 2
    );
    proxy.castShadow = proxy.receiveShadow = false;
    proxy.userData = { kind: 'drawer', index: i, label: names[i] };
    proxies.push(proxy);
    const plate = badge(i);
    // The drawer casts for the flush engraving. The icon still receives shade.
    plate.receiveShadow = true;
    plate.position.set(-0.109, 0, 0.025);
    group.add(plate);
    const fallback = timber(group, [0.318, 0.085, 0.014], [0, 0, 0.012], wood);
    drawers.push({ group, plate, fallback, pull: group.getObjectByName('brass pull') });
    desk.group.add(group);
  }

  return { drawers, proxies };
}
function loadSplats(drawers, wood, native) {
  const skins = [];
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
        panel.visible = !native();
        group.add(panel);
        drawers[i].skin = panel;
        skins.push({ panel, light: finishDrawer(panel, wood, i) });
        fallback.visible = false;
      });
    })
    .catch((err) => console.warn('Using solid drawer panels', err));

  return skins;
}

// Renderer selection finishes before the first placement. Keep the native
// path free of Spark decode/sort work while retaining live device fallback.
function attachSkins(drawers, wood, native) {
  let reliefs, splats, previous;
  return function panels() {
    const active = native();
    if (active !== previous) {
      previous = active;
      if (active && !reliefs) {
        reliefs = drawerReliefs(wood, walnutCuts);
        reliefs.forEach((mesh, i) => drawers[i].group.add(mesh));
      }
      if (!active && !splats) splats = loadSplats(drawers, wood, native);
      drawers.forEach(({ skin, fallback }, i) => {
        if (reliefs) reliefs[i].visible = active;
        if (skin) skin.visible = !active;
        fallback.visible = !active && !skin;
      });
    }
    return active ? null : splats;
  };
}

function cutSamples(drawers, hero) {
  const cuts = [];
  const sample = new THREE.MeshPhysicalMaterial({
    color: 0xaccdf2,
    metalness: 0.45,
    roughness: 0.09,
    clearcoat: 0.8,
  });
  for (let i = 0; i < hero.optics.cutNames.length; i++) {
    const x = (i % 3 - 1) * 0.105;
    const z = -0.119 - Math.floor(i / 3) * 0.115;
    const gem = part(drawers[2].group, hero.optics.cutGeometry(i), sample, x, 0, z);
    gem.geometry.computeBoundingBox();
    const size = gem.geometry.boundingBox.getSize(new THREE.Vector3());
    gem.scale.setScalar(0.076 / Math.max(size.x, size.y, size.z));
    gem.rotation.x = -Math.PI / 2;
    gem.position.y = DRAWER.lining - gem.geometry.boundingBox.min.z * gem.scale.x;
    gem.userData = { kind: 'cut', index: i };
    cuts.push(gem);
  }

  return cuts;
}
function createStowMotion(desk, hero, cloth, state) {
  const { drawers, cuts, openness } = state;
  // Carry the displayed pose into the drawer without modifying the cloth
  // solver, gem cut or burn clock. Reverse the same path on an early return.

  const anchor = new THREE.Vector3();
  const path = new THREE.Vector3();
  const cover = part(desk.group, createWeirLid(), desk.graniteMat, 0, DESK_Y + 0.009, DESK_Z + 0.285);
  cover.visible = false;
  return function park(away, elapsed) {
    const { active, cut } = state;
    let { travel } = state;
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
    state.travel = travel;
    const open = ease(travel / 0.29),
      close = ease((travel - 0.74) / 0.26);
    for (let i = 0; i < 4; i++) {
      const amount = THREE.MathUtils.lerp(openness[i], i === active ? 1 : 0, open) * (1 - close);
      drawers[i].group.position.z = closed + DRAWER.travel * ease(amount);
      drawers[i].plate.material.emissiveIntensity = i === active ? .64 - .57 * open : .07;
    }
    const tray = drawers[active].group.position;
    const cross = ease((travel - 0.23) / 0.36);
    const lower = ease((travel - 0.56) / 0.18);
    const scale = 1 - 0.91 * ease((travel - 0.1) / 0.47);
    path.set(tray.x, tray.y - 0.01, tray.z - 0.12);
    if (active === 2) path.copy(tray).add(cuts[cut].position);
    const dockY = path.y;
    const height = THREE.MathUtils.lerp(
      anchor.y,
      Math.max(0.65, anchor.y + 0.09),
      ease((travel - 0.06) / 0.28)
    );
    path.lerpVectors(anchor, path, cross);
    path.y = THREE.MathUtils.lerp(height, dockY, lower);
    const group = active === 0 ? cloth.group : hero.group;
    group.position.copy(path).addScaledVector(anchor, -scale);
    group.scale.setScalar(scale);
    hero.group.visible = travel < 0.74;
    if (active === 0) cloth.group.visible = travel < 0.74;
    if (active === 0) cloth.shadow.visible = travel === 0;
    cover.visible = travel > 0.001;
    cover.scale.x = Math.max(0.001, ease(travel / 0.45));
    for (const [i, gem] of cuts.entries()) gem.visible = travel < 0.96 && (active !== 2 || i !== cut);
  };
}
function createSelection(state, hero, cloth, onChange, click) {
  let requested = 0,
    requestedCut = 0,
    time = 0;
  function select(index, nextCut = state.cut) {
    requested = index;
    requestedCut = nextCut;
    // Tapping linen again replays the drop. Ignore queued duplicate requests.
    if (
      state.mode === 'idle' &&
      (index !== state.active || (index === 2 && state.cut !== nextCut) || index === 0)
    ) {
      state.mode = 'returning';
      time = 0;
      click(state.active);
    }
  }

  function advance(dt) {
    time += dt;
    if (state.mode === 'returning' && time >= 1.23) {
      state.active = requested;
      state.cut = requestedCut;
      if (state.active === 2) hero.optics.setCut(state.cut);
      if (state.active === 0) cloth.reset();
      state.mode = 'taking';
      time = 0;
      onChange(state.active);
    }
    if (state.mode === 'taking' && time >= 1.36) {
      state.mode = 'idle';
      time = 0;
      if (state.active === 0) cloth.reset();
      if (requested !== state.active || requestedCut !== state.cut) select(requested, requestedCut);
    }
    state.lift =
      state.mode === 'returning'
        ? 1 - ease((time - (state.active === 2 ? 0 : 0.36)) / 0.82)
        : state.mode === 'taking'
          ? ease((time - 0.39) / 0.95)
          : 1;
  }
  return { select, advance };
}
function moveTrays(state, cloth, dt, finish) {
  const { active, cut, mode, openness, drawers, cuts, lift, origin } = state;
  for (let i = 0; i < 4; i++) {
    const drawer = drawers[i];
    const open = active === i && (mode !== 'idle' || i === 2);
    openness[i] = clamp(openness[i] + dt * (open ? 2.5 : -2.0));
    drawer.pull.position.z = 0.044 + 0.003 * Math.sin(Math.PI * openness[i]);
    drawer.group.position.z = closed + DRAWER.travel * ease(openness[i]);
    drawer.plate.material.emissiveIntensity = active === i ? .64 : .07;
  }
  origin.copy(drawers[active].group.position);
  if (active === 2) origin.add(cuts[cut].position);
  else {
    origin.z -= 0.119;
    origin.y += DRAWER.lining + .001;
  }
  cloth.group.visible = active === 0;
  if (active === 0) {
    if (mode === 'idle') cloth.update(dt, 1, finish);
    else cloth.setLift(lift, origin);
  }
  cuts.forEach((obj, i) => {
    obj.visible = openness[2] > 0 && (active !== 2 || i !== cut);
  });
}

function createPlacement(hero, state, panels) {
  const { origin } = state;
  const place = new THREE.Vector3();
  const dock = new THREE.Vector3(0, DESK_Y, DESK_Z - 0.05);
  const magnetDock = dock.clone(),
    prismDock = dock.clone();
  magnetDock.y += 0.268;
  prismDock.y += 0.288;
  function pose(obj, target, minScale) {
    const { lift, active } = state;
    // Rise clear of the front panel before crossing the rim. Overlap the
    // motions slightly to avoid a pause at the apex.
    const cross = ease((lift - 0.24) / 0.76);
    place.copy(origin).lerp(target, cross);
    place.y =
      THREE.MathUtils.lerp(origin.y + (active === 2 ? 0 : minScale * 0.22), target.y + 0.115, ease(lift / 0.74)) -
      0.115 * ease((lift - 0.74) / 0.26);
    place.x += (active === 1 ? 0.045 : -0.045) * Math.sin(cross * Math.PI);
    obj.position.copy(place);
    obj.scale.setScalar(minScale + (1 - minScale) * ease((lift - 0.23) / 0.77));
  }

  return function apply(day, ring, camera) {
    const { travel, active, lift } = state;
    if (!travel && active === 1) pose(hero.ferroMesh, magnetDock, 0.16);
    if (!travel && active === 2) {
      const sample = state.cuts[state.cut];
      pose(hero.prismGroup, prismDock, sample.scale.x);
      hero.prismGroup.quaternion.slerp(sample.quaternion, 1 - lift);
    }
    if (!travel && active === 3) pose(hero.incense.group, dock, 0.18);
    const skins = panels();
    if (!skins) return;
    for (const {panel: skin, light} of skins) {
      light(camera, ring);
      const brightness =
        0.108 + 0.502 * day + 0.205 * ring + 0.073 * ease((skin.parent.position.z - closed) / DRAWER.travel);
      skin.recolor.setRGB(brightness, brightness * (0.9 + 0.1 * day), brightness * (0.82 + 0.18 * day));
    }
  };
}

export function createCabinet(desk, hero, cloth, onChange, click, native = () => false) {
  const { drawers, proxies } = buildDrawers(desk);
  const panels = attachSkins(drawers, desk.woodTrimMat, native);
  const cuts = cutSamples(drawers, hero);
  const state = {
    drawers,
    cuts,
    active: 0,
    cut: 0,
    lift: 0,
    travel: 0,
    mode: 'taking',
    openness: drawers.map(() => 0),
    origin: new THREE.Vector3(),
  };
  const { select, advance } = createSelection(state, hero, cloth, onChange, click);
  const park = createStowMotion(desk, hero, cloth, state);
  const apply = createPlacement(hero, state, panels);
  function update(dt, finish) {
    advance(dt);
    moveTrays(state, cloth, dt, finish);
  }
  return {
    drawers,
    proxies,
    cuts,
    select,
    park,
    get parked() {
      return state.travel === 1;
    },
    get paused() {
      return state.travel > 0;
    },
    update,
    apply,
    get active() {
      return state.active;
    },
    get lift() {
      return state.lift;
    },
    get cut() {
      return state.cut;
    },
    get busy() {
      return state.mode !== 'idle' || state.travel > 0;
    },
    get mode() {
      return state.mode;
    },
  };
}
