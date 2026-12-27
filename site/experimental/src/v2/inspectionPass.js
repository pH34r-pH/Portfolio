import * as THREE from 'three';
import { inspectionGeometry, inspectionLayout } from './inspectionGeometry.js';
import { inspectionShaders } from './inspectionShaders.js';
import { soilTexture } from './domotoSoil.js';
import { soilKernel } from './soilFieldGPU.js';
import { visibilityPipelines, visibilityQueue } from './inspectionOcclusion.js';
import { GRID_SAMPLES } from './fieldTiles.js';
import { tileStorage, inspectionTiles, patchIndices } from './inspectionTiles.js';
import { skylineVisibility } from './skylineLight.js';
import { nativeTextures } from './nativeTextures.js';

const FRAME_WORDS=84;

function layouts(device) {
  const {VERTEX,FRAGMENT}=GPUShaderStage;
  const both=VERTEX|FRAGMENT;
  const layout=(entries)=>device.createBindGroupLayout({
    entries:entries.map((entry,binding)=>({binding,visibility:both,...entry})),
  });
  const uniform=layout([{buffer:{type:'uniform'}}]);
  const shadow={texture:{sampleType:'depth'}};
  const storage={visibility:VERTEX,buffer:{type:'read-only-storage'}};
  const image={visibility:FRAGMENT,texture:{}};
  const maps=layout([shadow,shadow,{sampler:{type:'comparison'}},
    image,{visibility:FRAGMENT,sampler:{}},storage,storage,image,image,image]);
  const pipeline=(bindGroupLayouts)=>device.createPipelineLayout({bindGroupLayouts});
  return {uniform,maps,depth:pipeline([uniform,uniform]),color:pipeline([uniform,uniform,maps])};
}

async function pipelines(device,format,layout) {
  const module=device.createShaderModule({code:inspectionShaders});
  const kernel=device.createShaderModule({code:soilKernel});
  const depthStencil={format:'depth24plus',depthWriteEnabled:true,depthCompare:'less'};
  const depth=entryPoint=>device.createRenderPipelineAsync({
    // Offset the caster in proportion to its projected slope. A fixed
    // world-space offset alone creates diagonal acne on the pot lip.
    layout:layout.depth, vertex:{module,entryPoint,buffers:inspectionLayout},
    depthStencil:{...depthStencil,depthBias:2,depthBiasSlopeScale:1.15,depthBiasClamp:.0009},
  });
  const blend={color:{srcFactor:'src-alpha',dstFactor:'one-minus-src-alpha'},
    alpha:{srcFactor:'one',dstFactor:'one-minus-src-alpha'}};
  const color=(entryPoint,frag,patch=false)=>device.createRenderPipelineAsync({
    layout:layout.color,vertex:{module,entryPoint,buffers:patch?[]:inspectionLayout},
    fragment:{module,entryPoint:frag,targets:[patch?{format,blend}:{format}]},depthStencil,
    primitive:{topology:'triangle-list'},
  });
  const [sun,lamp,solid,field,compute,visibility]=await Promise.all([
    depth('solar'),depth('oil'),color('plant','shade'),color('surface','grain',true),
    device.createComputePipelineAsync({layout:'auto',compute:{module:kernel,entryPoint:'grid'}}),
    visibilityPipelines(device),
  ]);
  return {sun,lamp,solid,field,compute,visibility};
}

function depthTarget(device,width,height) {
  return device.createTexture({size:[width,height],format:'depth24plus',
    usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING});
}

function mineralTexture(device) {
  const source=soilTexture();
  let {data,width}=source.image;
  const texture=device.createTexture({size:[width,width],format:'rgba8unorm',mipLevelCount:1+Math.log2(width),
    usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
  for (let mipLevel=0;width>=1;mipLevel++,width/=2) {
    device.queue.writeTexture({texture,mipLevel},data,{bytesPerRow:4*width},[width,width]);
    if(width===1) break;
    const half=new Uint8Array(width*width);
    for (let i=0;i<half.length;i++){
      const k=Math.floor(i/(width*2))*(width*8)+Math.floor(i%(width*2)/4)*8+i%4;
      half[i]=(data[k]+data[k+4]+data[k+width*4]+data[k+width*4+4]+2)>>2;
    }
    data=half;
  }
  source.dispose();
  return texture.createView();
}

// Inspection has its own device. Use the room's colour conversion, row
// orientation and finish mip chain. Lazy loading may replace the 1px
// stand-ins after the first close-up, invalidating their original views.
export function inspectionBark(device,layout,material,fixed) {
  const textures=nativeTextures(device);
  const {map,normalMap,roughnessMap,normalScale,roughness}=material;
  const maps=[map,normalMap,roughnessMap];
  // All three scans share the same UV charts.
  const gain=material.userData.gain ?? map?.userData.gain ?? 1;
  const transform=map?[...map.repeat,...map.offset]:[1,1,0,0];
  // Untextured geometry uses white fallback views. Zero their XY slope.
  const slope=normalMap?normalScale:[0,0];
  const finish=[...transform,...slope,roughness,gain];
  let cached,binding;
  function bind() {
    const views=textures.views(maps);
    if(cached && views.every((view,i)=>view===cached[i])) return binding;
    const entries=[...fixed,...views].map((resource,binding)=>({resource,binding}));
    binding=device.createBindGroup({layout,entries});
    cached=views;
    return binding;
  }
  return {finish,bind,dispose(){textures.release(maps);}};
}

function resources(device,layout,size,tiles,group) {
  const sun=depthTarget(device,size,size).createView();
  const lamp=depthTarget(device,size,size).createView();
  const sampler=device.createSampler({compare:'less-equal',magFilter:'linear',minFilter:'linear'});
  const linear=device.createSampler({addressModeU:'repeat',addressModeV:'repeat',
    magFilter:'linear',minFilter:'linear',mipmapFilter:'linear',maxAnisotropy:4});
  const bark=group.getObjectByName('Redwood | trunks, roots and boughs').material;
  const maps=inspectionBark(device,layout.maps,bark,[sun,lamp,sampler,mineralTexture(device),linear,
    {buffer:tiles.grains},{buffer:tiles.pages}]);
  const buffer=device.createBuffer({size:FRAME_WORDS*4,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.UNIFORM});
  const frame=device.createBindGroup({layout:layout.uniform,entries:[{binding:0,resource:{buffer}}]});
  return {sun,lamp,buffer,frame,maps};
}

function attachment(view) {
  return {view,depthLoadOp:'clear',depthStoreOp:'store',depthClearValue:1};
}

function projector(target,pipeline,frame,draw) {
  const center=new THREE.Vector3(-1.32,.36,-.78);
  const last=new THREE.Vector3(100,100,100);
  const camera=new THREE.OrthographicCamera(-.22,.22,.22,-.22,.05,2.2);
  camera.coordinateSystem=THREE.WebGPUCoordinateSystem;
  camera.updateProjectionMatrix();
  const m=new THREE.Matrix4();
  return (encoder,direction)=>{
    if(last.distanceToSquared(direction)<1e-6) return m;
    last.copy(direction);
    camera.position.copy(center).addScaledVector(direction,1.1);
    camera.lookAt(center);
    camera.updateMatrixWorld();
    m.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    const pass=encoder.beginRenderPass({colorAttachments:[],depthStencilAttachment:attachment(target)});
    pass.setPipeline(pipeline);
    pass.setBindGroup(0,frame);
    draw(pass);
    pass.end();
    return m;
  };
}

function lighting(device,resources,pipeline,uniforms,draw) {
  const sun=projector(resources.sun,pipeline.sun,resources.frame,draw);
  const lamp=projector(resources.lamp,pipeline.lamp,resources.frame,draw);
  const data=new Float32Array(FRAME_WORDS);
  data.set(resources.maps.finish,76);
  const projection=new THREE.Matrix4();
  const previous=new Float32Array(16);
  const depth=new THREE.Matrix4().set(1,0,0,0,0,1,0,0,0,0,.5,.5,0,0,0,1);
  const u=uniforms;
  const fromLamp=new THREE.Vector3();
  return (encoder,camera,w,h,stats)=>{
    projection.multiplyMatrices(depth,camera.projectionMatrix).multiply(camera.matrixWorldInverse).toArray(data);
    const direction=u.uGroveSun.value;
    const pos=u.uTreeLampPosition.value;
    fromLamp.set(pos.x+1.32,pos.y-.36,pos.z+.78).normalize();
    sun(encoder,direction).toArray(data,16);
    lamp(encoder,fromLamp).toArray(data,32);
    camera.position.toArray(data,48);
    data[51]=1.34;
    direction.toArray(data,52);
    data[55]=u.uGroveEnergy.value.x*skylineVisibility([-1.32,.36,-.78],direction.toArray());
    pos.toArray(data,56);
    data[59]=u.uGroveEnergy.value.y;
    u.uTreeLampAxis.value.toArray(data,60);
    data[63]=u.uTreeLampProfile.value.x;
    data.set([u.uTreeSky.value,u.uCyclesTwilight.value,u.uCyclesLightning.value,u.uGroveRing.value],64);
    data.set([w,h,stats.samples/GRID_SAMPLES,Number(!!stats.disableOcclusion)],68);
    u.uTreeAir.value.toArray(data,72);
    data[74]=u.uTreeLampProfile.value.y;
    device.queue.writeBuffer(resources.buffer,0,data);
    const changed=previous.some((v,i)=>v!==data[i]);
    if(changed) previous.set(data.subarray(0,16));
    return changed;
  };
}

export async function createInspectionPass(device,base,options) {
  const {mobile,group,uniforms,fieldView,stats,format}=options;
  const layout=layouts(device);
  const pipeline=await pipelines(device,format,layout);
  const capacity=mobile?768:1792;
  const storage=tileStorage(device,pipeline.compute,capacity,base);
  const refine=inspectionTiles(capacity,storage,fieldView,stats);
  const bindings=resources(device,layout,mobile?1024:1536,storage,group);
  const visibility=visibilityQueue(device,pipeline.visibility,storage,bindings.buffer,capacity,stats);
  const draw=inspectionGeometry(device,group,layout.uniform);
  const prepare=lighting(device,bindings,pipeline,uniforms,draw);
  const patch=patchIndices();
  const index=device.createBuffer({size:patch.byteLength,usage:GPUBufferUsage.INDEX|GPUBufferUsage.COPY_DST});
  device.queue.writeBuffer(index,0,patch);
  let depth,view,disabled;
  function render(camera,context,width,height) {
    if(depth?.width!==width || depth.height!==height) {
      depth?.destroy();
      depth=depthTarget(device,width,height);
      view=depth.createView();
      visibility.bind(view);
      disabled=null;
    }
    const encoder=device.createCommandEncoder();
    const maps=bindings.maps.bind();
    const lens=refine(encoder,camera,height);
    const projection=prepare(encoder,camera,width,height,stats);
    const color={view:context.getCurrentTexture().createView(),loadOp:'clear',storeOp:'store',clearValue:[0,0,0,0]};
    let pass=encoder.beginRenderPass({colorAttachments:[color],depthStencilAttachment:attachment(view)});
    pass.setBindGroup(0,bindings.frame);
    pass.setBindGroup(2,maps);
    pass.setPipeline(pipeline.solid);
    const geometry=draw(pass,camera);
    const grains=!!stats.samples && !stats.hideGrains;
    stats.reused=grains && !lens && !projection && !geometry && disabled===!!stats.disableOcclusion;
    if (grains && !stats.reused) {
      pass.end();
      visibility.encode(encoder);
      pass=encoder.beginRenderPass({colorAttachments:[{...color,loadOp:'load'}],
        depthStencilAttachment:{...attachment(view),depthLoadOp:'load'}});
      pass.setBindGroup(0,bindings.frame);
      pass.setBindGroup(1,bindings.frame); // Material selector, replaced by the next solid batch.
      pass.setBindGroup(2,maps);
      pass.setPipeline(pipeline.solid);
    }
    disabled=grains?!!stats.disableOcclusion:null;
    draw.needles(pass,camera);
    if (grains) {
      pass.setPipeline(pipeline.field);
      pass.setIndexBuffer(index,'uint16');
      pass.drawIndexedIndirect(visibility.args,0);
    }
    pass.end();
    device.queue.submit([encoder.finish()]);
  }
  return {render,drain:visibility.drain,dispose:bindings.maps.dispose,release(){
    visibility.release();
    depth?.destroy();
    depth=view=null;
  }};
}
