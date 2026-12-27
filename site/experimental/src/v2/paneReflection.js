import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { sunAperture } from './roomSources.js';

// The reflected room and camera take two low-resolution HDR draws. Retain the
// architect lamp's real emitter colours and occluding shade. Simplify
// furniture, and reuse the small fallback canopy instead of sorting splats.
function glassBatch(device=false) {
  const points = [], normals = [], finish = [], indices = [];
  const pos = new THREE.Vector3(), normal = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3(), tint = new THREE.Color();
  const cube = new THREE.BoxGeometry(), ball = new THREE.IcosahedronGeometry(1,0);
  const extent = new THREE.Vector3(), center = new THREE.Vector3();
  const matrix = new THREE.Matrix4(), local = new THREE.Matrix4();
  function add(g, transform, color, source) {
    const first = points.length/3;
    const a = g.attributes;
    normalMatrix.getNormalMatrix(transform);
    for (let j=0; j<a.position.count; j++) {
      pos.fromBufferAttribute(a.position,j).applyMatrix4(transform);
      normal.fromBufferAttribute(a.normal,j).applyMatrix3(normalMatrix).normalize();
      points.push(pos.x,pos.y,pos.z);
      normals.push(normal.x,normal.y,normal.z);
      const c = source===2 ? tint.fromBufferAttribute(a.color,j) : color;
      finish.push(c.r,c.g,c.b,source);
    }
    const n = g.index ? g.index.count : a.position.count;
    for (let i=0; i<n; i++) indices.push(first+(g.index ? g.index.getX(i) : i));
  }
  function instances(mesh) {
    // Only the foliage uses a unit-radius base mesh. The garden's grilles
    // carry colour per instance too, but their dimensions are in the mesh.
    const shape = mesh.geometry.type==='IcosahedronGeometry' ? ball : mesh.geometry;
    if (shape.attributes.position.count>180) return;
    for (let i=0;i<mesh.count;i++) {
      mesh.getMatrixAt(i,local);
      matrix.multiplyMatrices(mesh.matrixWorld,local);
      if (mesh.instanceColor) mesh.getColorAt(i,tint);
      else tint.setRGB(1,1,1);
      add(shape,matrix,tint.multiply(mesh.material.color),0);
    }
  }
  function collect(mesh) {
    if (!reflectable(mesh)) return;
    if (mesh.isInstancedMesh) return instances(mesh);
    const g = mesh.geometry, m = mesh.material;
    if (!g.boundingBox) g.computeBoundingBox();
    g.boundingBox.getSize(extent);
    if (Math.max(extent.x,extent.y,extent.z)<(device ? .008 : .07)) return;
    const lamp = mesh.name.startsWith('Architect lamp / ');
    if (lamp && (mesh.name.endsWith('brass') || mesh.name.endsWith('rubber'))) return;
    const source = emitter(mesh);
    tint.copy(m.color);
    if (m.map && !source) tint.multiplyScalar(g.type==='PlaneGeometry' ? .055 : .28);
    if (!lamp && !device && g.attributes.position.count>180) {
      local.makeScale(extent.x,extent.y,extent.z).setPosition(g.boundingBox.getCenter(center));
      add(cube,matrix.multiplyMatrices(mesh.matrixWorld,local),tint,0);
    } else add(g,mesh.matrixWorld,tint,source);
  }
  function finishGeometry() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
    geometry.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
    geometry.setAttribute('finish',new THREE.Float32BufferAttribute(finish,4));
    geometry.setIndex(indices);
    cube.dispose();
    ball.dispose();
    return geometry;
  }
  return {collect,finishGeometry};
}

function reflectable(mesh) {
  if (!mesh.isMesh || !mesh.geometry.attributes.normal || !mesh.material.color) return false;
  if (mesh.isInstancedMesh && mesh.count>180) return false;
  if (mesh.name==='Frosted hallway pane') return true;
  return !mesh.material.transparent && !mesh.material.isShaderMaterial && mesh.matrixWorld.elements[14]>-1.74;
}

function emitter(mesh) {
  if (mesh.name==='Frosted hallway pane') return 3;
  if (mesh.geometry.type==='TorusGeometry' && mesh.material.emissive?.r>.8) return 4;
  if (!mesh.material.isMeshBasicMaterial) return 0;
  if (mesh.material.vertexColors && mesh.geometry.attributes.color) return 2;
  return mesh.material.map ? 0 : 1;
}

const vertexShader = /* glsl */ `
attribute vec4 finish;
varying vec4 surface;
varying vec3 P;
varying vec3 N;
void main(){
  P = position;
  N = normal;
  surface = finish;
  gl_Position = projectionMatrix * viewMatrix * vec4(P,1.);
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 power, solar;
uniform float paneZ, ring;
uniform sampler2D hall;
varying vec3 P;
varying vec3 N;
varying vec4 surface;
${sunAperture}
void main(){
  vec3 n = normalize(N);
  vec3 l = vec3(-1.24,1.18,-.18)-P;
  float lamp = dot(normalize(-l),normalize(vec3(1.29,-.82,-.4)));
  float pool = smoothstep(.48,.94,lamp)*max(0.,dot(n,normalize(l)))/max(.22,dot(l,l));
  float sun = max(0.,dot(n,solar))*windowSun(P,solar);
  vec3 light = vec3(.72,.81,.97)*(.038+.18*power.y);
  light += vec3(.92,.89,.79)*sun*.25*power.x;
  light += vec3(1.,.59,.25)*pool*.28*power.z;
  vec3 col = surface.rgb*light;
  if (surface.a>.5) col = surface.rgb * (.24+.14*power.z);
  if (surface.a>1.5) col = surface.rgb;
  if (surface.a>3.5) col = vec3(1.,.92,.77)*(.014+6.8*ring);
  else if (surface.a>2.5) {
    // At a steep angle the unfiltered alcove returns look like solid
    // panels. Carry the corridor's actual diffused light onto its glass.
    vec2 uv = vec2((P.z-.19)/1.22+.5,P.y/2.95);
    col = textureLod(hall,uv,2.).rgb*.62 + vec3(.039,.056,.076);
  }
  // Alpha carries the surface's distance from the glass, in metres.
  gl_FragColor = vec4(col,max(.0,P.z-paneZ));
}
`;

// THREE.Camera normally removes all camera scale. Supply both matrices
// explicitly so the negative determinant survives for this reflected eye.
export function reflectView(virtual, eye, reflection) {
  virtual.matrixWorldAutoUpdate = false;
  virtual.matrixWorld.multiplyMatrices(reflection,eye.matrixWorld);
  virtual.matrixWorldInverse.multiplyMatrices(eye.matrixWorldInverse,reflection);
  virtual.projectionMatrix.copy(eye.projectionMatrix);
  virtual.projectionMatrixInverse.copy(eye.projectionMatrixInverse);
}

function renderRoom(renderer,virtual,mesh,target) {
  const prior = renderer.getRenderTarget();
  const shadow = renderer.shadowMap.autoUpdate;
  try {
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(target);
    renderer.render(mesh,virtual);
  } finally {
    renderer.setRenderTarget(prior);
    renderer.shadowMap.autoUpdate = shadow;
  }
}

// The primary lens may hide the tripod to prevent self-clipping. Its mirror
// image remains visible. Swap only the camera's small batch on a lens change.
function reflectedCamera(room,material,group) {
  const tripod = room.parent?.getObjectByName('physical-camera-tripod');
  if (!tripod) return ()=>{};
  let device, previous;
  return shape => {
    if (shape===previous) return;
    previous = shape;
    if (device) {
      group.remove(device);
      device.geometry.dispose();
    }
    tripod.updateWorldMatrix(true,true);
    const batch = glassBatch(true);
    for (const part of tripod.children) part.traverseVisible(batch.collect);
    device = new THREE.Mesh(batch.finishGeometry(),material);
    group.add(device);
  };
}

export function createPaneReflection(office,desk,acousticProps,mobile) {
  const pane = office.windowGlassUniforms;
  const z = office.windowGlass.position.z;
  const batch = glassBatch();
  for (const root of [office.room,desk.group,acousticProps.group]) {
    root.updateWorldMatrix(true,true);
    root.traverse(batch.collect);
  }
  const power = new THREE.Vector3(), solar = new THREE.Vector3();
  const material = new THREE.ShaderMaterial({
    uniforms:{power:{value:power},solar:{value:solar},paneZ:{value:z},ring:pane.uRingLight,
      hall:{value:office.hallwayMap}},
    side:THREE.DoubleSide,vertexShader,fragmentShader,
  });
  const viewRoom = new THREE.Group();
  viewRoom.add(new THREE.Mesh(batch.finishGeometry(),material));
  const device = reflectedCamera(office.room,material,viewRoom);
  const virtual = new THREE.PerspectiveCamera();
  const reverse = new THREE.Matrix4().makeScale(1,1,-1).setPosition(0,0,2*z);
  const view = new THREE.Matrix4();
  const size = mobile ? 300 : 512;
  const target = new THREE.WebGLRenderTarget(size,size,{
    type:THREE.HalfFloatType,depthBuffer:true,generateMipmaps:true,minFilter:THREE.LinearMipmapLinearFilter,
  });
  pane.uRoomMirror = {value:target.texture};
  pane.uMirrorVP = {value:new THREE.Matrix4()};
  pane.uMirrorSize = {value:new THREE.Vector2(size,size)};
  const previous = new THREE.Matrix4();
  let key = '';
  return function reflectPane(renderer,camera,lights,wx) {
    view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    const condition = [lights.sun,lights.sky,lights.lamp,wx.sunDir.x,wx.sunDir.y,wx.sunDir.z,
      pane.uRingLight.value,pane.uCameraShape.value]
      .map(v=>Math.round(v*64)).join('/');
    if (key===condition && view.equals(previous)) return;
    const aspect = camera.aspect;
    const w = Math.max(1,Math.round(size*Math.min(1,aspect)));
    const h = Math.max(1,Math.round(size*Math.min(1,1/aspect)));
    target.setSize(w,h);
    pane.uMirrorSize.value.set(w,h);
    power.set(lights.sun,lights.sky,lights.lamp);
    solar.copy(wx.sunDir);
    reflectView(virtual,camera,reverse);
    device(pane.uCameraShape.value);
    // During temporal sampling the projection jitters by less than a pixel.
    // Save the unjittered transform for a stable reflection registration.
    renderRoom(renderer,virtual,viewRoom,target);
    pane.uMirrorVP.value.copy(view);
    key = condition;
    previous.copy(view);
  };
}
