/**
 * Full 3D Resolute-Styled Granite Sitting Desk + Interactive Clock + Desk Barometer + River Stones + Zabuton.
 *
 * Authentic Japanese sitting-table height (Y = 0.42 m), with a complete carved 3D front face
 * modeled after the Resolute Desk (flanking molded pedestals, carved central heraldic panel,
 * brushed brass pulls, recessed slow-water weir channel, 4 honed volcanic river selector stones,
 * interactive analog Desk Clock, interactive Desk Barometer, and front zabuton sitting cushion).
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { createBeveledBox } from './geoUtils.js';

export const DESK_Y = 0.42;
export const DESK_Z = -0.58;
export const WEIR_MIN_X = -0.44;
export const WEIR_MAX_X = 0.44;
export const WEIR_Z = DESK_Z + 0.285;

function createOrganicStoneGeometry(seed, rx, ry, rz) {
  const geo = new THREE.SphereGeometry(1, 36, 24);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const n1 = Math.sin(x * 3.1 + seed) * Math.cos(z * 2.7 - seed * 0.6) * 0.09;
    const n2 = Math.sin((x + z) * 5.2 + seed * 1.4) * 0.04;
    const scale = 1.0 + n1 + n2;
    x *= rx * scale;
    y *= ry * scale;
    z *= rz * scale;
    // Gently flatten underside so stone rests naturally on the granite desktop
    if (y < -ry * 0.42) y = -ry * 0.42 + (y + ry * 0.42) * 0.22;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * High-resolution 512x512 dynamic canvas texture for the interactive 3D Executive Desk Clock.
 */
function createClockDialCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  function redraw(hourFloat, dayFactor, hoverAmt) {
    const cx = 256, cy = 256, r = 232;
    ctx.clearRect(0, 0, 512, 512);

    // Radial brushed obsidian dial face
    const grad = ctx.createRadialGradient(cx - 40, cy - 50, 10, cx, cy, r);
    grad.addColorStop(0, '#1a202b');
    grad.addColorStop(0.75, '#0d1017');
    grad.addColorStop(1, '#07090e');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Subtle electric-blue minute track ring
    ctx.strokeStyle = hoverAmt > 0.05 ? 'rgba(42,168,255,0.85)' : 'rgba(30,130,220,0.42)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 14, 0, Math.PI * 2);
    ctx.stroke();

    // 12 precision baton indices (cardinals accented in electric blue)
    for (let i = 0; i < 60; i++) {
      const ang = (i / 60) * Math.PI * 2 - Math.PI / 2;
      const isHour = i % 5 === 0;
      const isCard = i % 15 === 0;
      const rIn = isCard ? r - 56 : isHour ? r - 42 : r - 24;
      const rOut = r - 18;
      ctx.strokeStyle = isCard ? '#38b6ff' : isHour ? '#dce6f4' : 'rgba(180,195,215,0.35)';
      ctx.lineWidth = isCard ? 8 : isHour ? 5 : 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * rIn, cy + Math.sin(ang) * rIn);
      ctx.lineTo(cx + Math.cos(ang) * rOut, cy + Math.sin(ang) * rOut);
      ctx.stroke();
    }

    // Sub-dial day/night solar indicator at 6 o'clock
    ctx.fillStyle = dayFactor > 0.5 ? '#f5b85c' : '#2ea8ff';
    ctx.beginPath();
    ctx.arc(cx, cy + 92, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(210,225,245,0.72)';
    ctx.textAlign = 'center';
    ctx.fillText('CHRONO · 24H', cx, cy - 68);

    // Digital subtle readout at bottom
    const norm = ((hourFloat % 24) + 24) % 24;
    const hh = String(Math.floor(norm)).padStart(2, '0');
    const mm = String(Math.floor((norm - Math.floor(norm)) * 60)).padStart(2, '0');
    ctx.font = '600 26px Consolas, monospace';
    ctx.fillStyle = '#cbe7ff';
    ctx.fillText(`${hh}:${mm}`, cx, cy + 142);

    // Soft drop-shadow cast onto the recessed dial by the physical 3D metallic hands!
    const hAng = ((norm % 12) / 12) * Math.PI * 2 - Math.PI / 2;
    const mAng = (norm - Math.floor(norm)) * Math.PI * 2 - Math.PI / 2;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(cx + 5 - Math.cos(hAng) * 20, cy + 7 - Math.sin(hAng) * 20);
    ctx.lineTo(cx + 5 + Math.cos(hAng) * 116, cy + 7 + Math.sin(hAng) * 116);
    ctx.stroke();

    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(cx + 6 - Math.cos(mAng) * 26, cy + 8 - Math.sin(mAng) * 26);
    ctx.lineTo(cx + 6 + Math.cos(mAng) * 164, cy + 8 + Math.sin(mAng) * 164);
    ctx.stroke();
    ctx.restore();

    // Subtle dark bezel inner shadow vignette around dial rim
    const rimGrad = ctx.createRadialGradient(cx, cy, r - 28, cx, cy, r);
    rimGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    rimGrad.addColorStop(1, 'rgba(0, 0, 0, 0.65)');
    ctx.fillStyle = rimGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    tex.needsUpdate = true;
  }

  return { texture: tex, redraw };
}

/**
 * High-resolution 512x512 dynamic canvas texture for the interactive 3D Brass/Gunmetal Desk Barometer.
 */
function createBarometerDialCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  const LABELS = [
    { name: 'STORM', ang: -2.25, col: '#ff7060' },
    { name: 'RAIN', ang: -1.35, col: '#58b4ff' },
    { name: 'FOG', ang: -0.45, col: '#9cb3c9' },
    { name: 'CLOUD', ang: 0.45, col: '#b8cde0' },
    { name: 'CLEAR', ang: 1.35, col: '#f4c76b' },
    { name: 'SNOW', ang: 2.25, col: '#c8ecff' },
  ];

  function redraw(pressureHpa, weatherLabel, hoverAmt) {
    const cx = 256, cy = 256, r = 232;
    ctx.clearRect(0, 0, 512, 512);

    // Warm antique ivory-charcoal maritime barometer face
    const grad = ctx.createRadialGradient(cx - 35, cy - 40, 12, cx, cy, r);
    grad.addColorStop(0, '#22242a');
    grad.addColorStop(0.75, '#12141a');
    grad.addColorStop(1, '#080a0e');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Brass hairline scale ring
    ctx.strokeStyle = hoverAmt > 0.05 ? 'rgba(242,190,104,0.92)' : 'rgba(196,154,88,0.58)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 16, 0, Math.PI * 2);
    ctx.stroke();

    // Fine barometric pressure ticks (970..1040 hPa)
    for (let i = 0; i <= 42; i++) {
      const t = i / 42;
      const ang = -Math.PI * 0.78 + t * Math.PI * 1.56 - Math.PI / 2;
      const major = i % 7 === 0;
      const rIn = major ? r - 48 : r - 30;
      ctx.strokeStyle = major ? '#e2c086' : 'rgba(210,190,150,0.45)';
      ctx.lineWidth = major ? 5 : 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * rIn, cy + Math.sin(ang) * rIn);
      ctx.lineTo(cx + Math.cos(ang) * (r - 18), cy + Math.sin(ang) * (r - 18));
      ctx.stroke();
    }

    // Weather sector labels along arc
    ctx.font = '700 20px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const item of LABELS) {
      const a = item.ang - Math.PI / 2;
      const tx = cx + Math.cos(a) * 145;
      const ty = cy + Math.sin(a) * 145;
      ctx.fillStyle = item.name === weatherLabel ? '#ffffff' : item.col;
      ctx.fillText(item.name, tx, ty);
    }

    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(226,192,134,0.78)';
    ctx.fillText('BAROMETER · hPa', cx, cy - 62);

    ctx.font = '700 28px Consolas, monospace';
    ctx.fillStyle = '#f2d9a8';
    ctx.fillText(`${Math.round(pressureHpa)}`, cx, cy + 124);
    ctx.font = '600 18px Consolas, monospace';
    ctx.fillStyle = '#5ac4ff';
    ctx.fillText(weatherLabel, cx, cy + 156);

    // Soft drop-shadow cast onto the recessed maritime dial by the physical 3D antique-bronze needle!
    const pNorm = Math.max(0, Math.min(1, (pressureHpa - 970) / 70));
    const nAng = -Math.PI * 0.78 + pNorm * Math.PI * 1.56 - Math.PI / 2;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(cx + 5 - Math.cos(nAng) * 30, cy + 7 - Math.sin(nAng) * 30);
    ctx.lineTo(cx + 5 + Math.cos(nAng) * 162, cy + 7 + Math.sin(nAng) * 162);
    ctx.stroke();
    ctx.restore();

    // Recessed bezel rim ambient occlusion shadow
    const rimGrad = ctx.createRadialGradient(cx, cy, r - 28, cx, cy, r);
    rimGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    rimGrad.addColorStop(1, 'rgba(0, 0, 0, 0.65)');
    ctx.fillStyle = rimGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    tex.needsUpdate = true;
  }

  return { texture: tex, redraw };
}

export function buildResoluteSittingDesk(textures) {
  const group = new THREE.Group();
  group.name = 'resolute-sitting-desk';

  // Real CC0 scanned photographic PBR materials (honed dark basalt granite + deep espresso black walnut!)
  const graniteMat = new THREE.MeshPhysicalMaterial({
    map: textures.granite.map,
    normalMap: textures.granite.normalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughnessMap: textures.granite.roughnessMap,
    color: 0x454a54,
    roughness: 0.44,
    metalness: 0.05,
    clearcoat: 0.24,
    clearcoatRoughness: 0.28,
  });

  const darkGraniteCarvedMat = new THREE.MeshPhysicalMaterial({
    map: textures.resolutePanel.map,
    normalMap: textures.resolutePanel.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: textures.resolutePanel.roughnessMap,
    roughness: 0.56,
    metalness: 0.06,
  });

  const woodTrimMat = new THREE.MeshPhysicalMaterial({
    map: textures.wood.map,
    normalMap: textures.wood.normalMap,
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughnessMap: textures.wood.roughnessMap,
    color: 0x483222,
    roughness: 0.46,
    metalness: 0.02,
    clearcoat: 0.14,
    clearcoatRoughness: 0.36,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0x82653c,
    metalness: 0.86,
    roughness: 0.36,
  });

  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0x3b424d,
    metalness: 0.86,
    roughness: 0.28,
  });

  // Subtle recessed titanium hairline inlay with restrained electric-blue micro-edge glow (realistic in daylight & night!)
  const electricBlueEmissive = new THREE.MeshStandardMaterial({
    color: 0x3d556e,
    metalness: 0.72,
    roughness: 0.34,
    emissive: new THREE.Color(0x0d7ce8),
    emissiveIntensity: 0.42,
  });

  // Soft radial ambient-occlusion contact-shadow texture grounding every desk object onto the basalt slab!
  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = 128;
  aoCanvas.height = 128;
  const aoCtx = aoCanvas.getContext('2d');
  const aoGrad = aoCtx.createRadialGradient(64, 64, 14, 64, 64, 62);
  aoGrad.addColorStop(0.0, 'rgba(0, 0, 0, 0.78)');
  aoGrad.addColorStop(0.52, 'rgba(0, 0, 0, 0.36)');
  aoGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  aoCtx.fillStyle = aoGrad;
  aoCtx.fillRect(0, 0, 128, 128);
  const deskContactAoTex = new THREE.CanvasTexture(aoCanvas);
  const deskContactAoMat = new THREE.MeshBasicMaterial({
    map: deskContactAoTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.88,
  });
  function addDeskContactAO(x, z, sx, sz) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz), deskContactAoMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, DESK_Y + 0.0012, z);
    group.add(m);
  }

  // =========================================================================
  // 1. FULL 3D RESOLUTE-STYLED BASE (Japanese Sitting Height: 0.42m total!)
  // =========================================================================
  const deskGroup = new THREE.Group();
  deskGroup.position.set(0, 0, DESK_Z);
  group.add(deskGroup);

  // Left & Right Carved Pedestal Cabinets (facing camera cleanly!)
  const pedW = 0.44, pedH = 0.34, pedD = 0.74;
  for (const side of [-1, 1]) {
    const px = side * 0.53;
    const ped = new THREE.Mesh(new THREE.BoxGeometry(pedW, pedH, pedD), graniteMat);
    ped.position.set(px, pedH * 0.5 + 0.028, 0);
    ped.castShadow = true;
    ped.receiveShadow = true;
    deskGroup.add(ped);

    // Stepped Resolute plinth base resting solidly on the black corporate carpet
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(pedW + 0.04, 0.036, pedD + 0.04), woodTrimMat);
    plinth.position.set(px, 0.018, 0);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    deskGroup.add(plinth);

    // Upper cornice molding directly under the mitered granite slab
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(pedW + 0.03, 0.024, pedD + 0.03), woodTrimMat);
    cornice.position.set(px, pedH + 0.028, 0);
    deskGroup.add(cornice);

    // Carved 3D Beveled Front Cabinet Drawers & Molding Panels facing the camera (+Z)
    for (let row = 0; row < 2; row++) {
      const dy = 0.115 + row * 0.155;
      const drawerFrame = new THREE.Mesh(createBeveledBox(pedW - 0.06, 0.125, 0.024, 0.004, 2), woodTrimMat);
      drawerFrame.position.set(px, dy, pedD * 0.5 + 0.008);
      drawerFrame.castShadow = true;
      drawerFrame.receiveShadow = true;
      deskGroup.add(drawerFrame);

      const drawerInset = new THREE.Mesh(createBeveledBox(pedW - 0.10, 0.092, 0.018, 0.003, 2), graniteMat);
      drawerInset.position.set(px, dy, pedD * 0.5 + 0.016);
      deskGroup.add(drawerInset);

      // Brushed antique-brass Resolute bail drawer handle
      const handleBar = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.085, 12), brassMat);
      handleBar.rotation.z = Math.PI / 2;
      handleBar.position.set(px, dy, pedD * 0.5 + 0.032);
      deskGroup.add(handleBar);
      for (const hx of [-0.036, 0.036]) {
        const post = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 8), brassMat);
        post.position.set(px + hx, dy, pedD * 0.5 + 0.025);
        deskGroup.add(post);
      }
    }

    // Side recessed architectural panels on outer flanks (-X and +X)
    const sidePanel = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.25, pedD - 0.12), woodTrimMat);
    sidePanel.position.set(px + side * (pedW * 0.5 + 0.004), 0.19, 0);
    deskGroup.add(sidePanel);
  }

  // Central Resolute-Styled Carved Modesty / Shield Panel spanning between the two pedestals!
  // Slightly recessed under the front overhang so sitting knees tuck comfortably, yet clearly visible to camera!
  const centerPanel = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.30, 0.038), darkGraniteCarvedMat);
  centerPanel.position.set(0, 0.20, 0.24);
  centerPanel.castShadow = true;
  centerPanel.receiveShadow = true;
  deskGroup.add(centerPanel);

  // Dark walnut architectural frame molding framing the central Resolute carved shield panel
  const frameTop = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.026, 0.055), woodTrimMat);
  frameTop.position.set(0, 0.355, 0.245);
  deskGroup.add(frameTop);
  const frameBot = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.026, 0.055), woodTrimMat);
  frameBot.position.set(0, 0.045, 0.245);
  deskGroup.add(frameBot);
  // Subtle recessed brass hairline accent across the Resolute center frieze
  const brassFrieze = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.008, 0.012), brassMat);
  brassFrieze.position.set(0, 0.365, 0.395);
  deskGroup.add(brassFrieze);

  // =========================================================================
  // 2. MITERED HONED GRANITE DESKTOP SLAB WITH RECESSED WATER TROUGH (Y = 0.42m)
  // =========================================================================
  // Build chamfered mitered granite slab in 4 interlocking beveled blocks framing the water trough!
  const slabY = DESK_Y - 0.024;
  const slabH = 0.048;
  const backSlab = new THREE.Mesh(createBeveledBox(1.56, slabH, 0.615, 0.005, 2), graniteMat);
  backSlab.position.set(0, slabY, -0.1025);
  backSlab.castShadow = true;
  backSlab.receiveShadow = true;
  deskGroup.add(backSlab);

  const frontLip = new THREE.Mesh(createBeveledBox(1.56, slabH, 0.052, 0.005, 2), graniteMat);
  frontLip.position.set(0, slabY, 0.390);
  frontLip.castShadow = true;
  frontLip.receiveShadow = true;
  deskGroup.add(frontLip);

  for (const side of [-1, 1]) {
    const cheek = new THREE.Mesh(createBeveledBox(0.26, slabH, 0.164, 0.005, 2), graniteMat);
    cheek.position.set(side * 0.65, slabY, 0.285);
    cheek.castShadow = true;
    cheek.receiveShadow = true;
    deskGroup.add(cheek);
  }

  // Recessed wet dark basalt riverbed floor inside the channel (Y = DESK_Y - 0.044)
  const riverbedMat = new THREE.MeshStandardMaterial({
    map: textures.granite.map,
    normalMap: textures.granite.normalMap,
    color: 0x262b33,
    roughness: 0.22,
    metalness: 0.08,
  });
  const riverbed = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.016, 0.170), riverbedMat);
  riverbed.position.set(0, DESK_Y - 0.048, 0.285);
  riverbed.receiveShadow = true;
  deskGroup.add(riverbed);

  // Brushed titanium trim framing the recessed water channel
  const rimThick = 0.008;
  const rimBack = new THREE.Mesh(new THREE.BoxGeometry(1.055, 0.006, rimThick), titaniumMat);
  rimBack.position.set(0, DESK_Y + 0.002, 0.205);
  const rimFront = new THREE.Mesh(new THREE.BoxGeometry(1.055, 0.006, rimThick), titaniumMat);
  rimFront.position.set(0, DESK_Y + 0.002, 0.365);
  const rimL = new THREE.Mesh(new THREE.BoxGeometry(rimThick, 0.006, 0.168), titaniumMat);
  rimL.position.set(-0.522, DESK_Y + 0.002, 0.285);
  const rimR = new THREE.Mesh(new THREE.BoxGeometry(rimThick, 0.006, 0.168), titaniumMat);
  rimR.position.set(0.522, DESK_Y + 0.002, 0.285);
  deskGroup.add(rimBack, rimFront, rimL, rimR);

  const interactiveGroup = new THREE.Group();
  interactiveGroup.position.set(0, 0, DESK_Z);
  group.add(interactiveGroup);

  // Subtle electric-blue ruler ticks along front edge of water trough
  for (let i = 0; i <= 10; i++) {
    const tx = -0.44 + (i / 10) * 0.88;
    const tick = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.002, i % 5 === 0 ? 0.016 : 0.010), electricBlueEmissive);
    tick.position.set(tx, DESK_Y + 0.0025, 0.382);
    interactiveGroup.add(tick);
  }

  // =========================================================================
  // 3. CENTRAL CARVED DAIS RING & RECESSED TITANIUM / BLUE HAIRLINE INLAYS
  // =========================================================================
  const daisRingInner = new THREE.Mesh(new THREE.RingGeometry(0.229, 0.234, 72), electricBlueEmissive);
  daisRingInner.rotation.x = -Math.PI / 2;
  daisRingInner.position.set(0, DESK_Y + 0.0018, -0.05);
  interactiveGroup.add(daisRingInner);

  const daisRingOuter = new THREE.Mesh(
    new THREE.RingGeometry(0.306, 0.309, 72),
    new THREE.MeshStandardMaterial({
      color: 0x485260,
      metalness: 0.80,
      roughness: 0.32,
      emissive: new THREE.Color(0x0a5cb8),
      emissiveIntensity: 0.18,
      transparent: true,
      opacity: 0.65,
    })
  );
  daisRingOuter.rotation.x = -Math.PI / 2;
  daisRingOuter.position.set(0, DESK_Y + 0.0018, -0.05);
  interactiveGroup.add(daisRingOuter);

  // =========================================================================
  // 4. FOUR TACTILE RIVER BASALT SELECTOR STONES + DRAGGABLE WEIR STONE
  // =========================================================================
  const stoneSpecs = [
    { id: 'cloth', label: '01 · HEMP VEIL', sublabel: 'GEOM VIDEO', local: [-0.43, 0.022, -0.15], seed: 1.4 },
    { id: 'ferro', label: '02 · FERROFLUID', sublabel: 'INKY SDF', local: [-0.50, 0.022, 0.08], seed: 3.1 },
    { id: 'prism', label: '03 · PRISM', sublabel: 'REFRACT', local: [0.50, 0.022, 0.08], seed: 5.2 },
    { id: 'incense', label: '04 · INCENSE', sublabel: 'VORTEX SMOKE', local: [0.43, 0.022, -0.15], seed: 7.7 },
  ];

  const stoneMeshes = [];
  const stonePadRings = [];
  for (let i = 0; i < stoneSpecs.length; i++) {
    const s = stoneSpecs[i];
    const sMat = new THREE.MeshPhysicalMaterial({
      map: textures.granite.map,
      normalMap: textures.granite.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: textures.granite.roughnessMap,
      color: 0x3b4048,
      roughness: 0.56,
      metalness: 0.04,
      clearcoat: 0.14,
      clearcoatRoughness: 0.42,
    });
    const mesh = new THREE.Mesh(createOrganicStoneGeometry(s.seed, 0.072, 0.036, 0.058), sMat);
    mesh.position.set(s.local[0], DESK_Y + s.local[1], DESK_Z + s.local[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = { kind: 'stone', index: i, ...s };
    group.add(mesh);
    stoneMeshes.push(mesh);
    // Soft grounded contact shadow beneath each tactile basalt river stone
    addDeskContactAO(s.local[0], DESK_Z + s.local[2], 0.19, 0.16);

    // Subtle recessed titanium + blue hairline ring inlaid around each stone pad
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.14, 0.56, 1.05),
      transparent: true,
      opacity: i === 0 ? 0.52 : 0.12,
    });
    const padRing = new THREE.Mesh(new THREE.RingGeometry(0.077, 0.080, 48), ringMat);
    padRing.rotation.x = -Math.PI / 2;
    padRing.position.set(s.local[0], DESK_Y + 0.0018, DESK_Z + s.local[2]);
    group.add(padRing);
    stonePadRings.push(padRing);
  }

  // Draggable Weir River Stone seated directly inside the calm recessed water channel!
  const weirStoneMat = new THREE.MeshPhysicalMaterial({
    map: textures.granite.map,
    normalMap: textures.granite.normalMap,
    color: 0x242830,
    roughness: 0.22,
    metalness: 0.06,
    clearcoat: 0.65,
    clearcoatRoughness: 0.14,
  });
  const weirStone = new THREE.Mesh(createOrganicStoneGeometry(9.4, 0.056, 0.042, 0.046), weirStoneMat);
  weirStone.position.set(0, DESK_Y - 0.004, WEIR_Z);
  weirStone.castShadow = true;
  weirStone.receiveShadow = true;
  weirStone.userData = { kind: 'weir' };
  group.add(weirStone);

  // =========================================================================
  // 5. INTERACTIVE 3D EXECUTIVE DESK CLOCK (Right-Rear of Desk)
  // =========================================================================
  const clockDial = createClockDialCanvas();
  clockDial.redraw(22.0, 0.0, 0.0);

  const clockGroup = new THREE.Group();
  clockGroup.position.set(0.56, DESK_Y + 0.068, DESK_Z - 0.27);
  clockGroup.rotation.set(-0.22, -0.34, 0);
  group.add(clockGroup);
  addDeskContactAO(0.56, DESK_Z - 0.27, 0.17, 0.13);

  const clockHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.072, 0.032, 40), titaniumMat);
  clockHousing.rotation.x = Math.PI / 2;
  clockHousing.castShadow = true;
  clockHousing.receiveShadow = true;
  clockHousing.userData = { kind: 'clock' };
  clockGroup.add(clockHousing);

  const clockStand = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.022, 0.056), titaniumMat);
  clockStand.position.set(0, -0.062, -0.006);
  clockStand.castShadow = true;
  clockGroup.add(clockStand);

  const clockFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.060, 40),
    new THREE.MeshStandardMaterial({
      map: clockDial.texture,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: clockDial.texture,
      emissiveIntensity: 0.42,
      roughness: 0.46,
      metalness: 0.08,
    })
  );
  clockFace.position.z = 0.0145;
  clockFace.receiveShadow = true;
  clockFace.userData = { kind: 'clock' };
  clockGroup.add(clockFace);

  // Machined 3D stepped titanium bezel ring framing the recessed enamel dial
  const clockBezelRing = new THREE.Mesh(new THREE.TorusGeometry(0.063, 0.0052, 14, 44), titaniumMat);
  clockBezelRing.position.z = 0.0175;
  clockGroup.add(clockBezelRing);

  // Physical 3D metallic horological hands hovering 3mm above the dial face!
  const steelHandMat = new THREE.MeshStandardMaterial({ color: 0xe6edf6, metalness: 0.92, roughness: 0.18 });
  const blueHandMat = new THREE.MeshStandardMaterial({
    color: 0x45b8ff,
    emissive: new THREE.Color(0x1b78d6),
    emissiveIntensity: 0.55,
    metalness: 0.65,
    roughness: 0.22,
  });
  const clockHourPivot = new THREE.Group();
  clockHourPivot.position.z = 0.0172;
  const clockHourBlade = new THREE.Mesh(new THREE.BoxGeometry(0.0036, 0.032, 0.0012), steelHandMat);
  clockHourBlade.position.y = 0.011;
  clockHourPivot.add(clockHourBlade);
  clockGroup.add(clockHourPivot);

  const clockMinPivot = new THREE.Group();
  clockMinPivot.position.z = 0.0184;
  const clockMinBlade = new THREE.Mesh(new THREE.BoxGeometry(0.0024, 0.046, 0.0011), blueHandMat);
  clockMinBlade.position.y = 0.017;
  clockMinPivot.add(clockMinBlade);
  clockGroup.add(clockMinPivot);

  const clockSecPivot = new THREE.Group();
  clockSecPivot.position.z = 0.0193;
  const clockSecBlade = new THREE.Mesh(new THREE.BoxGeometry(0.0011, 0.050, 0.0008), steelHandMat);
  clockSecBlade.position.y = 0.016;
  clockSecPivot.add(clockSecBlade);
  clockGroup.add(clockSecPivot);

  const clockCap = new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0044, 0.0048, 16), steelHandMat);
  clockCap.rotation.x = Math.PI / 2;
  clockCap.position.z = 0.0185;
  clockGroup.add(clockCap);

  // Curved domed sapphire crystal lens catching authentic specular highlights!
  const sapphireMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4f9ff,
    transparent: true,
    opacity: 0.22,
    roughness: 0.025,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    ior: 1.77,
    reflectivity: 0.96,
  });
  const domeGeo = new THREE.SphereGeometry(0.115, 28, 12, 0, Math.PI * 2, 0, 0.56);
  domeGeo.rotateX(Math.PI / 2);
  const clockGlass = new THREE.Mesh(domeGeo, sapphireMat);
  clockGlass.position.z = -0.079;
  clockGroup.add(clockGlass);

  // =========================================================================
  // 6. INTERACTIVE 3D BRASS & GUNMETAL DESK BAROMETER (Left-Rear of Desk!)
  // =========================================================================
  const baroDial = createBarometerDialCanvas();
  baroDial.redraw(1018, 'CLEAR', 0.0);

  const baroGroup = new THREE.Group();
  baroGroup.position.set(-0.56, DESK_Y + 0.068, DESK_Z - 0.27);
  baroGroup.rotation.set(-0.22, 0.34, 0);
  group.add(baroGroup);
  addDeskContactAO(-0.56, DESK_Z - 0.27, 0.17, 0.13);

  const baroBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.072, 0.032, 40), brassMat);
  baroBezel.rotation.x = Math.PI / 2;
  baroBezel.castShadow = true;
  baroBezel.receiveShadow = true;
  baroBezel.userData = { kind: 'barometer' };
  baroGroup.add(baroBezel);

  const baroStand = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.022, 0.056), woodTrimMat);
  baroStand.position.set(0, -0.062, -0.006);
  baroStand.castShadow = true;
  baroGroup.add(baroStand);

  const baroFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.060, 40),
    new THREE.MeshStandardMaterial({
      map: baroDial.texture,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: baroDial.texture,
      emissiveIntensity: 0.42,
      roughness: 0.48,
      metalness: 0.08,
    })
  );
  baroFace.position.z = 0.0145;
  baroFace.receiveShadow = true;
  baroFace.userData = { kind: 'barometer' };
  baroGroup.add(baroFace);

  const baroBezelRing = new THREE.Mesh(new THREE.TorusGeometry(0.063, 0.0054, 14, 44), brassMat);
  baroBezelRing.position.z = 0.0175;
  baroGroup.add(baroBezelRing);

  // Physical 3D tapered antique-bronze barometer needle + cap
  const baroNeedlePivot = new THREE.Group();
  baroNeedlePivot.position.z = 0.0180;
  const baroNeedleBlade = new THREE.Mesh(new THREE.BoxGeometry(0.0024, 0.048, 0.0012), brassMat);
  baroNeedleBlade.position.y = 0.015;
  baroNeedlePivot.add(baroNeedleBlade);
  baroGroup.add(baroNeedlePivot);

  const baroCap = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0048, 0.0048, 16), brassMat);
  baroCap.rotation.x = Math.PI / 2;
  baroCap.position.z = 0.0185;
  baroGroup.add(baroCap);

  const baroGlass = new THREE.Mesh(domeGeo, sapphireMat);
  baroGlass.position.z = -0.079;
  baroGroup.add(baroGlass);

  function updateInstruments(hourFloat, pressureHpa, timeSec) {
    const norm = ((hourFloat % 24) + 24) % 24;
    const hAngle = -((norm % 12) / 12) * Math.PI * 2;
    const mAngle = -(norm - Math.floor(norm)) * Math.PI * 2;
    const sAngle = -((timeSec % 60) / 60) * Math.PI * 2;
    clockHourPivot.rotation.z = hAngle;
    clockMinPivot.rotation.z = mAngle;
    clockSecPivot.rotation.z = sAngle;

    const pNorm = Math.max(0, Math.min(1, (pressureHpa - 970) / 70));
    baroNeedlePivot.rotation.z = -(-Math.PI * 0.78 + pNorm * Math.PI * 1.56);
  }

  // =========================================================================
  // 7. TAILORED DARK ZABUTON SITTING CUSHION IN FRONT OF THE DESK
  // =========================================================================
  const cushionMat = new THREE.MeshPhysicalMaterial({
    map: textures.cushion.map,
    normalMap: textures.cushion.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: textures.cushion.roughnessMap,
    color: 0x363b46,
    roughness: 0.88,
    sheen: 0.35,
    sheenRoughness: 0.75,
    sheenColor: new THREE.Color(0x3a4a66),
  });
  const zabuton = createZabutonMesh(0.56, 0.075, 0.52, cushionMat);
  zabuton.position.set(0, 0.036, DESK_Z + 0.72);
  zabuton.rotation.y = 0.04;
  group.add(zabuton);

  function setStaticVisible(visible) {
    deskGroup.visible = visible;
    zabuton.visible = visible;
  }

  // V10: Dynamically darken & gloss volcanic river selector stones when splashed by desk water!
  const stoneDryColors = stoneMeshes.map((m) => m.material.color.clone());
  const stoneDryRoughs = stoneMeshes.map((m) => m.material.roughness);
  function applySplashWetness(sampleWetness) {
    if (!sampleWetness) return;
    for (let i = 0; i < stoneMeshes.length; i++) {
      const m = stoneMeshes[i];
      const w = sampleWetness(m.position.x, m.position.z);
      const darkMul = 1.0 - w * 0.44;
      m.material.color.setRGB(
        stoneDryColors[i].r * darkMul,
        stoneDryColors[i].g * darkMul,
        stoneDryColors[i].b * darkMul
      );
      m.material.roughness = stoneDryRoughs[i] * (1.0 - w * 0.82) + 0.06 * w;
      if ('clearcoat' in m.material) {
        m.material.clearcoat = 0.08 + w * 0.85;
        m.material.clearcoatRoughness = 0.25 * (1.0 - w) + 0.04 * w;
      }
    }
  }

  const deskDepthProxyMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
  });

  let recessedDeskCore = null;

  function setDepthOnlyProxy() {
    // CRITICAL FOR 3DGS: Hide exact-surface desk & zabuton meshes so ZERO desktop/walnut/cup/notebook
    // Gaussian splats get depth-culled! Use one recessed inner core box seated 6cm below DESK_Y & 6cm
    // inside all desk walls to keep DoF focus sharp and occlude behind-desk objects cleanly.
    deskGroup.visible = false;
    zabuton.visible = false;
    if (!recessedDeskCore) {
      recessedDeskCore = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.44, 0.68), deskDepthProxyMat);
      recessedDeskCore.position.set(0, DESK_Y - 0.060 - 0.22, DESK_Z);
      recessedDeskCore.name = '3dgs-recessed-desk-depth-core';
      group.add(recessedDeskCore);
    }
    recessedDeskCore.visible = true;
  }

  return {
    group,
    stoneMeshes,
    stonePadRings,
    weirStone,
    clockGroup,
    clockDial,
    baroGroup,
    baroDial,
    cushionMat,
    setStaticVisible,
    setDepthOnlyProxy,
    updateInstruments,
    applySplashWetness,
  };
}

/**
 * Helper to create a plump, slightly tufted Japanese zabuton sitting cushion with soft pillow edges.
 */
export function createZabutonMesh(w, h, d, material) {
  const geo = new THREE.BoxGeometry(w, h, d, 14, 4, 14);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const nx = x / (w * 0.5);
    const nz = z / (d * 0.5);
    const edgeFalloff = Math.max(0, 1.0 - (nx * nx * 0.45 + nz * nz * 0.45));
    // Soft pillow dome + subtle center tuft dimple
    const r = Math.hypot(nx, nz);
    const tuft = -0.18 * Math.exp(-r * r * 14.0);
    const pinch = 0.45 + 0.55 * Math.pow(edgeFalloff, 0.55);
    y = y * pinch + (y > 0 ? tuft * h : 0);
    // Slightly soften square corners
    const cornerPull = 1.0 - 0.06 * Math.abs(nx * nz);
    pos.setXYZ(i, x * cornerPull, y, z * cornerPull);
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
