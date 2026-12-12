import { worktopLight } from './deskVisibility.js';
import { sunAperture } from './roomSources.js';
import { windowView } from './windowProbe.js';
import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { DESK_Y, DESK_Z, WEIR_Z } from './deskBuilder.js';
import { weirBed } from './weirBed.js';
import { createDeskOptics } from './deskOptics.js';
import { createIncenseDemo } from './incense.js';

export const HERO_CENTER = new THREE.Vector3(0, DESK_Y + 0.25, DESK_Z - 0.05);

const weirCenter = WEIR_Z.toFixed(3);
const WATER_VS = /* glsl */ `
uniform float uWaterPhase;
uniform float uWeirX;
uniform sampler2D uWaveTex;
varying vec3 vWorldPos;
varying vec2 vUv;
varying float vWaveFoam;
varying float vWaveH;
varying vec2 vProjection;

// Exact organic waterline contour matching deskBuilder.js createOrganicStoneGeometry(9.4, 0.056, 0.042, 0.046)
float weirStoneRadius(vec2 dir) {
  float n1 = sin(dir.x * 3.1 + 9.4) * cos(dir.y * 2.7 - 9.4 * 0.6) * 0.09;
  float n2 = sin((dir.x + dir.y) * 5.2 + 9.4 * 1.4) * 0.04;
  return 0.965 * (1.0 + n1 + n2);
}

void main() {
  // Keep the solver grid in metres and extend only its last texels
  // to seal the few millimetres under the overhanging metal rim.
  vUv = position.xz / vec2(1.03, .152) + .5;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec4 waveData = texture2D(uWaveTex, vUv);
  float simH = (waveData.r * 255.0 - 128.0) * (0.030 / 127.0);
  vec2 d = (wp.xz - vec2(uWeirX, ${WEIR_Z.toFixed(3)})) / vec2(0.056, 0.046);
  float r = length(d);
  float distOut = r - weirStoneRadius(d / max(r, 1e-4));
  float outsideMask = smoothstep(-0.15, 0.14, distOut);
  float capillary = cos(wp.x * 42.0 - uWaterPhase * 7.2 + wp.z * 28.0) * 0.00025;
  float meniscus = 0.0018 * exp(-abs(distOut) * 8.0);
  float hTotal = mix(-0.005, simH + capillary + meniscus, outsideMask);
  vWaveH = hTotal;
  vProjection = vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
  vWaveFoam = waveData.a * outsideMask;
  wp.y += hTotal;
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const WATER_FS = /* glsl */ `
precision highp float;
varying vec3 vWorldPos;
varying vec2 vUv;
varying float vWaveFoam;
varying float vWaveH;
varying vec2 vProjection;

uniform sampler2D uRefractTex;
uniform sampler2D uWaveTex;
uniform vec2 uResolution;
uniform vec4 uLandings;
uniform float uWaterPhase;
uniform float uWeirX;
uniform float uDayFactor;
uniform float uHasRefract;
uniform float uRing;
uniform vec3 uLamp;
uniform sampler2D uProbe;
uniform float uHasProbe;
uniform sampler2D uBedTex;
uniform float uDetail;
uniform vec3 uSunDir;
uniform float uSunPower;
${worktopLight}
${sunAperture}
${windowView}

// Tiny entrained air pockets drift with the current. Edge highlights
// fade before the bubble diameter drops below a pixel.
float bubbles(vec2 flow, float phase, float energy, float px) {
  vec2 q = flow * 151. - vec2(phase * 32., 0.);
  vec2 cell = floor(q);
  vec3 n = fract(vec3(cell.xyx) * vec3(.1031, .11369, .13787));
  n += dot(n, n.yzx + 19.19);
  vec3 rnd = fract((n.xxy + n.yzz) * n.zyx);
  vec2 d = fract(q) - .5 + (rnd.xy - .5) * .51;
  float radius = .065 + .145 * rnd.z * rnd.z;
  float aa = max(.013, px * 95.);
  float shell = 1. - smoothstep(.014, .042 + aa, abs(length(d) - radius));
  float density = smoothstep(.04, .62, energy - .22 * rnd.x);
  return shell * density * (.17 + .83 * smoothstep(-.07,.12,d.x-d.y))
         * min(1., .11/aa);
}

// Exact organic waterline contour matching deskBuilder.js weirStone
float weirStoneRadiusFS(vec2 dir) {
  float n1 = sin(dir.x * 3.1 + 9.4) * cos(dir.y * 2.7 - 9.4 * 0.6) * 0.09;
  float n2 = sin((dir.x + dir.y) * 5.2 + 9.4 * 1.4) * 0.04;
  return 0.965 * (1.0 + n1 + n2);
}

// Local concentration of a parallel beam on the submerged riverbed.
// A plane wave produces unit flux. Cap the Jacobian near a fold.
float area(vec2 p) {
  vec2 x = dFdx(p), y = dFdy(p);
  return abs(x.x * y.y - x.y * y.x);
}

float bedFlux(vec2 p, vec3 normal, float depth) {
  vec3 lightRay = refract(-uSunDir, normal, .7502);
  vec2 onFloor = p + lightRay.xz * (depth / max(.25, -lightRay.y));
  float flux = area(p) / max(area(onFloor), 1e-10);
  return mix(1., clamp(flux, .56, 1.74), .11 + .65 * uSunPower);
}

vec3 riverbed(vec3 waterRay, vec2 p, float rim, float wall, float depth) {
  vec3 offset = waterRay * (depth / max(.2, -waterRay.y));
  vec2 floorUV = (p + offset.xz - vec2(0., ${weirCenter})) / vec2(1.06, -.17) + .5;
  vec4 sampleBed = texture2D(uBedTex, floorUV);
  vec2 dxUV = dFdx(floorUV), dyUV = dFdy(floorUV);
  if (uDetail > .44) {
    // Two intersections with the 12 mm relief field. Keep the refracted
    // height continuous as the adaptive filter changes.
    vec2 walkUV = offset.xz / vec2(1.06, -.17) * (.012 / depth);
    float h = sampleBed.a;
    float weight = smoothstep(.44,.72,uDetail);
    for (int i = 0; i < 2; i++) {
      vec4 hit = textureGrad(uBedTex, floorUV - walkUV * h, dxUV, dyUV);
      h = mix(h, hit.a, .63);
      sampleBed = mix(sampleBed, hit, weight);
    }
  }
  vec3 floorCol = sampleBed.rgb * (.86 + .32 * sampleBed.a);
  floorCol *= mix(vec3(.38, .35, .31), vec3(.94, .95, .98), uDayFactor);
  if (uHasRefract > .5) {
    // Use the real lit bed, grate and submerged stone when the camera
    // capture is available. Avoid pulling dry desk pixels over the lip.
    vec2 screen = gl_FragCoord.xy / max(uResolution, vec2(1.));
    vec3 d = mat3(viewMatrix) * offset;
    vec3 q = (viewMatrix * vec4(vWorldPos, 1.)).xyz;
    vec2 delta = (d.xy - d.z * q.xy / min(-.01, q.z)) / max(.04, -q.z - d.z);
    vec2 sampleUV = screen + delta * .5 * vProjection;
    float edge = min(min(sampleUV.x, sampleUV.y), min(1.-sampleUV.x, 1.-sampleUV.y));
    vec3 litBed = texture2D(uRefractTex, clamp(sampleUV, .002, .998)).rgb;
    // Keep the same base illumination when the gem activates the capture.
    // Bound the extra radiance away from the brass grate and stone.
    float grate = 1. - smoothstep(.019,.027,length(p - vec2(.491, ${(WEIR_Z + 0.047).toFixed(3)})));
    vec3 bounded = min(litBed, floorCol * 1.36 + .001);
    float hardware = max(grate, 1. - smoothstep(.01,.22,rim));
    float inside = smoothstep(0., .012, edge) * smoothstep(.001, .012, wall);
    floorCol = mix(floorCol, mix(bounded,litBed,hardware), inside * mix(.36,.9,hardware));
  }
  float occlusion = (.45 + .55 * smoothstep(0., .019, wall)) * (.27 + .73 * smoothstep(.0, .48, rim));
  return floorCol * occlusion * exp(-vec3(3.8,1.1,.85) * length(offset));
}

void main() {
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec2 p = vWorldPos.xz;

  // Deflect the current around the actual organic stone contour.
  vec2 dRel = (p - vec2(uWeirX, ${WEIR_Z.toFixed(3)})) / vec2(0.056, 0.046);
  float rStone = length(dRel);
  vec2 dirStone = dRel / max(rStone, 1e-4);
  float rRim = weirStoneRadiusFS(dirStone);
  float rimDist = rStone - rRim;
  if (rimDist < -0.015) discard;

  // Analytical 2D potential-flow streamline deflection around an ellipse (phi + psi):
  // Streamlines bend outward around +/-Z flanks, accelerate past the sides, and close gently downstream!
  float invR2 = 1.0 / max(rStone * rStone, 0.85);
  float flankAccel = exp(-max(rimDist, 0.0) * 1.85);
  vec2 flowDeflect = vec2(
    -(dirStone.x * dirStone.x - dirStone.y * dirStone.y) * invR2 * 0.018,
    -(2.0 * dirStone.x * dirStone.y) * invR2 * 0.022
  );
  // Warped streamline coordinate makes ripples & caustics visibly curve around the pebble!
  vec2 pStream = p + flowDeflect * (0.85 + 0.55 * flankAccel);

  // Fluid slopes plus fine ripples below the grid spacing.
  vec4 wSample = texture2D(uWaveTex, vUv);
  float sloshDx = (wSample.g * 255.0 - 128.0) / 63.5;
  float sloshDz = (wSample.b * 255.0 - 128.0) / 63.5;
  float wakeDist = max(0.0, dRel.x - 0.25);
  float vArm = abs(abs(dRel.y) - (0.76 + wakeDist * 0.44));
  float vWakeWave = cos(rStone * 24.0 - uWaterPhase * 13.5) * exp(-vArm * 3.0) * exp(-wakeDist * 0.6) * smoothstep(0.0, 0.55, dRel.x);
  float bowWave = sin(rimDist * 34.0 - uWaterPhase * 10.5) * exp(-max(rimDist, 0.0) * 4.0) * (1.0 - smoothstep(-0.75, 0.35, dirStone.x));

  float r1 = sin(pStream.x * 44.0 - uWaterPhase * 5.8 + pStream.y * 34.0);
  float r2 = cos(pStream.x * 70.0 - uWaterPhase * 8.4 - pStream.y * 52.0);
  float r3 = sin((pStream.x + pStream.y * 0.8) * 118.0 - uWaterPhase * 11.0);
  vec3 N = normalize(vec3(
    (r1 * 0.030 + r2 * 0.017 + r3 * 0.008 - sloshDx * 0.50 + dirStone.x * bowWave * 0.075 + dirStone.x * vWakeWave * 0.032),
    1.0,
    (r2 * 0.026 - r1 * 0.019 + r3 * 0.008 - sloshDz * 0.50 + dirStone.y * bowWave * 0.065 + sign(dRel.y) * vWakeWave * 0.037)
  ));

  // Disturbance at the inlet and the much smaller curl at the drain.
  vec2 localWater = p - vec2(0., ${weirCenter});
  vec2 inlet = localWater - uLandings.xy;
  vec2 fork = localWater - uLandings.zw;
  vec2 drain = p - vec2(0.491, ${(WEIR_Z + 0.047).toFixed(3)});
  vec2 dist = vec2(length(inlet),length(fork));
  vec2 ripple = sin(dist * 380.0 - uWaterPhase * 100.0) * exp(-dist * 28.0);
  N.xz += .065 * (ripple.x * inlet / max(.001, dist.x) + ripple.y * fork / max(.001, dist.y));
  N.xz += vec2(drain.y - drain.x, -drain.x - drain.y) * exp(-length(drain) * 57.0) * 9.0;
  // The capillary slope curls the reflection up the sides of the channel
  // and around the stone. A flat surface has no luminous painted rim.
  vec2 local = p - vec2(0., ${weirCenter});
  vec2 walls = max(vec2(.52,.08) - abs(local), vec2(0.));
  float wall = min(walls.x, walls.y);
  N.xz += .39 * dirStone * exp(-max(0., rimDist) * 17.8);
  N.xz -= .33 * sign(local) * exp(-walls * 357.);
  float cutoff = 1. - smoothstep(.0025, .007, length(fwidth(p)));
  vec2 capillary = sin(pStream * vec2(293., 379.) + pStream.yx * vec2(-178., 152.)
                     + vec2(-51., 36.) * uWaterPhase + r1 * 1.43);
  N.xz += capillary * (.009 + .026 * wSample.a) * cutoff;
  N = normalize(N);
  float depth = max(.001, .025 + vWaveH);
  vec3 bed = riverbed(refract(-V, N, .7502), p, rimDist, wall, depth);
  // Reproject through the opening at the actual water height. The LED,
  // warm task lamp and sun are occluded independently of the sky reflection.
  vec3 sunPath = throughDesk(vWorldPos,0) * windowSun(vWorldPos,uSunDir);
  vec3 lampPath = throughDesk(vWorldPos,1);
  vec3 ringPath = throughDesk(vWorldPos,2);
  float beam = .58*uSunPower;
  float tungsten = .24-.17*uDayFactor;
  float studio = .19*uRing;
  vec3 indirect = vec3(1.-beam-tungsten-studio);
  bed *= indirect + beam*sunPath*bedFlux(p, N, depth) + tungsten*lampPath + studio*ringPath;
  float NdotV = clamp(dot(N, V), .001, 1.);
  float F = 0.02 + 0.98 * pow(1.0 - NdotV, 5.0);
  vec3 R = reflect(-V, N);
  vec3 refl = mix(vec3(0.05, 0.06, 0.08), vec3(0.52, 0.60, 0.72), uDayFactor);
  refl += mix(vec3(0.22, 0.30, 0.44), vec3(1.15, 1.20, 1.28), uDayFactor) * smoothstep(0.05, 0.72, -R.z) * 0.72;
  refl += vec3(0.88, 0.94, 1.05) * smoothstep(0.32, 0.85, R.x) * 0.68;

  if (uHasProbe > 0.5) {
    // Parallax-correct the same office panorama used by the gem and ferrofluid.
    vec3 signR = mix(vec3(-1.), vec3(1.), step(vec3(0.), R));
    vec3 box = vec3(1.83, 1.4, 1.83) * signR + vec3(0., 1.4, 0.);
    vec3 t = (box - vWorldPos) * signR / max(abs(R), vec3(0.0001));
    vec3 probeDir = normalize(vWorldPos + R * min(t.x, min(t.y, t.z)) - vec3(0., 0.92, -0.15));
    vec2 probeUv = vec2(atan(probeDir.x, -probeDir.z) * 0.15915494, asin(clamp(probeDir.y, -1., 1.)) * 0.31830989) + 0.5;
    vec3 room = texture2D(uProbe, probeUv).rgb;
    refl = mix(refl, room, .91);
  }
  // The desk probe sees the current windows, clouds, and city lighting.
  vec2 pane = vWorldPos.xy + R.xy * ((1.825 + vWorldPos.z) / max(.001, -R.z));
  float edgeDist = max(abs(pane.x) - 1.76, abs(pane.y - 1.475) - 1.35);
  float openPane = (1. - smoothstep(-.034,.034,edgeDist)) * step(.01,-R.z);
  openPane *= smoothstep(.01,.042,abs(abs(pane.x) - 1.16));
  vec3 exterior = cityLight(R, .65 + min(2., length(fwidth(R)) * 18.));
  refl = mix(refl, exterior * 1.46, openPane * .88);
  vec3 lampDir = normalize(uLamp - vWorldPos);
  vec3 winDir = uSunDir;
  vec3 hallDir = normalize(vec3(1.80, 1.45, 0.20) - vWorldPos);
  float sLamp = pow(max(dot(N, normalize(V + lampDir)), 0.0), 340.0) * mix(3.4, 0.85, uDayFactor);
  float sWin  = pow(max(dot(N, normalize(V + winDir)), 0.0), 380.0) * (.08 + 4.2 * uSunPower);
  float sHall = pow(max(dot(N, normalize(V + hallDir)), 0.0), 260.0) * 1.15;
  vec3 specGlints = vec3(1.0, 0.82, 0.56) * sLamp * lampPath + vec3(1.0, 0.99, 0.97) * sWin * sunPath + vec3(0.88, 0.95, 1.0) * sHall;

  specGlints *= .52;

  // Ring-light radius and tube cross-section match the tripod model.
  vec3 origin = (viewMatrix * vec4(vWorldPos, 1.0)).xyz;
  vec3 reflected = mat3(viewMatrix) * R;
  vec2 hit = origin.xy + reflected.xy * (-origin.z / max(0.001, reflected.z));
  float ringD = abs(length(hit) - 0.088);
  float aa = max(fwidth(ringD) * 0.6, 0.0001);
  float led = (1.0 - smoothstep(0.0082 - aa, 0.0082 + aa, ringD)) * min(1.0, 0.0082 / aa);
  specGlints += vec3(1.0, 0.975, 0.94) * uRing * step(0.0, reflected.z) * F * 35.0 * led * ringPath;

  float foam = smoothstep(.46, .98, max(wSample.a,vWaveFoam));
  vec3 col = mix(bed, refl, min(F,.94)) + specGlints;
  float aeration = max(wSample.a, exp(-min(dist.x,dist.y) * 56.) * .81);
  float sparkle = bubbles(pStream, uWaterPhase, aeration, length(fwidth(p)));
  col = mix(col, vec3(.58,.62,.65), foam * .13);
  col += (.23 + .72 * uDayFactor) * vec3(.85,.94,1.) * sparkle * uDetail;
  float feather = smoothstep(-.015,.024,rimDist);
  float edge = smoothstep(.0,.0015,wall);
  float grate = 1. - smoothstep(.018,.022,length(drain));
  float alpha = uHasRefract > .5 ? .98 : mix(.96, .38, grate);
  gl_FragColor = vec4(col, alpha * edge * feather);
}
`;

export function createHeroShowcase(textures, refractTex, initialResolution) {
  const group = new THREE.Group();
  group.name = 'hero-showcase';

  const { ferroMesh, ferroUniforms, prismGroup, prismUniforms, optics } =
    createDeskOptics(HERO_CENTER, refractTex, initialResolution);
  group.add(ferroMesh, prismGroup);

  const incenseSystem = createIncenseDemo(textures);
  group.add(incenseSystem.group);

  // --- 5. SHALLOW WATER WITH A RECIRCULATING SPILLWAY ---
  const dummyWaveTex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 0]), 1, 1);
  dummyWaveTex.needsUpdate = true;
  const waterUniforms = {
    uRefractTex: { value: refractTex },
    uWaveTex: { value: dummyWaveTex },
    uLandings: { value: new THREE.Vector4() },
    uResolution: { value: initialResolution.clone() },
    uWaterPhase: { value: 0.0 },
    uWeirX: { value: 0.0 },
    uDayFactor: { value: 0.0 },
    uHasRefract: { value: 1.0 },
    uLamp: ferroUniforms.uLamp,
    uProbe: ferroUniforms.uProbe,
    uHasProbe: ferroUniforms.uHasProbe,
    uBedTex: { value: weirBed() },
    uWindowMap: ferroUniforms.uWindowMap,
    uDetail: { value: 1 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunPower: { value: 1 },
    uRing: { value: 0.0 },
  };
  const { uSunDir, uSunPower, uLamp, uRing } = waterUniforms;
  Object.assign(incenseSystem.smokeLight, { uSunDir, uSunPower, uLamp, uRing });
  const waterGeo = new THREE.PlaneGeometry(1.04, 0.16, 96, 20);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMesh = new THREE.Mesh(
    waterGeo,
    new THREE.ShaderMaterial({
      vertexShader: WATER_VS,
      fragmentShader: WATER_FS,
      uniforms: waterUniforms,
      transparent: true,
      depthWrite: false,
    })
  );
  waterMesh.position.set(0, DESK_Y - 0.015, WEIR_Z);
  waterMesh.renderOrder = 5;
  waterMesh.userData = { kind: 'water' };
  group.add(waterMesh);

  // Invisible hit-volume around HERO_CENTER for effortless touch-and-drag hero & smoke whorl manipulation!
  const heroHitMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 12, 10),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  heroHitMesh.position.copy(HERO_CENTER);
  heroHitMesh.userData = { kind: 'hero' };
  group.add(heroHitMesh);

  return {
    group,
    ferroMesh,
    ferroUniforms,
    prismGroup,
    prismUniforms,
    optics,
    incense: incenseSystem,
    waterMesh,
    waterUniforms,
    heroHitMesh,
  };
}
