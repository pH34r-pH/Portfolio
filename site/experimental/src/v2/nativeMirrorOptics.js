import { drawWith } from './nativeGeometry.js';
import { smokeLayout } from './nativeSmoke.js';

// The reflected view changes winding, not material sidedness. Specialize
// the existing glass, water, smoke and gemstone shaders for the new eye.
// Primary and shadow pipelines keep their original clip and face tests.
export const mirrorOpticsWGSL = /* wgsl */ `
override REFLECTED:bool=false;
fn behindPane(p:vec3f)->bool {return REFLECTED && p.z<frame.eye.w;}
`;

export async function mirrorPrograms(make,module,blendInto) {
  // Transparent coverage blends colour only. The opaque layer stores
  // distance in alpha for the second pane and camera reprojection.
  const writeMask=GPUColorWrite.RED|GPUColorWrite.GREEN|GPUColorWrite.BLUE;
  const constants={REFLECTED:1};
  const blend=blendInto('one-minus-src-alpha');
  const layer={blend,constants,writeMask};
  const [glass,add,water,optics,smoke]=await Promise.all([
    make('ordinary',layer),
    make('ordinary',{...layer,blend:blendInto('one')}),
    make('liquid',layer),
    make('crystalline',{...layer,depthWriteEnabled:true}),
    make('smokeFragment',{blend,writeMask,topology:'triangle-strip',
      vertex:{module,buffers:[smokeLayout],entryPoint:'smokeVertex',constants}}),
  ]);
  return {glass,add,water,optics,smoke};
}

export function drawMirrorOptics(encoder,programs,sceneBinding,target,light,frame) {
  if(!frame.glass.length) return;
  // Borrow the primary opaque snapshot before the primary pass fills it.
  // Refraction must see the room behind the toy from the reflected eye.
  if(frame.glass.some(item=>item.pass==='water' || item.pass==='optics')){
    const [x,y,width,height]=frame.rect,origin=[x,y];
    encoder.copyTextureToTexture({texture:target.color,origin},{texture:target.snapshot,origin},[width,height]);
  }
  const {colorAttachments,depthStencilAttachment}=target.pass;
  const pass=encoder.beginRenderPass({
    label:'Reflected translucent surfaces',
    colorAttachments:[{view:colorAttachments[0].view,loadOp:'load',storeOp:'store'}],
    depthStencilAttachment:{view:depthStencilAttachment.view,depthLoadOp:'load',depthStoreOp:'discard'},
  });
  pass.setScissorRect(...frame.rect);
  pass.setBindGroup(0,sceneBinding);
  pass.setBindGroup(2,light);
  drawWith(pass,frame.glass,item=>programs[item.pass]);
  pass.end();
}
