// Local exposure for daylight, as a phone merges a bracket: lift the shaded
// half of the room and hold back the window without flattening either. A
// guided filter finds broad regions of light and leaves their detail alone.
// It fades out with the sun. A dark room must stay dark at night.
export const LOCAL_TONE = Object.freeze({
  middle: -3.1, // log2 luminance that keeps its exposure
  strength: 0.3, // share of the distance to the middle that is removed
  lift: 1.5, // limits in stops
  hold: 0.6,
});
const SCALE = 8; // full-resolution pixels per cell

export function toneStrength(dayFactor) {
  const t = Math.min(1, Math.max(0, (dayFactor - 0.15) / 0.7));
  return LOCAL_TONE.strength * t * t * (3 - 2 * t);
}

export const toneWGSL = /* wgsl */ `
@group(2) @binding(0) var regions:texture_2d<f32>;
fn localExposure(p:vec2f,c:vec3f)->f32 {
  if(f.tone.x<=0.){return 1.;}
  let fit=textureSampleLevel(regions,linearSample,p*f.output.zw,0.).xy;
  let base=fit.x*log2(max(dot(c,luma),.0004))+fit.y;
  return exp2(clamp((${LOCAL_TONE.middle.toFixed(2)}-base)*f.tone.x,-${LOCAL_TONE.hold.toFixed(2)},${LOCAL_TONE.lift.toFixed(2)}));
}
`;

const filterWGSL = /* wgsl */ `
@group(0) @binding(0) var source:texture_2d<f32>;
@group(0) @binding(1) var linear:sampler;
@group(0) @binding(2) var result:texture_storage_2d<rgba16float,write>;
// Mean and mean square of log luminance over each cell.
@compute @workgroup_size(8,8) fn shrink(@builtin(global_invocation_id) id:vec3u) {
  let size=vec2f(textureDimensions(result));
  var sum=vec2f(0.);
  for(var i=0u;i<16u;i++) {
    let at=(vec2f(id.xy)+(vec2f(f32(i&3u),f32(i>>2u))+.5)/4.)/size;
    let y=dot(textureSampleLevel(source,linear,at,0.).rgb,vec3f(.2126,.7152,.0722));
    let l=log2(max(y,.0004));
    sum+=vec2f(l,l*l)/16.;
  }
  textureStore(result,id.xy,vec4f(sum,0.,1.));
}
fn window(id:vec2u)->vec2f {
  let edge=vec2i(textureDimensions(source))-1;
  var sum=vec2f(0.);
  for(var y=-8;y<=8;y+=2) {
    for(var x=-8;x<=8;x+=2) {sum+=textureLoad(source,clamp(vec2i(id)+vec2i(x,y),vec2i(0),edge),0).xy;}
  }
  return sum/81.;
}
// Fit log luminance by a line of itself. Flat regions keep their mean and
// strong edges pass through.
@compute @workgroup_size(8,8) fn fit(@builtin(global_invocation_id) id:vec3u) {
  let m=window(id.xy);
  let spread=max(0.,m.y-m.x*m.x);
  let a=spread/(spread+1.1);
  textureStore(result,id.xy,vec4f(a,m.x*(1.-a),0.,1.));
}
@compute @workgroup_size(8,8) fn smoothen(@builtin(global_invocation_id) id:vec3u) {
  textureStore(result,id.xy,vec4f(window(id.xy),0.,1.));
}`;

export async function localTone(device) {
  const module = device.createShaderModule({ code: filterWGSL, label: 'Local exposure' });
  const passes = await Promise.all(['shrink', 'fit', 'smoothen'].map((entryPoint) =>
    device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint } })));
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const usage = GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING;
  let input, maps = [], groups;
  function fitTo(light) {
    if (input === light) return;
    input = light;
    maps.forEach((map) => map.destroy());
    const size = [light.width, light.height].map((n) => Math.max(1, Math.ceil(n / SCALE)));
    maps = passes.map(() => device.createTexture({ size, format: 'rgba16float', usage }));
    groups = passes.map((pipeline, i) => {
      const entries = [{ binding: 0, resource: (i ? maps[i - 1] : light).createView() }, { binding: 2, resource: maps[i].createView() }];
      if (!i) entries.push({ binding: 1, resource: sampler });
      return device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries });
    });
  }
  // Returns the map to sample. Its content is unused while strength is zero.
  return (encoder, light, strength) => {
    fitTo(light);
    if (strength > 0) {
      const pass = encoder.beginComputePass();
      passes.forEach((pipeline, i) => {
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, groups[i]);
        pass.dispatchWorkgroups(Math.ceil(maps[0].width / 8), Math.ceil(maps[0].height / 8));
      });
      pass.end();
    }
    return maps[2];
  };
}
