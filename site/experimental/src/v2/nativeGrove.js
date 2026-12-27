import * as THREE from 'three';
import { sunBracket, transportData } from './splatData.js';

const assets = new URL('../../assets/v17_splats/', import.meta.url);
const channel = .28209479177387814 / .15;

// Domoto is a packed, gzip-compressed SPZ v3. Reject any other layout
// before addressing the SoA fields or matching the transport sidecar.
function capture(bytes) {
  const header = new DataView(bytes);
  const count = header.getUint32(8, true);
  if (header.getUint32(0, true) !== 0x5053474e || header.getUint32(4, true) !== 3 ||
      !count || count > 85000 || header.getUint8(12) !== 1 || bytes.byteLength !== 16 + 29 * count) {
    throw new Error('Unsupported Domoto capture');
  }
  const unit = 2 ** -header.getUint8(13);
  const raw = new Uint8Array(bytes, 16);
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < pos.length; i++) {
    const j = i*3;
    const value = raw[j] | (raw[j+1]<<8) | (raw[j+2]<<16);
    pos[i] = (value<<8>>8)*unit;
  }
  const getSplat = i => ({ center: new THREE.Vector3().fromArray(pos, i*3) });
  return { pos, raw, getSplat, numSplats: count };
}

// SPZ v3 stores the largest component index and three signed 10-bit
// values. Recover the omitted component and precompute R * diag(s).
function axes(raw, id, count, scratch) {
  const { values, rotation, matrix, scale } = scratch;
  const j = count*16 + 4*id;
  let packed = raw[j] | raw[j+1]<<8 | raw[j+2]<<16 | raw[j+3]<<24;
  const largest = packed >>> 30;
  let norm = 0;
  for (let i = 3; i >= 0; i--) {
    if (i === largest) continue;
    const x = (packed & 511) * (packed & 512 ? -1 : 1) / (511*Math.SQRT2);
    values[i] = x;
    norm += x*x;
    packed >>>= 10;
  }
  values[largest] = Math.sqrt(Math.max(0,1-norm));
  const k = count*13 + 3*id;
  scale.set(raw[k],raw[k+1],raw[k+2]);
  scale.set(Math.exp(scale.x/16-10),Math.exp(scale.y/16-10),Math.exp(scale.z/16-10));
  return matrix.makeRotationFromQuaternion(rotation.fromArray(values)).scale(scale).elements;
}

// Store only six distinct terms of the symmetric covariance, in metres
// squared. Projection changes with the camera, the upload does not.
function covariance(r, a, b, j) {
  a[j]   = r[0]*r[0]+r[4]*r[4]+r[8]*r[8];
  a[j+1] = r[0]*r[1]+r[4]*r[5]+r[8]*r[9];
  a[j+2] = r[0]*r[2]+r[4]*r[6]+r[8]*r[10];
  a[j+3] = r[1]*r[1]+r[5]*r[5]+r[9]*r[9];
  b[j]   = r[1]*r[2]+r[5]*r[6]+r[9]*r[10];
  b[j+1] = r[2]*r[2]+r[6]*r[6]+r[10]*r[10];
}

function pigment(raw, light, attrs, i, count) {
  const j = i*8;
  const x = 2*light[j]/255 - 1, y = 2*light[j+1]/255 - 1;
  const z = 1 - Math.abs(x) - Math.abs(y);
  const a = x + Math.sign(x)*Math.min(0,z), b = y + Math.sign(y)*Math.min(0,z);
  const len = Math.hypot(a,b,z);
  attrs.normal.setXYZ(i,a/len,b/len,z/len);
  const k = count*10+i*3;
  const r = Math.max(0,.5+channel*(raw[k]/255-.5));
  const g = Math.max(0,.5+channel*(raw[k+1]/255-.5));
  const blue = Math.max(0,.5+channel*(raw[k+2]/255-.5));
  const luminance = Math.max(.045,.213*r+.715*g+.072*blue);
  const gain = .72 + .28 * THREE.MathUtils.clamp(light[j+7]/(255*luminance),.68,1.38);
  attrs.color.setXYZ(i,r*r*gain*gain,g*g*gain*gain,blue*blue*gain*gain);
  attrs.trim.setZ(i,raw[9*count+i] | light[j+2]<<8 | light[j+3]<<16);
  attrs.trim.setW(i,light[j+4] | light[j+5]<<8 | light[j+6]<<16);
}

export async function nativeGrove(bytes, transfer) {
  const model = capture(bytes);
  const { pos, raw, numSplats: count } = model;
  const light = transportData(transfer, model);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.BufferAttribute(pos,3));
  for (const [key,size] of [['normal',3],['color',3],['surface',4],['trim',4]]) {
    geo.setAttribute(key,new THREE.BufferAttribute(new Float32Array(count*size),size));
  }
  const attrs = geo.attributes;
  const scratch = { rotation:new THREE.Quaternion(), matrix:new THREE.Matrix4(),
    scale:new THREE.Vector3(), values:new Float32Array(4) };
  for (let i = 0; i < count; i++) {
    if (i && !(i % 12288)) await new Promise(resolve => setTimeout(resolve,0));
    const r = axes(raw,i,count,scratch);
    covariance(r,attrs.surface.array,attrs.trim.array,i*4);
    pigment(raw,light,attrs,i,count);
  }
  geo.computeBoundingSphere();
  geo.boundingSphere.radius += .08;
  const mat = new THREE.ShaderMaterial({
    uniforms: { domoto:{value:2} }, transparent:true, depthWrite:false,
  });
  const tree = new THREE.Points(geo,mat);
  tree.name = 'Redwood | native Gaussian capture';
  tree.raycast = () => {};
  const sort = viewOrder(geo);
  geo.setIndex(sort.index);
  tree.userData.sort = camera => sort.update(camera,false);
  return tree;
}

// A translation alone never changes camera-space depth order. When the
// view turns, bucket the centres back-to-front in quarter-millimetre bins.
// Reuse the scratch arrays and upload indices only. Cap sorting at 12 Hz.
export function viewOrder(geo) {
  const count = geo.attributes.position.count;
  const pos = geo.attributes.position.array;
  const bins = new Uint32Array(4096), keys = new Uint16Array(count);
  const index = new THREE.BufferAttribute(new Uint32Array(count),1).setUsage(THREE.DynamicDrawUsage);
  const { center, radius } = geo.boundingSphere;
  const axis = new THREE.Vector3(), last = new THREE.Vector3();
  const gain = 2047 / radius;
  let updated = -Infinity;
  function update(camera,reflected) {
    const now = performance.now();
    const view = camera.matrixWorldInverse.elements;
    axis.set(view[2],view[6],reflected ? -view[10] : view[10]);
    if (now - updated < 84 || axis.dot(last) > .99955) return;
    last.copy(axis);
    updated = now;
    bins.fill(0);
    const bias = 2048 - gain*axis.dot(center);
    for (let i=0; i<count; i++) {
      const j = i*3;
      const depth = axis.x*pos[j] + axis.y*pos[j+1] + axis.z*pos[j+2];
      keys[i] = bias + gain*depth;
      bins[keys[i]]++;
    }
    let offset = 0;
    for (let i=0; i<bins.length; i++) {
      const n = bins[i];
      bins[i] = offset;
      offset += n;
    }
    for (let i=0; i<count; i++) index.array[bins[keys[i]]++] = i;
    index.needsUpdate = true;
  }
  return {index,update};
}

async function load() {
  const [model,light] = await Promise.all(['domoto.spz','domoto-light.bin'].map(file=>fetch(new URL(file,assets))));
  if (!model.ok || !light.ok) throw new Error('Domoto capture unavailable');
  const stream = model.body.pipeThrough(new DecompressionStream('gzip'));
  const buffers = await Promise.all([new Response(stream).arrayBuffer(),light.arrayBuffer()]);
  return nativeGrove(...buffers);
}

// The main camera can look past the tree while its reflection is still
// clearly visible. Stream the same asset for either view. Keep the near
// mesh when active and never change the primary camera's visibility.
const views = new WeakMap();
const crown = new THREE.Sphere(new THREE.Vector3(-1.32,.66,-.78),.77);
export function reflectedGrove(scene,mirror) {
  if (!mirror?.capture || !views.has(scene) || !mirror.frustum.intersectsSphere(crown)) return;
  return views.get(scene)();
}

export function nativeGroveView(scene, sun) {
  let loading = false, tree, meshActive = false;
  function request() {
    if (loading) return;
    loading = true;
    load().then(points => {
      tree = points;
      tree.visible = false;
      scene.add(tree);
    }).catch(error => console.warn('Keeping the solid redwood',error));
  }
  function relight() {
    // Invert the solar track once here. The last two hours of the
    // arc lie beyond the last baked sample and both clamp to it.
    const x = (sun?.position.x ?? 0) / 4.86;
    const hour = 11 + Math.asin(THREE.MathUtils.clamp(x,-1,1)) / .207;
    tree.material.uniforms.domoto.value = sunBracket(hour);
  }
  views.set(scene,()=>{
    if (meshActive) return;
    request();
    if (tree && !tree.visible) relight();
    return tree;
  });
  return function display(native, visible, near, camera) {
    meshActive = native && near && visible;
    if (native && visible && !near) request();
    if (tree) tree.visible = Boolean(native && visible && !near);
    if (tree?.visible) {
      tree.userData.sort(camera);
      relight();
    }
    return tree?.visible;
  };
}
