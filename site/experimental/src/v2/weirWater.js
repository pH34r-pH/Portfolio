import { worktopLight } from './deskVisibility.js';
import { sunAperture } from './roomSources.js';
import { windowView } from './windowProbe.js';
import { WEIR_Z } from './deskBuilder.js';
import { TROUGH_W, TROUGH_D, NX, NZ } from './weirHydraulics.js';

const weirCenter = WEIR_Z.toFixed(3);
const surface = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldPos;
varying float vWaveH;
varying vec2 vProjection;
uniform sampler2D uWaveTex;
uniform highp sampler3D uHull;
uniform vec4 uPose;
const vec2 extent = vec2(${TROUGH_W}, ${TROUGH_D});
const vec2 size = vec2(${NX}.,${NZ}.);

// Cubic B-spline reconstruction from four hardware bilinear taps.
// Both the displaced mesh and reflected rays see the same smooth surface.
vec4 waves(vec2 uv) {
  vec2 p = uv*size-.5;
  vec2 f = fract(p), i = floor(p), m = 1.-f;
  vec2 w0 = m*m*m/6., w1 = (4.-6.*f*f+3.*f*f*f)/6., w3 = f*f*f/6.;
  vec2 g = w0+w1;
  vec2 a = (i-.5+w1/g)/size;
  vec2 b = (i+1.5+w3/(1.-g))/size;
  return mix(mix(texture2D(uWaveTex,b), texture2D(uWaveTex,vec2(a.x,b.y)),g.x),
             mix(texture2D(uWaveTex,vec2(b.x,a.y)),texture2D(uWaveTex,a),g.x),g.y);
}

// Section through the rolled hull, at the instantaneous water elevation.
// The section gradient gives the outward normal along the waterline.
float gapAt(vec3 uv) {
  return (texture(uHull,uv).r*255.-128.)*.00025;
}
vec3 contactLine(vec2 p, float h) {
  vec2 local = mat2(uPose.z,-uPose.w,uPose.w,uPose.z)*vec2(p.x-uPose.x,h-.015-uPose.y);
  vec3 uv = (vec3(local.x,p.y,local.y)*vec3(1000.,1000.,500.)+vec3(72.5,60.5,18.5))
    / vec3(145.,121.,29.);
  vec3 beyond = max(vec3(0.),abs(uv-.5)-.5)*vec3(.145,.121,.058);
  if (max(beyond.x,beyond.y) > .026 || beyond.z > .004) return vec3(0.,0.,.1);
  vec3 e = vec3(1.5/145.,1.5/121.,0.);
  vec2 g = vec2(gapAt(uv+e.xzz)-gapAt(uv-e.xzz),gapAt(uv+e.zyz)-gapAt(uv-e.zyz));
  return vec3(g/max(.0025,length(g)),gapAt(uv)+length(beyond));
}
`;

export const WATER_VS = /* glsl */ `
${surface}
void main() {
  vUv = position.xz / extent + .5;
  vec4 wp = modelMatrix * vec4(position,1.);
  float h = waves(vUv).r;
  vec2 gap = max(.5*extent - abs(position.xz),vec2(0.));
  vec3 contact = contactLine(position.xz,h);
  float capillary = .0011*dot(exp(-gap/.0027),vec2(1.)) + .001*exp(-abs(contact.z)/.0027);
  float rim = smoothstep(0.,.006,min(gap.x,gap.y));
  vWaveH = min(h + capillary, .019 + rim*.019);
  wp.y += vWaveH;
  vWorldPos = wp.xyz;
  vProjection = vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const WATER_FS = /* glsl */ `
precision highp float;
${surface}
uniform vec4 uHits[8];

// Radial capillary packets are emitted by impacts, never by the grid.
// Smaller trailing waves disperse and die first.
vec2 packets(vec2 p, float time) {
  vec2 slope = vec2(0.);
  for (int i=0; i<8; i++) {
    vec4 hit = uHits[i];
    float age = time-hit.z;
    if (age > .72) continue;
    vec2 q = p-hit.xy;
    float d = length(q);
    float lag = d - .36*age;
    float width = .012+.043*age;
    float a = lag/width;
    float envelope = exp(-a*a - 4.5*age) * smoothstep(0.,.027,age);
    slope += q/max(d,.002) * (.16*hit.w*envelope*cos(lag*307.-a*a*.55));
  }
  return slope;
}

// Low amplitude variations from the two moving landings of the inlet.
vec2 inletWave(vec2 q, float phase, float t) {
  float d = length(q);
  float wave = d*238.-t*65.+phase+sin(d*48.-t*13.+phase)*.78;
  float amp = exp(-d*14.)*(.073+.029*sin(t*8.-d*28.+phase));
  return q/max(.002,d)*amp*sin(wave);
}
uniform sampler2D uRefractTex;

uniform vec2 uResolution;
uniform vec4 uLandings;
uniform float uWaterPhase;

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

// A fluctuating inlet excites a longer dispersive swell. Use a delayed
// image of each landing for the nearest wall return, with less energy
// after the longer path. The faster and shorter ripples die at the lip.
vec2 swell(vec2 q, float time, float shift) {
  float d = length(q);
  float phase = time*17.1 - 48.*d;
  float swell = sin(phase + .86*sin(shift+time*2.8-d*8.6));
  float tail = sin(phase*1.72 + .89*sin(time*4.3-d*16.) + shift);
  return q/max(.004,d)*(.031*swell+.014*tail)*exp(-d*1.34);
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
  vec2 local = p-vec2(0., ${weirCenter});
  vec2 farWall = (.5*extent-sign(offset.xz)*local)/max(abs(offset.xz),vec2(1e-6));
  float distanceRatio = min(farWall.x,farWall.y);
  float side = 1.-smoothstep(.9,1.05,distanceRatio);
  offset *= clamp(distanceRatio,0.,1.);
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
  vec3 lining = mix(vec3(.024,.021,.018),vec3(.21,.19,.16),uDayFactor);
  floorCol = mix(floorCol,lining*(.32+.37*distanceRatio),side);
  float occlusion = (.45 + .55 * smoothstep(0., .019, wall)) * (.27 + .73 * smoothstep(.0, .48, rim));
  return floorCol * occlusion * exp(-vec3(3.8,1.1,.85) * length(offset));
}

void main() {
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec2 p = vWorldPos.xz;

  vec2 local = p - vec2(0., ${weirCenter});
  vec2 walls = max(.5*extent - abs(local), vec2(0.));
  float wall = min(walls.x, walls.y);
  vec4 wSample = waves(vUv);
  vec3 contact = contactLine(local,wSample.r);
  float rimDist = max(contact.z,0.)/.045;
  vec2 inlet = local-uLandings.xy;
  vec2 fork = local-uLandings.zw;
  vec2 drain = local-vec2(.491,.047);
  float cutoff = 1. - smoothstep(.002, .006, length(fwidth(p)));
  float current = smoothstep(0.,.021,wall);
  vec2 n = -wSample.gb;
  n += (.37 * exp(-abs(contact.z)/.0027))*contact.xy;
  n -= .407*sign(local)*exp(-walls/.0027);
  vec2 source = (uLandings.xy+uLandings.zw)*.5;
  vec2 imageSource = vec2(source.x,sign(local.y)*extent.y-source.y);
  vec2 wide = swell(local-source,uWaterPhase,.73);
  wide += .53*smoothstep(.0,.047,abs(local.y))*swell(local-imageSource,uWaterPhase,2.17);
  n += wide*mix(.28,1.,current)*smoothstep(.0,.27,rimDist);
  vec2 fine = inletWave(inlet,.21,uWaterPhase) + inletWave(fork,1.96,uWaterPhase*.91);
  fine += packets(p,uWaterPhase);
  n += cutoff*fine*mix(.33,1.,current);
  n += normalize(drain+vec2(1e-6))*.058*exp(-length(drain)*63.);
  vec3 N = normalize(vec3(n.x,1.,n.y));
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

  float foam = smoothstep(.46, .98, wSample.a);
  vec3 col = mix(bed, refl, min(F,.94)) + specGlints;
  col = mix(col,vec3(.58,.62,.65),foam*.105);
  float grate = 1. - smoothstep(.018,.022,length(drain));
  float alpha = uHasRefract > .5 ? .98 : mix(.96, .38, grate);
  gl_FragColor = vec4(col, alpha);
}
`;
