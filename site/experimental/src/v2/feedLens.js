import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// These maps use NDC, with a positive Y axis pointing up. A very small
// centre crop keeps all distorted samples on the sensor. Use the same
// transfer for the image, projected labels, pointer rays and garden tools.
const lenses = new WeakMap();

export function sourcePoint(ndc, power) {
  const r2 = ndc.x*ndc.x + ndc.y*ndc.y;
  const scale = 1 + power*(r2-2);
  ndc.x *= scale;
  ndc.y *= scale;
  return ndc;
}

export function displayPoint(ndc, power) {
  const x = ndc.x, y = ndc.y;
  // Solve for the undistorted radius by fixed-point iteration. The
  // derivative is below .05 throughout the supported field of view.
  for (let i = 0; i < 4; i++) {
    const scale = 1 + power*(ndc.x*ndc.x+ndc.y*ndc.y-2);
    ndc.x = x/scale;
    ndc.y = y/scale;
  }
  return ndc;
}

// `shift` is the principal-point offset (NDC) that was applied to the render
// pose for this exposure, so picking uses exactly the pose that is displayed.
export function rememberLens(camera, power, shift) {
  let lens = lenses.get(camera);
  if (!lens) {
    lens = { pose:new THREE.PerspectiveCamera(), power:0, pointer:new THREE.Vector2() };
    lenses.set(camera,lens);
  }
  const pose = lens.pose;
  pose.matrixWorld.copy(camera.matrixWorld);
  pose.matrixWorldInverse.copy(camera.matrixWorldInverse);
  pose.projectionMatrix.copy(camera.projectionMatrix);
  pose.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
  if (shift && (shift.x || shift.y)) {
    pose.projectionMatrix.elements[8] += shift.x;
    pose.projectionMatrix.elements[9] += shift.y;
    pose.projectionMatrixInverse.copy(pose.projectionMatrix).invert();
  }
  lens.power = power;
}

export function projectFrame(vector, camera) {
  const lens = lenses.get(camera);
  return lens ? displayPoint(vector.project(lens.pose),lens.power) : vector.project(camera);
}

export function aimFrame(raycaster, pointer, camera) {
  const lens = lenses.get(camera);
  if (!lens) return raycaster.setFromCamera(pointer,camera);
  raycaster.setFromCamera(sourcePoint(lens.pointer.copy(pointer),lens.power),lens.pose);
}

export const lensGLSL = /* glsl */ `
uniform float uBarrel;
uniform vec2 uRaster;
uniform vec2 uBalance;
uniform float uClean;
uniform float uShutter;
uniform mat4 uPreviousClip;
uniform float uSubjectExposure;
uniform sampler2D uPrior;

// On a locked camera sample two actual scene instants. This captures motion
// inside the frame, including transparent particles, animated cloth, traffic
// and speculars. The previous target stores unexposed HDR with depth in
// metres. Never feed shutter blur back into the temporal history.
vec3 exposeSubject(vec3 centre, vec2 uv, float depth) {
  vec4 prior = texture(uPrior, uv);
  float dz = abs(prior.a-depth)/max(.15,depth);
  float valid = 1.-smoothstep(.035,.22,dz);
  vec3 delta = prior.rgb-centre;
  float signal = max(.02,dot(centre,vec3(.2126,.7152,.0722)));
  // Avoid undoing the sensor footprint on stationary details. Suppress
  // double edges on large changes and cap stale HDR glints.
  float error = length(delta)/signal;
  float contribution = smoothstep(.08,.28,error)*(1.-.82*smoothstep(.5,1.8,error));
  return centre+clamp(delta,vec3(-signal),vec3(signal))*uSubjectExposure*valid*contribution;
}

// Integrate along the camera path in scene-linear light. The depth test
// keeps bright distant windows from streaking through near objects.
vec3 integrateShutter(vec3 centre, vec2 uv, float depth) {
  vec4 last = uPreviousClip * vec4(uv*2.-1.,depth*2.-1.,1.);
  vec2 travel = (.5+.5*last.xy/max(.001,last.w)-uv)*uShutter;
  float lengthPx = length(travel*uRaster);
  if (lengthPx<.5) return centre;
  travel *= min(1.,10./lengthPx);
  vec3 sum = centre;
  float weight = 1.;
  float tolerance = .000002+.09*(1.-depth);
  int taps = uMobile>.5 ? 4 : 6;
  for (int i=0; i<6; i++) {
    if (i>=taps) break;
    float t = float(i-taps/2)+(i<taps/2 ? 0. : 1.);
    vec2 at = uv + travel*t/float(taps+1);
    float delta = abs(texture(uDepthTex,at).r-depth);
    float w = 1.-smoothstep(tolerance,3.*tolerance,delta);
    sum += texture(uSceneTex,at).rgb*w;
    weight += w;
  }
  return mix(centre,sum/weight,smoothstep(.5,1.35,lengthPx));
}
vec2 sourcePoint(vec2 p) {
  vec2 q = 2.*p-1.;
  return .5+.5*q*(1.+uBarrel*(dot(q,q)-2.));
}

// Optical point-spread core in output sensor pixels, so the image keeps the
// same edge response across device pixel ratios. A 3x3 Gaussian with weights
// (a, 1-2a, a) per axis and spacing 1.7 sigma has variance sigma^2 and sums to
// exactly one. Sigma grows toward the corners as the lens loses contrast.
// The ring output is the mean of the surrounding taps for display sharpening.
uniform float uPsfSigma;
uniform float uPsfEdge;
vec3 sensorBase(vec2 uv, float r2, out vec3 ring, out vec2 centerRB) {
  float sigma = uPsfSigma * (1. + uPsfEdge * smoothstep(.055,.48,r2));
  vec2 h = 1.7 * sigma / uRaster;
  vec3 c = texture(uSceneTex,uv).rgb;
  centerRB = c.rb;
  vec3 axis = texture(uSceneTex,uv+vec2(h.x,0.)).rgb + texture(uSceneTex,uv-vec2(h.x,0.)).rgb +
              texture(uSceneTex,uv+vec2(0.,h.y)).rgb + texture(uSceneTex,uv-vec2(0.,h.y)).rgb;
  if (uMobile>.5) {
    ring = .25*axis;
    return .308*c + .173*axis;
  }
  vec3 corner = texture(uSceneTex,uv+h).rgb + texture(uSceneTex,uv-h).rgb +
                texture(uSceneTex,uv+vec2(h.x,-h.y)).rgb + texture(uSceneTex,uv+vec2(-h.x,h.y)).rgb;
  ring = .125*(axis+corner);
  return .42772*c + .11314*axis + .02993*corner;
}
`;
