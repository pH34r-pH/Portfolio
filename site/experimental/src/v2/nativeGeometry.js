import * as THREE from 'three';
import { smokeCache } from './nativeSmoke.js';

const stride=20;
export const vertexLayout={
  arrayStride:stride*4,
  attributes:[['float32x3',0],['float32x3',3],['float32x2',6],['float32x4',8],
    ['float32x4',12],['float32x4',16]].map(([format,offset],shaderLocation)=>({format,offset:offset*4,shaderLocation})),
};

function copy(dst,offset,attribute,i) {
  if(!attribute) return;
  for(let j=0;j<attribute.itemSize;j++) dst[offset+j]=attribute.getComponent(i,j);
}

function extraAttribute(a) {
  const names=['surface','aPolish','aSites','binding','aSeed','moistureFold','slope','aBlade','aPhyllid','aCarve','margin'];
  return a[names.find(key=>a[key])];
}
function packVertices(dst,a,points,count) {
  const ext=extraAttribute(a);
  const step=points?4:1;
  for(let i=0;i<count;i++){
    const j=i*step*stride;
    dst[j+3]=0; dst[j+4]=1; dst[j+5]=0;
    dst.fill(1,j+8,j+12);
    copy(dst,j,a.position,i);
    copy(dst,j+3,a.normal,i);
    copy(dst,j+6,a.uv,i);
    copy(dst,j+8,a.color??a.earth,i);
    copy(dst,j+12,ext,i);
    copy(dst,j+16,a.trim,i);
    copy(dst,j+19,a.panel,i);
    if(!points) continue;
    copy(dst,j+16,a.radius??a.spacing,i);
    copy(dst,j+17,a.density,i);
    for(let k=1;k<4;k++) dst.copyWithin(j+k*stride,j,j+stride);
    for(let k=0;k<4;k++){
      dst[j+k*stride+6]=k&1;
      dst[j+k*stride+7]=k>>1;
    }
  }
}

// Draw the active soil pages and depth-sorted splats from the shared
// vertex cache. A change in order only rewrites these six small indices.
export function quadIndices(array,order) {
  const count=order?.count??array.length/6;
  for(let i=0;i<count;i++) {
    const j=4*(order?order.getX(i):i),k=i*6;
    array[k]=j;
    array[k+1]=array[k+4]=j+1;
    array[k+2]=array[k+3]=j+2;
    array[k+5]=j+3;
  }
  return array;
}

function vertexRevision(attributes) {
  return Object.values(attributes).filter(a=>!a.isInstancedBufferAttribute)
    .map(a=>a.id+':'+(a.data??a).version).join('/');
}

function allocate(device,g,points,remove) {
  const count=g.attributes.position.count;
  const data=new Float32Array(stride*count*(points?4:1));
  const vertex=device.createBuffer({size:data.byteLength,usage:GPUBufferUsage.VERTEX|GPUBufferUsage.COPY_DST});
  const idx=points?new Uint32Array(count*6):g.index?.array;
  const format=idx?.BYTES_PER_ELEMENT===2?'uint16':'uint32';
  const index=idx && device.createBuffer({size:Math.ceil(idx.byteLength/4)*4,
    usage:GPUBufferUsage.INDEX|GPUBufferUsage.COPY_DST});
  function release() {
    vertex.destroy();
    index?.destroy();
    g.removeEventListener('dispose',release);
    remove();
  }
  g.addEventListener('dispose',release);
  let revision,wasIndex,indexVersion,depthVersion=0,position,positionVersion;
  function sync() {
    const a=g.attributes;
    const next=vertexRevision(a);
    const pos=a.position.data??a.position;
    if(pos!==position || pos.version!==positionVersion){
      position=pos;
      positionVersion=pos.version;
      depthVersion++;
    }
    if(next!==revision) {
      const n=points && !g.index?Math.min(count,g.drawRange.start+g.drawRange.count):count;
      packVertices(data,a,points,n);
      device.queue.writeBuffer(vertex,0,data,0,n*stride*(points?4:1));
      revision=next;
    }
    if(index && (wasIndex!==g.index || indexVersion!==g.index?.version)){
      const bytes=points?quadIndices(idx,g.index):g.index.array;
      if(bytes.byteLength%4) {
        const padded=new Uint8Array(index.size);
        padded.set(new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength));
        device.queue.writeBuffer(index,0,padded);
      } else device.queue.writeBuffer(index,0,bytes);
      depthVersion++;
      wasIndex=g.index;
      indexVersion=g.index?.version;
    }
  }
  return {sync,vertex,index,format,count,capacity:idx?.length,release,get depthVersion(){return depthVersion;}};
}

function resized(mesh,g,points) {
  return mesh.count!==g.attributes.position.count || (!points && mesh.capacity!==g.index?.count);
}

export function geometryCache(device) {
  const objects=new WeakMap();
  const smoke=smokeCache(device);
  return (obj,part,kind)=>{
    if(kind===8) return smoke(obj.geometry);
    const g=obj.geometry,points=obj.isPoints;
    let mesh=objects.get(g);
    if(mesh && resized(mesh,g,points)) {
      mesh.release();
      mesh=null;
    }
    if(!mesh) {
      mesh=allocate(device,g,points,()=>objects.delete(g));
      objects.set(g,mesh);
    }
    mesh.sync();
    const start=Math.max(part?.start??0,g.drawRange.start);
    const end=Math.min(part?part.start+part.count:Infinity,g.drawRange.start+g.drawRange.count,
      points?(g.index?.count??mesh.count):mesh.capacity??mesh.count);
    return {mesh,start:start*(points?6:1),count:(end-start)*(points?6:1)};
  };
}

const identity=new THREE.Matrix4().elements;
function population(obj,a) {
  if(obj.isInstancedMesh) return obj.count;
  if(obj.isPoints && obj.geometry.isInstancedBufferGeometry) return obj.geometry.instanceCount;
  return a.aSeed?.isInstancedBufferAttribute?obj.geometry.instanceCount:1;
}
export function writeInstances(dst,start,obj,id) {
  const a=obj.geometry.attributes;
  const ao=a.aSprigAO ?? a.aTuftAO;
  const hue=a.aSprigHue ?? a.aTuftHue;
  const count=population(obj,a);
  for(let i=0;i<count;i++) {
    const offset=(start+i)*20;
    if(obj.isInstancedMesh) {
      const matrix=obj.instanceMatrix.array;
      for(let j=0;j<16;j++) dst[offset+j]=matrix[16*i+j];
    } else dst.set(identity,offset);
    if(a.aSeed?.isInstancedBufferAttribute) copy(dst,offset+12,a.aSeed,i);
    if(obj.isPoints && obj.geometry.isInstancedBufferGeometry) dst[offset+3]=i;
    if(a.street) {
      dst[offset+3]=a.street.getX(i);
      dst[offset+7]=a.street.getY(i);
      dst[offset+11]=a.street.getZ(i);
    }
    if(hue){
      dst[offset+16]=hue.getX(i);
      dst[offset+17]=ao.getX(i);
      dst[offset+18]=a.aSprigSeed?.getX(i)??0;
      dst[offset+19]=id;
      continue;
    }
    dst.fill(1,offset+16,offset+19);
    copy(dst,offset+16,obj.instanceColor,i);
    dst[offset+19]=id;
  }
  return count;
}

// Draw consecutive items that share a pipeline without rebinding it.
export function drawWith(pass,items,choose) {
  let current;
  for(const item of items) {
    const pipeline=choose(item);
    if(!pipeline) continue;
    if(pipeline!==current) pass.setPipeline(pipeline);
    current=pipeline;
    pass.setBindGroup(1,item.group);
    issue(pass,item);
  }
}
// Resolve the opaque surfaces in depth first. Each sample of the room is
// then shaded once, by the surface that ends up visible.
export function layDepth(pass,programs,items) {
  drawWith(pass,items,({variant})=>variant && !variant.cutout && programs.depth[variant.cull]);
}

export function issue(pass,item) {
  const {mesh,start,count,instances,first}=item;
  pass.setVertexBuffer(0,mesh.vertex);
  // Each parcel is an instance. The four vertices advance from the
  // placement's own base so the shader can recover its material index.
  if(mesh.smoke) return pass.draw(4,count,4*first,start);
  if(mesh.index) {
    pass.setIndexBuffer(mesh.index,mesh.format);
    pass.drawIndexed(count,instances,start,0,first);
  } else pass.draw(count,instances,start,first);
}
