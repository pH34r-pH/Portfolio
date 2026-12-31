import * as THREE from 'three';
import { shadowCache } from './nativeShadows.js';
import { mirrorList } from './nativeMirrorList.js';
import { particleMaterial } from './nativeParticles.js';
import { districtMaterial } from './nativeSky.js';
import { opticsMaterial } from './nativeOptics.js';
import { waterMaterial } from './nativeWater.js';
import { stoneTextures } from './nativeStone.js';
import { geometryCache, writeInstances } from './nativeGeometry.js';
import { nativeTextures } from './nativeTextures.js';
import { opaqueVariant, ORM, TEA_CONTACT } from './nativeVariants.js';
import { CONCRETE, PILE } from './nativeArchitecture.js';
import { UPHOLSTERY } from './nativeUpholstery.js';
import { LIBRARY } from './nativeLibrary.js';

// Each record has the same layout as Material in nativeSurface.js. One
// draw can reference many placements, e.g. needles, moss or brass pins.
const words=80;

function special(obj,mat) {
  const u=mat.uniforms;
  if(obj.isPoints || u.uStorm || u.daylight) return particleMaterial(u,mat);
  if(u.uPlateDay) return {kind:2,...districtMaterial(mat)};
  if(u.uSite || u.uDispersion) return {kind:u.uSite?4:3,...opticsMaterial(mat)};
  const water=waterMaterial(mat);
  if(water) return {kind:u.uWaveTex?5:6,...water};
  return overlay(obj,mat,u);
}

function overlay(obj,mat,u) {
  if(u.uMirrorVP) return {kind:7,params:[u.uFilm.value,u.uRainAmt.value,u.uSnowAmt.value,u.uNightVis.value,
    u.uWind.value,u.uFogAmt.value,0,0]};
  if(u.uWetTex) return {kind:12,textures:[u.uWetTex.value]};
  if(u.strength) return {kind:13,params:[u.strength.value,...u.lean.value.toArray()]};
  if(u.uGroveCoverage) return finish(obj,mat);
  if(u.mask) return {kind:14,textures:[u.mask.value]};
  return null;
}

const flag=(value,bit)=>value?bit:0;
function uvTransform(t) {
  return t?[t.repeat.x,t.repeat.y,t.offset.x,t.offset.y]:[1,1,0,0];
}
// Slate uses neither an emission nor a bump map. Reuse those two UV
// transforms for the instrument cradles and the rotated notebook.
function slabContacts(data,textures,params) {
  textures[6]=data.slabWear;
  const {clockBase,barometerBase,padBase,padAxis}=data.contacts;
  const clock=clockBase.value,baro=barometerBase.value,book=padBase.value;
  params.splice(20,8,clock.x,clock.z,-baro.x,baro.z,book.x,book.z,padAxis.value.x,padAxis.value.y);
}
function finishFlags(a,mat) {
  const {map,normalMap,roughnessMap,aoMap,emissiveMap,bumpMap}=mat;
  return flag(map,1)+flag(normalMap,2)+flag(roughnessMap,4)+flag(aoMap,8)+flag(emissiveMap,16)+
    flag(mat.vertexColors,32)+flag(map?.userData.reflectiveFinish,64)+flag(a.binding,128)+
    flag(map?.wrapS===THREE.ClampToEdgeWrapping,256)+flag(a.aBlade || a.aPhyllid,512)+
    flag(bumpMap,1024)+flag(a.moistureFold,2048)+flag(a.aPhyllid,4096)+flag(mat.userData.turningOxide,8192)+
    flag(mat.userData.instrumentGlass,16384)+flag(mat.userData.instrumentBrass,32768)+flag(mat.userData.dial,65536)+
    flag(mat.userData.loopPile,PILE)+flag(mat.userData.concrete,CONCRETE)+flag(mat.userData.upholstery,UPHOLSTERY)+
    flag(mat.library,LIBRARY)+flag(roughnessMap && roughnessMap===mat.metalnessMap,ORM)+
    flag(mat.userData.teaLoaded,TEA_CONTACT);
}
// Fabric uses the spare emission and bump transforms for sheen and panel size.
function fabricFinish(mat,params) {
  if(mat.ink || mat.userData.upholstery) params.splice(20,4,...mat.sheenColor.toArray(),mat.sheen);
  if(mat.userData.upholstery) params.splice(24,2,...mat.userData.upholstery);
}
function finish(obj,mat) {
  const flags=finishFlags(obj.geometry.attributes,mat);
  const textures=[mat.map,mat.normalMap,mat.roughnessMap,mat.aoMap,mat.emissiveMap,mat.bumpMap];
  const params=[flags,mat.normalScale?.x??1,mat.normalScale?.y??1,mat.bumpScale??0,...textures.flatMap(uvTransform)];
  params.push(mat.aoMapIntensity??1,mat.specularIntensity??1,mat.clearcoatRoughness??0,mat.transmission??0);
  const stone=stoneTextures(mat.userData,textures);
  if(mat.userData.slabWear) slabContacts(mat.userData,textures,params);
  if(mat.trayWear) textures[6]=mat.trayWear();
  if(mat.bookCover) textures[5]=mat.bookCover;
  if(mat.library) {
    textures[6]=mat.library.field;
    params.splice(24,4,mat.library.x,mat.library.z,Number(mat.library.wood),1);
  }
  fabricFinish(mat,params);
  return {kind:mat.isMeshBasicMaterial?1:0,textures,params,stone};
}

// See SCAN_GAIN in roomGeometrySpec.js. Carved stones go without: they mix
// their own pigment into the slate scan.
const scanGain=({map,userData})=>userData.gain??map?.userData.gain??1;

// Slate wear and sand lighting are mutually exclusive. Reserve negative
// values for the live sand intensity so both fit the existing material block.
function packFinish(dst,offset,data,stone) {
  dst[offset+44]=data.turningOxide??data.walnutWear??0;
  dst[offset+45]=stone??0;
  dst[offset+46]=data.mahogany?2:Number(!!data.rosewood);
  dst[offset+47]=data.rakeLight ? -data.rakeLight.value : Number(!!data.slabWear);
}

const normal=new THREE.Matrix3();
const white=new THREE.Color(0xffffff),black=new THREE.Color(0);
function pack(dst,offset,obj,mat,{kind,params,stone}) {
  obj.matrixWorld.toArray(dst,offset);
  const n=normal.getNormalMatrix(obj.matrixWorld).elements;
  for(let i=0;i<3;i++) dst.set(n.slice(i*3,i*3+3),offset+16+i*4);
  const c=mat.color??white,e=mat.emissive??black;
  const gain=stone?1:scanGain(mat);
  dst.set([c.r*gain,c.g*gain,c.b*gain,mat.opacity],offset+28);
  dst.set([mat.roughness??.7,mat.metalness??0,mat.clearcoat??0,kind],offset+32);
  dst.set([e.r,e.g,e.b,mat.emissiveIntensity??1],offset+36);
  dst.set([mat.alphaTest??0,mat.side,Number(mat.transparent),Number(!!obj.isPoints)],offset+40);
  packFinish(dst,offset,mat.userData,stone);
  if(params) dst.set(params,offset+48);
}

function pool(device,size) {
  return {buffer:device.createBuffer({size:size*4,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),
    data:new Float32Array(size),flush(length){if(length) device.queue.writeBuffer(this.buffer,0,this.data,0,length);}};
}
function listMaterials(obj,visit) {
  if(!Array.isArray(obj.material)) visit(obj.material);
  else for(const part of obj.geometry.groups) visit(obj.material[part.materialIndex],part);
}

function passFor(kind,mat) {
  if(kind===8) return 'smoke';
  if(kind===2) return 'city';
  if(kind===3 || kind===4) return 'optics';
  if(kind===5 || kind===6) return 'water';
  if(!mat.transparent && !mat.transmission) return 'solid';
  return mat.blending===THREE.AdditiveBlending?'add':'glass';
}
function castsShadow(obj) {
  const a=obj.geometry.attributes;
  // The WebGL desk projector separately filters cotton. Include its
  // simulated shape in the native maps, even behind the viewing frustum.
  return !obj.isPoints && !!(obj.castShadow || obj.userData.groveCaster || a.aBlade || a.aPhyllid || a.moistureFold);
}
function describe(obj,mat,reflections) {
  if(!mat?.visible || mat.opacity===0 || mat.colorWrite===false) return null;
  const def=mat.isShaderMaterial?special(obj,mat):finish(obj,mat);
  // Plain keeps the last canvas for reuse. Only bind it while a print is selected.
  if(mat.ink?.uPrinted.value) {
    def.textures[6]=mat.ink.uHandPrint.value;
    def.params[0]|=131072;
  }

  // Dial plates carry only a colour map. The normal and roughness
  // transforms are free for the current directions of their hands.
  const dial=mat.userData.dial;
  if(dial) def.params.splice(8,8,...dial.axes.toArray(),...dial.extra.toArray());
  if(mat.userData.instrumentBrass || mat.userData.instrumentGlass) {
    const {sky,slate}=reflections;
    def.textures[4]=sky.uPlateDay.value;
    def.textures[5]=sky.uPlateNight.value;
    def.textures[6]=slate;
  }
  return def;
}

// Distance to the near side of an object's bounds. Many fittings are
// modelled in room coordinates, so their origins say nothing about depth.
const centre=new THREE.Vector3();
function nearDistance(obj,eye) {
  const bounds=obj.isInstancedMesh?obj.boundingSphere:obj.geometry.boundingSphere;
  return bounds?centre.copy(bounds.center).applyMatrix4(obj.matrixWorld).distanceTo(eye)-bounds.radius:0;
}

function selectMaterial(obj,mat,reflections,mirror) {
  const def=describe(obj,mat,reflections);
  if(def?.kind===7) {
    if(!mirror)return null;
    def.params.push(...mirror.previous);
  }
  return def;
}
function interior(kind) {
  // Also filter per material group on meshes with more than one finish.
  return kind!==2 && kind!==7 && kind!==10 && kind!==16;
}

function drawable(obj,camera) {
  return obj.geometry?.attributes.position?.count && obj.material && !obj.isLine &&
    obj.layers.test(camera.layers) && obj.count!==0 && obj.geometry.drawRange.count;
}

function surfaceMaps(mat,def,mirror,maps,sky) {
  if(def.kind===7) return mirror.group;
  if(def.kind===2) sky?.prepare(def,maps);
  const outside=def.kind===2 || def.kind===16;
  return maps(mat,def.textures??[],outside?sky?.view:undefined);
}
function prepareBinding(obj,mat,device,scene,camera) {
  if(obj.geometry.attributes.binding && obj.geometry.attributes.trim && !mat.map?.image) {
    obj.onBeforeRender({capabilities:{maxTextureSize:device.limits.maxTextureDimension2D}},scene,camera);
  }
}

// Repurpose the point-sprite lane on opaque meshes. Settled drawers
// take the ordinary camera path, so panning never replays the carvings.
function trackSurfaces() {
  const lastZ=new WeakMap();
  return (subjects,obj,item,data,id)=>{
    if(obj.geometry.attributes.moistureFold) {
      subjects.push({obj,item,drawer:0});
      return;
    }
    const drawer=obj.parent?.userData.drawerNumber;
    if(!drawer) return;
    const z=obj.matrixWorld.elements[14];
    const old=lastZ.get(obj);
    lastZ.set(obj,z);
    if(old===undefined || old===z) return;
    // The engraved cutout and bright fittings use the current frame only.
    const replay=obj.material.metalness<.25 && !obj.material.alphaTest;
    data[id*words+43]=replay?-1:-2;
    if(replay) subjects.push({obj,item,drawer});
  };
}

export function materialList(device,layout,stats,reflections,sky) {
  const materials=pool(device,words*2048),instances=pool(device,20*131072),optics=pool(device,4096);
  const maps=nativeTextures(device,layout),geometry=geometryCache(device),cache=shadowCache();
  const frustum=new THREE.Frustum(),clip=new THREE.Matrix4(),point=new THREE.Vector3();
  const reflectionsFor=mirrorList(device);
  const track=trackSurfaces();
  function list(scene,camera,backdrop=false,mirror=null) {
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    let id=0,first=0;
    const solid=[],glass=[],casters=[],subjects=[];
    const reflection=reflectionsFor(scene,camera,mirror);
    function submit(item,obj) {
      item.distance=point.setFromMatrixPosition(obj.matrixWorld).distanceToSquared(camera.position);
      if(item.pass!=='solid' && item.pass!=='city') return void glass.push(item);
      item.near=item.pass==='city'?Infinity:nearDistance(obj,camera.position);
      track(subjects,obj,item,materials.data,id-1);
      const plants=obj.userData.primaryPlants;
      if(plants===undefined) solid.push(item);
      else if(plants>0) solid.push({...item,instances:plants});
    }
    function visit(obj,mirrorOnly=false) {
      if(!drawable(obj,camera)) return;
      // The foreground pass owns these pixels, but the plant must still
      // cast shadows on the stand and the desk behind it.
      const visible=!mirrorOnly && !(backdrop && obj.userData.inspectionSurface) &&
        (!obj.frustumCulled || frustum.intersectsObject(obj));
      const casts=!mirrorOnly && castsShadow(obj);
      const inPane=reflection.visible(obj);
      if(!visible && !casts && !inPane) return;
      listMaterials(obj,(mat,part)=>{
        const def=selectMaterial(obj,mat,reflections,mirror);
        if(!def) return;
        const {kind,data}=def;
        const reflected=inPane && interior(kind);
        if(!visible && !casts && !reflected) return;
        const item=geometry(obj,part,kind);
        if(item.count<=0) return;
        pack(materials.data,id*words,obj,mat,def);
        if(data) optics.data.set(data,kind===3?2048:0);
        item.instances=writeInstances(instances.data,first,obj,id++);
        item.first=first;
        first+=item.instances;
        item.kind=kind;
        if(casts){
          item.model=obj.matrixWorld.elements;
          casters.push(item);
        }
        if(!visible && !reflected) return;
        prepareBinding(obj,mat,device,scene,camera);
        item.group=surfaceMaps(mat,def,mirror,maps,sky);
        item.order=obj.renderOrder;
        item.pass=passFor(kind,mat);
        item.variant=opaqueVariant(def,mat);
        if(reflected) reflection.submit(item,obj);
        if(visible) submit(item,obj);
      });
    }
    scene.traverseVisible(visit);
    reflection.finish(visit);
    materials.flush(id*words);
    instances.flush(first*20);
    optics.flush(4096);
    stats.draws=solid.length+glass.length;
    stats.instances=first;
    stats.casters=casters.length;
    cache.track(casters,instances.data);
    glass.sort((a,b)=>a.order-b.order || b.distance-a.distance);
    // The skyline fills whatever the room leaves uncovered.
    solid.sort((a,b)=>a.near-b.near || 0);
    return {solid,glass,casters,subjects};
  }
  return {list,cache,view:maps.view,buffers:[materials.buffer,instances.buffer,optics.buffer]};
}
