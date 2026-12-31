import * as THREE from 'three';
import { finishFilter, finishPair, slopeGain } from './finishMips.js';

// External images are assets only. All scene colour and depth stay on-device.
const triangle = `
@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
  return vec4f(vec2f(f32(i&2u),f32((i<<1u)&2u))*2.-1.,0.,1.);
}`;

const downsample = `
@group(0) @binding(0) var src:texture_2d<f32>;
@group(0) @binding(1) var linear:sampler;
@fragment fn fs(@builtin(position) p:vec4f)->@location(0) vec4f{
  let size=vec2f(max(textureDimensions(src)/2u,vec2u(1)));
  return textureSampleLevel(src,linear,p.xy/size,0.);
}`;

function mipGenerator(device) {
  const sampler=device.createSampler({minFilter:'linear',magFilter:'linear'});
  const pipelines=new Map();
  function program(textures,profile) {
    const key=profile || textures[0].format;
    if(!pipelines.has(key)) {
      const module=device.createShaderModule({code:triangle+(profile?finishFilter:downsample)});
      const targets=textures.map(({format})=>({format}));
      const constants=profile?{slopeGain:slopeGain[profile]}:{};
      pipelines.set(key,device.createRenderPipeline({
        layout:'auto',vertex:{module,entryPoint:'vs'},fragment:{module,entryPoint:'fs',targets,constants},
      }));
    }
    return pipelines.get(key);
  }
  return (textures,profile)=>{
    const pipeline=program(textures,profile),encoder=device.createCommandEncoder();
    const level=i=>textures.map(t=>t.createView({baseMipLevel:i,mipLevelCount:1}));
    let src=level(0);
    for(let i=1;i<textures[0].mipLevelCount;i++){
      const dest=level(i);
      const colorAttachments=dest.map(view=>({view,loadOp:'clear',storeOp:'store'}));
      const pass=encoder.beginRenderPass({colorAttachments});
      pass.setPipeline(pipeline);
      const entries=[{binding:0,resource:src[0]},{binding:1,resource:src[1]??sampler}];
      pass.setBindGroup(0,device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries}));
      pass.draw(3);
      pass.end();
      src=dest;
    }
    device.queue.submit([encoder.finish()]);
  };
}

function textureFormat(tex) {
  if(tex.colorSpace===THREE.SRGBColorSpace) return 'rgba8unorm-srgb';
  const channels=tex.format===THREE.RedFormat?'r':tex.format===THREE.RGFormat?'rg':'rgba';
  return channels+([THREE.HalfFloatType,THREE.FloatType].includes(tex.type)?'16float':'8unorm');
}

function upload(device,texture,tex) {
  const {image,flipY}=tex;
  const {width,height}=image;
  if(!image.data) {
    device.queue.copyExternalImageToTexture({source:image,flipY},{texture},[width,height]);
    return;
  }
  const data=tex.type===THREE.FloatType?Uint16Array.from(image.data,THREE.DataUtils.toHalfFloat):image.data;
  device.queue.writeTexture({texture},data,{bytesPerRow:data.byteLength/height},[width,height]);
}

// The tool-mark map packs oxide, roughness and normal slope in linear
// bytes. Average those channels across a pixel, even on the receding
// side of a bezel. Keep data lookup tables and live fields at level 0.
function mipLevels(tex,{width,height,data}) {
  if(!tex.generateMipmaps || (data && !tex.userData.mipmappedFinish)) return 1;
  return 1+Math.floor(Math.log2(Math.max(width,height)));
}

function needsAllocation(t,width,height,format,mipLevelCount) {
  return !t || t.width!==width || t.height!==height || t.format!==format || t.mipLevelCount!==mipLevelCount;
}

export function nativeTextures(device,layout) {
  const gen=mipGenerator(device),cache=new WeakMap(),groups=new WeakMap();
  const usage=GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.RENDER_ATTACHMENT;
  const white=device.createTexture({size:[1,1],format:'rgba8unorm',usage});
  device.queue.writeTexture({texture:white},new Uint8Array([255,255,255,255]),{},[1,1]);
  const fallback=white.createView();
  const linear={magFilter:'linear',minFilter:'linear',mipmapFilter:'linear'};
  const repeat=device.createSampler({...linear,addressModeU:'repeat',addressModeV:'repeat',maxAnisotropy:4});
  const clamp=device.createSampler(linear);
  function record(tex) {
    const entry={};
    cache.set(tex,entry);
    function dispose() {
      entry.texture?.destroy();
      cache.delete(tex);
      tex.removeEventListener('dispose',dispose);
    }
    entry.dispose=dispose;
    tex.addEventListener('dispose',dispose);
    return entry;
  }
  function view(tex,paired=false) {
    const img=tex?.image;
    if(!img?.width || !img.height || tex.isRenderTargetTexture || tex.isFramebufferTexture) return fallback;
    const slot=cache.get(tex) ?? record(tex);
    if(slot.version===tex.version && slot.image===img) return slot.view;
    const {width,height}=img,format=textureFormat(tex);
    const mipLevelCount=mipLevels(tex,img);
    const t=slot.texture;
    if(needsAllocation(t,width,height,format,mipLevelCount)) {
      t?.destroy();
      slot.texture=device.createTexture({size:[width,height],format,usage,mipLevelCount});
      slot.view=slot.texture.createView();
    }
    upload(device,slot.texture,tex);
    slot.filtered=null;
    if(mipLevelCount>1 && !paired) gen([slot.texture]);
    slot.version=tex.version;
    slot.image=img;
    return slot.view;
  }
  function views(maps,slots=[],count=maps.length) {
    const profile=finishPair(maps[1],maps[2]);
    for(let i=0;i<count;i++) slots.push(view(maps[i],profile && (i===1 || i===2)));
    if(profile) {
      const normal=cache.get(maps[1]),rough=cache.get(maps[2]);
      if(!normal.filtered || normal.filtered!==rough.filtered){
        gen([normal.texture,rough.texture],profile);
        normal.filtered=rough.filtered={};
      }
    }
    return slots;
  }
  function bindMaps(material,maps,skyView){
    const old=groups.get(material);
    const slots=views(maps,[clamp,repeat],7);
    if(skyView) slots[8]=skyView;
    if(old && slots.every((s,i)=>old.slots[i]===s)) return old.group;
    const entries=slots.map((resource,binding)=>({resource,binding}));
    const group=device.createBindGroup({layout,entries});
    groups.set(material,{slots,group});
    return group;
  }
  bindMaps.view=view;
  bindMaps.views=views;
  bindMaps.release=maps=>{for(const tex of maps) cache.get(tex)?.dispose();};
  return bindMaps;
}
