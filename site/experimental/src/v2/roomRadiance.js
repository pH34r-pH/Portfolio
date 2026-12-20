import * as THREE from 'three';

// The reference pass is expensive even for surfaces whose incident light
// barely changed. Retain scene-linear radiance AND depth, never a composed
// frame. The garden, displays, splats, sky, toys and glass stay live.
function receivers({office,desk}) {
  const fixed=new Set();
  const collect=m=>{
    if(!m.isMesh || Array.isArray(m.material)) return;
    const a=m.material;
    if(!a?.isMeshStandardMaterial || a.transparent || !a.depthWrite || a.alphaTest || a.transmission) return;
    fixed.add(m);
  };
  for(const node of office.architecture) node.traverse(collect);
  office.room.getObjectByName('Executive library')?.traverse(collect);
  const room=[...fixed];
  desk.deskGroup.traverse(collect);
  desk.zabuton.traverse(collect);
  return [room,[...fixed]];
}

function layer() {
  const target=new THREE.WebGLRenderTarget(1,1,{
    type:THREE.HalfFloatType,depthTexture:new THREE.DepthTexture(1,1),
    minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,
  });
  const quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.ShaderMaterial({
    uniforms:{light:{value:target.texture},surface:{value:target.depthTexture}},
    vertexShader:`
      varying vec2 sensor;
      void main(){
        sensor=uv+.5*projectionMatrix[2].xy;
        gl_Position=vec4(position.xy,0.,1.);
      }`,
    fragmentShader:`
      varying vec2 sensor;
      uniform sampler2D light,surface;
      void main(){
        float d=texture2D(surface,sensor).x;
        if(d>=1.) discard;
        gl_FragDepth=d;
        gl_FragColor=texture2D(light,sensor);
      }`,
  }));
  quad.name='Room | retained illumination';
  quad.visible=false;
  quad.frustumCulled=false;
  quad.renderOrder=-1000;
  return {target,quad};
}

const LAYER=5;
function record(renderer,scene,camera,target,objects) {
  const mask=camera.layers.mask;
  const previous=renderer.getRenderTarget();
  const lights=[];
  scene.traverseVisible(o=>{if(o.isLight && o.layers.test(camera.layers)) lights.push(o);});
  const touched=[...objects,...lights];
  const masks=touched.map(o=>o.layers.mask);
  try {
    camera.layers.set(LAYER);
    for(const m of touched) m.layers.enable(LAYER);
    renderer.setRenderTarget(target);
    renderer.render(scene,camera);
  } finally {
    renderer.setRenderTarget(previous);
    camera.layers.mask=mask;
    touched.forEach((m,i)=>{m.layers.mask=masks[i];});
  }
}

function restore(objects,quad,fn) {
  const masks=objects.map(o=>o.layers.mask);
  try {
    for(const m of objects) m.layers.disable(0);
    quad.visible=true;
    return fn();
  } finally {
    quad.visible=false;
    objects.forEach((m,i)=>{m.layers.mask=masks[i];});
  }
}

// Compass, lamp and incoming solar power are independent. Refresh under
// slow cloud motion even before the next quantized shadow update.
export function newLight(old,light) {
  if(!old || old.key!==light.key || old.environment!==light.environment) return true;
  return Math.abs(old.sun-light.sun)>.025*Math.max(.25,old.sun) ||
    Math.abs(old.lamp-light.lamp)>.012*Math.max(.15,old.lamp) ||
    Math.abs(old.ring-light.ring)>.005 ||
    Math.abs(old.sky-light.sky)>.012 || Math.abs(old.hour-light.hour)>.0019;
}

export function roomRadiance(options,stats) {
  const {scene,renderer,plan}=options;
  const [room,parked]=receivers(options);
  const {target,quad}=layer();
  scene.add(quad);
  const last=new THREE.Matrix4(),clip=last.clone();
  const shadows=renderer.shadowMap;
  let age=0,saved,stable=0,prior;
  stats.bakes=stats.reused=0;
  function invalidate(){
    stable=0;
    saved=null;
  }
  function release(){
    invalidate();
    target.setSize(1,1);
  }
  function capture(camera,state,fn) {
    const output=renderer.getRenderTarget();
    const {width,height}=output;
    if(!state || width*height>(plan.mobile?2100000:4200000)) {
      invalidate();
      return fn();
    }
    const objects=state.parked ? parked : room;
    clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    if(prior!==objects || !clip.elements.every((x,i)=>Math.abs(x-last.elements[i])<1e-6)
        || target.width!==width || target.height!==height) {
      prior=objects;
      last.copy(clip);
      target.setSize(width,height);
      invalidate();
    }
    // Keep all casters in the original scene until every shadow update
    // has completed. The next exposure must see the new shadow maps.
    if(shadows.autoUpdate || shadows.needsUpdate) {
      invalidate();
      return fn();
    }
    if(++stable<4) return fn();
    if(age>18 || newLight(saved,state)) {
      record(renderer,scene,camera,target,objects);
      stats.bakes++;
      saved=state;
      age=0;
    } else stats.reused++;
    age++;
    return restore(objects,quad,fn);
  }
  return {capture,release,dispose(){
    scene.remove(quad);target.dispose();quad.material.dispose();quad.geometry.dispose();
  }};
}
