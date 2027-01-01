// Exercise the real brass map upload, including each hardware mip pass.
import assert from 'node:assert/strict';
import { nativeTextures } from '../site/experimental/src/v2/nativeTextures.js';
import { brushedFinish, makeSlabWear } from '../site/experimental/src/v2/surfaceWear.js';

globalThis.GPUTextureUsage ??= {COPY_DST:1,TEXTURE_BINDING:2,RENDER_ATTACHMENT:4};
const passes=[];
const device={
  createShaderModule(){},
  createSampler(options){return options;},
  createBindGroup({entries}){return entries.map(e=>e.resource);},
  createTexture({size:[width,height],format,mipLevelCount}){
    return {width,height,format,mipLevelCount,
      createView({baseMipLevel=0}={}){return {texture:this,level:baseMipLevel};}};
  },
  createRenderPipeline(){return {getBindGroupLayout(){}};},
  createCommandEncoder(){
    return {
      beginRenderPass({colorAttachments}){
        const dest=colorAttachments[0].view;
        return {setPipeline(){},draw(){},end(){},setBindGroup(slot,[src]){
          assert.equal(src.texture,dest.texture);
          assert.equal(src.level,dest.level-1);
          passes.push(dest.level);
        }};
      },
      finish(){},
    };
  },
  queue:{writeTexture(){},submit(){}},
};
const maps=nativeTextures(device,{});
const brass=brushedFinish('brass');
const group=maps(brass,[null,null,brass.roughnessMap]);
assert.equal(group[1].maxAnisotropy,4);
assert.equal(group[4].texture.mipLevelCount,10);
assert.deepEqual(passes,[1,2,3,4,5,6,7,8,9]);
assert.equal(maps.view(brushedFinish('titanium').roughnessMap),group[4]);
assert.equal(passes.length,9,'Reuse the shared finish');
const worn=maps.view(makeSlabWear()).texture;
assert.equal(worn.format,'r8unorm');
assert.equal(worn.mipLevelCount,12);
assert.deepEqual(passes.slice(9),[1,2,3,4,5,6,7,8,9,10,11]);
console.log('Verified brushed hardware mip coverage and texture reuse.');
