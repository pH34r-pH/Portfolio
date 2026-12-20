import * as THREE from 'three';

function materialId(mesh) {
  const a=mesh.geometry.attributes;
  if (mesh.isInstancedMesh) return a.aTuftHue ? 1 : 2;
  if (mesh.name==='Domoto | fern') return 3;
  if (mesh.name==='Domoto | soil') return 4;
  if (mesh.name.includes('trunks')) return 5;
  if (mesh.name==='Domoto | feeder roots') return 7;
  return 6;
}

// Share a single vertex layout across the grove. Preserve the world-space
// vertices and independent sky factors from the light bake.
function vertices(geometry) {
  const a=geometry.attributes;
  const uv=a.uv ?? a.aPhyllid ?? a.aBlade;
  const data=new Float32Array(a.position.count*12);
  for(let i=0,j=0; i<a.position.count; i++,j+=12){
    for(let k=0; k<3; k++){
      data[j+k]=a.position.array[3*i+k];
      data[j+3+k]=a.normal.array[3*i+k];
      data[j+6+k]=a.color.array[3*i+k];
    }
    data[j+9]=uv?.getX(i) ?? 0;
    data[j+10]=uv?.getY(i) ?? 0;
    data[j+11]=a.aTreeAmbient?.getX(i) ?? 1;
  }
  return data;
}

const identity=new THREE.Matrix4();
function transforms(mesh,data) {
  const a=mesh.geometry.attributes;
  if (!mesh.isInstancedMesh) return identity.toArray(data,0);
  const m=mesh.instanceMatrix.array;
  for(let i=0; i<mesh.count; i++) {
    for(let k=0;k<16;k++) data[i*20+k]=m[i*16+k];
    data[i*20+16]=(a.aTuftHue ?? a.aSprigHue).getX(i);
    data[i*20+17]=(a.aTuftAO ?? a.aSprigAO).getX(i);
    data[i*20+18]=a.aSprigSeed?.getX(i) ?? 0;
  }
  return data;
}

function layout(stride,mode,first,counts) {
  let offset=0;
  const attributes=counts.map((count,i)=>{
    const attribute={shaderLocation:first+i,offset,format:count===1?'float32':'float32x'+count};
    offset+=4*count;
    return attribute;
  });
  return {arrayStride:stride,stepMode:mode,attributes};
}
export const inspectionLayout=[
  layout(48,'vertex',0,[3,3,3,2,1]),layout(80,'instance',5,[4,4,4,4,4]),
];

// Separate roots from the mineral bed without branching on a varying UV
// in the fragment shader or changing any triangles in the source mesh.
function parts(mesh,id) {
  const index=mesh.geometry.index.array;
  if(id!==4) return [{id,index}];
  const uv=mesh.geometry.attributes.uv;
  const earth=[],wood=[];
  for(let i=0;i<index.length;i+=3) {
    const list=uv.getX(index[i])>1.5 ? wood : earth;
    list.push(index[i],index[i+1],index[i+2]);
  }
  return [{id:4,index:new index.constructor(earth)},{id:7,index:new index.constructor(wood)}];
}

function staticBuffer(device,usage,data) {
  const buffer=device.createBuffer({size:(data.byteLength+3)&~3,usage,mappedAtCreation:true});
  new data.constructor(buffer.getMappedRange()).set(data);
  buffer.unmap();
  return buffer;
}

function batch(device,mesh,bindings) {
  const id=materialId(mesh);
  const {VERTEX,INDEX,COPY_DST}=GPUBufferUsage;
  const vertex=staticBuffer(device,VERTEX,vertices(mesh.geometry));
  const groups=parts(mesh,id).map(({id,index})=>({
    id,buffer:staticBuffer(device,INDEX,index),format:index.BYTES_PER_ELEMENT===4?'uint32':'uint16',count:index.length,
  }));
  const pose=new Float32Array((mesh.instanceMatrix?.count ?? 1)*20);
  const buffer=device.createBuffer({size:pose.byteLength,usage:VERTEX|COPY_DST});
  let version=-1,uploaded=0,previous=0;
  return (pass,camera)=>{
    const count=mesh.isInstancedMesh ? mesh.count : 1;
    const next=mesh.instanceMatrix?.version ?? 0;
    const changed=previous!==count || (count>0 && version!==next);
    previous=count;
    if (!count) return changed;
    if (version!==next || count>uploaded) {
      uploaded=count;
      device.queue.writeBuffer(buffer,0,transforms(mesh,pose),0,count*20);
      version=next;
    }
    pass.setVertexBuffer(0,vertex);
    pass.setVertexBuffer(1,buffer);
    if (camera && id===5) mesh.onBeforeRender(null,null,camera);
    const crop=mesh.geometry.drawRange;
    for (const item of groups) {
      pass.setBindGroup(1,bindings[item.id]);
      pass.setIndexBuffer(item.buffer,item.format);
      pass.drawIndexed(Math.min(item.count,crop.count),count,crop.start);
    }
    if (camera && id===5) mesh.onAfterRender();
    return changed;
  };
}

export function inspectionGeometry(device,group,layout) {
  const bindings=Array.from({length:8},(_,kind)=>{
    const buffer=staticBuffer(device,GPUBufferUsage.UNIFORM,new Uint32Array([kind]));
    return device.createBindGroup({layout,entries:[{binding:0,resource:{buffer}}]});
  });
  const cameraBatches=[],moving=[],shadowBatches=[];
  group.traverse(mesh=>{
    if(!mesh.isMesh || mesh.name==='Domoto | slate') return;
    mesh.userData.inspectionSurface=true;
    const draw=batch(device,mesh,bindings);
    // Wind moves needles every frame. Exclude them from the visibility
    // proof, so their motion can never reveal an ungenerated page.
    (materialId(mesh)===2?moving:cameraBatches).push(draw);
    if(!mesh.isInstancedMesh) shadowBatches.push(draw);
  });
  for(const mesh of group.userData.shadowSources) shadowBatches.push(batch(device,mesh,bindings));
  function draw(pass,camera) {
    let changed=false;
    for(const batch of camera ? cameraBatches : shadowBatches) {
      if (batch(pass,camera)) changed=true;
    }
    return changed;
  }
  draw.needles=(pass,camera)=>{for(const batch of moving) batch(pass,camera);};
  return draw;
}
