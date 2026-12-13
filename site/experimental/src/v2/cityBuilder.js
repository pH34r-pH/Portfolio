import { aircraftLight } from './aircraftLight.js';
import { addLedge } from './facadeLedge.js';
import { createSkyline } from './shinjuku.js';
import { createTraffic } from './cityTraffic.js';
import { extinction } from './shinjukuAir.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

export { createStreetVisibility } from './cityTraffic.js';

export const AV_SPECS = [
  { type: 'exec', x: -12.0, y: 2.35, z: -10.6, speed:  1.95, dir:  1, scale: 0.70 },
  { type: 'tact', x:  24.0, y: 4.55, z: -13.4, speed: -1.65, dir: -1, scale: 0.76 },
  { type: 'exec', x: -28.0, y: 6.20, z: -18.2, speed:  2.25, dir:  1, scale: 0.80 },
];

// Bound the union of window rays for all reachable eyes. Include the
// distant wing and exhaust in the bound even during a near-window pan.
export const routeLimit = z => 1.83 + 3.66 * (Math.abs(z) + 2) / .23 + 6;
// Wall time keeps the craft moving at the same world-space speed even
// when a heavy interaction drops frames. Wrap only beyond the full window.
export function flightX(x, speed, elapsed, limit) {
  const next = x + speed*elapsed;
  return next - Math.floor((next+limit)/(2*limit))*2*limit;
}

// The aircraft sample the same column of air as the towers. Replace
// Three's screen-depth Exp2 fog, which otherwise changes with head yaw.
function flightMaterials(fleet, sigma) {
  function install(shader) {
    shader.uniforms.avExtinction = sigma;
    shader.vertexShader = 'varying float slantRange;\n' + shader.vertexShader.replace(
      '#include <fog_vertex>', 'slantRange = length(mvPosition.xyz);'
    );
    shader.fragmentShader = 'uniform float avExtinction;\nvarying float slantRange;\n' +
      shader.fragmentShader.replace('#include <fog_fragment>', `
        #ifdef USE_FOG
          gl_FragColor.rgb = mix(fogColor,gl_FragColor.rgb,exp(-slantRange*avExtinction));
        #endif`);
  }
  for (const { mesh } of fleet) mesh.traverse(part => {
    const { material } = part;
    if (material?.transparent) part.renderOrder = 7;
    if (material?.fog && !material.isShaderMaterial) material.onBeforeCompile = install;
  });
}

export function buildDowntownCity(textures, detailPlate = false) {
  const cityGroup = new THREE.Group();
  cityGroup.name = 'Shinjuku';
  const updateLedge = addLedge(cityGroup, textures.slate);
  const { sky, updateSky } = createSkyline(cityGroup, detailPlate);
  const updateTraffic = createTraffic(cityGroup);
  const extinctionM = { value: 0 };

  // =========================================================================
  // 4. V14 CYBERPUNK 2077-STYLE HIGH-DETAIL CORPO & TACTICAL AERODYNES (AVs)
  //    1/3 traffic volume (3 infrequent stately ships)
  //    with sculpted beveled hulls, weathered aerospace panel/livery textures,
  //    animated Mach-diamond volumetric "flame jet" thrusters, and live closest-AV
  //    3D telemetry for spatialized 45F window-muffled sub-bass flyby rumble!
  // =========================================================================
  function createAVHullTextures(baseHex, stripeHex, accentHex, codeText) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d');
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle brushed aerospace composite streaking & grime weathering
    for (let i = 0; i < 900; i++) {
      const y = (i * 197) % 512;
      const x = (i * 313) % 512;
      const w = 24 + (i % 72);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.032)' : 'rgba(0,0,0,0.055)';
      ctx.fillRect(x, y, w, 2);
    }

    // Precision machined armor panel seams + darkened exhaust soot near aft edges
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.lineWidth = 2;
    for (const px of [64, 148, 256, 364, 448]) {
      ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, 512); ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.beginPath(); ctx.moveTo(px + 2, 0); ctx.lineTo(px + 2, 512); ctx.stroke();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    }
    for (const py of [84, 196, 312, 424]) {
      ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(512, py); ctx.stroke();
    }

    // Corporate racing/tactical livery stripe + caution hazard chevrons
    ctx.fillStyle = stripeHex;
    ctx.fillRect(0, 228, 512, 34);
    ctx.fillStyle = accentHex;
    ctx.fillRect(0, 262, 512, 7);
    for (let hx = 16; hx < 112; hx += 18) {
      ctx.beginPath();
      ctx.moveTo(hx, 316); ctx.lineTo(hx + 9, 316);
      ctx.lineTo(hx + 2, 332); ctx.lineTo(hx - 7, 332);
      ctx.closePath();
      ctx.fill();
    }

    // Stenciled aviation intake vents & corporate hull serial
    ctx.fillStyle = 'rgba(10, 12, 16, 0.72)';
    for (let vy = 104; vy < 176; vy += 12) {
      ctx.fillRect(274, vy, 72, 6);
    }
    ctx.fillStyle = 'rgba(230, 238, 248, 0.72)';
    ctx.font = 'bold 20px monospace';
    ctx.fillText(codeText, 164, 252);

    // Subtle rivets along primary seams
    ctx.fillStyle = 'rgba(200, 215, 232, 0.24)';
    for (const px of [68, 152, 260, 368]) {
      for (let ry = 16; ry < 500; ry += 28) {
        ctx.fillRect(px, ry, 2, 2);
      }
    }

    const albedo = new THREE.CanvasTexture(c);
    albedo.colorSpace = THREE.SRGBColorSpace;
    albedo.wrapS = THREE.RepeatWrapping;
    albedo.wrapT = THREE.RepeatWrapping;

    // Matching roughness / bump canvas (scratched matte panels + glossy livery stripe)
    const rc = document.createElement('canvas');
    rc.width = 256;
    rc.height = 256;
    const rctx = rc.getContext('2d');
    rctx.fillStyle = '#787878';
    rctx.fillRect(0, 0, 256, 256);
    rctx.fillStyle = '#404040';
    rctx.fillRect(0, 114, 256, 20);
    rctx.strokeStyle = '#c8c8c8';
    rctx.lineWidth = 2;
    for (const px of [32, 74, 128, 182, 224]) {
      rctx.beginPath(); rctx.moveTo(px, 0); rctx.lineTo(px, 256); rctx.stroke();
    }
    const roughTex = new THREE.CanvasTexture(rc);
    roughTex.wrapS = THREE.RepeatWrapping;
    roughTex.wrapT = THREE.RepeatWrapping;
    return { albedo, roughTex };
  }

  const execTex = createAVHullTextures('#1c222d', '#b8c4d4', '#2694f0', 'KOTO-04 // AV');
  const tactTex = createAVHullTextures('#2c333d', '#cfd6de', '#e04828', 'TT-MED 77');

  const avHullExecMat = new THREE.MeshStandardMaterial({
    map: execTex.albedo,
    roughnessMap: execTex.roughTex,
    bumpMap: execTex.roughTex,
    bumpScale: 0.018,
    metalness: 0.78,
    roughness: 0.42,
  });
  const avHullTactMat = new THREE.MeshStandardMaterial({
    map: tactTex.albedo,
    roughnessMap: tactTex.roughTex,
    bumpMap: tactTex.roughTex,
    bumpScale: 0.022,
    metalness: 0.68,
    roughness: 0.48,
  });
  const avTrimDarkMat = new THREE.MeshStandardMaterial({
    color: 0x13171e,
    metalness: 0.86,
    roughness: 0.32,
  });
  const avCanopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x07101c,
    metalness: 0.20,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    emissive: new THREE.Color(0x0d365c),
    emissiveIntensity: 0.72,
  });
  const avHeadLightMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 3.2, 2.5) });
  const avTailBarMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 0.16, 0.10) });
  const avNavGreenMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.20, 2.8, 0.85) });
  const avNavRedMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 0.18, 0.12) });
  const avTurbineGlowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 2.2, 3.8) });

  // Volumetric Animated Mach-Diamond Afterburner "Flame Jet" ShaderMaterial!
  const avFlameUniforms = {
    uTime: { value: 0 },
    uNightVis: { value: 1.0 },
    uAirLoss: extinctionM,
  };
  const avFlameMat = new THREE.ShaderMaterial({
    uniforms: avFlameUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = cameraPosition - wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uNightVis;
      uniform float uAirLoss;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        // vUv.y = 1.0 at nozzle exit -> 0.0 at exhaust plume tip
        float axial = clamp(vUv.y, 0.0, 1.0);
        float edgeSoft = pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 0.85);
        // Fast supersonic jet flicker + turbulent plasma shear
        float flick = 0.82 + 0.18 * sin(uTime * 46.0 + axial * 12.0) * cos(uTime * 31.0 - vUv.x * 18.0);
        // Crisp luminous Mach-diamond shockwave nodes down the jet core!
        float mach = pow(0.5 + 0.5 * sin(axial * 24.0 + uTime * 38.0), 4.0) * smoothstep(0.08, 0.72, axial);
        float core = smoothstep(0.05, 0.96, axial) * edgeSoft;
        float hotBase = smoothstep(0.68, 1.0, axial);

        // Realistic jet palette: white-hot plasma throat -> electric blue Mach core -> incandescent amber-orange tail!
        vec3 amberTail = vec3(1.85, 0.62, 0.12);
        vec3 blueCore  = vec3(0.32, 0.85, 2.80);
        vec3 whiteHot  = vec3(2.80, 2.95, 3.20);
        vec3 col = mix(amberTail, blueCore, smoothstep(0.18, 0.74, axial));
        col = mix(col, whiteHot, clamp(hotBase * 0.85 + mach * 0.75, 0.0, 1.0));
        float alpha = clamp((core * 0.78 + mach * 0.32 + hotBase * 0.35) * flick * (0.55 + 0.65 * uNightVis), 0.0, 1.0);
        alpha *= smoothstep(0.0, 0.16, axial) * (1.0 - smoothstep(0.92, 1.0, axial));
        gl_FragColor = vec4(col * alpha * 1.45 * exp(-uAirLoss*length(vViewDir)), alpha);
      }
    `,
  });

  const searchCone = aircraftLight();

  function createBeveledProfileGeo(pts, depth, bevel = 0.045) {
    const shape = new THREE.Shape();
    shape.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: bevel,
      bevelThickness: bevel,
    });
    geo.translate(0, 0, -depth * 0.5);
    return geo;
  }

  function addVectoredJetPod(parent, location, size, hullMat, flameScale = 1.0) {
    const [sx, sy, sz] = size;
    const podGrp = new THREE.Group();
    podGrp.position.fromArray(location);

    // Sculpted chamfered thruster cowling + front intake scoop
    const cowlGeo = createBeveledProfileGeo([
      [-sx * 0.52, -sy * 0.36], [sx * 0.44, -sy * 0.42], [sx * 0.56, 0.0],
      [sx * 0.42, sy * 0.44], [-sx * 0.46, sy * 0.40], [-sx * 0.56, 0.08],
    ], sz * 0.78, 0.025);
    const cowl = new THREE.Mesh(cowlGeo, hullMat);
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.05, sy * 0.52, sz * 0.62), avTrimDarkMat);
    intake.position.set(sx * 0.50, 0, 0);

    // Machined dark-titanium vectored exhaust nozzle + glowing turbine core
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.095 * flameScale, 0.115 * flameScale, 0.12, 14), avTrimDarkMat);
    nozzle.position.set(-0.04, -sy * 0.52, 0);
    nozzle.rotation.z = 0.28;
    const throat = new THREE.Mesh(new THREE.CircleGeometry(0.082 * flameScale, 12), avTurbineGlowMat);
    throat.rotation.x = Math.PI / 2;
    throat.position.set(-0.055, -sy * 0.56, 0);

    // Dual-layer volumetric animated Mach-diamond flame jet (inner hot spear + wider outer exhaust plume!)
    const flameOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.092 * flameScale, 0.012 * flameScale, 0.78 * flameScale, 12, 1, true), avFlameMat);
    flameOuter.position.set(-0.15 * flameScale, -sy * 0.52 - 0.38 * flameScale, 0);
    flameOuter.rotation.z = 0.28;
    const flameInner = new THREE.Mesh(new THREE.CylinderGeometry(0.055 * flameScale, 0.006 * flameScale, 0.52 * flameScale, 10, 1, true), avFlameMat);
    flameInner.position.set(-0.11 * flameScale, -sy * 0.52 - 0.26 * flameScale, 0);
    flameInner.rotation.z = 0.28;

    podGrp.add(cowl, intake, nozzle, throat, flameOuter, flameInner);
    parent.add(podGrp);
  }

  function buildExecutiveAV(strobeMat) {
    // Sleek sculpted Rayfield Excalibur / Arasaka Executive Aerodyne Spinner (facing +X!)
    const ship = new THREE.Group();

    const hullGeo = createBeveledProfileGeo([
      [-1.38, -0.10], [-0.92, -0.22], [0.85, -0.20], [1.56, -0.08],
      [1.42, 0.08], [0.78, 0.20], [-0.62, 0.22], [-1.34, 0.12],
    ], 0.82, 0.055);
    const hull = new THREE.Mesh(hullGeo, avHullExecMat);

    // Sculpted wrap-around tinted panoramic canopy
    const canopyGeo = createBeveledProfileGeo([
      [-0.45, 0.14], [0.95, 0.08], [1.18, 0.14], [0.58, 0.34], [-0.36, 0.31],
    ], 0.64, 0.03);
    const canopy = new THREE.Mesh(canopyGeo, avCanopyMat);

    // Swept chin air-splitter, twin dorsal aero-fins & landing skids
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.05, 0.88), avTrimDarkMat);
    splitter.position.set(1.24, -0.20, 0);
    for (const fz of [-0.36, 0.36]) {
      const fin = new THREE.Mesh(createBeveledProfileGeo([[-0.42, 0], [0.22, 0], [-0.12, 0.28], [-0.46, 0.26]], 0.03, 0.008), avHullExecMat);
      fin.position.set(-0.98, 0.16, fz);
      const skid = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.035, 0.045), avTrimDarkMat);
      skid.position.set(0.05, -0.29, fz * 0.92);
      ship.add(fin, skid);
    }
    ship.add(hull, canopy, splitter);

    // 4 Sculpted Vectored VTOL Jet Nacelles with Mach-diamond flame plumes!
    addVectoredJetPod(ship, [ 0.64, -0.06,  0.58], [0.56, 0.26, 0.28], avHullExecMat, 0.95);
    addVectoredJetPod(ship, [ 0.64, -0.06, -0.58], [0.56, 0.26, 0.28], avHullExecMat, 0.95);
    addVectoredJetPod(ship, [-0.78, -0.02,  0.68], [0.72, 0.30, 0.32], avHullExecMat, 1.15);
    addVectoredJetPod(ship, [-0.78, -0.02, -0.68], [0.72, 0.30, 0.32], avHullExecMat, 1.15);

    // Forward laser headlights, full-width crimson tailbar, wingtip green/red nav lights & strobe
    for (const lz of [-0.26, 0.26]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.055, 0.16), avHeadLightMat);
      hl.position.set(1.56, -0.06, lz);
      ship.add(hl);
    }
    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.065, 0.86), avTailBarMat);
    tailBar.position.set(-1.42, 0.04, 0);
    const navR = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 6), avNavRedMat);
    navR.position.set(0.68, 0.02, -0.74);
    const navG = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 6), avNavGreenMat);
    navG.position.set(0.68, 0.02, 0.74);
    const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.058, 8, 6), strobeMat);
    strobe.position.set(-1.05, 0.28, 0);
    ship.add(tailBar, navR, navG, strobe);

    return ship;
  }

  function buildTacticalAV(strobeMat) {
    // Heavy Armored Trauma-Team / Militech Manticore Dual-Pod AV (facing +X!)
    const ship = new THREE.Group();

    const hullGeo = createBeveledProfileGeo([
      [-1.32, -0.24], [1.05, -0.28], [1.62, -0.14], [1.46, 0.14],
      [0.82, 0.34], [-0.95, 0.36], [-1.36, 0.18],
    ], 0.96, 0.065);
    const hull = new THREE.Mesh(hullGeo, avHullTactMat);

    // Armored ballistic cockpit visor + dorsal sensor radome + under-chin FLIR turret
    const visorGeo = createBeveledProfileGeo([
      [0.68, 0.06], [1.46, -0.04], [1.32, 0.14], [0.84, 0.28],
    ], 0.82, 0.02);
    const visor = new THREE.Mesh(visorGeo, avCanopyMat);
    const radome = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.30, 0.12, 12), avTrimDarkMat);
    radome.position.set(-0.22, 0.44, 0);
    const flir = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), avTrimDarkMat);
    flir.position.set(1.22, -0.32, 0);

    // Heavy outrigger wing pylons connecting 4 large vectored-thrust VTOL pods
    const strutF = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.11, 1.66), avTrimDarkMat);
    strutF.position.set(0.58, 0.04, 0);
    const strutR = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.13, 1.78), avTrimDarkMat);
    strutR.position.set(-0.74, 0.06, 0);
    ship.add(hull, visor, radome, flir, strutF, strutR);

    addVectoredJetPod(ship, [ 0.58, -0.02,  0.82], [0.68, 0.34, 0.36], avHullTactMat, 1.20);
    addVectoredJetPod(ship, [ 0.58, -0.02, -0.82], [0.68, 0.34, 0.36], avHullTactMat, 1.20);
    addVectoredJetPod(ship, [-0.74,  0.00,  0.88], [0.76, 0.36, 0.38], avHullTactMat, 1.32);
    addVectoredJetPod(ship, [-0.74,  0.00, -0.88], [0.76, 0.36, 0.38], avHullTactMat, 1.32);

    // Twin nose floodlights, crimson tailbars, nav lights, beacon & subtle volumetric searchlight!
    for (const lz of [-0.30, 0.30]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.075, 0.18), avHeadLightMat);
      hl.position.set(1.62, -0.14, lz);
      ship.add(hl);
    }
    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.11, 0.90), avTailBarMat);
    tailBar.position.set(-1.38, 0.08, 0);
    const navR = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 6), avNavRedMat);
    navR.position.set(0.58, 0.06, -1.02);
    const navG = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 6), avNavGreenMat);
    navG.position.set(0.58, 0.06, 1.02);
    const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.068, 8, 6), strobeMat);
    strobe.position.set(-0.22, 0.54, 0);
    ship.add(tailBar, navR, navG, strobe, searchCone);

    return ship;
  }

  // 1/3 the previous AV volume: ONLY 3 infrequent, high-detail stately AVs!
  const avFleet = AV_SPECS.map((spec, idx) => {
    const strobeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 0.16, 0.12) });
    const mesh = spec.type === 'tact' ? buildTacticalAV(strobeMat) : buildExecutiveAV(strobeMat);
    mesh.scale.setScalar(spec.scale);
    cityGroup.add(mesh);
    return {
      ...spec,
      span: routeLimit(spec.z),
      mesh,
      strobeMat,
      phase: idx * 2.13,
    };
  });

  flightMaterials(avFleet, extinctionM);
  let seconds = 0;
  function update(dt, time, dayFactor, twilight, weatherState, elapsed = dt, camera = null) {
    seconds += elapsed;
    const nightVis = Math.max(0.08, 1.0 - dayFactor * 0.88 + twilight * 0.45);
    extinctionM.value = extinction(weatherState);
    cityGroup.visible = updateTraffic(seconds, camera, dayFactor, nightVis, weatherState);
    updateLedge(weatherState);
    updateSky(time, dayFactor, twilight, weatherState);
    avFlameUniforms.uTime.value = time;
    avFlameUniforms.uNightVis.value = nightVis;
    searchCone.material.uniforms.intensity.value =
      nightVis * (.34 + weatherState.fogDensity*.42 + weatherState.rain*.28);
    return fly(elapsed, time);
  }

  function fly(elapsed,time) {
    let closestAv = null;
    let closestDist = 1e9;
    for (let i = 0; i < avFleet.length; i++) {
      const av = avFleet[i];
      av.x = flightX(av.x, av.speed, elapsed, av.span);
      av.mesh.position.set(av.x, av.y, av.z);
      av.mesh.rotation.set(0, av.dir > 0 ? 0 : Math.PI, -0.065);

      const stPulse = Math.pow(Math.sin(time * 3.2 + av.phase) * 0.5 + 0.5, 8.0);
      av.strobeMat.color.setRGB(3.2 * stPulse, 0.22 * stPulse, 0.16 * stPulse);

      const dWin = Math.hypot(av.x * 1.15, (av.y - 1.5) * 0.8, av.z + 1.83);
      if (dWin < closestDist) {
        closestDist = dWin;
        closestAv = av;
      }
    }

    // Compute smooth 0..1 proximity envelope for muffled window-pane sub-bass AV flyby rumble
    const avProximity = closestAv ? Math.max(0, Math.min(1, Math.exp(-Math.pow((closestDist - 8.5) / 6.2, 2)))) : 0.0;
    return {
      closestAvPos: closestAv ? closestAv.mesh.position : null,
      closestAvVelX: closestAv ? closestAv.speed : 0,
      avProximity,
    };
  }

  return { group: cityGroup, update, sky };
}
