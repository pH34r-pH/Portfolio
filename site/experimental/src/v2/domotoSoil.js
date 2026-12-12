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
    let prev;
    const count = 5 * (run.length - 1);
    for (let k = 0; k <= count; k++) {
      const t = k / 5;
      const [x, z, w, h] = rootPoint(run, t);
      const [bx, bz] = rootPoint(run, t + 0.02);
      const a = Math.atan2(bz - z, bx - x);
      const rise = height(x, z) + h + 0.00041 * sin(7 * t + id);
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
            tint([0.147, 0.08, 0.042], light),
            x + 1 - u * sin(a),
            z + u * cos(a)
          )
        );
      }
      if (prev) geo.join(row, prev, false);
      prev = row;
    }
  }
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

// Soil UV is local planar position. A second scale of pitted grains fills
// the gaps left by the solid aggregate. The nearest two sites give a dark
// narrow valley where the crumbs meet. Fade below the pixel footprint.
const pores = /* glsl */ `
  varying vec2 soilPosition;
  vec2 soilJitter(vec2 cell) {
    vec3 q = fract(cell.xyx*vec3(.1031,.103,.0973));
    q += dot(q, q.yzx+33.33);
    return fract((q.xx+q.yz)*q.zy);
  }

  vec2 soilNoise(vec2 p) {
    vec2 cell = floor(p), u = fract(p);
    return mix(mix(soilJitter(cell),soilJitter(cell+vec2(1.,0.)),u.x),
      mix(soilJitter(cell+vec2(0.,1.)),soilJitter(cell+1.),u.x),u.y);
  }

  vec2 soilRelief(vec2 p) {
    vec2 origin=floor(p);
    vec2 d=vec2(8.);
    float tint=0.;
    for(int j=-1; j<=1; j++) {
      for(int i=-1; i<=1; i++) {
        vec2 cell=origin+vec2(float(i),float(j));
        vec2 seed=soilJitter(cell);
        vec2 v=cell+.09+.82*seed-p;
        float r=dot(v,v);
        if(r<d.x) { d.y=d.x; d.x=r; tint=seed.x; }
        else d.y=min(d.y,r);
      }
    }
    vec2 dist=sqrt(d);
    float solid=smoothstep(.0,.34,dist.y-dist.x);
    float mound=solid*(1.-smoothstep(.04,.91,dist.x));
    return vec2(mound, tint);
  }
`;

const soilPigment = /* glsl */ `
  vec2 coord=soilPosition*415.;
  float resolve=1.-smoothstep(.3,1.28,max(fwidth(coord).x,fwidth(coord).y));
  float relief=0., cavity=0.;
  if (resolve>.001) {
    vec2 pockets=soilNoise(coord*.43);
    vec2 fines=soilNoise(coord*1.93);
    // Root fibres, litter and mesh bags occupy the adjacent UV tile.
    if (soilPosition.x>.5) {
      relief=.46*pockets.y+.32*fines.x;
      diffuseColor.rgb*=1.+(.58*(pockets.x-.5)+.35*(fines.y-.5))*resolve;
    } else {
      vec2 grain=soilRelief(coord+.94*pockets+.39*fines);
      relief=grain.x*(.43+.71*grain.y)+.37*fines.x;
      cavity=1.-grain.x;
      float fleck=smoothstep(.63,.93,fines.y)*resolve;
      diffuseColor.rgb*=mix(1.,.47+.87*relief+.43*fleck+.23*(pockets.x-.5),resolve);
    }
  }
`;

// Screen-space derivatives of the same height used by the albedo. Holes
// stay damp and smooth while ridges pick up broad light from the window.
const soilNormal = /* glsl */ `
  vec3 dpdx=dFdx(-vViewPosition), dpdy=dFdy(-vViewPosition);
  vec3 dx=cross(dpdy,normal), dy=cross(normal,dpdx);
  float determinantSoil=dot(dpdx,dx);
  vec3 slope=dx*dFdx(relief)+dy*dFdy(relief);
  normal=normalize(normal-sign(determinantSoil)*slope*.00054*resolve/max(1e-10,abs(determinantSoil)));
  roughnessFactor-=.18*cavity*resolve;
`;

export function soilMaterial(mesh) {
  const material = mesh.material;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec2 soilPosition;\n' +
      shader.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nsoilPosition=uv;');
    shader.fragmentShader =
      pores +
      shader.fragmentShader
        .replace('#include <map_fragment>', '#include <map_fragment>\n' + soilPigment)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + soilNormal);
  };
  material.customProgramCacheKey = () => 'domoto-soil-relief';
  return mesh;
}
