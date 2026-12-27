import * as THREE from 'three';
import { rootGLSL } from './domotoRoots.js';

// Everything is in metres in the unrotated crown frame. Keep small fragments
// and partly buried roots in the soil's draw call and the Cycles export.
const { sin, cos, max, PI } = Math;
const tint = (pigment, light) => pigment.map((c) => c * light);

// Points in mm, starting inside the seven flutes of the root flare. The last
// two columns encode the width and the amount of lift above the local grade.
const runs = [
  [
    [18, 32, 6, 4],
    [31, 46, 4.4, 2.7],
    [41, 55, 3.4, 1.6],
    [45, 64, 2, -0.6],
    [59, 70, 1, 0.3],
    [68, 73, 0.6, -2],
  ],
  [
    [37, 51, 2.2, 0.9],
    [37, 66, 1.3, -0.3],
    [33, 74, 1, 0.3],
    [35, 86, 0.45, -2],
  ],
  [
    [-6, 32, 5, 4],
    [-12, 47, 4, 2],
    [-21, 56, 3.2, -0.2],
    [-31, 64, 2, 0.4],
    [-31, 75, 1, -1.5],
    [-39, 81, 0.4, -2],
  ],
  [
    [-32, 13, 5, 2],
    [-48, 25, 4, 0.4],
    [-59, 33, 2, -0.9],
    [-69, 32, 1.2, 0.3],
    [-85, 38, 0.5, -1.6],
  ],
  [
    [34, -7, 5, 3],
    [53, -10, 4, 2],
    [63, -9, 2.7, -0.4],
    [72, -3, 2, 0.2],
    [79, -6, 1.1, -0.6],
    [91, 0, 0.4, -2.1],
  ],
  [
    [28, -32, 6, 4],
    [43, -44, 4.2, 2.9],
    [54, -46, 3, 1.3],
    [61, -55, 1.7, -1.2],
    [78, -66, 0.6, -2.2],
  ],
  [
    [-18, -30, 6, 3],
    [-23, -51, 3.6, 2.6],
    [-18, -63, 2.7, 1.2],
    [-23, -70, 1, -0.7],
    [-33, -78, 0.4, -1.8],
  ],
  [
    [-29, -22, 6, 4],
    [-46, -32, 4, 1],
    [-53, -42, 2.6, 0.7],
    [-63, -48, 1.2, -1.3],
    [-64, -56, 0.6, -1.7],
  ],
];

function rootPoint(run, t) {
  const i = Math.min(Math.floor(t), run.length - 2);
  const u = t - i;
  const before = run[max(0, i - 1)],
    after = run[Math.min(i + 2, run.length - 1)];
  return run[i].map((a, k) => {
    const b = run[i + 1][k];
    return (
      0.001 *
      (a +
        u * u * (3 - 2 * u) * (b - a) +
        0.5 * u * (1 - u) * ((1 - u) * (b - before[k]) - u * (after[k] - a)))
    );
  });
}

export function surfaceRoots(geo, height) {
  for (const [id, run] of runs.entries()) {
    let prev, last, length=0;
    const count = 5 * (run.length - 1);
    for (let k = 0; k <= count; k++) {
      const t = k / 5;
      const [x, z, w, h] = rootPoint(run, t);
      const [bx, bz] = rootPoint(run, t + 0.02);
      const a = Math.atan2(bz - z, bx - x);
      const rise = height(x, z) + h + 0.00041 * sin(7 * t + id);
      if (last) length += Math.hypot(x-last.x, z-last.z, rise-last.rise);
      last = {x,z,rise};
      const row = [];
      for (let j = 0; j <= 8; j++) {
        const angle = PI * ((1.24 * j) / 8 - 0.62);
        const ridge = cos(17 * angle + 1.1 * sin(id + 3.1 * t));
        const u = w * sin(angle) * (1 + 0.08 * ridge);
        const y = rise + w * (0.79 + 0.13 * ridge) * cos(angle);
        const light =
          (0.65 + 0.22 * ridge + 0.14 * cos(t * 6 + angle)) * (0.42 + 0.58 * max(0, cos(angle)));
        row.push(
          geo.point(
            x - u * sin(a),
            y,
            z + u * cos(a),
            tint([0.117, 0.058, 0.032], light),
            // Keep the same sky-bake positions. The extra UV band tracks
            // longitudinal fibres around each bend as the radius shrinks.
            2 + 0.037 * id + w * angle,
            0.017 * id + length
          )
        );
      }
      if (prev) geo.join(row, prev, false);
      prev = row;
    }
  }
}

// Small lateral roots branch from a known ring in the parent mesh. The
// first two numbers identify the parent run and ring, the third is the
// collar radius in mm. The waypoints use the same mm system as the runs.
// Negative lift buries the last taper well below the damp aggregate.
const laterals = [
  [0, 6, 1.12, [32, 54, .82, 1.25], [30, 62, .56, .26], [34, 72, .17, -1.9]],
  [0, 10, .96, [48, 55, .66, .85], [54, 61, .42, .33], [62, 62, .15, -1.5]],
  [1, 5, .54, [41, 71, .36, .39], [44, 77, .13, -1.4]],
  [2, 8, 1.31, [-14, 58, .95, 1.15], [-8, 63, .74, .70], [-8, 71, .44, .08], [-4, 75, .16, -1.7]],
  [2, 12, .86, [-24, 65, .65, .81], [-20, 70, .46, .35], [-23, 78, .15, -1.55]],
  [2, 13, .93, [-34, 60, .71, 1.03], [-40, 63, .47, .47], [-47, 64, .17, -1.7]],
  [2, 17, .51, [-37, 71, .39, .32], [-42, 78, .13, -1.4]],
  [3, 5, 1.05, [-50, 32, .77, .71], [-56, 38, .35, .27], [-58, 45, .15, -1.8]],
  [4, 6, .98, [59, -16, .69, .97], [64, -18, .41, .14], [70, -26, .16, -1.8]],
  [5, 7, 1.12, [49, -51, .74, .91], [47, -58, .49, .32], [54, -65, .14, -1.9]],
  [6, 9, .85, [-13, -63, .59, .47], [-8, -71, .42, .2], [-10, -78, .14, -1.5]],
  [7, 6, 1.05, [-54, -34, .73, 1.01], [-62, -43, .46, .21], [-69, -44, .14, -1.7]],
];

function lateralPath([id, ring, radius, ...tail], height) {
  const t=ring/5;
  const [x,z,,h]=rootPoint(runs[id],t);
  const lift=h+.00041*sin(7*t+id);
  const controls=[[x*1000,z*1000,radius,lift*1000], ...tail];
  const path=[];
  for (let k=0; k<=tail.length*5; k++) {
    const [u,v,r,e]=rootPoint(controls,k/5);
    path.push(new THREE.Vector3(u,height(u,v)+e,v));
    path[k].radius=max(.00008,r);
  }
  // Bridge individual clods while following the longer crest of the bank.
  const ys=path.map(p=>p.y);
  for (let i=1; i<path.length-1; i++) path[i].y=.24*ys[i-1]+.52*ys[i]+.24*ys[i+1];
  return path;
}

function sweep(geo, path, seed, ambient) {
  const tangent=new THREE.Vector3(), side=new THREE.Vector3(), up=new THREE.Vector3();
  let previous, length=0;
  for (const [i,p] of path.entries()) {
    if (i) length+=p.distanceTo(path[i-1]);
    tangent.subVectors(path[Math.min(i+1,path.length-1)],path[max(i-1,0)]).normalize();
    side.set(-tangent.z,0,tangent.x).normalize();
    up.crossVectors(side,tangent);
    const row=[];
    for (let j=0; j<=6; j++) {
      const a=PI*(j/3-1);
      const crown=.5+.5*cos(a);
      const r=p.radius*(1+.079*sin(3*a+i*.67+seed));
      const v=p.clone().addScaledVector(side,r*sin(a)).addScaledVector(up,.88*r*cos(a));
      const light=(.39+.62*crown)*(.86+.14*sin(2*a+seed+.72*i));
      const rgb=tint([.128,.060,.024], light);
      const index=geo.point(v.x,v.y,v.z,rgb,2.4+.027*seed+p.radius*a,length+.016*seed);
      row.push(index);
      ambient.push(Math.round(47+109*crown));
    }
    if (previous) geo.join(row,previous,false);
    previous=row;
  }
}

// This separate draw keeps all indices in the baked main soil unchanged.
// Its smaller offshoots share the parent's dynamic light projectors.
export function feederRoots(geo, height, material) {
  const ambient=[];
  for (const [i,spec] of laterals.entries()) sweep(geo,lateralPath(spec,height),i,ambient);
  const roots=geo.mesh('feeder roots',{},material);
  roots.geometry.setAttribute('aTreeAmbient',new THREE.Uint8BufferAttribute(ambient,1,true));
  return roots;
}

const palette = [
  [0.024, 0.012, 0.006],
  [0.044, 0.021, 0.009],
  [0.073, 0.043, 0.023],
  [0.133, 0.067, 0.022],
  [0.165, 0.109, 0.063],
  [0.344, 0.267, 0.165],
];

function crumb(geo, x, y, z, r, random) {
  const col = palette[Math.floor(random() ** 2.1 * palette.length)];
  const a = random() * 2 * PI,
    ca = cos(a),
    sa = sin(a);
  const height = r * (0.37 + random() * 0.58);
  const squash = 0.53 + random() * 0.54;
  const base = [],
    shoulder = [];
  // Register the large clumps with the detail field without disturbing the
  // vertex order of the ambient-light bake or consuming another random.
  if (r>.0012) geo.clods?.push({x,y,z,r,ca,sa,height,squash,red:col[0]});
  const facets = r > 0.00185 ? 5 : 4;
  for (let i = 0; i < facets; i++) {
    const theta = ((i + random() * 0.38) * 2 * PI) / facets;
    const d = r * (0.79 + 0.53 * random());
    const u = d * cos(theta),
      v = d * squash * sin(theta);
    const dx = u * ca - v * sa,
      dz = u * sa + v * ca;
    base.push(geo.point(x + dx, y - 0.00165, z + dz, tint(col, 0.24 + 0.23 * random())));
    if (facets === 5) {
      shoulder.push(
        geo.point(
          x + dx * 0.73,
          y + height * (0.25 + 0.52 * random()),
          z + dz * 0.74,
          tint(col, 0.64 + 0.61 * random())
        )
      );
    }
  }
  if (shoulder.length) geo.join(base, shoulder);
  geo.cap(
    shoulder.length ? shoulder : base,
    geo.point(x + 0.22 * r * ca, y + height, z + 0.22 * r * sa, tint(col, 0.87 + 0.49 * random()))
  );
}

export async function crumble(geo, height, cover, random, pause) {
  // A few large fragments shelter several darker crumbs. Fine unbound
  // particles lodge in the hollows between them and along the moss edge.
  for (let i = 0; i < 3900; i++) {
    if (i % 1300 === 0) await pause();
    const d = 0.965 * Math.sqrt(random()),
      a = 2 * PI * random();
    const x = 0.166 * d * cos(a),
      z = 0.116 * d * sin(a);
    if (x * x + z * z < 0.00185 || random() < 0.86 * cover(x, z)) continue;
    const r = 0.00082 + 0.00202 * random() ** 2;
    const y = height(x, z);
    crumb(geo, x, y, z, r, random);
    if (r < 0.00205 || d > 0.92) continue;
    for (let k = 0; k < 2; k++) {
      const angle = 2 * PI * random(),
        u = x + 1.47 * r * cos(angle),
        v = z + 1.47 * r * sin(angle);
      crumb(geo, u, height(u, v), v, 0.00074 + 0.00063 * random(), random);
    }
  }
}

// The mesh remains visible between samples and on WebGL-only devices.
// Bake a toroidal field of buried grains once, instead of searching the
// neighbouring cells for each fragment on each frame. A second rotated
// lookup decorrelates the mineral and humus layers. The mip chain averages
// away features smaller than a pixel.
function stamp(data, cx, cy, r, height, pigment) {
  const radius=Math.ceil(r);
  for (let j=-radius; j<=radius; j++) {
    for (let i=-radius; i<=radius; i++) {
      const d=1-(i*i+1.4*j*j)/(r*r);
      if (d<=0) continue;
      const k=4*(((cy+j)&255)*256+((cx+i)&255));
      const h=height*Math.sqrt(d);
      if (h<data[k]) continue;
      data[k]=h;
      data[k+1]=pigment;
    }
  }
}

export function soilTexture() {
  const data=new Uint8Array(256*256*4);
  let state=1143521;
  const random=()=> (state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296;
  for (let k=0; k<data.length; k+=4) {
    data[k+1]=128;
    data[k+2]=random()*256;
    data[k+3]=random()*256;
  }
  for (let k=0; k<2600; k++) {
    const r=1.4+4.9*random()**2;
    stamp(data,Math.floor(random()*256),Math.floor(random()*256),r,75+180*random(),255*random());
  }
  const map=new THREE.DataTexture(data,256,256);
  map.name='Domoto | mineral and humus relief';
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.magFilter=THREE.LinearFilter;
  map.minFilter=THREE.LinearMipmapLinearFilter;
  map.generateMipmaps=true;
  map.userData.mipmappedFinish=true;
  map.needsUpdate=true;
  return map;
}

const pores = /* glsl */ `
  varying vec2 soilPosition;
  varying float soilElevation;
  uniform sampler2D soilFines;
  ${rootGLSL}
`;

const soilPigment = /* glsl */ `
  // Carry the texture over vertical pebble edges and individual fibres.
  vec2 coord=(soilPosition+vec2(.73,-.42)*soilElevation)*34.;
  vec4 clay=texture2D(soilFines,coord);
  vec4 fines=texture2D(soilFines,mat2(1.86,-1.38,1.38,1.86)*coord+.013*clay.ba);
  float resolve=1.-smoothstep(.009,.042,max(fwidth(coord).x,fwidth(coord).y));
  float cavity=1.-clay.r;
  float relief=.67*clay.r+.21*fines.r+.12*clay.a;
  // Adjacent UV tile holds litter and tea sachets.
  float fibre=step(.5,soilPosition.x);
  float tone=.54+.94*relief+.37*(clay.g-.5)+.31*(fines.b-.5)+.47*smoothstep(.8,.98,clay.b);
  float rootHeight = 0., rootFinish = .87;
  if (soilPosition.x > 1.5) {
    rootSkin(soilPosition, diffuseColor.rgb, rootHeight, rootFinish);
  } else {
    diffuseColor.rgb*=mix(1.,tone,resolve*(1.-.56*fibre));
  }
  relief*=1.-.55*fibre;
`;

// Screen-space derivatives of the same height used by the albedo. Holes
// stay damp and smooth while ridges pick up broad light from the window.
const soilNormal = /* glsl */ `
  bool isRoot = soilPosition.x > 1.5;
  if (isRoot) normal = soilBaseNormal;
  float lift = isRoot ? rootHeight : relief*.00021*resolve;
  vec3 dpdx=dFdx(-vViewPosition), dpdy=dFdy(-vViewPosition);
  vec3 dx=cross(dpdy,normal), dy=cross(normal,dpdx);
  float determinantSoil=dot(dpdx,dx);
  vec3 slope=dx*dFdx(lift)+dy*dFdy(lift);
  normal=normalize(normal-sign(determinantSoil)*slope/max(1e-12,abs(determinantSoil)));
  roughnessFactor=isRoot ? rootFinish : roughnessFactor-.18*cavity*resolve;
`;

export function soilMaterial(mesh) {
  const material = mesh.material;
  const map = soilTexture();
  material.addEventListener('dispose',()=>map.dispose());
  material.onBeforeCompile = (shader) => {
    shader.uniforms.soilFines={value:map};
    shader.vertexShader =
      'varying vec2 soilPosition; varying float soilElevation;\n' +
      shader.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nsoilPosition=uv; soilElevation=position.y;');
    shader.fragmentShader =
      pores +
      shader.fragmentShader
        .replace('#include <map_fragment>', '#include <map_fragment>\n' + soilPigment)
        .replace('#include <normal_fragment_maps>', 'vec3 soilBaseNormal = normal;\n#include <normal_fragment_maps>\n' + soilNormal);
  };
  material.customProgramCacheKey = () => 'domoto-soil-and-root-relief';
  return mesh;
}
