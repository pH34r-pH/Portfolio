// One diffuse exchange, bounded to the desk. First light the moving patches
// using the current depth maps. Only then integrate their finite solid angle
// at each cell. All colours here are in linear scene light, before exposure.
export const deskComputeWGSL = /* wgsl */ `
// The leading fields of nativeSurface.Frame through the ring cone.
struct Lighting {
  camera:mat4x4f, view:mat4x4f, lightVP:array<mat4x4f,3>,
  eye:vec4f, sun:vec4f, lamp:vec4f, ring:vec4f, size:vec4f, time:vec4f,
  solar:vec4f, task:vec4f, studio:vec4f,
}
struct Patch { point:vec4f, surface:vec4f, dye:vec4f }
struct Emitter { point:vec4f, surface:vec4f, top:vec4f, under:vec4f }
struct Field {
  grid:vec4u,
  minimum:vec4f,
  accumulation:vec4u,
  cells:array<vec4u>,
}
@group(0) @binding(0) var<uniform> room:Lighting;
@group(0) @binding(1) var depth:texture_depth_2d_array;
@group(0) @binding(2) var ink:texture_2d<f32>;
@group(0) @binding(3) var smoothInk:sampler;
@group(0) @binding(4) var<storage,read> patches:array<Patch>;
@group(0) @binding(5) var<storage,read_write> emitters:array<Emitter>;
@group(0) @binding(6) var<storage,read_write> field:Field;

fn visible(p:vec3f,index:i32)->f32 {
  let projected=room.lightVP[index]*vec4f(p,1.);
  let q=projected.xyz/projected.w;
  if(projected.w<=0. || any(abs(q)>vec3f(1.))){ return 0.; }
  let size=vec2f(textureDimensions(depth));
  let xy=clamp((vec2f(.5,-.5)*q.xy+.5)*size,vec2f(0.),size-1.);
  let edge=textureLoad(depth,vec2i(xy),index,0);
  return smoothstep(-.00036,.00006,edge-(q.z*.5+.5));
}

fn projectedCosines(n:vec3f,d:vec3f)->vec2f {
  let angle=dot(n,d);
  return max(vec2f(0),vec2f(angle,-angle))*.3183099;
}

fn spotlight(p:vec3f,n:vec3f,light:vec4f,axis:vec4f,index:i32)->vec2f {
  let d=light.xyz-p;
  let direction=normalize(d);
  let cone=smoothstep(axis.w,.973,-dot(direction,axis.xyz));
  if(light.w*cone<=.0001){ return vec2f(0); }
  let beam=cone*light.w*visible(p+.001*direction,index)/max(.025,dot(d,d));
  return projectedCosines(n,direction)*beam;
}

fn daylight(p:vec3f,n:vec3f)->vec2f {
  let d=room.sun.xyz;
  if(room.sun.w<=.0001 || d.z>=-.001){return vec2f(0.);}
  let hit=p.xy+d.xy*((p.z+1.81)/-d.z);
  let pane=vec2f(1.76,1.37)-abs(hit-vec2f(0.,1.46));
  let bar=abs(abs(hit.x)-1.16)-.031;
  let access=smoothstep(-.012,.012,min(bar,min(pane.x,pane.y)))*room.solar.w;
  return projectedCosines(n,d)*access*room.sun.w*visible(p+.001*d,0);
}

@compute @workgroup_size(64)
fn illuminate(@builtin(global_invocation_id) id:vec3u) {
  let i=id.x;
  if(i>=field.grid.w){return;}
  let part=patches[i];
  let p=part.point.xyz;
  let n=part.surface.xyz;
  let kind=part.dye.w;
  var rgb=part.dye.rgb;
  if(kind==2.){
    // The existing sRGB print has a linear-light mip pyramid. Integrate
    // one fabric patch, with registration identical to the linen shader.
    let level=log2(max(1.,f32(textureDimensions(ink).x)*sqrt(part.point.w)/.46));
    rgb=textureSampleLevel(ink,smoothInk,part.dye.xy,level).rgb*(.78*part.dye.z);
  }
  let studio=spotlight(p,n,room.ring,room.studio,2);
  let led=vec3f(1.,.925,.85);
  var a=led*studio.x;
  var b=led*studio.y;
  if(kind!=3.) {
    let sun=daylight(p,n);
    let bulb=spotlight(p,n,room.lamp,room.task,1);
    let warm=vec3f(1.,.46,.18);
    let sky=vec3f(.13,.15,.18)*room.time.y;
    let open=smoothstep(-.21,.12,p.z)+step(.42,p.y);
    let indirect=(.12+.88*saturate(open))*(sky+.009*room.lamp.w*warm);
    a+=sun.x*room.solar.rgb+bulb.x*warm+indirect*(.7+.3*n.y);
    b+=sun.y*room.solar.rgb+bulb.y*warm+indirect*(.7-.3*n.y);
  }
  let cloth=kind==1. || kind==2.;
  let transmission=select(0.,.094,cloth);
  let top=rgb*((1.-transmission)*a+transmission*b);
  let under=select(vec3f(0.),rgb*((1.-transmission)*b+transmission*a),cloth);
  let absorption=select(part.surface.w,0.,kind==3.);
  // One rotating cloth sample carries the flux of four fine patches.
  // Its geometric radius still belongs to just one of those patches.
  let diskScale=select(1.,.25,cloth && field.accumulation.y!=0u);
  emitters[i]=Emitter(part.point,vec4f(n,absorption),vec4f(top,diskScale),vec4f(under,0.));
}

@compute @workgroup_size(64)
fn integrate(@builtin(global_invocation_id) id:vec3u) {
  let i=id.x;
  let g=field.grid;
  if(i>=g.x*g.y*g.z){return;}
  let cell=vec3u(i%g.x,(i/g.x)%g.y,i/(g.x*g.y));
  let p=field.minimum.xyz+vec3f(cell)/field.minimum.w;
  var flux=vec3f(0.);
  var moment=vec3f(0.);
  var blocked=vec4f(0.);
  var weight=0.;
  for(var k=0u;k<g.w;k++){
    let e=emitters[k];
    let delta=e.point.xyz-p;
    let r2=dot(delta,delta);
    if(r2>.25){continue;}
    // The slab separates the drawer cavities and the working surface.
    let crosses=(p.y-.394)*(e.point.y-.394)<0.;
    if(crosses && max(p.z,e.point.z)< -.17){continue;}
    let ray=delta*inverseSqrt(max(.000001,r2));
    let cosine=-dot(e.surface.xyz,ray);
    let disk=e.point.w*.3183099;
    let angular=disk*abs(cosine)*(1.-smoothstep(.04,.25,r2))/(disk*e.top.w+r2+.0004);
    let energy=angular*select(e.under.rgb,e.top.rgb,cosine>0.);
    let brightness=dot(energy,vec3f(.2126,.7152,.0722));
    flux+=energy;
    moment+=ray*brightness;
    weight+=brightness;
    blocked+=vec4f(ray,1.)*(e.surface.w*angular);
  }
  // Normalising the angular moment separately retains directions for
  // dark objects that block the sky but return almost no light.
  let loss=1.-exp(-.68*blocked.w);
  let light=vec4f(moment/max(.00001,weight),0.);
  let mask=vec4f(blocked.xyz/max(.00001,blocked.w),0.);
  let radiance=flux/max(1.,blocked.w*.64);
  // One invocation owns this cell. History is valid only while geometry,
  // dye and lighting agree, so a moving object never leaves a light trail.
  var value=vec4f(radiance,loss);
  var direction=light;
  var occlusion=mask;
  if(field.accumulation.x>0u){
    let prior=field.cells[i];
    let fraction=1./f32(field.accumulation.x+1u);
    value=mix(vec4f(unpack2x16float(prior.x),unpack2x16float(prior.y)),value,fraction);
    direction=mix(unpack4x8snorm(prior.z),light,fraction);
    occlusion=mix(unpack4x8snorm(prior.w),mask,fraction);
  }
  field.cells[i]=vec4u(pack2x16float(value.xy),pack2x16float(value.zw),
    pack4x8snorm(direction),pack4x8snorm(occlusion));
}
`;
