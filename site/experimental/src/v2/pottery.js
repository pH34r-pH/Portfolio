import * as THREE from 'three';

// Wheel sections in mm, from the underside over the rim to the inner floor.
// Flat bearing rings keep the clay off the desk and the book except at the
// foot. The cup's inner wall meets the meniscus at a constant 34.5 mm.
const cup = [
  [0,2.3],[20,2.3],[22,1.9],[23,0],[25.5,0],[26,1],[26,3],[25,4.5],
  [26,5.8],[30,10],[32.5,16],[34,22],[35.3,30],[36.2,38],[37,46],
  [37.9,55],[38.6,63],[39.1,69.5],[39,71.5],[38.5,72.6],[37,73],
  [35.8,72.7],[35.1,71.6],[34.8,66],[34.5,58.5],[34.5,57],[31,20],[25,15],[0,14],
];
const vase = [
  [0,3],[30,3],[33,2],[34,0],[36,0],[37,1.5],[37,8],[36,11],
  [43,18],[50,30],[54,45],[55,54],[54,64],[51,77],[46,87],[36,100],
  [31,106],[27,113],[24,121],[23,128],[24,132],[26,134],[26.3,136],
  [25,137.8],[23,138],[21,137.4],[20,136],[19,129],[20,121],[23,113],
  [31,100],[42,85],[50,64],[51,54],[46,32],[32,14],[0,12],
];

export const vessels = {
  cup: { section: cup, sides: 96, start: 0, end: 192, mouth: 73, liquid: 57 },
  vase: { section: vase, sides: 112, start: 192, end: 512, mouth: 138, liquid: 90 },
};

const length = ([x,y],[r,h]) => Math.hypot(x-r,y-h);

// Monotone cubic interpolation prevents a rounded foot from dipping below
// the shelf or the inside of a lip folding back through the glaze.
function tangent(a, b) {
  return a*b > 0 ? 2*a*b/(a+b) : 0;
}
function midpoint(p, a, b, q) {
  const span = length(a,b);
  return a.map((x,i) => {
    const slope = (b[i]-x)/span;
    const left = tangent((x-p[i])/length(p,a),slope);
    const right = tangent(slope,(q[i]-b[i])/length(b,q));
    return (x+b[i])*.5 + (left-right)*span/8;
  });
}

// The baker uses the same arc-length coordinate as the mesh. Reserve most
// texels for the exposed wall, including the lip and the visible interior.
export function ceramicProfile({ section, start, end, mouth, liquid }) {
  const rings = [];
  let arc = 0, inside = false, under = true;
  function ring([r,h]) {
    if (h === mouth) inside = true;
    const last = rings.at(-1);
    const hidden = under || (inside && h < liquid);
    if (last) arc += length(last,[r,h]) * (hidden ? .12 : 1);
    if (h === 0) under = false;
    rings.push([r,h,arc,inside]);
  }
  for (let i=0; i<section.length; i++) {
    ring(section[i]);
    if (i>0 && i+2<section.length) ring(midpoint(...section.slice(i-1,i+3)));
  }
  for (const row of rings) row[2] = (start+8 + (end-start-16)*row[2]/arc)/512;
  return rings;
}

function turn([radius,h,v,inside], angle, spec) {
  const lip = THREE.MathUtils.smoothstep(h,spec.mouth-15,spec.mouth);
  const wall = inside && spec === vessels.cup ? lip : THREE.MathUtils.smoothstep(h,5,18);
  const oval = .17*Math.cos(2*angle+.012*h) + .075*Math.sin(3*angle-.7);
  const r = radius + Math.min(1,radius/20)*wall*(oval+.045*Math.sin(6*angle+.19*h));
  const y = h + lip * .42*Math.sin(3*angle+1);
  return [r*Math.sin(angle)/1000, y/1000, r*Math.cos(angle)/1000, v];
}

function smoothNormals(geometry, stride, sides) {
  const { position } = geometry.attributes;
  const normal = new THREE.BufferAttribute(new Float32Array(position.count*3),3);
  const a = new THREE.Vector3(), b = a.clone(), p = a.clone(), across = a.clone();
  for (let i=0; i<sides; i++) {
    for (let j=1; j<stride-1; j++) {
      const k = i*stride+j;
      p.fromBufferAttribute(position,k);
      a.fromBufferAttribute(position,k+1).sub(p).normalize();
      b.fromBufferAttribute(position,k-1).sub(p).normalize();
      across.fromBufferAttribute(position,k+stride);
      p.fromBufferAttribute(position,i ? k-stride : k+(sides-1)*stride);
      across.sub(p).cross(a.sub(b)).normalize();
      normal.setXYZ(k,across.x,across.y,across.z);
    }
    normal.setXYZ(i*stride,0,-1,0);
    normal.setXYZ((i+1)*stride-1,0,1,0);
  }
  normal.array.copyWithin(stride*sides*3,0,stride*3);
  geometry.setAttribute('normal',normal);
}

export function thrownVessel(spec) {
  const rings = ceramicProfile(spec), stride = rings.length;
  const positions = [], uv = [], triangles = [];
  for (let i=0; i<=spec.sides; i++) {
    const angle = 2*Math.PI*(i%spec.sides)/spec.sides;
    for (let j=0; j<stride; j++) {
      const [x,y,z,v] = turn(rings[j],angle,spec);
      positions.push(x,y,z);
      uv.push(i/spec.sides,v);
      const a = i*stride+j, b = a+stride;
      if (i===spec.sides || j===stride-1) continue;
      if (j>0) triangles.push(a,b,a+1);
      if (j<stride-2) triangles.push(b+1,a+1,b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setIndex(triangles);
  smoothNormals(geo,stride,spec.sides);
  return geo;
}
