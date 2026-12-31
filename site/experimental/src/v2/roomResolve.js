// The colour sample lattice and the full-size geometric visibility buffer are
// independent. Reconstruct at the display pixel, with visibility at that ray.
// Screen coordinates use a top-left origin. Depth is the WebGPU [0,1] value.
export function cameraResolve(fields = '', hdr = false, samples = 1, depthShift = 'vec2f(0.)') {
  return /* wgsl */ `
struct Frame {
  output:vec4f, // width, height, inverse width and inverse height
  source:vec4f, // shading dimensions, near, far
  lens:vec4f,   // barrel, optical centre shift XY, clean
  focal:vec4f,  // projected focal lengths, residual AO, mobile
  sun:vec4f,    // direction to window in view space, strength
  lamp:vec4f,   // desk light position in view space, strength
  ${fields}
}
@group(0) @binding(0) var<uniform> f:Frame;
@group(0) @binding(1) var light:texture_2d<f32>;
@group(0) @binding(2) var depth:${samples>1 ? 'texture_depth_multisampled_2d' : 'texture_depth_2d'};
@group(0) @binding(3) var linearSample:sampler;

@vertex fn cover(@builtin(vertex_index) index:u32)->@builtin(position) vec4f {
  let xy=vec2f(f32(index & 1u),f32(index >> 1u));
  return vec4f(xy*4.-1.,0.,1.);
}
fn metres(p:vec2f)->f32 {
  let size=vec2f(textureDimensions(depth));
  let pos=vec2i(clamp(p*size*f.output.zw+${depthShift},vec2f(0.),size-1.));
  let d=textureLoad(depth,pos,0);
  return 1./mix(1./f.source.z,1./f.source.w,d);
}
fn sensor(pixel:vec2f)->vec2f {
  let ndc=pixel*f.output.zw*2.-1.;
  let k=f.lens.x*(dot(ndc,ndc)-2.);
  return pixel+.5*f.output.xy*(ndc*k+f.lens.yz);
}
fn read(p:vec2f)->vec3f {
  return textureSampleLevel(light,linearSample,p*f.output.zw,0.).rgb;
}

// Near a silhouette a bilinear sample contains material from both sides.
// Reject taps across depth breaks and limit sharpening to the local range.
fn resolve(pixel:vec2f,center:vec2f,z:f32)->vec3f {
  if(all(f.source.xy==f.output.xy)){return read(pixel);}
  let size=f.output.xy/f.source.xy;
  let grid=pixel/size-.5;
  let base=(floor(grid)+.5)*size;
  let a=fract(grid);
  var sum=vec3f(0.); var count=0.;
  for(var i=0u;i<4u;i++){
    let xy=vec2f(f32(i&1u),f32(i>>1u));
    let tap=base+xy*size;
    let d=abs(metres(center+(tap-pixel))-z);
    let edge=1.-smoothstep(.004*z,.023*z,d);
    let weights=mix(1.-a,a,xy);
    let w=weights.x*weights.y*(.045+.955*edge);
    sum+=read(tap)*w;
    count+=w;
  }
  let rgb=sum/max(.001,count);
  let x=vec2f(size.x,0.); let y=vec2f(0.,size.y);
  let blur=.25*(read(pixel+x)+read(pixel-x)+read(pixel+y)+read(pixel-y));
  let amount=clamp(1.14*(size.y-1.),0.,.44);
  let sharp=rgb+amount*clamp(rgb-blur,vec3f(-.046),vec3f(.046));
  return ${hdr ? 'max(sharp,vec3f(0.))' : 'saturate(sharp)'};
}
` + contactLighting;
}

const contactLighting = /* wgsl */ `
// Subtract the local plane before looking for blockers on each side.
// The nearer of the two slopes ignores depth discontinuities at an edge.
fn slope(c:vec2f,v:vec2f,z:f32)->f32 {
  // Inverse depth, unlike distance, varies linearly across a flat dial.
  let a=z*(1.-z/metres(c+v));
  let b=z*(z/metres(c-v)-1.);
  return select(b,a,abs(a)<abs(b));
}
fn coverAt(c:vec2f,z:f32,v:vec2f,gradient:vec2f)->f32 {
  let dz=z/max(.45,1.-dot(v,gradient)/z)-metres(c+v);
  return smoothstep(.002,.038,dz)*(1.-smoothstep(.062,.183,dz));
}

// Trace the final few centimetres toward the dominant source. Limit the
// effect to plausible thicknesses and the area supported by the depth map.
fn shadowRay(c:vec2f,z:f32,xy:vec2f,dir:vec3f,grad:vec2f,pitch:vec2f)->f32 {
  let path=(dir.xy+dir.z*xy)*f.focal.xy;
  let toward=vec2f(path.x,-path.y);
  if(dot(toward,grad)/z + dir.z < .012){return 0.;}
  var shade=0.;
  for(var i=1;i<=4;i++){
    let t=.0034*f32(i*i);
    let expected=z-dir.z*t;
    let ray=toward*t/max(expected,.05);
    let offset=round(ray/pitch)*pitch;
    let sample=c+offset;
    let diff=expected+dot(offset-ray,grad)-metres(sample);
    let margin=.0014+.7*length(grad);
    let blocker=smoothstep(margin,margin+.004,diff)*(1.-smoothstep(.012,.041,diff));
    let edge=min(sample,f.output.xy-sample);
    shade=max(shade,blocker*saturate(min(edge.x,edge.y)*.20)*(1.-t*8.));
  }
  return shade;
}
fn shading(c:vec2f,z:f32)->f32 {
  if(z>5.2 || z<.09){return 1.;}
  // The colour image may already be reconstructed. A one-display-pixel
  // step then revisits the same depth sample on a regular grid. Search
  // whole depth texels and convert the plane slope back to output pixels.
  let pitch=f.output.xy/vec2f(textureDimensions(depth));
  let g=vec2f(slope(c,vec2f(pitch.x,0.),z),slope(c,vec2f(0.,pitch.y),z))/pitch;
  let grad=clamp(g,vec2f(-.005*z),vec2f(.005*z));
  let r=clamp(.022*f.focal.y/z,3.,f.output.y*.044);
  let x=round(vec2f(.868,.496)*r/pitch)*pitch;
  let y=round(vec2f(-.496,.868)*r*.72/pitch)*pitch;
  let v=round((x+y)*.32/pitch)*pitch;
  let ao=(coverAt(c,z,x,grad)+coverAt(c,z,-x,grad)+coverAt(c,z,y,grad)+
    coverAt(c,z,-y,grad)+coverAt(c,z,v,grad)+coverAt(c,z,-v,grad))/6.;
  let xy=(c-.5*f.output.xy)*vec2f(1.,-1.)/f.focal.xy;
  let lamp=f.lamp.xyz-vec3f(xy,-1.)*z;
  let lampEnergy=f.lamp.w/max(.16,dot(lamp,lamp));
  let intensity=max(lampEnergy,f.sun.w);
  var shadow=0.;
  if(intensity>.04 && f.focal.w<.5) {
    let direction=select(f.sun.xyz,normalize(lamp),lampEnergy>f.sun.w);
    shadow=shadowRay(c,z,xy,direction,grad,pitch)*smoothstep(.04,.7,intensity);
  }
  return (1.-.64*ao*f.focal.z)*(1.-.19*shadow);
}

// Same display response as cameraTone.js. The GL transport stores the
// logarithm after the AgX input transform in an opaque UNORM8 canvas.
fn film(value:vec3f,gain:f32)->vec3f {
  let x=saturate(value+vec3f(log2(gain)/16.499999));
  let u=x*x; let v=u*u;
  let tone=15.5*v*u-40.14*v*x+31.96*v-6.868*u*x+.4298*u+.1191*x-.00232;
  let out=mat3x3f(vec3f(1.196879,-.05289685,-.05297164),
    vec3f(-.09802088,1.151903,-.09804345),vec3f(-.09902974,-.09896118,1.151074));
  return saturate(out*tone);
}
`;

export const roomResolve = cameraResolve() + /* wgsl */ `
@fragment fn display(@builtin(position) pixel:vec4f)->@location(0) vec4f {
  let c=sensor(pixel.xy);
  let z=metres(c);
  let color=resolve(pixel.xy,c,z);
  let gain=shading(c,z);
  if(f.lens.w>.5){return vec4f(film(color,gain),1.);}
  // The processed feeds have already integrated their optical response.
  return vec4f(color*(.64+.36*gain),1.);
}
`;
