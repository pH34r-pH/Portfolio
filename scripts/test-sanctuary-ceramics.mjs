// node scripts/test-sanctuary-ceramics.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import * as T from 'three';
import { vessels, ceramicProfile } from '../site/experimental/src/v2/pottery.js';
import { addDeskProps } from '../site/experimental/src/v2/workspaceProps.js';
import { addShelfAccents } from '../site/experimental/src/v2/roomBuilder.js';
import { DESK_Y } from '../site/experimental/src/v2/deskBuilder.js';
import { materialList } from '../site/experimental/src/v2/nativeMaterials.js';

const files = new Map();
const loader = {
  enqueue(url,name) {
    assert(!files.has(name),'both vessels must share one atlas');
    files.set(name,readFileSync(new URL(url)));
    return new T.Texture({width:1,height:1,data:new Uint8Array(4)});
  },
};

function vesselsInRoom() {
  const mock = new Proxy({}, { get: () => () => mock });
  globalThis.document = { createElement: () => ({ getContext: () => mock }) };
  globalThis.Path2D = class {};
  const desk = { group:new T.Group(), brassMat:new T.MeshStandardMaterial(),
    woodTrimMat:new T.MeshStandardMaterial(), titaniumMat:new T.MeshStandardMaterial(),
    graniteMat:new T.MeshStandardMaterial() };
  desk.graniteMat.userData.contacts = {pencilBase:{value:new T.Vector3()}};
  addDeskProps(desk, {wetTex:null}, loader);
  const shelf = new T.Group();
  addShelfAccents(shelf,[.05,.45,.85],desk.woodTrimMat,loader);
  const [cup,tea] = desk.group.children.slice(-2);
  const vase = shelf.children.at(-1);
  assert(Math.abs(cup.position.y-DESK_Y) < 1e-7);
  assert(Math.abs(tea.position.y-DESK_Y-.057) < 1e-7);
  assert(Math.abs(vase.position.y-.960) < 1e-7);
  assert.equal(tea.geometry.parameters.segments,vessels.cup.sides);
  return [cup,vase];
}

function checkShape(mesh,spec) {
  const geo = mesh.geometry;
  const {position,normal,uv} = geo.attributes;
  const stride = ceramicProfile(spec).length;
  assert(mesh.castShadow && mesh.receiveShadow);
  assert.equal(position.count,stride*(spec.sides+1));
  assert(geo.index.count <= 3*16000);
  geo.computeBoundingBox();
  assert.equal(geo.boundingBox.min.y,0);
  assert(Math.abs(geo.boundingBox.max.y-spec.mouth/1000)<.00043);
  const vector = (attr,i) => new T.Vector3().fromBufferAttribute(attr,i);
  for (let i=0; i<stride; i++) {
    const j = i+stride*spec.sides;
    assert.deepEqual(vector(position,i),vector(position,j));
    assert.deepEqual(vector(normal,i),vector(normal,j));
    assert.equal(uv.getX(j)-uv.getX(i),1);
    assert.equal(uv.getY(i),uv.getY(j));
    assert(uv.getY(i)*512 >= spec.start+8 && uv.getY(i)*512 <= spec.end-8);
    if (i) assert(uv.getY(i)>uv.getY(i-1));
  }
  for (let i=0; i<position.count; i++) assert(Math.abs(vector(normal,i).length()-1)<1e-5);
  for (let i=0; i<geo.index.count; i+=3) {
    const [a,b,c] = geo.index.array.subarray(i,i+3);
    const face = new T.Triangle(vector(position,a),vector(position,b),vector(position,c));
    assert(face.getArea()>1e-12,'no collapsed pole triangles');
    assert(face.getNormal(new T.Vector3()).dot(vector(normal,a))>0,'outward winding');
  }
}

function meniscus(cup) {
  const {position} = cup.geometry.attributes;
  const rings = ceramicProfile(vessels.cup);
  for (const h of [57,58.5]) {
    const index = rings.findIndex(([,y,,inside]) => inside && y===h);
    assert(index>0);
    for (let i=index; i<position.count; i+=rings.length) {
      const r = Math.hypot(position.getX(i),position.getZ(i));
      assert(Math.abs(r-.0345)<.00001,'inside wall remains seated against the tea');
    }
  }
}

// Validate the actual native binding record, not only the Three material.
function checkNative(meshes) {
  globalThis.GPUBufferUsage = {STORAGE:1,VERTEX:2,INDEX:4,COPY_DST:8};
  globalThis.GPUTextureUsage = {COPY_DST:1,RENDER_ATTACHMENT:2,TEXTURE_BINDING:4};
  const uploads = [];
  const gpu = {
    queue:{writeBuffer() {},writeTexture(_,data) { uploads.push(data); }},
    createBuffer: () => ({}), createShaderModule() {}, createSampler() {},
    createTexture: info => ({ createView: () => info }),
    createBindGroup: ({entries}) => entries.map(entry=>entry.resource),
  };
  const scene = new T.Scene();
  scene.add(...meshes);
  meshes.forEach(m=>{ m.frustumCulled=false; });
  scene.updateMatrixWorld();
  const list = materialList(gpu,{},{}).list(scene,new T.PerspectiveCamera());
  assert.equal(list.solid.length,2);
  assert.equal(list.casters.length,2);
  assert.equal(uploads.length,4,'one fallback plus three shared textures');
  for (const {variant,group} of list.solid) {
    assert.equal(variant.bits & 15,15);
    assert.equal(group[2].format,'rgba8unorm-srgb');
    assert.equal(group[3].format,'rgba8unorm');
    assert.equal(group[4],group[5],'roughness and AO share storage');
  }
}

async function checkAtlases() {
  assert.equal(files.size,3);
  const bytes = [...files.values()].reduce((sum,f)=>sum+f.length,0);
  assert(bytes < 500000);
  const decode = async name => {
    const {data,info} = await sharp(files.get(name)).flip().raw().toBuffer({resolveWithObject:true});
    assert.deepEqual([info.width,info.height,info.channels],[512,512,3]);
    return data;
  };
  const pigment = await decode('glaze.webp');
  const finish = await decode('glaze_finish.webp');
  const normal = await decode('glaze_normal.webp');
  for (let i=0; i<normal.length; i+=3) {
    const length = Math.hypot(normal[i]-127.5,normal[i+1]-127.5,normal[i+2]-127.5);
    assert(Math.abs(length-127.5)<1.8);
    assert.equal(finish[i+2],0,'no metallic glaze');
  }
  for (const spec of Object.values(vessels)) {
    const rings = ceramicProfile(spec);
    const sample = (r,h) => 3*512*Math.floor(rings.find(([x,y])=>x===r && y===h)[2]*512);
    const foot = sample(spec===vessels.cup ? 23 : 34,0);
    const belly = spec===vessels.cup ? sample(36.2,38) : sample(55,54);
    const bowl = sample(0,spec===vessels.cup ? 14 : 12);
    assert(finish[foot+1]>finish[belly+1]+50,'exposed clay is rougher than the glaze');
    assert(finish[bowl]<finish[belly]-70,'interior is more occluded than the shoulder');
    assert(pigment[foot]>pigment[foot+2] && pigment[belly]<pigment[belly+2]);
  }
  return bytes;
}

const [cup,vase] = vesselsInRoom();
checkShape(cup,vessels.cup);
checkShape(vase,vessels.vase);
meniscus(cup);
for (const key of ['map','normalMap','roughnessMap','aoMap']) {
  assert.equal(cup.material[key],vase.material[key]);
  assert.equal(cup.material[key].wrapS,T.RepeatWrapping);
  assert.equal(cup.material[key].colorSpace,key==='map' ? T.SRGBColorSpace : T.NoColorSpace);
}
checkNative([cup,vase]);
console.log('Ceramic profiles, contact, binding and atlas checks passed.',await checkAtlases(),'bytes.');
