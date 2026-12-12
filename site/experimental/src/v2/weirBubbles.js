import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { DESK_Y, WEIR_Z } from './deskBuilder.js';
import { NX, NZ, dx, dz, TROUGH_W, TROUGH_D } from './weirHydraulics.js';

// Air drawn in by the two falls and returning spray. Track individual
// pockets in metres so their paths follow the pressure field, even when
// a fast sweep reverses the current. This RNG never changes the solver.
const count = 192;
const vertexShader = /* glsl */ `
  attribute float radius;
  uniform vec2 uResolution;
  varying float scale;
  void main() {
    vec4 view = modelViewMatrix*vec4(position,1.);
    gl_Position = projectionMatrix*view;
    float pixels = radius*uResolution.y*projectionMatrix[1][1]/max(.02,-view.z);
    scale = smoothstep(.2,2.2,pixels);
    gl_PointSize = max(1.,pixels);
  }
`;
const fragmentShader = /* glsl */ `
  uniform float uDayFactor;
  varying float scale;
  void main() {
    vec2 d = gl_PointCoord*2.-1.;
    float r = length(d);
    float rim = smoothstep(.33,.78,r)*(1.-smoothstep(.78,1.,r));
    float glint = exp(-14.*dot(d+vec2(.36,.28),d+vec2(.36,.28)));
    vec3 color = vec3(.83,.94,1.)*(.18+.82*uDayFactor)*(.17+1.41*glint+.53*rim);
    gl_FragColor = vec4(color,scale*(.31*rim+.85*glint));
  }
`;

function drift(b, channel, dt) {
  const { level, u, w, solidMask } = channel;
  const x = (b.x+TROUGH_W/2)/dx-.5, z = (b.z+TROUGH_D/2)/dz-.5;
  if (x<0 || x>=NX-1 || z<0 || z>=NZ-1) return false;
  const i = x|0, j = z|0, k = j*NX+i;
  const a = x-i, c = z-j;
  if (solidMask[k+(a>.5?1:0)+(c>.5?NX:0)]) return false;
  const h0 = level[k]*(1-a)+level[k+1]*a;
  const h1 = level[k+NX]*(1-a)+level[k+NX+1]*a;
  b.y = DESK_Y-.04+h0*(1-c)+h1*c;
  b.x += dt*(u[k]*(1-c)+u[k+NX]*c);
  b.z += dt*(w[k]*(1-a)+w[k+1]*a);
  return true;
}

export function createBubbles(group) {
  const geo = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(new Float32Array(3*count),3);
  const radius = new THREE.BufferAttribute(new Float32Array(count),1);
  geo.setAttribute('position',position.setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('radius',radius.setUsage(THREE.DynamicDrawUsage));
  const material = new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, vertexShader, fragmentShader
  });
  const points = new THREE.Points(geo,material);
  points.frustumCulled = false;
  points.renderOrder = 6;
  points.name = 'Entrained air';
  group.add(points);
  const pool = Array.from({length:count},()=>({life:0}));
  let seed=71413, cursor=0, feed=0;
  const random = () => (seed=Math.imul(seed,16807)>>>0)/4294967296;
  function emit(x,z,spread) {
    const b=pool[cursor++%count];
    b.x = x+spread*(random()-.5);
    b.z = z+spread*(random()-.5);
    b.radius = .00027+.00136*random()**2;
    b.life = .26+random()**1.6*1.54;
  }
  function upload(channel,dt) {
    const p=channel.stream.impacts;
    feed+=dt*94;
    while (feed>=1) {
      if (random()<.5) emit(p.x,p.y,.021);
      else emit(p.z,p.w,.021);
      feed--;
    }
    let n=0;
    for (const b of pool) {
      if (b.life<=0) continue;
      b.life-=dt;
      if (!drift(b,channel,dt)) { b.life=0; continue; }
      position.setXYZ(n,b.x,b.y,WEIR_Z+b.z);
      radius.setX(n++,b.radius*THREE.MathUtils.smoothstep(b.life,0,.14));
    }
    geo.setDrawRange(0,n);
    position.needsUpdate=radius.needsUpdate=true;
  }
  return { upload, emit, uniforms:material.uniforms };
}
