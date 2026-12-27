import * as THREE from 'three';
import { roomGeometry } from './roomVisibilityGeometry.js';
import { roomQuery } from './roomVisibilityQuery.js';

const vertex = /*wgsl*/ `
@group(0) @binding(0) var<uniform> clip:mat4x4f;
@vertex fn project(@location(0) p:vec3f, @location(1) x:vec4f, @location(2) y:vec4f,
    @location(3) z:vec4f, @location(4) w:vec4f) -> @builtin(position) vec4f {
  let h=clip*(mat4x4f(x,y,z,w)*vec4f(p,1.));
  return vec4f(h.xy,.5*(h.z+h.w),h.w);
}`;

function raster(device,camera) {
  const module=device.createShaderModule({code:vertex});
  const group=device.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.VERTEX,buffer:{}}]});
  const layout=device.createPipelineLayout({bindGroupLayouts:[group]});
  const frame=device.createBindGroup({layout:group,entries:[{binding:0,resource:{buffer:camera}}]});
  const buffers=[
    {arrayStride:12,attributes:[{shaderLocation:0,format:'float32x3',offset:0}]},
    {arrayStride:64,stepMode:'instance',attributes:[0,1,2,3].map(i=>({
      shaderLocation:i+1,format:'float32x4',offset:16*i,
    }))},
  ];
  const sides=['back','front','none'].map(cullMode=>device.createRenderPipeline({
    layout,vertex:{module,entryPoint:'project',buffers},primitive:{cullMode},
    depthStencil:{format:'depth32float',depthWriteEnabled:true,depthCompare:'less'},
  }));
  // Restore clear depth inside just the damaged scissor. A triangle
  // keeps the rest of the attachment intact, even on mobile.
  const clear=device.createRenderPipeline({layout:'auto',
    vertex:{module:device.createShaderModule({code:/*wgsl*/ `
      @vertex fn erase(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
        return vec4f(f32(i%2u)*4.-1.,f32(i/2u)*4.-1.,1.,1.);
      }`}),entryPoint:'erase'},
    depthStencil:{format:'depth32float',depthWriteEnabled:true,depthCompare:'always'},
  });
  return {sides,frame,clear};
}

function draw(encoder,pipeline,geometry,stats,view,mode,items) {
  const load=mode!==false;
  if (mode===true && !items.length) return;
  const pass=encoder.beginRenderPass({colorAttachments:[],depthStencilAttachment:{
    view,depthClearValue:1,depthLoadOp:load?'load':'clear',depthStoreOp:'store',
  }});
  if (mode && mode!==true) {
    pass.setScissorRect(...mode);
    pass.setPipeline(pipeline.clear);
    pass.draw(3);
  }
  const {vertex,index,model}=geometry.buffers;
  pass.setVertexBuffer(0,vertex);
  pass.setVertexBuffer(1,model);
  pass.setIndexBuffer(index,'uint32');
  pass.setBindGroup(0,pipeline.frame);
  let previous=-1;
  for(const {parts,count,first,geo} of items) {
    for (const p of parts) {
      if (previous!==p.side) pass.setPipeline(pipeline.sides[p.side]);
      previous=p.side;
      if(geo.size) pass.drawIndexed(p.count,count,geo.index+p.start,geo.vertex,first);
      else pass.draw(p.count,count,geo.vertex+p.start,first);
      stats.draws++;
      stats.triangles+=Math.floor(p.count/3)*count;
    }
  }
  pass.end();
}

// Reuse the stored depth outside the old and new footprints of moving
// parts. Intersecting room surfaces are redrawn behind the objects as well.
function damage(geometry,clip,w,h) {
  const bounds=geometry.dirtyRegion, p=new THREE.Vector4();
  const local=new THREE.Box2();
  for (let i=0;i<8;i++) {
    p.set((i&1 ? bounds.max : bounds.min).x,(i&2 ? bounds.max : bounds.min).y,
      (i&4 ? bounds.max : bounds.min).z,1).applyMatrix4(clip);
    if (p.w<=0 || p.z<=-p.w) return null;
    local.expandByPoint(new THREE.Vector2(.5*w*(1+p.x/p.w),.5*h*(1-p.y/p.w)));
  }
  const x=Math.max(0,Math.floor(local.min.x)-2), y=Math.max(0,Math.floor(local.min.y)-2);
  const sx=Math.min(w,Math.ceil(local.max.x)+2)-x, sy=Math.min(h,Math.ceil(local.max.y)+2)-y;
  if (sx<1 || sy<1 || sx*sy>w*h*.45) return null;
  const crop=new THREE.Matrix4().set(
    w/sx,0,0,(w-2*x-sx)/sx,
    0,h/sy,0,(2*y+sy-h)/sy,
    0,0,1,0,
    0,0,0,1).multiply(clip);
  const region=new THREE.Frustum().setFromProjectionMatrix(crop);
  const items=geometry.blockers.concat(geometry.subjects).filter(r=>region.intersectsBox(r.box));
  return {scissor:[x,y,sx,sy],items};
}

// Roots share the live scene's world transforms. Use the unjittered
// perspective camera and convert its OpenGL clip range in the vertex stage.
export function createRoomVisibility(device,roots,stats={},options={}) {
  const uniform=device.createBuffer({size:64,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
  const pipeline=raster(device,uniform);
  const query=options.occlusion===false ? null : roomQuery(device,uniform,stats,options);
  let geometry=roomGeometry(device,roots,options), depth,view;
  const matrix=new THREE.Matrix4(), clip=new Float32Array(16), prior=new Float32Array(16);
  Object.assign(stats,{queries:0,rejected:0,occluded:0,depthReuse:0,depthFrames:0,depthPartial:0});
  function projection(camera) {
    matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).toArray(clip);
    return clip;
  }
  function resize(width,height) {
    if (depth?.width===width && depth.height===height) return false;
    depth?.destroy();
    query?.reset();
    const usage=GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING;
    depth=device.createTexture({size:[width,height],format:'depth32float',usage});
    view=depth.createView();
    return true;
  }
  function render(encoder,camera,width,height) {
    const resized=resize(width,height);
    projection(camera);
    const {changed,rebuild}=geometry.sync(camera,matrix);
    if (rebuild) {
      geometry.dispose();
      geometry=roomGeometry(device,roots,options);
      geometry.sync(camera,matrix);
    }
    const stationary=!resized && !rebuild && prior.every((x,i)=>x===clip[i]);
    // Pending masks are valid only for the same lens. Avoid readback
    // and the render-pass boundary entirely while the camera is moving.
    const test=(stationary || !stats.depthFrames) && query?.wanted(clip,geometry);
    if (stationary && !changed && !test) {
      stats.depthReuse++;
      return view;
    }
    prior.set(clip);
    device.queue.writeBuffer(uniform,0,clip);
    const {blockers,subjects}=geometry;
    stats.bytes=geometry.bytes;
    stats.meshes=blockers.length+subjects.length;
    stats.culled=geometry.count-stats.meshes;
    stats.draws=stats.triangles=0;
    stats.depthFrames++;
    const partial=stationary && !test && damage(geometry,matrix,width,height);
    if (partial) {
      stats.depthPartial++;
      draw(encoder,pipeline,geometry,stats,view,partial.scissor,partial.items);
      return view;
    }
    if (test) {
      draw(encoder,pipeline,geometry,stats,view,false,blockers);
      query.test(encoder,view,clip,geometry);
      draw(encoder,pipeline,geometry,stats,view,true,subjects);
    } else draw(encoder,pipeline,geometry,stats,view,false,blockers.concat(subjects));
    return view;
  }
  return {render,
    withCulling(camera,fn) {return query ? query.run(camera,projection(camera),geometry,fn) : fn();},
    submitted(){query?.submitted();},
    async drain(){await query?.drain();},
    release(){query?.reset();depth?.destroy();depth=view=null;},
    dispose(){query?.dispose();depth?.destroy();uniform.destroy();geometry.dispose();},
  };
}
