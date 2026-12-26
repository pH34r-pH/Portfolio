import * as THREE from 'three';

// External images are assets only. All scene colour and depth stay on-device.
const downsample = `
@group(0) @binding(0) var src:texture_2d<f32>;
@group(0) @binding(1) var linear:sampler;
@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
  return vec4f(vec2f(f32(i&2u),f32((i<<1u)&2u))*2.-1.,0.,1.);
}
@fragment fn fs(@builtin(position) p:vec4f)->@location(0) vec4f{
  let size=vec2f(max(textureDimensions(src)/2u,vec2u(1)));
  return textureSampleLevel(src,linear,p.xy/size,0.);
}`;

function mipGenerator(device) {
  const module=device.createShaderModule({code:downsample});
  const sampler=device.createSampler({minFilter:'linear',magFilter:'linear'});
  const pipelines=new Map();
  return texture=>{
    const format=texture.format;
    if(!pipelines.has(format)) pipelines.set(format,device.createRenderPipeline({
      layout:'auto',vertex:{module,entryPoint:'vs'},fragment:{module,entryPoint:'fs',targets:[{format}]},
    }));
    const pipeline=pipelines.get(format),encoder=device.createCommandEncoder();
    let src=texture.createView({baseMipLevel:0,mipLevelCount:1});
    for(let i=1;i<texture.mipLevelCount;i++){
      const view=texture.createView({baseMipLevel:i,mipLevelCount:1});
      const pass=encoder.beginRenderPass({colorAttachments:[{view,loadOp:'clear',storeOp:'store'}]});
      pass.setPipeline(pipeline);
      pass.setBindGroup(0,device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
        entries:[{binding:0,resource:src},{binding:1,resource:sampler}]}));
      pass.draw(3);
      pass.end();
      src=view;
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
    tex.addEventListener('dispose',dispose);
    return entry;
  }
  function view(tex) {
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
    if(mipLevelCount>1) gen(slot.texture);
    slot.version=tex.version;
    slot.image=img;
    return slot.view;
  }
  function bindMaps(material,maps){
    const old=groups.get(material);
    const slots=[clamp,repeat];
    for(let i=0;i<7;i++) slots.push(view(maps[i]));
    if(old && slots.every((s,i)=>old.slots[i]===s)) return old.group;
    const entries=slots.map((resource,binding)=>({resource,binding}));
    const group=device.createBindGroup({layout,entries});
    groups.set(material,{slots,group});
    return group;
  }
  bindMaps.view=view;
  return bindMaps;
}
