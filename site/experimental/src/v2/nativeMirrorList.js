import * as THREE from 'three';
import { quadIndices } from './nativeGeometry.js';
import { reflectedGrove, viewOrder } from './nativeGrove.js';

// The mirrored tree needs its own far-to-near order, but the expensive
// per-vertex data, transforms, textures and relighting are shared.
function indexStream(device,geometry) {
  const order=viewOrder(geometry);
  const indices=new Uint32Array(order.index.count*6);
  const index=device.createBuffer({size:indices.byteLength,
    usage:GPUBufferUsage.INDEX|GPUBufferUsage.COPY_DST});
  function release() {
    geometry.removeEventListener('dispose',release);
    index.destroy();
  }
  geometry.addEventListener('dispose',release);
  return (item,camera)=>{
    const version=order.index.version;
    order.update(camera,true);
    if(version!==order.index.version) device.queue.writeBuffer(index,0,quadIndices(indices,order.index));
    return {...item,mesh:{...item.mesh,index}};
  };
}

function reflects(obj,mirror,tree) {
  if(!mirror?.capture || (tree && obj.parent===mirror.proxy)) return false;
  const u=obj.material.uniforms;
  if(u?.uMirrorVP || u?.uStorm || u?.daylight || u?.uPlateDay) return false;
  // Smoke, gem photons and droplets are displaced after vertices upload.
  // Respect their dynamic bounds policy rather than culling at rest.
  return !obj.frustumCulled || mirror.frustum.intersectsObject(obj);
}

const center=new THREE.Vector3();
function mirrorDistance(obj,eye) {
  const sphere=obj.isInstancedMesh?obj.boundingSphere:obj.geometry.boundingSphere;
  if(sphere) center.copy(sphere.center).applyMatrix4(obj.matrixWorld);
  else center.setFromMatrixPosition(obj.matrixWorld);
  return center.distanceToSquared(eye);
}

export function mirrorList(device) {
  const streams=new WeakMap();
  function sortedTree(item,camera,geometry) {
    if(!streams.has(geometry)) streams.set(geometry,indexStream(device,geometry));
    return streams.get(geometry)(item,camera);
  }
  return (scene,camera,mirror)=>{
    const tree=reflectedGrove(scene,mirror);
    function submit(item,obj) {
      // The primary sort uses the physical camera. Keep the virtual depth
      // on its own field, including for objects visible from both eyes.
      const draw=obj.material.uniforms?.domoto?sortedTree(item,camera,obj.geometry):item;
      draw.mirrorDistance=mirrorDistance(obj,mirror.eye);
      if(item.pass==='solid' || obj.name==='Frosted hallway pane') mirror.items.push(draw);
      else mirror.glass.push(draw);
    }
    function finish(visit) {
      if(!mirror?.capture) return;
      if(tree && !tree.visible) visit(tree,true);
      // The lens hides its own body from the primary camera only.
      if(mirror.tripod && !mirror.tripod.visible){
        for(const child of mirror.tripod.children) child.traverseVisible(obj=>visit(obj,true));
      }
      mirror.items.sort((a,b)=>a.mirrorDistance-b.mirrorDistance);
      mirror.glass.sort((a,b)=>a.order-b.order || b.mirrorDistance-a.mirrorDistance);
    }
    return {submit,finish,visible:obj=>reflects(obj,mirror,tree)};
  };
}
