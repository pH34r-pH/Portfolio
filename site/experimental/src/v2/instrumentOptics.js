import * as THREE from 'three';
import { MOUNT, cradleFootprint } from './instrumentLayout.js';
import { CRADLE_OFFSET } from './mahogany.js';
import { SCAN_GAIN } from './roomGeometrySpec.js';

// Diffuse occlusion from the small gap under each hand. Shadow maps handle
// the directional light sources but cannot resolve half-millimetre blades.
// The local axes rotate with the stamped parts, independent of camera angle.
function dialOcclusion(gpu) {
  const v = gpu ? 'vec2f' : 'vec2';
  const f = gpu ? 'let' : 'float';
  return `
  ${gpu ? 'fn bladeAccess(p:vec2f,axis:vec2f,size:f32,width:f32,gap:f32)->f32'
    : 'float bladeAccess(vec2 p,vec2 axis,float size,float width,float gap)'} {
    ${gpu ? 'let' : 'vec2'} q = p + ${v}(0.,gap*.32);
    ${f} along = clamp(dot(q,axis),0.,size);
    ${f} d = length(q-axis*along);
    ${f} penumbra = gap*.68;
    return 1.-.46*width/(width+penumbra)*(1.-smoothstep(0.,width+penumbra,d));
  }
  ${gpu ? 'fn faceAccess(uv:vec2f,hands:vec4f,extra:vec4f)->f32'
    : 'float faceAccess(vec2 uv,vec4 hands,vec4 extra)'} {
    ${gpu ? 'let' : 'vec2'} p = (uv-${v}(.5))*102.8;
    ${f} cap = .62+.38*smoothstep(1.6,6.7,length(p+${v}(0.,.55)));
    if(extra.z>.5){
      return cap*bladeAccess(p,hands.xy,45.8,.94,3.9)*bladeAccess(p,-hands.xy,12.,2.7,3.9)
        *bladeAccess(p,hands.zw,38.,1.1,10.);
    }
    return cap*bladeAccess(p,hands.xy,31.,1.55,2.2)*bladeAccess(p-21.*hands.xy,hands.xy,2.,3.05,2.2)
      *bladeAccess(p,hands.zw,43.,1.52,3.7)*bladeAccess(p,extra.xy,46.,.3,5.2);
  }
  `;
}

export function printedDial(texture, barometer) {
  const material = new THREE.MeshStandardMaterial({map:texture, roughness:0.76});
  material.name = 'Printed ivory dial';
  const axes = new THREE.Vector4();
  const extra = new THREE.Vector4(0,1,Number(barometer),0);
  material.userData.dial = {axes, extra};
  material.onBeforeCompile = shader => {
    shader.uniforms.handAxes = {value:axes};
    shader.uniforms.handExtra = {value:extra};
    shader.fragmentShader = 'uniform vec4 handAxes,handExtra;\n' + dialOcclusion(false) +
      shader.fragmentShader.replace('#include <aomap_fragment>', `
        #include <aomap_fragment>
        reflectedLight.indirectDiffuse *= faceAccess(vMapUv,handAxes,handExtra);
      `);
  };
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.0514,128),material);
  face.position.z = 0.014;
  face.receiveShadow = true;
  face.name = 'Dial plate';
  return face;
}

export function shadowAxes(face, first, second, sweep) {
  const {axes,extra} = face.material.userData.dial;
  const a = first.rotation.z, b = second.rotation.z;
  axes.set(-Math.sin(a),Math.cos(a),-Math.sin(b),Math.cos(b));
  if (sweep) {
    extra.x = -Math.sin(sweep.rotation.z);
    extra.y = Math.cos(sweep.rotation.z);
  }
}

// The two air/glass interfaces return 2F/(1+F) for an uncoated sheet.
// Three's transparent pass would otherwise attenuate the specular twice.
export function crystalFinish() {
  const material = new THREE.MeshPhysicalMaterial({
    color:0x000000, roughness:0.065, ior:1.52, transparent:true, opacity:0.082, depthWrite:false,
  });
  material.name = 'Instrument glass';
  material.userData.instrumentGlass = true;
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float f = .0426 + .9574*pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),5.);
      diffuseColor.a = 2.*f/(1.+f);
      outgoingLight /= f;
      #include <opaque_fragment>
    `);
  };
  return material;
}

// Use the existing day and night plates for reflected views through the
// window. A downward ray that meets the worktop first sees local stone.
export const instrumentWGSL = dialOcclusion(true) + /* wgsl */ `
// The width of a reflected ray averages away the fine vessels. Keep the
// broad figure in register with the board visible below the brass rim.
fn reflectedBase(hit:vec3f,blur:f32,slate:vec3f,extent:vec2f,axis:vec2f)->vec3f {
  let delta=vec2f(abs(hit.x)-${MOUNT.x},hit.z-(${MOUNT.z}));
  let q=vec2f(dot(delta,axis)*sign(hit.x),dot(delta,vec2f(-axis.y,axis.x)));
  let gap=extent-abs(q);
  let edge=min(gap.x,gap.y);
  let w=blur+.027;
  let stone=slate*(1.-.76*smoothstep(-w,w,edge));
  if(edge<=-blur){return stone;}
  let board=vec2f(0.,select(${2*CRADLE_OFFSET},${CRADLE_OFFSET},hit.x>0.));
  let cut=timberSection(vec3f(q.x,-.0928,q.y),board);
  let across=length(cut.xy)*.24+atan2(cut.y,cut.x)*(78.*.034);
  let ribbon=timberNoise(vec2f(cut.z*.016,across))-.5;
  let dye=.475+.56*ribbon*(1.-smoothstep(.001,.006,blur))+.23*cut.w;
  let wood=mahoganyColor(vec4f(dye,.03,0.,0.));
  return mix(stone,bounceAt(hit).mean*wood,smoothstep(-blur,blur,edge));
}
fn reflectedWorktop(hit:vec3f,blur:f32)->vec3f {
  let uv=vec2f(.5)+(hit.xz+vec2f(0.,.58))*vec2f(1.,-1.)/1.68;
  let level=log2(max(1.,blur*f32(textureDimensions(tex6).x)/1.68));
  let albedo=textureSampleLevel(tex6,clampSampler,uv,level).rgb;
  let slate=${(.68*SCAN_GAIN['grey_slate_albedo.webp']).toFixed(3)}*mix(albedo,vec3f(.020,.023,.027),.28);
  let s=visibility(hit,vec3f(0.,1.,0.));
  let sun=frame.solar.rgb*(frame.sun.w*frame.sun.y*s.x);
  let light=bounceFill(bounceAt(hit+vec3f(0.,.09,0.)),vec3f(0.,1.,0.))+.31831*sun;
  return reflectedBase(hit,blur,light*slate,${cradleFootprint('vec2f')});
}
fn instrumentRoom(p:vec3f,d:vec3f,r:f32)->vec3f {
  let spread=max(.002,r*r);
  let desk=(p.y-.42)/max(.0001,-d.y);
  let land=abs(p.xz+desk*d.xz-vec2f(0.,-.58));
  let edge=vec2f(.775,.41)-land;
  let blur=.001+spread*desk;
  let onDesk=smoothstep(-blur,blur,min(edge.x,edge.y))*smoothstep(.0,.06,-d.y);
  var color=reflectedRoom(p,d,r);
  // Adjacent pixels on a curved bezel can reflect distant parts of the
  // skyline. Measure ray motion in plate pixels before the window branch.
  let px=sky_project(d);
  let dx=dpdx(px);
  let dy=dpdy(px);
  let pitch=sqrt(max(dot(dx,dx),dot(dy,dy)))/sky_size.x;
  if(d.z<-.01){
    let dist=(p.z+1.81)/-d.z;
    let hit=p.xy+dist*d.xy;
    let w=.002+spread*dist;
    let gap=vec2f(1.76,1.37)-abs(hit-vec2f(0.,1.46));
    let opening=smoothstep(-w,w,min(gap.x,gap.y));
    let bar=smoothstep(.03-w,.03+w,abs(abs(hit.x)-1.16));
    let uv=vec2f(px.x/sky_size.x,1.-px.y/sky_size.y);
    // The lacquer on the polished case gives a sharper image than
    // the satin metal beneath it. Filter each plate at its own scale.
    let footprint=max(.18*spread,pitch);
    let dayMip=log2(max(1.,footprint*f32(textureDimensions(tex4).x)));
    let nightMip=log2(max(1.,footprint*f32(textureDimensions(tex5).x)));
    let day=textureSampleLevel(tex4,clampSampler,uv,dayMip).rgb;
    let night=textureSampleLevel(tex5,clampSampler,uv,nightMip).rgb;
    let extent=abs(uv-.5);
    let photo=1.-smoothstep(.405,.5,max(extent.x,extent.y));
    let panel=frame.time.y*mix(vec3f(.76,.91,1.12),day*2.35,photo)+night*(1.-frame.time.z)*.38;
    color=mix(color,panel*(.06+.94*bar),opening);
  }
  if(onDesk>.001){color=mix(color,reflectedWorktop(p+desk*d,blur),onDesk);}
  return color;
}

fn dialGlass(v:Varying,n:vec3f,s:vec3f)->vec4f {
  let view=normalize(frame.eye.xyz-v.world);
  let d=reflect(-view,n);
  let f=.0426+.9574*pow(1.-saturate(dot(n,view)),5.);
  let a=2.*f/(1.+f);
  let beam=ringRadiance(optics_ring(v.world,d,.0045),s.z);
  let lamp=frame.lamp.xyz-v.world;
  let spot=(1.-smoothstep(.048,.072,length(cross(lamp,d))))*step(0.,dot(lamp,d));
  let bulb=vec3f(1.,.57,.29)*spot*s.y*frame.lamp.w;
  let sun=frame.solar.rgb*frame.sun.w*s.x*(1.-smoothstep(.003,.012,length(d-frame.sun.xyz)));
  return vec4f(instrumentRoom(v.world,d,.05)+beam+5.*bulb+12.*sun,a);
}
`;
