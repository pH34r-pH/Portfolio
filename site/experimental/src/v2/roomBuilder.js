/**
 * Complete 10x10 ft (3.05m x 3.05m x 2.85m) Japanese-Modern Executive Office Builder.
 *
 * Includes every architectural element:
 *  - Black medium-low-pile corporate carpet floor & dark acoustic walls/ceiling
 *  - Panoramic floor-to-ceiling front window with refractive exterior raindrop + nighttime tripod reflection shader
 *  - Right wall: Real-title executive bookcase + full-height 1/3-width frosted hallway glass with
 *    permanent bright 4800K hallway illumination & light spill + solid wood door (no door window)
 *  - Left side: Sculpted Japanese Black Pine bonsai on a low honed granite display table
 *  - Rear-left corner: Zen sand garden with stainless steel perimeter grate, raked sand, two rocks & glowing stone lantern
 *  - Rear lounge: Low dark-wood kotatsu with quilted futon blanket & sitting cushions
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { createZabutonMesh } from './deskBuilder.js';
import { createBeveledBox } from './geoUtils.js';

/**
 * Generates a realistic blurred corporate hallway depth texture seen through
 * the full-height acid-etched frosted glass window (no flat #FFFFFF clipping!).
 */
function createBlurredHallwayTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 1024;
  const ctx = c.getContext('2d');

  // Vertical soft 4800K architectural hallway ambient gradient
  const bg = ctx.createLinearGradient(0, 0, 0, 1024);
  bg.addColorStop(0.00, '#c8d6e6'); // bright ceiling plenum near troffers
  bg.addColorStop(0.20, '#b5c6da');
  bg.addColorStop(0.52, '#9eb2c8'); // mid corridor drywall bounce
  bg.addColorStop(0.78, '#7d90a6'); // lower corridor wall shadow
  bg.addColorStop(0.92, '#5a6878'); // baseboard / corridor carpet bounce
  bg.addColorStop(1.00, '#45505e');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 1024);

  // Softly blurred recessed LED ceiling troffers (creamy luminous pools, not solid white!)
  const drawSoftGlow = (x, y, rx, ry, inner, outer) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
    g.addColorStop(0.0, inner);
    g.addColorStop(0.55, outer);
    g.addColorStop(1.0, 'rgba(180,200,224,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawSoftGlow(256, 72, 230, 74, 'rgba(246,251,255,0.88)', 'rgba(218,232,248,0.34)');
  drawSoftGlow(110, 165, 130, 55, 'rgba(232,242,252,0.45)', 'rgba(195,212,232,0.12)');
  drawSoftGlow(405, 165, 130, 55, 'rgba(232,242,252,0.45)', 'rgba(195,212,232,0.12)');

  // Subtle blurred architectural depth: opposite corridor walnut doorframe & recessed alcove
  ctx.filter = 'blur(26px)';
  ctx.fillStyle = 'rgba(54, 62, 74, 0.34)';
  ctx.fillRect(62, 225, 145, 760);
  ctx.fillStyle = 'rgba(68, 76, 90, 0.24)';
  ctx.fillRect(326, 250, 130, 735);
  // Soft warm corridor wall sconce hint on far corridor wall
  ctx.fillStyle = 'rgba(255, 226, 188, 0.34)';
  ctx.beginPath();
  ctx.ellipse(264, 385, 58, 92, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.filter = 'none';

  // Delicate vertical frosted glass micro-streaks & edge mullion shadow vignette
  const edgeVig = ctx.createLinearGradient(0, 0, 512, 0);
  edgeVig.addColorStop(0.00, 'rgba(30, 38, 48, 0.28)');
  edgeVig.addColorStop(0.09, 'rgba(30, 38, 48, 0.0)');
  edgeVig.addColorStop(0.91, 'rgba(30, 38, 48, 0.0)');
  edgeVig.addColorStop(1.00, 'rgba(30, 38, 48, 0.28)');
  ctx.fillStyle = edgeVig;
  ctx.fillRect(0, 0, 512, 1024);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export const ROOM_W = 3.66; // 12 ft
export const ROOM_D = 3.66; // 12 ft
export const ROOM_H = 2.95; // 9.7 ft executive high-rise ceiling
const HALF_W = ROOM_W * 0.5;
const HALF_D = ROOM_D * 0.5;

const WINDOW_GLASS_VS = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldPos;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const WINDOW_GLASS_FS = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying vec3 vWorldPos;

uniform float uTime;
uniform float uNightVis;
uniform float uRainAmt;
uniform float uSnowAmt;
uniform float uFogAmt;
uniform int uCameraShape;
uniform float uRingLight;
uniform vec2 uReflShift;
uniform sampler2D uRefractTex;
uniform vec2 uResolution;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float sdBox2(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

float sdRoundBox2(vec2 p, vec2 b, float r) {
  return sdBox2(p, b - vec2(r)) - r;
}

float sdSeg2(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
  return length(pa - ba * h);
}

// Physically curved exterior raindrop lens offset (xy = refractive normal offset, z = droplet mask)
vec3 rainLayer(vec2 uv, float t, float scale, float speed) {
  vec2 aspect = vec2(2.1, 1.0);
  vec2 st = uv * scale * aspect;
  vec2 id = floor(st);
  st.y += t * speed * (0.45 + 0.55 * hash21(vec2(id.x, 11.7)));
  id = floor(st);
  vec2 gv = fract(st) - 0.5;
  float n = hash21(id);
  float dropX = (n - 0.5) * 0.54 + sin(st.y * 2.4 + n * 6.28) * 0.07;
  float dropY = -sin(t * speed * 1.35 + n * 6.28) * 0.20;
  vec2 p = gv - vec2(dropX, dropY);
  float d = length(p * vec2(1.0, 0.72));
  float drop = smoothstep(0.145, 0.055, d);
  // Tiny condensation beads left behind the sliding rivulet
  float trailY = fract(gv.y * 6.0) - 0.5;
  vec2 tp = vec2(gv.x - dropX, trailY * 0.22);
  float trail = smoothstep(0.065, 0.015, length(tp)) * smoothstep(dropY, 0.45, gv.y);
  float present = step(0.38, n);
  float mask = clamp(drop + trail * 0.55, 0.0, 1.0) * present;
  vec2 grad = (p * drop + tp * trail * 0.5) * present;
  return vec3(grad, mask);
}

void main() {
  vec3 col = vec3(0.0);
  float alpha = 0.03;

  // 1. Subtle architectural double-pane nighttime interior reflection + tripod camera/phone ghost
  if (uNightVis > 0.06) {
    float nv = smoothstep(0.06, 0.96, uNightVis);
    // Warm off-camera lamp diagonal sheen on left pane & cool hallway reflection on right pane (50Hz Tokyo AC shimmer!)
    float lampSheen = exp(-pow(vUv.x - 0.24, 2.0) * 8.0 - pow(vUv.y - 0.62, 2.0) * 7.0);
    float hallRefl = exp(-pow(vUv.x - 0.86, 2.0) * 14.0 - pow(vUv.y - 0.52, 2.0) * 2.4);
    float acBeat = 1.0 + 0.028 * sin(uTime * 11.4 + vUv.y * 4.0);
    col += vec3(0.36, 0.22, 0.10) * lampSheen * 0.14 * nv;
    col += vec3(0.55, 0.65, 0.80) * hallRefl * 0.12 * nv * acBeat;

    // Double-pane ghost reflection of the user's phone/camcorder on a slim carbon tripod
    vec2 baseP = (vUv - vec2(0.50 + uReflShift.x * 0.16, 0.56 + uReflShift.y * 0.12)) * vec2(2.4, 2.2);
    for (int pane = 0; pane < 2; pane++) {
      vec2 cp = baseP - (pane == 0 ? vec2(0.0) : vec2(0.011, -0.006));
      float pw = pane == 0 ? 1.0 : 0.30;

      // Slim tripod legs
      vec2 mount = vec2(0.0, -0.10);
      float dLegL = sdSeg2(cp, mount, vec2(-0.15, -0.52)) - 0.0032;
      float dLegC = sdSeg2(cp, mount, vec2( 0.00, -0.54)) - 0.0028;
      float dLegR = sdSeg2(cp, mount, vec2( 0.15, -0.52)) - 0.0032;
      float dHead = sdRoundBox2(cp - vec2(0.0, -0.082), vec2(0.026, 0.015), 0.005);
      float dTrip = min(min(dLegL, dLegR), min(dLegC, dHead));
      float tripRim = smoothstep(0.007, 0.001, abs(dTrip));
      vec3 rimCol = mix(vec3(0.35, 0.22, 0.12), vec3(0.20, 0.36, 0.56), smoothstep(-0.08, 0.08, cp.x));
      col += rimCol * tripRim * 0.14 * pw * nv;
      alpha += smoothstep(0.006, 0.0, dTrip) * 0.08 * pw * nv;

      float bodyMask = 0.0;
      float bodyEdge = 0.0;
      vec3 details = vec3(0.0);

      if (uCameraShape == 0) {
        // HD Camcorder
        float dBody = sdRoundBox2(cp - vec2(0.008, 0.004), vec2(0.075, 0.050), 0.011);
        float dLens = length(cp - vec2(0.012, 0.006)) - 0.032;
        float dLcd  = sdRoundBox2(cp - vec2(-0.095, 0.008), vec2(0.030, 0.025), 0.004);
        bodyMask = smoothstep(0.006, 0.0, min(dBody, dLcd));
        bodyEdge = smoothstep(0.006, 0.001, abs(dBody));
        details += vec3(0.18, 0.42, 0.72) * smoothstep(0.006, 0.001, abs(dLens)) * 0.34;
        float recLed = exp(-dot(cp - vec2(0.055, 0.032), cp - vec2(0.055, 0.032)) * 4500.0);
        details += vec3(1.2, 0.12, 0.08) * recLed * (0.55 + 0.45 * sin(uTime * 3.0)) * 0.55;
      } else if (uCameraShape == 1) {
        // Galaxy S26 Ultra
        float dPhone = sdRoundBox2(cp - vec2(0.0, 0.032), vec2(0.050, 0.098), 0.005);
        bodyMask = smoothstep(0.006, 0.0, dPhone);
        bodyEdge = smoothstep(0.006, 0.001, abs(dPhone));
        vec2 lenses[5];
        lenses[0] = vec2(-0.022, 0.096);
        lenses[1] = vec2(-0.022, 0.062);
        lenses[2] = vec2(-0.022, 0.028);
        lenses[3] = vec2( 0.010, 0.078);
        lenses[4] = vec2( 0.010, 0.044);
        for (int i = 0; i < 5; i++) {
          float rad = i < 3 ? 0.0115 : 0.0068;
          float dl = length(cp - lenses[i]) - rad;
          float glint = exp(-dot(cp - (lenses[i] + vec2(-0.002, 0.002)), cp - (lenses[i] + vec2(-0.002, 0.002))) * 16000.0);
          details += vec3(0.24, 0.42, 0.68) * smoothstep(0.0045, 0.0008, abs(dl)) * 0.36 + vec3(0.95, 0.78, 0.56) * glint * 0.48;
        }
      } else if (uCameraShape == 2) {
        // iPhone Pro
        float dPhone = sdRoundBox2(cp - vec2(0.0, 0.030), vec2(0.048, 0.094), 0.016);
        float dPlat  = sdRoundBox2(cp - vec2(-0.014, 0.078), vec2(0.026, 0.028), 0.006);
        bodyMask = smoothstep(0.006, 0.0, dPhone);
        bodyEdge = smoothstep(0.006, 0.001, abs(dPhone)) + smoothstep(0.004, 0.0008, abs(dPlat)) * 0.45;
        vec2 lenses[3];
        lenses[0] = vec2(-0.024, 0.090);
        lenses[1] = vec2(-0.024, 0.064);
        lenses[2] = vec2(-0.002, 0.077);
        for (int i = 0; i < 3; i++) {
          float dl = length(cp - lenses[i]) - 0.0105;
          details += vec3(0.26, 0.44, 0.68) * smoothstep(0.0045, 0.0008, abs(dl)) * 0.40;
        }
      } else {
        // Pixel Pro
        float dPhone = sdRoundBox2(cp - vec2(0.0, 0.030), vec2(0.048, 0.094), 0.014);
        float dVisor = sdRoundBox2(cp - vec2(0.0, 0.078), vec2(0.046, 0.016), 0.009);
        bodyMask = smoothstep(0.006, 0.0, dPhone);
        bodyEdge = smoothstep(0.006, 0.001, abs(dPhone));
        details += vec3(0.32, 0.38, 0.46) * smoothstep(0.004, 0.0005, abs(dVisor)) * 0.46;
        details += vec3(0.22, 0.46, 0.74) * (
          smoothstep(0.004, 0.0008, abs(length(cp - vec2(-0.016, 0.078)) - 0.008)) +
          smoothstep(0.004, 0.0008, abs(length(cp - vec2( 0.014, 0.078)) - 0.008))
        ) * 0.42;
      }

      col += (rimCol * bodyEdge * 0.24 + details * 0.42) * pw * nv;
      alpha += (bodyMask * 0.11 + bodyEdge * 0.16) * pw * nv;

      // V12 Glowing LED Ring Light double-pane reflection right around the camera/phone silhouette!
      if (uRingLight > 0.01) {
        vec2 ringCenter = (uCameraShape == 0) ? vec2(0.012, 0.008) : vec2(0.0, 0.064);
        float ringD = abs(length(cp - ringCenter) - 0.112);
        float ringCore = smoothstep(0.014, 0.003, ringD);
        float ringHalo = exp(-ringD * 22.0) * 0.36;
        vec3 ringCol = vec3(1.18, 1.12, 1.04) * (ringCore * 0.85 + ringHalo) * uRingLight * pw * (0.28 + 0.72 * nv);
        col += ringCol;
        alpha += (ringCore * 0.34 + ringHalo * 0.14) * uRingLight * pw * (0.35 + 0.65 * nv);
      }
    }
  } else if (uRingLight > 0.01) {
    // Even during daytime, a bright camera-mounted LED ring light casts a subtle ghost ring on double-pane glass!
    vec2 baseP = (vUv - vec2(0.50 + uReflShift.x * 0.16, 0.56 + uReflShift.y * 0.12)) * vec2(2.4, 2.2);
    vec2 ringCenter = (uCameraShape == 0) ? vec2(0.012, 0.008) : vec2(0.0, 0.064);
    float ringD = abs(length(baseP - ringCenter) - 0.112);
    float ringCore = smoothstep(0.014, 0.003, ringD);
    col += vec3(1.0, 0.96, 0.90) * ringCore * 0.24 * uRingLight;
    alpha += ringCore * 0.12 * uRingLight;
  }

  // 2. Hyperrealistic REFRACTIVE exterior raindrops & running rivulets distorting the live city lights!
  if (uRainAmt > 0.02) {
    vec3 r1 = rainLayer(vUv, uTime, 15.0, 0.26);
    vec3 r2 = rainLayer(vUv + vec2(0.37, 0.19), uTime, 27.0, 0.16);
    float dropMask = clamp(r1.z * 0.90 + r2.z * 0.68, 0.0, 1.0) * uRainAmt;
    if (dropMask > 0.01) {
      vec2 screenUv = gl_FragCoord.xy / max(uResolution, vec2(1.0));
      vec2 refrOff = (r1.xy * 0.16 + r2.xy * 0.11) * uRainAmt;
      vec3 refrCity = texture2D(uRefractTex, clamp(screenUv - refrOff, 0.002, 0.998)).rgb * 1.22;
      // Crisp micro-specular rim catchlight on lower curve of droplet
      float specRim = smoothstep(0.02, 0.11, -r1.y - r2.y * 0.6) * dropMask;
      vec3 dropCol = refrCity + vec3(0.85, 0.92, 1.0) * specRim * 0.65;
      col = mix(col, dropCol, dropMask);
      alpha = max(alpha, dropMask * 0.88);
    }
  }

  // 3. Edge frost condensation during Snow / subtle mist during Fog
  if (uSnowAmt > 0.02 || uFogAmt > 0.02) {
    float edgeDist = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
    float frostBand = smoothstep(0.14, 0.0, edgeDist) * (uSnowAmt * 0.55 + uFogAmt * 0.22);
    col += vec3(0.76, 0.86, 0.96) * frostBand * 0.45;
    alpha += frostBand * 0.32;
  }

  // 4. V10 Subtle Real-World Window Imperfections (faint skin-oil smudges, mineral water spots & squeegee streaks!)
  // Whisper-subtle straight-on; catches warm lamp glare & grazing Tokyo skyline light naturally!
  float palmSmudge1 = exp(-dot((vUv - vec2(0.31, 0.44)) * vec2(11.0, 15.0), (vUv - vec2(0.31, 0.44)) * vec2(11.0, 15.0)));
  float fingerSmudge2 = exp(-dot((vUv - vec2(0.67, 0.36)) * vec2(16.0, 19.0), (vUv - vec2(0.67, 0.36)) * vec2(16.0, 19.0)));
  float smGrain = 0.65 + 0.35 * sin(vUv.x * 165.0 + sin(vUv.y * 120.0) * 1.4) * cos(vUv.y * 140.0);
  // Subtle diagonal window-washer squeegee micro-streaks across upper glass
  float squeegee = pow(0.5 + 0.5 * sin((vUv.x * 2.4 + vUv.y * 0.9) * 38.0 + hash21(floor(vUv * 40.0)) * 0.35), 7.0) * 0.028;
  // Faint dried mineral water-spot rings near lower glazing sill (vUv.y < 0.18)
  vec2 spotCell = floor(vUv * vec2(42.0, 26.0));
  vec2 spotLocal = fract(vUv * vec2(42.0, 26.0)) - 0.5;
  float spotSeed = hash21(spotCell);
  float spotRing = smoothstep(0.24, 0.18, abs(length(spotLocal) - 0.22)) * step(0.84, spotSeed) * smoothstep(0.22, 0.03, vUv.y);
  float smudgeMask = (palmSmudge1 * 0.085 + fingerSmudge2 * 0.065) * smGrain + squeegee + spotRing * 0.055;
  vec3 smudgeTint = mix(vec3(0.68, 0.76, 0.86), vec3(0.92, 0.78, 0.64), smoothstep(0.65, 0.15, vUv.x));
  col += smudgeTint * smudgeMask * (0.28 + 0.55 * uNightVis);
  alpha += smudgeMask * 0.48;

  gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.76));
}
`;

/**
 * Builds a sculptural multi-branch Japanese Black Pine bonsai tree in a stoneware tray on a low granite plinth.
 */
function buildBonsaiDisplay(textures) {
  const bonsaiGroup = new THREE.Group();
  bonsaiGroup.position.set(-1.32, 0, -0.78);

  // Low honed granite display table (H = 0.28m) with beveled architectural edges
  const stoneMat = new THREE.MeshPhysicalMaterial({
    map: textures.granite.map,
    normalMap: textures.granite.normalMap,
    normalScale: new THREE.Vector2(0.38, 0.38),
    roughnessMap: textures.granite.roughnessMap,
    color: 0x8a8f98,
    roughness: 0.56,
    metalness: 0.04,
  });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x262b33, metalness: 0.85, roughness: 0.34 });

  const tableTop = new THREE.Mesh(createBeveledBox(0.52, 0.045, 0.44, 0.006, 2), stoneMat);
  tableTop.position.y = 0.26;
  tableTop.castShadow = true;
  tableTop.receiveShadow = true;
  bonsaiGroup.add(tableTop);

  for (const sx of [-0.21, 0.21]) {
    for (const sz of [-0.17, 0.17]) {
      const leg = new THREE.Mesh(createBeveledBox(0.036, 0.24, 0.036, 0.003, 1), steelMat);
      leg.position.set(sx, 0.12, sz);
      leg.castShadow = true;
      bonsaiGroup.add(leg);
    }
  }

  // Shallow dark glazed Tokoname stoneware bonsai pot with beveled rim & corner feet
  const potMat = new THREE.MeshPhysicalMaterial({
    color: 0x1d2128,
    roughness: 0.34,
    metalness: 0.06,
    clearcoat: 0.45,
    clearcoatRoughness: 0.24,
  });
  const pot = new THREE.Mesh(createBeveledBox(0.32, 0.064, 0.24, 0.007, 2), potMat);
  pot.position.y = 0.320;
  pot.castShadow = true;
  pot.receiveShadow = true;
  bonsaiGroup.add(pot);

  const potRim = new THREE.Mesh(createBeveledBox(0.338, 0.014, 0.258, 0.004, 2), potMat);
  potRim.position.y = 0.352;
  potRim.castShadow = true;
  bonsaiGroup.add(potRim);

  // Velvety dark green Kyoto moss soil mound
  const mossMat = new THREE.MeshStandardMaterial({ color: 0x22361c, roughness: 0.95, metalness: 0.0 });
  const soil = new THREE.Mesh(new THREE.SphereGeometry(0.145, 22, 12), mossMat);
  soil.scale.set(1.02, 0.18, 0.76);
  soil.position.y = 0.355;
  soil.receiveShadow = true;
  bonsaiGroup.add(soil);

  // Sinuous gnarled Japanese Black Pine trunk & primary + secondary branches (real CC0 pine_bark!)
  const barkMat = new THREE.MeshStandardMaterial({
    map: textures.bark.map,
    normalMap: textures.bark.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: textures.bark.roughnessMap,
    color: 0xb5a694,
    roughness: 0.90,
  });

  const branches = [
    {
      pts: [[0, 0.35, 0], [0.03, 0.44, 0.02], [-0.04, 0.55, -0.02], [0.02, 0.66, 0.01], [0.05, 0.75, -0.02]],
      r: 0.023,
    },
    {
      pts: [[-0.02, 0.50, 0.0], [-0.11, 0.53, 0.04], [-0.20, 0.57, 0.05]],
      r: 0.013,
    },
    {
      pts: [[0.01, 0.59, -0.01], [0.11, 0.62, -0.04], [0.19, 0.65, -0.02]],
      r: 0.011,
    },
    {
      pts: [[0.02, 0.67, 0.01], [-0.06, 0.72, -0.05], [-0.13, 0.76, -0.04]],
      r: 0.009,
    },
    // Secondary fine twigs supporting the needle clouds
    {
      pts: [[-0.12, 0.54, 0.04], [-0.17, 0.58, -0.02], [-0.22, 0.59, -0.01]],
      r: 0.006,
    },
    {
      pts: [[0.11, 0.62, -0.03], [0.15, 0.67, 0.03], [0.20, 0.67, 0.04]],
      r: 0.0055,
    },
    {
      pts: [[0.04, 0.73, -0.01], [0.02, 0.80, 0.01], [0.01, 0.84, -0.01]],
      r: 0.0065,
    },
  ];

  for (const b of branches) {
    const curve = new THREE.CatmullRomCurve3(b.pts.map((p) => new THREE.Vector3(...p)));
    const geo = new THREE.TubeGeometry(curve, 20, b.r, 10, false);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const ringIdx = Math.floor(i / 11);
      const t = ringIdx / 20;
      const center = curve.getPoint(Math.min(1, t));
      const taper = 1.0 - t * 0.62;
      pos.setXYZ(
        i,
        center.x + (pos.getX(i) - center.x) * taper,
        center.y + (pos.getY(i) - center.y) * taper,
        center.z + (pos.getZ(i) - center.z) * taper
      );
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, barkMat);
    mesh.castShadow = true;
    bonsaiGroup.add(mesh);
  }

  // V3 Alpha-Cutout Crossed Pine Needle Spray Cards (genuine feathery Japanese Black Pine silhouettes!)
  const pads = [
    { pos: [-0.20, 0.585, 0.04], rx: 0.125, ry: 0.034, rz: 0.095 },
    { pos: [ 0.19, 0.665,-0.01], rx: 0.118, ry: 0.032, rz: 0.088 },
    { pos: [-0.12, 0.775,-0.04], rx: 0.100, ry: 0.030, rz: 0.082 },
    { pos: [ 0.06, 0.785,-0.02], rx: 0.128, ry: 0.038, rz: 0.100 },
    { pos: [ 0.02, 0.845,-0.01], rx: 0.086, ry: 0.028, rz: 0.072 },
  ];

  // Build an organic slightly-cupped alpha card geometry for pine spray fans
  const cardGeo = new THREE.PlaneGeometry(0.082, 0.082, 2, 2);
  const cPos = cardGeo.attributes.position;
  for (let i = 0; i < cPos.count; i++) {
    const px = cPos.getX(i), py = cPos.getY(i);
    cPos.setZ(i, -(px * px + py * py) * 2.8);
  }
  cardGeo.computeVertexNormals();

  const needleMat = new THREE.MeshStandardMaterial({
    map: textures.bonsaiNeedles,
    alphaTest: 0.28,
    side: THREE.DoubleSide,
    roughness: 0.82,
    metalness: 0.0,
  });

  const perPad = 48; // 240 richly layered multi-angle needle spray cards!
  const needleInst = new THREE.InstancedMesh(cardGeo, needleMat, pads.length * perPad);
  needleInst.castShadow = true;
  needleInst.receiveShadow = true;
  const dummyB = new THREE.Object3D();
  const cBase = new THREE.Color();
  let bSeed = 8821;
  const bRand = () => {
    bSeed = (bSeed * 16807) % 2147483647;
    return (bSeed - 1) / 2147483646;
  };
  let bIdx = 0;
  for (const pad of pads) {
    for (let k = 0; k < perPad; k++) {
      const ang = bRand() * Math.PI * 2;
      const rad = Math.sqrt(bRand());
      const ox = Math.cos(ang) * pad.rx * rad;
      const oz = Math.sin(ang) * pad.rz * rad;
      const oy = (1.0 - rad * rad) * pad.ry * (0.25 + 0.90 * bRand());
      dummyB.position.set(pad.pos[0] + ox, pad.pos[1] + oy, pad.pos[2] + oz);
      // Fan cards naturally upward & outward like clipped Kyoto pine clouds
      dummyB.rotation.set(
        -0.55 + (bRand() - 0.5) * 1.15,
        bRand() * Math.PI * 2,
        (bRand() - 0.5) * 0.95
      );
      const sc = 0.72 + bRand() * 0.62;
      dummyB.scale.set(sc, sc, sc);
      dummyB.updateMatrix();
      needleInst.setMatrixAt(bIdx, dummyB.matrix);
      const sunTip = Math.max(0, Math.min(1, oy / Math.max(pad.ry, 0.01)));
      cBase.setRGB(
        0.58 + sunTip * 0.36 + bRand() * 0.08,
        0.72 + sunTip * 0.34 + bRand() * 0.08,
        0.54 + sunTip * 0.24 + bRand() * 0.06
      );
      needleInst.setColorAt(bIdx, cBase);
      bIdx++;
    }
  }
  needleInst.instanceMatrix.needsUpdate = true;
  if (needleInst.instanceColor) needleInst.instanceColor.needsUpdate = true;
  bonsaiGroup.add(needleInst);

  return bonsaiGroup;
}

/**
 * Builds the Rear-Left Corner Zen Sand Garden:
 *  - Brushed stainless steel perimeter grate border
 *  - Raked Shirakawa sand bed
 *  - Two natural sculpted volcanic rocks
 *  - Carved granite Stone Lantern (Kasuga / Yukimi tōrō) with warm glowing light!
 */
function buildZenSandGarden(textures) {
  const garden = new THREE.Group();
  const gx = -1.18;
  const gz = 1.04;
  const gw = 1.06;
  const gd = 1.32;
  garden.position.set(gx, 0, gz);

  // Raked white-grey Shirakawa zen sand plane (soft natural crushed-granite relief)
  const sandMat = new THREE.MeshStandardMaterial({
    map: textures.sand.map,
    normalMap: textures.sand.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: textures.sand.roughnessMap,
    color: 0xdad6cc,
    roughness: 0.94,
    metalness: 0.0,
  });
  const sandBed = new THREE.Mesh(new THREE.PlaneGeometry(gw - 0.10, gd - 0.10), sandMat);
  sandBed.rotation.x = -Math.PI / 2;
  sandBed.position.y = 0.0115;
  sandBed.receiveShadow = true;
  garden.add(sandBed);

  // Brushed Stainless Steel Grate bordering the entire Zen Sand Garden!
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xb8c0ca,
    metalness: 0.90,
    roughness: 0.28,
  });
  const darkRecessMat = new THREE.MeshStandardMaterial({ color: 0x090b0f, roughness: 0.9 });

  const borderW = 0.068;
  // Dark recessed drain trough under the stainless grate
  const recess = new THREE.Mesh(new THREE.BoxGeometry(gw + 0.02, 0.010, gd + 0.02), darkRecessMat);
  recess.position.y = 0.003;
  garden.add(recess);

  // Outer & inner stainless perimeter rails + slotted transverse grate bars
  const rails = [
    [0, 0.013, -gd * 0.5, gw + 0.02, 0.010, 0.014],
    [0, 0.013,  gd * 0.5, gw + 0.02, 0.010, 0.014],
    [-gw * 0.5, 0.013, 0, 0.014, 0.010, gd + 0.02],
    [ gw * 0.5, 0.013, 0, 0.014, 0.010, gd + 0.02],
    [0, 0.013, -(gd * 0.5 - borderW), gw - borderW * 2 + 0.014, 0.010, 0.012],
    [0, 0.013,  (gd * 0.5 - borderW), gw - borderW * 2 + 0.014, 0.010, 0.012],
    [-(gw * 0.5 - borderW), 0.013, 0, 0.012, 0.010, gd - borderW * 2 + 0.014],
    [ (gw * 0.5 - borderW), 0.013, 0, 0.012, 0.010, gd - borderW * 2 + 0.014],
  ];
  for (const [rx, ry, rz, sx, sy, sz] of rails) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), steelMat);
    m.position.set(rx, ry, rz);
    m.receiveShadow = true;
    garden.add(m);
  }

  // Stainless steel grate slats along all four borders
  const slatGeoZ = new THREE.BoxGeometry(0.006, 0.009, borderW - 0.006);
  const slatGeoX = new THREE.BoxGeometry(borderW - 0.006, 0.009, 0.006);
  const nX = 24, nZ = 30;
  for (let i = 0; i <= nX; i++) {
    const px = -gw * 0.5 + (i / nX) * gw;
    for (const sideZ of [-1, 1]) {
      const s = new THREE.Mesh(slatGeoZ, steelMat);
      s.position.set(px, 0.013, sideZ * (gd * 0.5 - borderW * 0.5));
      garden.add(s);
    }
  }
  for (let i = 0; i <= nZ; i++) {
    const pz = -gd * 0.5 + (i / nZ) * gd;
    for (const sideX of [-1, 1]) {
      const s = new THREE.Mesh(slatGeoX, steelMat);
      s.position.set(sideX * (gw * 0.5 - borderW * 0.5), 0.013, pz);
      garden.add(s);
    }
  }

  // Two sculptural volcanic garden rocks seated in the concentric sand rings
  const rockMat = new THREE.MeshStandardMaterial({
    map: textures.granite.map,
    normalMap: textures.granite.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    color: 0x3b4048,
    roughness: 0.78,
  });

  const makeGardenRock = (seed, sx, sy, sz) => {
    // Indexed SphereGeometry ensures smooth weathered stone normals (no flat low-poly facets!)
    const g = new THREE.SphereGeometry(1, 32, 22);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const d = 1.0
        + 0.14 * Math.sin(x * 3.4 + seed) * Math.cos(z * 3.1 - seed)
        + 0.08 * Math.sin(y * 4.5 + x * 2.2 + seed)
        + 0.04 * Math.cos(z * 6.0 - y * 5.0);
      p.setXYZ(i, x * sx * d, Math.max(-sy * 0.25, y * sy * d), z * sz * d);
    }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, rockMat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  };

  const rock1 = makeGardenRock(2.3, 0.135, 0.105, 0.110);
  rock1.position.set(-0.14, 0.048, -0.18);
  rock1.rotation.y = 0.6;
  garden.add(rock1);

  const rock2 = makeGardenRock(6.1, 0.100, 0.072, 0.088);
  rock2.position.set(0.14, 0.036, 0.06);
  rock2.rotation.y = -0.9;
  garden.add(rock2);

  // Carved Granite Japanese Stone Lantern (Tōrō) — V3 Smooth LatheGeometry Profile!
  const lanternMat = new THREE.MeshStandardMaterial({
    map: textures.granite.map,
    normalMap: textures.granite.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: textures.granite.roughnessMap,
    color: 0x8a8d92,
    roughness: 0.88,
  });
  const lantern = new THREE.Group();
  lantern.position.set(-0.18, 0.008, 0.22);

  // Smooth carved stone pedestal + lotus column + chūdai firebox platform via LatheGeometry
  const baseProfile = [
    new THREE.Vector2(0.001, 0.000),
    new THREE.Vector2(0.108, 0.000),
    new THREE.Vector2(0.104, 0.022),
    new THREE.Vector2(0.088, 0.044),
    new THREE.Vector2(0.068, 0.060),
    new THREE.Vector2(0.050, 0.078),
    new THREE.Vector2(0.044, 0.140),
    new THREE.Vector2(0.040, 0.215),
    new THREE.Vector2(0.048, 0.258),
    new THREE.Vector2(0.078, 0.285),
    new THREE.Vector2(0.098, 0.305),
    new THREE.Vector2(0.096, 0.326),
    new THREE.Vector2(0.062, 0.328),
    new THREE.Vector2(0.001, 0.328),
  ];
  const baseLathe = new THREE.Mesh(new THREE.LatheGeometry(baseProfile, 24), lanternMat);
  baseLathe.castShadow = true;
  baseLathe.receiveShadow = true;
  lantern.add(baseLathe);

  // Warm handmade washi-paper glowing core inside carved firebox pillars (calibrated for AgX!)
  const glowCore = new THREE.Mesh(
    new THREE.CylinderGeometry(0.043, 0.043, 0.092, 16),
    new THREE.MeshStandardMaterial({
      color: 0xffd29a,
      emissive: new THREE.Color(1.45, 0.86, 0.34),
      emissiveIntensity: 1.0,
      roughness: 0.85,
    })
  );
  glowCore.position.y = 0.376;
  lantern.add(glowCore);

  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const pillar = new THREE.Mesh(createBeveledBox(0.015, 0.104, 0.015, 0.002, 1), lanternMat);
    pillar.position.set(Math.cos(a) * 0.058, 0.378, Math.sin(a) * 0.058);
    pillar.rotation.y = -a;
    pillar.castShadow = true;
    lantern.add(pillar);
  }

  // Sweeping upturned pagoda eaves (kasa) + lotus bud finial (hōju) via LatheGeometry
  const roofProfile = [
    new THREE.Vector2(0.001, 0.424),
    new THREE.Vector2(0.072, 0.424),
    new THREE.Vector2(0.148, 0.432),
    new THREE.Vector2(0.156, 0.442),
    new THREE.Vector2(0.122, 0.464),
    new THREE.Vector2(0.074, 0.492),
    new THREE.Vector2(0.036, 0.512),
    new THREE.Vector2(0.022, 0.520),
    new THREE.Vector2(0.026, 0.534),
    new THREE.Vector2(0.018, 0.552),
    new THREE.Vector2(0.001, 0.566),
  ];
  const roofLathe = new THREE.Mesh(new THREE.LatheGeometry(roofProfile, 24), lanternMat);
  roofLathe.castShadow = true;
  roofLathe.receiveShadow = true;
  lantern.add(roofLathe);

  const lanternLight = new THREE.PointLight(0xffaa55, 0.95, 2.2, 2.0);
  lanternLight.position.set(0, 0.38, 0);
  lantern.add(lanternLight);

  garden.add(lantern);

  return { garden, lanternLight };
}

/**
 * Builds the Right-Wall Floor-to-Ceiling Executive Bookcase populated with ~90 individually
 * sized 3D books UV-mapped to our 2K real-title spine atlas!
 */
function buildRealBookcase(textures) {
  const bc = new THREE.Group();
  bc.position.set(HALF_W - 0.17, 0, -1.12);
  bc.rotation.y = -Math.PI / 2; // Faces into the room (-X)

  const woodMat = new THREE.MeshPhysicalMaterial({
    map: textures.wood.map,
    normalMap: textures.wood.normalMap,
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughnessMap: textures.wood.roughnessMap,
    color: 0x543c2c,
    roughness: 0.48,
    metalness: 0.02,
    clearcoat: 0.12,
    clearcoatRoughness: 0.40,
  });

  const bcW = 1.12, bcH = 2.48, bcD = 0.30;
  // Back panel + beveled side uprights + shelves
  const back = new THREE.Mesh(new THREE.BoxGeometry(bcW, bcH, 0.022), woodMat);
  back.position.set(0, bcH * 0.5, -bcD * 0.5 + 0.011);
  back.receiveShadow = true;
  bc.add(back);

  const sideGeo = createBeveledBox(0.036, bcH, bcD, 0.004, 2);
  for (const sx of [-bcW * 0.5 + 0.018, bcW * 0.5 - 0.018]) {
    const side = new THREE.Mesh(sideGeo, woodMat);
    side.position.set(sx, bcH * 0.5, 0);
    side.castShadow = true;
    side.receiveShadow = true;
    bc.add(side);
  }

  // 7 horizontal beveled shelves (forming 6 rich book bays!)
  const shelfYs = [0.05, 0.45, 0.85, 1.25, 1.65, 2.05, 2.46];
  const shelfGeo = createBeveledBox(bcW - 0.04, 0.028, bcD, 0.004, 2);
  for (const sy of shelfYs) {
    const sh = new THREE.Mesh(shelfGeo, woodMat);
    sh.position.set(0, sy, 0);
    sh.castShadow = true;
    sh.receiveShadow = true;
    bc.add(sh);
  }

  // Subtle warm shelf LED strips tucked under upper shelves
  const ledMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 0.98, 0.58) });
  for (let i = 1; i < shelfYs.length; i++) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(bcW - 0.09, 0.006, 0.008), ledMat);
    strip.position.set(0, shelfYs[i] - 0.017, bcD * 0.38);
    bc.add(strip);
  }

  // Populate all 6 shelves with 3D books referencing the 24 real titles in books_albedo.webp!
  const spineBaseMat = new THREE.MeshStandardMaterial({
    map: textures.books.map,
    normalMap: textures.books.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: textures.books.roughnessMap,
    roughness: 0.72,
    metalness: 0.08,
  });
  const pagesMat = new THREE.MeshStandardMaterial({ color: 0xbdb5a2, roughness: 0.92 });
  const coverPalette = [0x1c222e, 0x2a231c, 0x361a1a, 0x1d2e28, 0x26242c, 0x2d2820].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.78 })
  );

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  let titleIdx = 0;
  for (let row = 0; row < 6; row++) {
    const baseY = shelfYs[row] + 0.014;
    let curX = -bcW * 0.5 + 0.052;
    const maxX = bcW * 0.5 - 0.055;
    while (curX < maxX - 0.045) {
      // Occasional curated gap for breathing room / small art book stack
      if (rand() > 0.91 && curX > -0.25 && curX < 0.25) {
        curX += 0.055;
        continue;
      }
      const bw = 0.032 + rand() * 0.022;
      const bh = 0.235 + rand() * 0.088;
      const bd = 0.175 + rand() * 0.055;
      const slightTilt = (rand() - .5) * .046;
      const c = Math.cos(slightTilt), a = Math.abs(Math.sin(slightTilt));
      const width = bw*c + bh*a;
      if (row===1 && curX < .143 && curX+width > -.143) curX=.143;
      if (row===2 && curX < .425 && curX+width > .095) curX=.425;
      if (curX + width > maxX) break;

      const col = titleIdx % 12;
      const atlasRow = Math.floor((titleIdx % 24) / 12);
      titleIdx++;

      // Create box with spine (+Z face) UV-mapped cleanly to one exact title cell in the 12x2 atlas!
      const geo = new THREE.BoxGeometry(bw, bh, bd);
      const uv = geo.attributes.uv;
      const u0 = col / 12.0 + 0.002;
      const u1 = (col + 1) / 12.0 - 0.002;
      const v0 = atlasRow === 0 ? 0.504 : 0.004;
      const v1 = atlasRow === 0 ? 0.996 : 0.496;
      // BoxGeometry face 4 (+Z, vertices 16..19) is the visible spine facing into the room!
      uv.setXY(16, u0, v1);
      uv.setXY(17, u1, v1);
      uv.setXY(18, u0, v0);
      uv.setXY(19, u1, v0);
      uv.needsUpdate = true;

      const coverMat = coverPalette[titleIdx % coverPalette.length];
      // BoxGeometry faces: 0=+X(cover), 1=-X(cover), 2=+Y(pages), 3=-Y(pages), 4=+Z(spine!), 5=-Z(pages)
      const mats = [coverMat, coverMat, pagesMat, pagesMat, spineBaseMat, pagesMat];
      const book = new THREE.Mesh(geo, mats);

      book.position.set(curX + width * 0.5, baseY + (bh*c + bw*a) * 0.5, bcD * 0.5 - bd * 0.5 - 0.015 - rand() * 0.018);
      book.rotation.z = slightTilt;
      book.castShadow = true;
      book.receiveShadow = true;
      bc.add(book);

      curX += width + .001;
    }
  }

  // Reserve the same footprints as the baked bookends. At reading
  // distance the silhouetted brass and the lip of the vase need real depth.
  function accent(geo, mat, x, y, z) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    bc.add(m);
    return m;
  }
  const bronze = new THREE.MeshStandardMaterial({ color: 0xb28248, roughness: .32, metalness: .82 });
  const base = shelfYs[1] + .014;
  accent(createBeveledBox(.175,.026,.108,.004,2), woodMat, 0,base+.013,.042);
  accent(new THREE.CylinderGeometry(.009,.012,.042,24), bronze, 0,base+.047,.042);
  accent(new THREE.TorusGeometry(.078,.011,14,72), bronze, 0,base+.145,.042);
  const stack = shelfYs[2] + .014;
  for (let i = 0; i < 3; i++) {
    const w=.259-i*.012, height=stack+.032*i, x=.252+i*.006;
    const cover=coverPalette[(i+1)*2-1];
    accent(createBeveledBox(w,.032,.186,.002,2), cover, x,height+.016,.031);
    // A small recessed page block between the covers.
    accent(new THREE.BoxGeometry(w-.014,.023,.001), pagesMat, x,height+.016,.1245);
  }
  const profile = [[0,0],[.035,0],[.037,.005],[.037,.012],[.05,.03],[.055,.062],
    [.048,.088],[.027,.113],[.023,.128],[.026,.134],[.025,.138],[.021,.138],[.019,.129],[.022,.114],[0,.065]];
  const glaze = new THREE.MeshPhysicalMaterial({ color: 0x436760, roughness: .38, clearcoat: .34, clearcoatRoughness:.13 });
  accent(new THREE.LatheGeometry(profile.map(([x,y])=>new THREE.Vector2(x,y)),44), glaze,.265,stack+.096,.042);

  // One batch for each material instead of six draw calls per book.
  const batches = new Map();
  for (const book of [...bc.children]) {
    if (!Array.isArray(book.material)) continue;
    book.updateMatrix();
    const g = book.geometry.toNonIndexed().applyMatrix4(book.matrix);
    for (const face of g.groups) {
      const mat = book.material[face.materialIndex];
      if (!batches.has(mat)) batches.set(mat, { position: [], normal: [], uv: [] });
      const batch = batches.get(mat);
      for (const key of Object.keys(batch)) {
        const { array, itemSize } = g.attributes[key];
        batch[key].push(...array.subarray(face.start*itemSize,(face.start+face.count)*itemSize));
      }
    }
    bc.remove(book);
    g.dispose();
    book.geometry.dispose();
  }
  for (const [material, batch] of batches) {
    const geo = new THREE.BufferGeometry();
    for (const [key, data] of Object.entries(batch)) {
      geo.setAttribute(key, new THREE.Float32BufferAttribute(data, key === 'uv' ? 2 : 3));
    }
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = mesh.receiveShadow = true;
    bc.add(mesh);
  }
  return bc;
}

/**
 * Builds the Rear Japanese Kotatsu Lounge Table + Quilted Futon + 3 Sitting Cushions.
 */
function buildKotatsuLounge(textures, cushionMat) {
  const kot = new THREE.Group();
  // Spacious rear-right lounge zone in the 12x12 ft office!
  kot.position.set(0.72, 0, 1.12);

  const woodMat = new THREE.MeshPhysicalMaterial({
    map: textures.wood.map,
    normalMap: textures.wood.normalMap,
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughnessMap: textures.wood.roughnessMap,
    color: 0x4e3728,
    roughness: 0.50,
    metalness: 0.02,
    clearcoat: 0.12,
    clearcoatRoughness: 0.40,
  });

  // Low dark walnut beveled tabletop (H = 0.34m)
  const top = new THREE.Mesh(createBeveledBox(0.66, 0.034, 0.66, 0.008, 3), woodMat);
  top.position.y = 0.33;
  top.castShadow = true;
  top.receiveShadow = true;
  kot.add(top);

  // Draped quilted kotatsu-buton blanket flowing from table edge onto the black carpet
  const quiltGeo = new THREE.CylinderGeometry(0.38, 0.54, 0.31, 4, 5, true);
  quiltGeo.rotateY(Math.PI / 4);
  const qPos = quiltGeo.attributes.position;
  for (let i = 0; i < qPos.count; i++) {
    const x = qPos.getX(i), y = qPos.getY(i), z = qPos.getZ(i);
    const wave = 1.0 + 0.05 * Math.sin(Math.atan2(z, x) * 8.0) * (0.5 - y / 0.31);
    qPos.setXYZ(i, x * wave, y, z * wave);
  }
  quiltGeo.computeVertexNormals();
  const quilt = new THREE.Mesh(quiltGeo, cushionMat);
  quilt.position.y = 0.158;
  quilt.castShadow = true;
  quilt.receiveShadow = true;
  kot.add(quilt);

  // Subtle warm amber heater glow underneath the kotatsu
  const kotGlow = new THREE.PointLight(0xff7d3a, 0.30, 1.2, 2.0);
  kotGlow.position.set(0, 0.14, 0);
  kot.add(kotGlow);

  // Three sitting cushions arranged around the kotatsu
  const cushionLocs = [
    [-0.56, 0.032, 0.0, 0.12],
    [ 0.02, 0.032, -0.54, 0.05],
    [ 0.54, 0.032, 0.04, -0.10],
  ];
  for (const [cx, cy, cz, ry] of cushionLocs) {
    const z = createZabutonMesh(0.42, 0.062, 0.40, cushionMat);
    z.position.set(cx, cy, cz);
    z.rotation.y = ry;
    kot.add(z);
  }

  return kot;
}

export function buildExecutiveOfficeRoom(textures, cushionMat, refractTex, initialResolution) {
  const room = new THREE.Group();
  room.name = 'executive-office-10x10';

  // =========================================================================
  // 1. FLOOR: Black subtle-texture medium-low-pile corporate carpet (real CC0 wool_boucle!)
  // =========================================================================
  const carpetMat = new THREE.MeshPhysicalMaterial({
    map: textures.carpet.map,
    normalMap: textures.carpet.normalMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughnessMap: textures.carpet.roughnessMap,
    color: 0x1e2128,
    roughness: 0.94,
    metalness: 0.0,
    sheen: 0.22,
    sheenRoughness: 0.85,
    sheenColor: new THREE.Color(0x282d38),
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_D), carpetMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  room.add(floor);

  // Dark matte tactile plaster architectural walls & acoustic ceiling (real CC0 grey_plaster_02!)
  const wallMat = new THREE.MeshStandardMaterial({
    map: textures.wall.map,
    normalMap: textures.wall.normalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughnessMap: textures.wall.roughnessMap,
    color: 0x262a33,
    roughness: 0.92,
    metalness: 0.02,
  });
  const ceilingMat = new THREE.MeshStandardMaterial({
    map: textures.wall.map,
    normalMap: textures.wall.normalMap,
    normalScale: new THREE.Vector2(0.18, 0.18),
    color: 0x1a1e26,
    roughness: 0.94,
    metalness: 0.02,
  });
  const frameMetalMat = new THREE.MeshStandardMaterial({
    color: 0x20252d,
    metalness: 0.84,
    roughness: 0.30,
  });
  const brightAlumMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4b2,
    metalness: 0.88,
    roughness: 0.26,
  });

  // Left Wall (-X)
  const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_D, ROOM_H), wallMat);
  leftWall.position.set(-HALF_W, ROOM_H * 0.5, 0);
  leftWall.rotation.y = Math.PI / 2;
  leftWall.receiveShadow = true;
  room.add(leftWall);

  // Rear Wall (+Z)
  const rearWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_H), wallMat);
  rearWall.position.set(0, ROOM_H * 0.5, HALF_D);
  rearWall.rotation.y = Math.PI;
  rearWall.receiveShadow = true;
  room.add(rearWall);

  // Ceiling (+Y)
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_D), ceilingMat);
  ceiling.position.set(0, ROOM_H, 0);
  ceiling.rotation.x = Math.PI / 2;
  room.add(ceiling);

  // Sleek dark architectural baseboard trim along left & rear walls
  const baseL = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.09, ROOM_D), frameMetalMat);
  baseL.position.set(-HALF_W + 0.01, 0.045, 0);
  const baseB = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W, 0.09, 0.02), frameMetalMat);
  baseB.position.set(0, 0.045, HALF_D - 0.01);
  room.add(baseL, baseB);

  // Subtle recessed architectural ceiling coves (warm dim ambient light strips)
  const coveMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.05, 0.78, 0.48) });
  for (const cx of [-0.92, 0.92]) {
    const cove = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.015, 2.2), coveMat);
    cove.position.set(cx, ROOM_H - 0.012, 0.0);
    room.add(cove);
  }

  // =========================================================================
  // 2. FRONT WALL (-Z): Floor-to-Ceiling High-Rise Panoramic Curtain-Wall Window
  // =========================================================================
  // Deep brushed dark-steel beveled window sill & header transom
  const winSill = new THREE.Mesh(createBeveledBox(ROOM_W, 0.09, 0.14, 0.005, 2), frameMetalMat);
  winSill.position.set(0, 0.045, -HALF_D + 0.03);
  winSill.receiveShadow = true;
  const winHeader = new THREE.Mesh(createBeveledBox(ROOM_W, 0.12, 0.14, 0.005, 2), frameMetalMat);
  winHeader.position.set(0, ROOM_H - 0.06, -HALF_D + 0.03);
  room.add(winSill, winHeader);

  // Clean structural beveled vertical mullions framing the wide center glass pane (never bisecting center!)
  const mullionGeo = createBeveledBox(0.062, ROOM_H, 0.11, 0.004, 2);
  for (const mx of [-HALF_W + 0.04, -1.16, 1.16, HALF_W - 0.04]) {
    const mullion = new THREE.Mesh(mullionGeo, frameMetalMat);
    mullion.position.set(mx, ROOM_H * 0.5, -HALF_D + 0.02);
    mullion.castShadow = true;
    room.add(mullion);
  }

  // Physical Glass Pane with Raindrops/Rivulets + Double-Pane Nighttime Tripod Reflection!
  const windowGlassUniforms = {
    uTime: { value: 0 },
    uNightVis: { value: 1.0 },
    uRainAmt: { value: 0.0 },
    uSnowAmt: { value: 0.0 },
    uFogAmt: { value: 0.0 },
    uCameraShape: { value: 0 },
    uRingLight: { value: 0.0 },
    uReflShift: { value: new THREE.Vector2(0, 0) },
    uRefractTex: { value: refractTex },
    uResolution: { value: initialResolution.clone() },
  };
  const windowGlassMat = new THREE.ShaderMaterial({
    vertexShader: WINDOW_GLASS_VS,
    fragmentShader: WINDOW_GLASS_FS,
    uniforms: windowGlassUniforms,
    transparent: true,
    depthWrite: false,
  });
  const windowGlass = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W - 0.08, ROOM_H - 0.18), windowGlassMat);
  windowGlass.position.set(0, ROOM_H * 0.5, -HALF_D + 0.005);
  windowGlass.renderOrder = 12;
  room.add(windowGlass);

  // =========================================================================
  // 3. RIGHT WALL (+X = +1.83m): Bookcase + 1/3-Width Frosted Hallway Window + Solid Wood Door
  // =========================================================================
  // Front right wall section behind the bookcase (Z from -1.83 to -0.42, width 1.42m)
  const rWallFront = new THREE.Mesh(new THREE.PlaneGeometry(1.42, ROOM_H), wallMat);
  rWallFront.position.set(HALF_W, ROOM_H * 0.5, -1.12);
  rWallFront.rotation.y = -Math.PI / 2;
  rWallFront.receiveShadow = true;
  room.add(rWallFront);

  // Narrow drywall pier between frosted hallway window (+0.80) and door frame (+0.93)
  const rWallPier = new THREE.Mesh(new THREE.PlaneGeometry(0.16, ROOM_H), wallMat);
  rWallPier.position.set(HALF_W, ROOM_H * 0.5, 0.87);
  rWallPier.rotation.y = -Math.PI / 2;
  rWallPier.receiveShadow = true;
  room.add(rWallPier);

  // FULL-HEIGHT 1/3 WALL-WIDTH FROSTED HALLWAY WINDOW (Z from -0.42 to +0.80 -> 1.22m = 1/3 of 3.66m!)
  const hallZCenter = 0.19;
  const hallW = 1.22;

  // V3 Creamy Luminous Blurred Corporate Hallway Alcove (fully sealed 3D recess so ZERO sky leaks!)
  const blurredHallTex = createBlurredHallwayTexture();
  const hallAlcoveMat = new THREE.MeshBasicMaterial({
    map: blurredHallTex,
    color: new THREE.Color(1.45, 1.52, 1.62),
  });
  const hallBackPlane = new THREE.Mesh(new THREE.PlaneGeometry(hallW + 0.10, ROOM_H + 0.06), hallAlcoveMat);
  hallBackPlane.position.set(HALF_W + 0.32, ROOM_H * 0.5, hallZCenter);
  hallBackPlane.rotation.y = -Math.PI / 2;
  room.add(hallBackPlane);

  // Seal top, bottom, and side returns of the hallway alcove cleanly
  const hallReturnMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.68, 0.76, 0.88) });
  const hallReturnGeo = new THREE.PlaneGeometry(0.36, ROOM_H + 0.06);
  const hallSideL = new THREE.Mesh(hallReturnGeo, hallReturnMat);
  hallSideL.position.set(HALF_W + 0.16, ROOM_H * 0.5, hallZCenter - hallW * 0.5 - 0.02);
  const hallSideR = new THREE.Mesh(hallReturnGeo, hallReturnMat);
  hallSideR.position.set(HALF_W + 0.16, ROOM_H * 0.5, hallZCenter + hallW * 0.5 + 0.02);
  hallSideR.rotation.y = Math.PI;
  const hallFloor = new THREE.Mesh(new THREE.PlaneGeometry(0.38, hallW + 0.08), new THREE.MeshBasicMaterial({ color: 0x3b4452 }));
  hallFloor.rotation.x = -Math.PI / 2;
  hallFloor.position.set(HALF_W + 0.16, 0.005, hallZCenter);
  const hallCeil = new THREE.Mesh(new THREE.PlaneGeometry(0.38, hallW + 0.08), new THREE.MeshBasicMaterial({ color: 0xb8cae0 }));
  hallCeil.rotation.x = Math.PI / 2;
  hallCeil.position.set(HALF_W + 0.16, ROOM_H - 0.01, hallZCenter);
  room.add(hallSideL, hallSideR, hallFloor, hallCeil);

  // Acid-etched Frosted Glass Pane (full ceiling height, realistic diffused transmission & satin micro-normal!)
  const frostedMat = new THREE.MeshPhysicalMaterial({
    color: 0xcfe0f0,
    normalMap: textures.frosted.normalMap,
    normalScale: new THREE.Vector2(0.30, 0.30),
    roughnessMap: textures.frosted.roughnessMap,
    roughness: 0.54,
    metalness: 0.0,
    transparent: true,
    opacity: 0.52,
    emissive: new THREE.Color(0x9cb8d4),
    emissiveIntensity: 0.18,
  });
  const frostedPane = new THREE.Mesh(new THREE.PlaneGeometry(hallW, ROOM_H - 0.08), frostedMat);
  frostedPane.position.set(HALF_W - 0.004, ROOM_H * 0.5, hallZCenter);
  frostedPane.rotation.y = -Math.PI / 2;
  room.add(frostedPane);

  // Brushed aluminum beveled full-height mullions framing the frosted hallway window
  const hMullGeo = createBeveledBox(0.06, ROOM_H, 0.048, 0.004, 2);
  for (const hz of [-0.42, 0.80]) {
    const hMull = new THREE.Mesh(hMullGeo, brightAlumMat);
    hMull.position.set(HALF_W - 0.015, ROOM_H * 0.5, hz);
    room.add(hMull);
  }
  const hMidTransom = new THREE.Mesh(createBeveledBox(0.04, 0.036, hallW, 0.003, 2), brightAlumMat);
  hMidTransom.position.set(HALF_W - 0.015, 2.24, hallZCenter);
  room.add(hMidTransom);

  // PERMANENT BRIGHT CORPORATE HALLWAY LIGHT SPILL INTO THE OFFICE!
  const hallwaySpot = new THREE.SpotLight(0xddeeff, 4.8, 5.8, Math.PI * 0.45, 0.68, 1.35);
  hallwaySpot.position.set(HALF_W + 0.22, 2.02, hallZCenter);
  hallwaySpot.target.position.set(-0.35, 0.0, 0.18);
  hallwaySpot.castShadow = true;
  hallwaySpot.shadow.mapSize.set(1024, 1024);
  hallwaySpot.shadow.bias = -0.0005;
  room.add(hallwaySpot, hallwaySpot.target);

  // Subtle floor light-spill glow gradient on the black corporate carpet directly beneath the frosted window
  const spillLight = new THREE.PointLight(0xd8ecff, 1.75, 3.4, 1.8);
  spillLight.position.set(HALF_W - 0.24, 0.98, hallZCenter);
  room.add(spillLight);

  // SOLID WOOD OFFICE DOOR AT THE RIGHT EDGE OF THE ROOM (Z from +0.93 to +1.77 — NO window on door!)
  // Calibrated deep espresso-stained black walnut veneer: silky satin sheen, ZERO sparkly mud!
  const doorWoodMat = new THREE.MeshPhysicalMaterial({
    map: textures.wood.map,
    normalMap: textures.wood.normalMap,
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughnessMap: textures.wood.roughnessMap,
    color: 0x523a29,
    roughness: 0.46,
    metalness: 0.02,
    clearcoat: 0.14,
    clearcoatRoughness: 0.38,
  });
  const doorW = 0.84, doorH = 2.24;
  const doorZ = HALF_D - doorW * 0.5 - 0.06;

  // Wall transom above the solid wood door
  const aboveDoor = new THREE.Mesh(new THREE.PlaneGeometry(0.96, ROOM_H - doorH), wallMat);
  aboveDoor.position.set(HALF_W, doorH + (ROOM_H - doorH) * 0.5, doorZ);
  aboveDoor.rotation.y = -Math.PI / 2;
  room.add(aboveDoor);

  // Beveled solid wood door slab & recessed architectural panels (zero glass!)
  const doorSlab = new THREE.Mesh(createBeveledBox(0.052, doorH, doorW, 0.005, 2), doorWoodMat);
  doorSlab.position.set(HALF_W - 0.02, doorH * 0.5, doorZ);
  doorSlab.castShadow = true;
  doorSlab.receiveShadow = true;
  room.add(doorSlab);

  for (const [py, ph] of [[1.52, 0.86], [0.54, 0.72]]) {
    const dp = new THREE.Mesh(createBeveledBox(0.018, ph, doorW - 0.16, 0.005, 2), doorWoodMat);
    dp.position.set(HALF_W - 0.054, py, doorZ);
    dp.castShadow = true;
    dp.receiveShadow = true;
    room.add(dp);
  }

  // Beveled door header jamb & brushed stainless commercial cylinder lever handle
  const doorFrameTop = new THREE.Mesh(createBeveledBox(0.08, 0.05, doorW + 0.06, 0.004, 2), doorWoodMat);
  doorFrameTop.position.set(HALF_W - 0.02, doorH + 0.025, doorZ);
  room.add(doorFrameTop);

  const leverPlate = new THREE.Mesh(createBeveledBox(0.014, 0.145, 0.042, 0.003, 2), brightAlumMat);
  leverPlate.position.set(HALF_W - 0.052, 0.98, doorZ - doorW * 0.38);
  const leverPost = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.046, 14), brightAlumMat);
  leverPost.rotation.z = Math.PI / 2;
  leverPost.position.set(HALF_W - 0.072, 0.98, doorZ - doorW * 0.38);
  const leverBar = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.118, 14), brightAlumMat);
  leverBar.rotation.x = Math.PI / 2;
  leverBar.position.set(HALF_W - 0.092, 0.98, doorZ - doorW * 0.32);
  room.add(leverPlate, leverPost, leverBar);

  // =========================================================================
  // 4. FURNITURE & ORGANIC SANCTUARY FEATURES
  // =========================================================================
  const bookcase = buildRealBookcase(textures);
  room.add(bookcase);

  const bonsai = buildBonsaiDisplay(textures);
  room.add(bonsai);

  const { garden, lanternLight } = buildZenSandGarden(textures);
  room.add(garden);

  const kotatsu = buildKotatsuLounge(textures, cushionMat);
  room.add(kotatsu);

  function setStaticVisible(visible) {
    room.children.forEach((child) => {
      if (child === bookcase || child === windowGlass || child.isLight || child === hallwaySpot.target) return;
      child.visible = visible;
    });
  }

  function setDepthOnlyProxy() {
    // Splat centres can lie behind the architectural plane. Keep only
    // the dynamic room objects to avoid cutting holes in the walls.
    setStaticVisible(false);
  }

  return {
    room,
    windowGlass,
    windowGlassUniforms,
    lanternLight,
    hallwaySpot,
    spillLight,
    setStaticVisible,
    setDepthOnlyProxy,
  };
}
