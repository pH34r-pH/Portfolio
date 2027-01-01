import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { createBeveledBox } from './geoUtils.js';
import { cutTimber } from './rosewood.js';
import { finishHardwood } from './mahogany.js';

// Geometry adapted from "Laughing Buddha Statue" by Tyler Jackson, CC BY
// 4.0. See the live camera credits and design/sanctuary-hardware.md.
export const HOTEI={x:.645,z:-.881,yaw:-.22,height:.198,seat:.030};

const anchors=[[-.075,.053],[.075,.053],[0,-.052]];
// Ambient visibility at a sphere's tangent point under the stand. Keep
// the projected direct shadows independent of this short-range effect.
export function standContact(wgsl) {
  const vec=wgsl?'vec2f':'vec2';
  const c=Math.cos(HOTEI.yaw),s=Math.sin(HOTEI.yaw);
  const balls=anchors.map(([x,z])=>`length(q-${vec}(${x.toFixed(4)},${z.toFixed(4)}))`);
  return `
    ${wgsl?'fn standLight(p:vec2f)->f32':'float standLight(vec2 p)'}{
      ${wgsl?'let':'vec2'} t=p-${vec}(${HOTEI.x},${HOTEI.z});
      ${wgsl?'let':'vec2'} q=${vec}(dot(t,${vec}(${c},${-s})),dot(t,${vec}(${s},${c})));
      ${wgsl?'let':'float'} d=min(${balls[0]},min(${balls[1]},${balls[2]}));
      ${wgsl?'let':'float'} gap=length(max(abs(q)-${vec}(.082,.051),${vec}(0.)));
      return (1.-.83*exp2(-d/.007))*(.48+.52*smoothstep(0.,.044,gap));
    }
  `;
}

// At a distance a pixel can cover many triangles. Derivatives of just
// one of them miss the spread of the neighbouring reflected directions.
// Keep the scan's silhouette and store local slope variance and mean
// squared edge length (mm²) in the unused UV pair, shared by both paths.
function polishNormals(geometry) {
  const { position, normal } = geometry.attributes;
  const moments = new Float32Array(position.count * 2);
  const sums = new Float32Array(position.count * 4);
  const index = geometry.index.array;
  const a = new THREE.Vector3(), b = a.clone(), delta = a.clone();
  for (let k = 0; k < index.length; k++) {
    const i = index[k], j = index[k % 3 === 2 ? k - 2 : k + 1];
    a.fromBufferAttribute(normal, i);
    b.fromBufferAttribute(normal, j);
    const cosine = THREE.MathUtils.clamp(a.dot(b), 0, 1);
    // Filter chatter along the polish, never across a deeply incised fold.
    const weight = THREE.MathUtils.smoothstep(cosine, .52, .95);
    sums[4*i] += weight * b.x;
    sums[4*i+1] += weight * b.y;
    sums[4*i+2] += weight * b.z;
    sums[4*i+3] += weight;
    moments[2*i] += 2 * (1 - cosine) * weight;
    delta.fromBufferAttribute(position, i).sub(b.fromBufferAttribute(position, j));
    moments[2*i+1] += 1e6 * delta.lengthSq() * weight;
  }
  for (let i = 0; i < position.count; i++) {
    const total = Math.max(1, sums[4*i+3]);
    a.fromBufferAttribute(normal, i);
    b.fromArray(sums, 4*i).multiplyScalar(1 / total);
    a.lerp(b, .54).normalize();
    normal.setXYZ(i, a.x, a.y, a.z);
    moments[2*i] /= total;
    moments[2*i+1] = Math.max(.01, moments[2*i+1] / total);
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(moments, 2));
}

export function carving(buffer) {
  const view=new DataView(buffer);
  const count=view.getUint32(4,true), length=view.getUint32(8,true);
  if(view.getUint32(0)!==0x484f5431 || !count || count>65535 || length%3 ||
      12+7*count+2*length!==buffer.byteLength) throw Error('Invalid Hotei mesh');
  const xyz=new Int16Array(buffer,12,count*3);
  const positions=Float32Array.from(xyz,n=>n*.00001);
  const indices=new Uint16Array(buffer,12+6*count,length);
  for(let i=1;i<indices.length;i++) indices[i]+=indices[i-1];
  const opening=new Uint8Array(buffer,12+6*count+2*length);
  const tint=new Uint8Array(count*3);
  for(let i=0;i<count;i++) tint.fill(opening[i],3*i,3*i+3);
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.BufferAttribute(tint,3,true));
  geometry.setIndex(new THREE.BufferAttribute(indices,1));
  geometry.computeVertexNormals();
  polishNormals(geometry);
  return geometry;
}

function piece(geometry,material,name) {
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name=name;
  mesh.castShadow=mesh.receiveShadow=true;
  return mesh;
}

// Keep the dark glaze, with a separate lengthwise cut for the slab and
// turned stock. These coordinates stay attached when instancing the feet.
function glazedBoard(geometry,seed,cut=-1) {
  const {uv}=geometry.attributes;
  // Negative cut IDs bypass the instrument housing in the shared finish.
  for(let i=0;i<uv.count;i++) uv.setXY(i,cut,seed);
  return geometry;
}

export function hoteiDisplay(geometry,deskY) {
  const group=new THREE.Group();
  group.name='Hotei on a three-footed stand';
  group.userData.kind='hotei';
  group.position.set(HOTEI.x,deskY,HOTEI.z);
  group.rotation.y=HOTEI.yaw;
  const lacquer=new THREE.MeshPhysicalMaterial({
    roughness:.33,clearcoat:.76,clearcoatRoughness:.16,
  });
  // Absorption per channel over the red timber, for a dark umber finish.
  lacquer.color.setRGB(.135,.31,.42);
  lacquer.userData.mahogany=true;
  lacquer.onBeforeCompile=finishHardwood;
  const slab=piece(glazedBoard(createBeveledBox(.198,.012,.136,.0022,5),1.42,-2),lacquer,'Lacquered display slab');
  slab.position.y=HOTEI.seat-.006;
  group.add(slab);
  // Each turned ball is seated two millimetres into the underside.
  const feet=new THREE.InstancedMesh(glazedBoard(new THREE.SphereGeometry(.01,32,24),1.81),lacquer,3);
  feet.name='Three turned ball feet';
  feet.castShadow=feet.receiveShadow=true;
  anchors.forEach(([x,z],i)=>feet.setMatrixAt(i,new THREE.Matrix4().makeTranslation(x,.01,z)));
  group.add(feet);
  const wood=new THREE.MeshPhysicalMaterial({
    vertexColors:true,roughness:.265,clearcoat:.67,clearcoatRoughness:.228,ior:1.50,
  });
  wood.name='French-polished rosewood';
  wood.userData.rosewood=true;
  wood.onBeforeCompile=cutTimber;
  const figure=piece(geometry,wood,'Laughing Buddha');
  figure.position.y=HOTEI.seat;
  group.add(figure);
  return group;
}

export async function mountHotei(group,deskY) {
  const response=await fetch(new URL('../../assets/hotei.bin',import.meta.url));
  if(!response.ok) throw Error('Missing Hotei carving');
  const stream=response.body.pipeThrough(new DecompressionStream('gzip'));
  const geometry=carving(await new Response(stream).arrayBuffer());
  group.add(hoteiDisplay(geometry,deskY));
}
