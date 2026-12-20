import * as THREE from 'three';

// Only objects whose shaded silhouette agrees with the position stream.
// The live plant sprites, spark, glass and water use separate renderers.
function opaque(m) {
  return m?.visible && m.colorWrite && !m.transparent && !m.alphaTest && !m.alphaHash && !m.transmission;
}

export function solid(material) {
  return opaque(material) && material.depthWrite && material.depthTest &&
    !material.displacementMap && !material.wireframe && !material.clippingPlanes?.length &&
    !material.isShaderMaterial && !material.polygonOffset && !material.stencilWrite;
}

function source(m) {
  if (!m.isMesh || m.isSkinnedMesh || m.isBatchedMesh || m.morphTargetInfluences) return false;
  const g=m.geometry;
  if (!g?.attributes.position || g.isInstancedBufferGeometry || g.attributes.aTuftHue || g.attributes.aSprigHue) return false;
  return Array.isArray(m.material) ? m.material.some(solid) : solid(m.material);
}

function version(a) {
  return a?.isInterleavedBufferAttribute ? a.data.version : a?.version;
}

function allocate(roots,limit) {
  const records=new Map(), packed=new Map();
  let vertices=0, indices=0, poses=0;
  function include(mesh) {
    if (!source(mesh) || records.has(mesh)) return;
    const g=mesh.geometry;
    let geo=packed.get(g);
    const count=mesh.instanceMatrix?.count ?? 1;
    const extra=geo ? 0 : 12*g.attributes.position.count+4*(g.index?.count ?? 0);
    if (12*vertices+4*indices+64*(poses+count)+extra>limit) {
      records.set(mesh,null);
      return;
    }
    if (!geo) {
      geo={g,vertex:vertices,index:indices,capacity:g.attributes.position.count,
        size:g.index?.count ?? 0,local:new THREE.Box3(),revision:0};
      packed.set(g,geo);
      vertices+=geo.capacity;
      indices+=geo.size;
    }
    records.set(mesh,{mesh,geo,first:poses,capacity:count,box:new THREE.Box3(),old:new THREE.Box3(),
      world:new THREE.Matrix4(),parts:[],revision:0,active:false});
    poses+=count;
  }
  for(const root of roots) root.traverse(include);
  return {records,vertices,indices,poses};
}

function upload(device,buffers,geo) {
  const {g}=geo, a=g.attributes.position, ix=g.index;
  if (geo.positions!==a || geo.pVersion!==version(a)) {
    let data=a.array;
    if (a.isInterleavedBufferAttribute || a.itemSize!==3 || a.normalized || !(data instanceof Float32Array)) {
      data=new Float32Array(a.count*3);
      for (let i=0;i<a.count;i++) {
        data[3*i]=a.getX(i);
        data[3*i+1]=a.getY(i);
        data[3*i+2]=a.getZ(i);
      }
    }
    geo.local.setFromArray(data);
    geo.positions=a;
    geo.pVersion=version(a);
    geo.revision++;
    device.queue.writeBuffer(buffers.vertex,geo.vertex*12,data);
  }
  if (ix && (geo.indices!==ix || geo.iVersion!==version(ix))) {
    geo.indices=ix;
    geo.iVersion=version(ix);
    geo.revision++;
    device.queue.writeBuffer(buffers.index,geo.index*4,new Uint32Array(ix.array));
  }
}

function ranges(r) {
  const {g,size,capacity}=r.geo;
  const {material,matrixWorld}=r.mesh;
  const mirror=matrixWorld.determinant()<0;
  let n=0,change=false;
  function part(mat,group) {
    if (!solid(mat)) return;
    const start=Math.max(g.drawRange.start,group.start);
    const end=Math.min(size || capacity,g.drawRange.start+g.drawRange.count,group.start+group.count);
    const count=end-start;
    if (count<3) return;
    const side=mat.side===THREE.DoubleSide ? 2 : Number(mirror !== (mat.side===THREE.BackSide));
    const old=r.parts[n];
    if (!old || old.start!==start || old.count!==count || old.side!==side) {
      r.parts[n]={start,count,side};
      change=true;
    }
    n++;
  }
  if (Array.isArray(material)) {
    for (const group of g.groups) part(material[group.materialIndex],group);
  } else part(material,g.drawRange);
  if (n!==r.parts.length) change=true;
  r.parts.length=n;
  return change;
}

const transform=new THREE.Matrix4(), box=new THREE.Box3(), size=new THREE.Vector3();
function updatePose(r,pose) {
  const {mesh}=r, im=mesh.instanceMatrix;
  const count=im ? mesh.count : 1;
  if (r.geo.revision===r.uploaded && r.count===count && r.im===im && r.iv===im?.version &&
      r.world.equals(mesh.matrixWorld)) return false;
  r.uploaded=r.geo.revision;
  r.world.copy(mesh.matrixWorld);
  r.im=im;
  r.iv=im?.version;
  r.count=count;
  r.box.makeEmpty();
  for(let k=0;k<count;k++) {
    if (im) transform.fromArray(im.array,16*k).premultiply(r.world);
    else transform.copy(r.world);
    transform.toArray(pose,16*(r.first+k));
    r.box.union(box.copy(r.geo.local).applyMatrix4(transform));
  }
  return true;
}

function invalid(r,m) {
  const g=m.geometry;
  return r.geo.g!==g || r.geo.capacity!==g.attributes.position.count ||
    r.geo.size!==(g.index?.count ?? 0) || r.capacity!==(m.instanceMatrix?.count ?? 1);
}

function visible(r,frustum) {
  return r.count && r.parts.length && frustum.intersectsBox(r.box);
}

function occluder(r) {
  r.box.getSize(size);
  const broad=Math.max(size.x*size.y,size.y*size.z,size.x*size.z)>.045;
  return broad && !r.im && r.revision===1 && !Array.isArray(r.mesh.material);
}

function track(record,cycle,dirtyRegion) {
  const active=record.inFrame===cycle;
  if (record.active===active && record.last===record.revision) return false;
  if (record.active) dirtyRegion.union(record.old);
  if (active) dirtyRegion.union(record.box);
  const redraw=active || record.active;
  record.active=active;
  record.last=record.revision;
  record.old.copy(record.box);
  return redraw;
}

// Share local geometry among clones. Only changed positions/indices are
// uploaded. One contiguous stream of model matrices supplies all draws.
export function roomGeometry(device,roots,options) {
  const limit=options.geometryBytes ?? (options.mobile ? 12 : 24)*1024**2;
  const {records,vertices,indices,poses}=allocate(roots,limit);
  const {COPY_DST,VERTEX,INDEX}=GPUBufferUsage;
  const make=(size,usage)=>device.createBuffer({size:Math.max(4,size),usage:usage|COPY_DST});
  const pose=new Float32Array(poses*16);
  const buffers={vertex:make(12*vertices,VERTEX),index:make(4*indices,INDEX),model:make(pose.byteLength,VERTEX)};
  const blockers=[], subjects=[], frustum=new THREE.Frustum();
  const dirtyRegion=new THREE.Box3();
  let cycle=0,changed=false,rebuild=false,dirty=false;
  function visit(mesh) {
    if (!source(mesh)) return;
    const r=records.get(mesh);
    if (r===null || r?.seen===cycle) return;
    if (!r || invalid(r,mesh)) {rebuild=true;return;}
    r.seen=cycle;
    if (!mesh.layers.test(layers)) return;
    upload(device,buffers,r.geo);
    const moved=updatePose(r,pose);
    if (moved) dirty=true;
    if (ranges(r) || moved) r.revision++;
    if (!visible(r,frustum)) return;
    r.inFrame=cycle;
    // Opaque subjects are added to the same attachment after the bounds query.
    (occluder(r) ? blockers : subjects).push(r);
  }
  let layers;
  function sync(camera,clip) {
    layers=camera.layers;
    cycle++;
    changed=rebuild=dirty=false;
    blockers.length=subjects.length=0;
    frustum.setFromProjectionMatrix(clip);
    dirtyRegion.makeEmpty();
    for(const root of roots) root.traverseVisible(visit);
    for(const r of records.values()) {
      if (r && track(r,cycle,dirtyRegion)) changed=true;
    }
    if (dirty && pose.length) device.queue.writeBuffer(buffers.model,0,pose);
    return {changed,rebuild};
  }
  return {sync,buffers,blockers,subjects,dirtyRegion,count:records.size,bytes:vertices*12+indices*4+pose.byteLength,
    dispose(){ for(const buffer of Object.values(buffers)) buffer.destroy(); }};
}
