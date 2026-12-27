import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// Shells stay in metres. Their bevels, windshields and roofs hold a
// different amount of sky even when the footprint is a few pixels wide.
function perimeter(y, rear, front, r) {
  const b = 0.33 * r;
  return [
    [rear + b, y, -r],
    [front - b, y, -r],
    [front, y, -r + b],
    [front, y, r - b],
    [front - b, y, r],
    [rear + b, y, r],
    [rear, y, r - b],
    [rear, y, -r + b],
  ];
}

function streetGeometry(onFoot) {
  const vertices = [];
  const panels = [];
  function face(kind, a, b, c) {
    vertices.push(...a, ...b, ...c);
    panels.push(kind, kind, kind);
  }
  function band(kind, bottom, top) {
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      face(kind, bottom[i], top[i], top[j]);
      face(kind, bottom[i], top[j], bottom[j]);
    }
  }
  function cap(kind, top) {
    for (let i = 1; i < 7; i++) face(kind, top[0], top[i + 1], top[i]);
  }
  const end = onFoot ? 0.57 : 7.8;
  const start = onFoot ? -0.57 : -4.3;
  const z = onFoot ? 0.55 : 1.86;
  face(0, [start, 0.14, -z], [start, 0.14, z], [end, 0.14, z]);
  face(0, [start, 0.14, -z], [end, 0.14, z], [end, 0.14, -z]);
  if (onFoot) pedestrian(band, cap);
  else sedan(band, cap, face);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute('panel', new THREE.Float32BufferAttribute(panels, 1));
  geo.computeVertexNormals();
  return geo;
}

function sedan(band, cap, face) {
  const sill = perimeter(0.39, -2.17, 2.17, 0.87);
  const waist = perimeter(0.84, -2.15, 2.13, 0.89);
  const rim = perimeter(0.97, -1.72, 1.26, 0.82);
  const lid = perimeter(1.46, -1.05, 0.52, 0.67);
  band(1, perimeter(0.15, -1.95, 1.94, 0.77), sill);
  band(2, sill, waist);
  band(2, waist, rim);
  band(3, rim, lid);
  cap(2, lid);
  for (const dir of [-1, 1]) {
    const kind = dir > 0 ? 4 : 5;
    const x = 2.18 * dir;
    for (const side of [-1, 1]) {
      const a = 0.57 * side - dir * 0.21;
      const b = 0.57 * side + dir * 0.21;
      face(kind, [x, 0.55, a], [x, 0.86, a], [x, 0.86, b]);
      face(kind, [x, 0.55, a], [x, 0.86, b], [x, 0.55, b]);
      face(kind, [x, 0.86, b], [x, 0.86, a], [x - 0.25 * dir, 0.95, a]);
      face(kind, [x, 0.86, b], [x - 0.25 * dir, 0.95, a], [x - 0.25 * dir, 0.95, b]);
    }
  }
}

function pedestrian(band, cap) {
  const hip = perimeter(0.75, -0.14, 0.14, 0.21);
  const coat = perimeter(1.43, -0.13, 0.16, 0.235);
  band(1, perimeter(0.145, -0.1, 0.1, 0.16), hip);
  band(2, hip, coat);
  cap(2, coat);
  const head = perimeter(1.73, -0.065, 0.105, 0.084);
  band(1, perimeter(1.48, -0.09, 0.125, 0.115), head);
  cap(1, head);
  band(6, perimeter(1.73, -0.525, 0.525, 0.525), perimeter(1.95, -0.045, 0.045, 0.045));
}

// Composite transmission against the already scattered photographic street
// underneath. This avoids applying scene fog twice to the same light path.
const vertex = /* glsl */ `
  attribute float panel;
  attribute vec3 street;
  uniform vec4 daylight;
  uniform vec3 sunRay;
  uniform float airLoss;
  uniform float rainfall;
  varying vec4 surface;
  varying vec3 local;
  void main() {
    vec3 p = position;
    #ifdef WALK
      if (panel == 1.) p.x += street.z * sign(p.z) * .28 * max(0., 1.-p.y/.75);
      if (panel == 6.) p.xz *= smoothstep(.2,.53,rainfall);
    #endif
    local = vec3(p.xz,panel);
    vec4 world = modelMatrix * instanceMatrix * vec4(p,1.);
    vec3 toEye = cameraPosition - world.xyz;
    float fade = street.x * exp(-airLoss * length(toEye));
    vec3 n = normalize(mat3(instanceMatrix) * normal);
    float exposure = .40+.6*max(0.,n.y);
    float direct = max(0.,dot(n,sunRay)) * street.y;
    vec3 diffuse = vec3(.80,.88,1.) * (.045 + .76*daylight.x) * exposure;
    diffuse += vec3(1.,.88,.68) * direct * daylight.x * .84 + daylight.w * .44;
    vec3 paint = instanceColor;
    if (panel == 1.) paint = vec3(.024,.027,.029);
    if (panel == 3.) paint = mix(vec3(.03,.04,.05),vec3(.32,.42,.51),max(0.,n.y));
    if (panel == 6.) paint = mix(paint,vec3(.29,.315,.325),.53);
    vec3 colour = paint * diffuse;
    #if !defined(WALK) && !defined(PARKED)
      float gleam = pow(max(0.,dot(normalize(toEye),reflect(-sunRay,n))),32.);
      colour += gleam * daylight.x * street.y * .74;
      if (panel == 4.) colour += vec3(3.5, 3.2, 2.7) * daylight.y;
      if (panel == 5.) colour += vec3(2.6,.08,.015) * daylight.y;
    #endif
    surface = vec4(colour,fade);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragment = /* glsl */ `
  varying vec4 surface;
  varying vec3 local;
  uniform vec4 daylight;
  void main() {
    vec3 col = surface.rgb;
    float alpha = surface.a;
    if (local.z < .5) {
      vec2 p = local.xy;
      #ifdef WALK
        float spot = exp(-dot(p,p)*14.);
        col = vec3(.005);
      #elif defined(PARKED)
        float spot = 1.-smoothstep(.74,1.35,length(p*vec2(.39,.94)));
        col = vec3(.003);
      #else
        float spot = 1.-smoothstep(.74,1.35,length(p*vec2(.39,.94)));
        float x = max(0.,p.x-2.);
        float beam = 1. - smoothstep(.0,5.5,x);
        beam *= smoothstep(1.9,2.8,p.x) * exp(-pow(abs(abs(p.y)-.56),2.)/(.11+.074*x));
        float stop = exp(-2.4*abs(p.x+2.35)-4.*abs(abs(p.y)-.57));
        col = (vec3(.98,.84,.59)*beam + vec3(1.,.05,.02)*stop) * daylight.y;
        spot += (beam+stop)*daylight.y*(.4+.55*daylight.z);
      #endif
      alpha *= clamp(.60*spot,0.,1.);
    }
    gl_FragColor = vec4(col,alpha);
  }
`;

export function roadActors(count, onFoot, uniforms, parked=false) {
  const geometry = streetGeometry(onFoot);
  const state = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  geometry.setAttribute('street', state.setUsage(THREE.DynamicDrawUsage));
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: vertex,
    fragmentShader: fragment,
    defines: onFoot ? { WALK: 1 } : parked ? { PARKED: 1 } : {},
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetUnits: -1,
    polygonOffsetFactor: 0,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = onFoot ? 'Shinjuku pedestrians' : 'Shinjuku traffic';
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color());
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  // Bounds vary as lanes enter and leave the active prefix. The route
  // culler already tests the window and the individual street segments.
  mesh.frustumCulled = false;
  mesh.renderOrder = onFoot ? 6 : 5;
  return mesh;
}
