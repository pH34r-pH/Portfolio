// Reflect a sorted set of layers with mock GPU commands. No device needed.
import assert from 'node:assert/strict';
import { drawMirrorOptics, mirrorPrograms } from '../site/experimental/src/v2/nativeMirrorOptics.js';
import { smokeLayout } from '../site/experimental/src/v2/nativeSmoke.js';

globalThis.GPUColorWrite ??= { RED:1, GREEN:2, BLUE:4, ALPHA:8 };
const module={};
const programs=await mirrorPrograms((entry,options)=>({entry,...options}),module,destination=>destination);
for(const [key,p] of Object.entries(programs)){
  assert.equal(p.writeMask,7,'Reprojection distance must survive every layer');
  assert.equal(p.blend,key==='add'?'one':'one-minus-src-alpha');
  assert.equal((p.vertex??p).constants.REFLECTED,1);
}
assert.equal(programs.optics.entry,'crystalline');
assert.equal(programs.optics.depthWriteEnabled,true);
assert.equal(programs.water.entry,'liquid');
assert.equal(programs.smoke.vertex.buffers[0],smokeLayout);
assert.equal(programs.smoke.topology,'triangle-strip');

const target={color:'reflected',snapshot:'opaque',pass:{
  colorAttachments:[{view:'hdr'}],depthStencilAttachment:{view:'depth'},
}};
const events=[];
const encoder={
  copyTextureToTexture(from,to,size){events.push(['copy',from,to,size]);},
  beginRenderPass(info){
    const color=info.colorAttachments[0],depth=info.depthStencilAttachment;
    assert.equal(color.view,'hdr');
    assert.equal(depth.view,'depth');
    assert.equal(color.loadOp,'load');
    assert.equal(depth.depthLoadOp,'load');
    return {
      setScissorRect(...rect){events.push(['rect',...rect]);},
      setBindGroup(slot,binding){if(slot!==1) events.push(['bind',slot,binding]);},
      setPipeline(p){assert.ok(p);},
      setVertexBuffer(slot,id){events.push(['draw',id]);},
      draw(){},end(){events.push(['end']);},
    };
  },
};
function draw(...layers){
  events.length=0;
  const glass=layers.map(pass=>({pass,mesh:{vertex:pass,smoke:pass==='smoke'},count:6,start:0,instances:1,first:0}));
  drawMirrorOptics(encoder,programs,'camera',target,'light',{rect:[8,5,54,37],glass});
}
draw();
assert.deepEqual(events,[],'Opaque-only mirrors need no extra pass');
draw('smoke','add','glass');
assert.ok(!events.some(([tag])=>tag==='copy'),'Skip background copy for nonrefractive layers');
draw('glass','water','optics','glass','smoke');
assert.deepEqual(events,[
  ['copy',{texture:'reflected',origin:[8,5]},{texture:'opaque',origin:[8,5]},[54,37]],
  ['rect',8,5,54,37],['bind',0,'camera'],['bind',2,'light'],
  ['draw','glass'],['draw','water'],['draw','optics'],['draw','glass'],['draw','smoke'],['end'],
]);
console.log('Reflected lens pipelines, distance preservation, cropped snapshot and layer order passed.');
