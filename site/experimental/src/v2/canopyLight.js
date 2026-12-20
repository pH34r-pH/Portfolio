import * as THREE from 'three';
import { createTreeShadowPass, treeProjectors } from './treeShadow.js';
import { sunAperture } from './roomSources.js';
import { foliageCells } from './foliageCells.js';

// Bend the geometry and sample both visibility maps at vertex frequency.
// Resolve the changing normal and cuticle reflection across the blade per pixel.
const needle = /* glsl */ `
  attribute float aSprigAO, aSprigHue, aSprigSeed;
  attribute vec2 aBlade;
  varying vec4 vBlade;
  vec3 plant(inout vec3 p, inout vec3 n, out float ao, out float wax) {
    // Flex individual blades from the socket. Preserve the stem and
    // vary the fan on each instance, including the folded geometry.
    float curl = sin(aSprigSeed * 131.7 + p.z * 5.3 + p.x * 2.1);
    p.xyz += vec3(.01, .027, -.009) * curl * max(0.,aBlade.y);
    float z = clamp(p.z, 0., 1.2);
    vec2 arc = vec2(sin(aSprigSeed*62.8318), cos(aSprigSeed*43.173));
    float offset = sin(aSprigSeed*91.412 + p.z*7.5 + p.x*9.);
    vec2 bend = arc*vec2(.14,.12);
    p.xy += z*z*bend + vec2(.011*z*offset, -.06*arc.x*abs(p.x));
    // Inverse transpose of the local bend, then the sprig roll.
    n.z -= dot(n.xy,2.*z*bend);
    float twist = z*arc.y*.34, c=cos(twist), s=sin(twist);
    mat2 turn = mat2(c,s,-s,c);
    p.xy = turn*p.xy;
    n.xy = turn*n.xy;
    ao = clamp(aSprigAO, .11, 1.);
    float newGrowth = smoothstep(.14, 1., color.r);
    vec3 leaf = mix(vec3(.009,.032,.012),vec3(.123,.243,.034),newGrowth);
    leaf *= mix(vec3(.70,.79,1.),vec3(1.22,1.12,.8),aSprigHue);
    float bloom = 1.-smoothstep(.55,.83,color.g);
    leaf = mix(leaf,vec3(.147,.213,.134),.39*bloom);
    float dry = step(1.05,color.r);
    leaf = mix(leaf,vec3(.142,.056,.015),dry);
    wax = (1.-dry)*(1.-color.b)*(.45+.55*newGrowth);
    // Both terminal vertices collapse to a point. Carry the surviving
    // span so each stomatal band can taper into that point with the blade.
    float span = step(.001,aBlade.y)*(1.-step(.999,aBlade.y));
    vBlade = vec4(aBlade, color.g*span, span);
    return mix(leaf,vec3(.096,.055,.024),color.b)*mix(.76,1.02,color.g);
  }
`;

const mossShape = /* glsl */ `
  attribute float aTuftAO, aTuftHue;
  attribute vec2 aPhyllid;
  varying vec4 vMoss;
  vec3 plant(inout vec3 p, inout vec3 n, out float ao, out float wax) {
    float seed=fract(19.4*aTuftHue+7.1*color.g);
    vMoss = vec4(aPhyllid,color.r,seed);
    // Bend and roll the individual blades, including the local normal.
    // A single per-shoot transform would keep every whorl identical.
    float detailed=step(.001,color.b);
    vec2 mark=fract(vec2(17.13,5.73)*aTuftHue+vec2(5.01,19.42)*color.g);
    vec2 turn=normalize(vec2(1.,detailed*(mark.x-.5)*.76));
    mat2 spin=mat2(turn,vec2(-turn.y,turn.x));
    float spread=mix(.84,1.13,aTuftHue)*(1.+detailed*(mark.y-.5)*.46);
    float lift=1.+detailed*(mark.x-mark.y)*.28;
    p.xz=spin*p.xz*spread;
    p.x+=.12*p.y*p.y*(aTuftHue-.5);
    p.y*=lift;
    n.xz=spin*n.xz/spread;
    n.y/=lift;
    ao = clamp(aTuftAO,.16,1.)*mix(.35,1.,color.r);
    wax = .35*color.r;
    float mature=detailed*(1.-smoothstep(.12,.79,color.b));
    float straw=mature*smoothstep(.52,.94,seed)*smoothstep(.46,.95,color.r);
    vec3 base=mix(vec3(.036,.025,.008),vec3(.034,.078,.012),smoothstep(.03,.52,color.r));
    vec3 tip=mix(vec3(.062,.192,.039),vec3(.295,.386,.052),aTuftHue);
    vec3 fresh=mix(base,tip,smoothstep(.08,.97,color.r)*(.62+.38*seed));
    return mix(fresh,vec3(.211,.104,.022),straw)*mix(.68,1.13,color.g);
  }
`;

// Each 24-bit value contains five samples along the sun path and one
// for the lamp. Keep scalar attributes so view compaction preserves them.
export async function loadGroveVisibility() {
  const url = new URL('../../assets/v17_splats/domoto-visibility.bin', import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw new Error('Missing grove visibility');
  const bytes = new Uint8Array(await response.arrayBuffer());
  return (moss, needles, group) => {
    let offset = 0;
    function assign(mesh, name) {
      const packed = new Float32Array(mesh.count);
      for (let i = 0; i < mesh.count; i++) {
        packed[i] = bytes[offset++] | (bytes[offset++] << 8) | (bytes[offset++] << 16);
      }
      mesh.geometry.setAttribute(name, new THREE.InstancedBufferAttribute(packed, 1));
    }
    for (const mesh of needles.children) {
      assign(mesh, 'aLightBase');
      assign(mesh, 'aLightTip');
    }
    assign(moss, 'aLightBase');
    const sources = [...needles.children, moss];
    group.userData.shadowSources = sources;
    group.userData.setupShadows = (context) =>
      createTreeShadowPass(group, sources, { leaves: needle, ground: mossShape }, context);
    // Keep the 56-direction sky integral separate from pigment. A branch
    // in a deep pocket may still catch sun or the camera's ring light.
    for (const mesh of group.children) {
      if (!mesh.isMesh || mesh.isInstancedMesh) continue;
      const end = offset + mesh.geometry.attributes.position.count;
      const sky = new THREE.BufferAttribute(bytes.subarray(offset, end), 1, true);
      mesh.geometry.setAttribute('aTreeAmbient', sky);
      offset = end;
    }
    if (offset !== bytes.length) throw new Error('Mismatched grove visibility');
  };
}

const tissue = /* glsl */ `
  varying vec3 vPlantNormal, vPlantPosition, vPlantFill;
  varying vec4 vPigment, vSun;
  varying vec3 vLamp;
`;

const lighting = /* glsl */ `
  ${treeProjectors}
  ${sunAperture}
  uniform vec3 uTreeLampAxis;
  uniform vec3 uTreeLampProfile;
  uniform vec2 uTreeAir;
  uniform float uTreeSky;
  attribute float aLightBase;
  #ifndef MOSS
    attribute float aLightTip;
  #endif
  // Projected X is nearly linear between our five sun directions.
  vec2 exposureAt(float code, float t) {
    int bits = int(code);
    int i = min(3,int(t));
    int pair = bits >> (4*i);
    float sun = mix(float(pair & 15), float((pair >> 4) & 15), t-float(i));
    return vec2(sun,float(bits >> 20)) / 15.;
  }
  uniform float uCyclesDay, uCyclesTwilight, uCyclesLightning, uGroveRing;
  uniform vec3 uGroveSun;
  uniform vec2 uGroveEnergy;
  ${tissue}
  void main() {
    vec3 p = position, localN = normal;
    float ao, wax;
    vec3 pigment = plant(p,localN,ao,wax);
    vec4 world = modelMatrix * instanceMatrix * vec4(p,1.);
    #ifndef MOSS
      // Light indoor draught. Even the strongest gust moves a tip by
      // less than a single mobile shadow texel. Sockets remain rooted.
      float phase = dot(world.xyz,vec3(8.,12.,-7.)) + .9*aSprigSeed;
      float flex = p.z*p.z*(.68+.32*max(0.,aBlade.y));
      float sway = .50*sin(uTreeAir.x*3.1 + phase) + .21*sin(phase*4.2-uTreeAir.x*9.7);
      world.xz += vec2(1.,.34) * (.46+sway) * uTreeAir.y * flex;
    #endif
    mat3 basis = mat3(instanceMatrix);
    vec3 scale2 = vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2]));
    vec3 n = normalize(mat3(modelMatrix)*basis*(localN/scale2));
    vec3 W = uGroveSun;
    vec3 toLamp = uTreeLampPosition-world.xyz;
    vec3 L = normalize(toLamp);
    float cone = smoothstep(uTreeLampProfile.x,uTreeLampProfile.y,dot(L,uTreeLampAxis));
    float decay = pow(max(.52,length(toLamp)),uTreeLampProfile.z);
    vec3 warm = vec3(1.,.56,.25)*uGroveEnergy.y*.71 / decay;
    vec3 sky = vec3(.82,.91,1.) * (.06 + uTreeSky);
    sky += uCyclesLightning * vec3(.43,.57,.93);
    sky *= mix(vec3(1.),vec3(1.27,.84,.69),uCyclesTwilight);
    vec3 beam = mix(vec3(1.,.91,.79),vec3(1.,.53,.29),uCyclesTwilight)*uGroveEnergy.x;
    beam *= windowSun(world.xyz, W);
    float t = clamp(2.+3.04*(W.x-.027),0.,4.);
    vec2 visibility = exposureAt(aLightBase,t);
    #ifndef MOSS
      visibility = mix(visibility,exposureAt(aLightTip,t),smoothstep(.07,1.,p.z));
    #endif
    // The static bake covers the complete sprig and the moving tips
    // resolve their own local visibility against the same light fields.
    if(uTreeMapWeight.x>0.){
      vec4 clip = uTreeSunMatrix * vec4(world.xyz + W*.00070,1.);
      float sunTap = texture(uTreeSunDepth,clip.xyz/clip.w*.5+.5);
      visibility.x = mix(visibility.x,sunTap,.72*uTreeMapWeight.x);
    }
    if(uTreeMapWeight.y>0. && cone>.005) {
      vec4 clip = uTreeLampMatrix * vec4(world.xyz + L*.00095,1.);
      float lampTap = texture(uTreeLampDepth,clip.xyz/clip.w*.5+.5);
      visibility.y = mix(visibility.y,lampTap,.48*uTreeMapWeight.y);
    }
    float socket = mix(ao,1.,uTreeMapWeight.x);
    vPlantNormal = n;
    vPlantPosition = world.xyz;
    vPlantFill = sky*(.35+.16*n.y)+warm*.21;
    vPigment = vec4(pigment, wax);
    vSun = vec4(beam*(.1+.99*visibility.x)*socket,ao);
    vLamp = warm*cone*(.12+.92*visibility.y)*socket;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

// Camera-facing backs on folded blades use the same absorption model as
// solid ones. Blade material remains opaque to the depth buffer.
const anatomy = /* glsl */ `
  ${tissue}
  #ifdef MOSS
    varying vec4 vMoss;
    ${foliageCells}
    // The longitudinal costa darkens transmitted light. Elongated,
    // uneven cells follow each blade and fade before they alias.
    vec3 mossSkin(vec3 pigment,inout float pass,inout float polish,inout vec3 n) {
      float s=vMoss.x/max(.025,vMoss.y);
      float span=abs(s);
      float t=vMoss.z;
      float px=fwidth(s);
      float resolved=smoothstep(.02,.23,vMoss.y)*(1.-smoothstep(.23,.55,px));
      float costa=(1.-smoothstep(.035,.125+px,span))*smoothstep(.08,.42,t);
      float rim=smoothstep(.77,.98,span);
      vec2 st=vec2(s,3.4*t-.21*span)+vMoss.w*29.;
      float islands=leafNoise(st*3.)-.5;
      float cells=(leafNoise(st*13.)-.5)*(1.-smoothstep(.021,.13,px));
      float relief=(.53*costa+.11*rim+.24*cells+.18*islands)*resolved;
      vec3 fresh=pigment*(1.+resolved*(.46*islands+.48*cells+.21*rim));
      n=leafBump(n,vPlantPosition,relief*.000049);
      pass=clamp(.10+resolved*(.12+.12*rim-.17*costa-.10*islands),.04,.38);
      polish*=1.+resolved*(.34*cells+.49*costa-.32*islands);
      return fresh+resolved*costa*vec3(.092,.076,.018);
    }
  #else
    varying vec4 vBlade;
  #endif
  uniform float uGroveDetail, uGroveRing;
  uniform vec3 uGroveSun, uTreeLampPosition;

  vec3 cuticle(inout float transmittance, inout float polish, inout vec3 n) {
    vec3 pigment = vPigment.rgb;
    #ifdef MOSS
      pigment = mossSkin(pigment,transmittance,polish,n);
    #else
      float span=max(.015,vBlade.w);
      float widthCoord=vBlade.x/span;
      float across = abs(widthCoord);
      float pixel = fwidth(widthCoord);
      float mask = (1.-smoothstep(.14,.66,pixel))*smoothstep(.0,.16,vBlade.y)*uGroveDetail;
      float underside = gl_FrontFacing ? 1.-smoothstep(.65,.84,vBlade.z/span) : 1.;
      float band = (1.-smoothstep(.095,.237,abs(across-.45)))*underside;
      float vein = 1.-smoothstep(.025,.14,across);
      float margin = smoothstep(.58,.97,across);
      float stria = sin(51.*widthCoord+sin(vBlade.y*16.))*(1.-smoothstep(.015,.09,pixel));
      float live = mask*step(.1,vPigment.a)*(1.-smoothstep(.88,1.,vBlade.y));
      float bloom = .79+.16*stria+.12*sin(31.*vBlade.y+widthCoord*4.);
      // The lower central vein stays green between the two pale bands.
      pigment *= 1.+live*(.057*stria+.08*margin+vein*(vec3(.20,.11,.018)-.29*underside));
      pigment += vec3(.098,.127,.135)*band*live*bloom;
      transmittance *= 1.+mask*(.5*margin-.62*vein);
      polish *= 1.-live*(.46*band+.29*margin);
    #endif
    return pigment;
  }

  // Integrate a broad dielectric reflection of the light separately
  // from pigment. Shorter optical paths along a margin favour green
  // transmission. Suppress unresolved highlights on the fine tips.
  vec3 leafLight(vec3 n, vec3 v, vec3 l, vec3 albedo, float pass, float polish) {
    float nl=dot(n,l);
    float front=max(0.,nl);
    float forward=max(0.,-dot(v,l));
    vec3 through=vec3(.62,1.,.40)*pass*max(0.,-nl)*(.86+1.52*forward*forward);
    vec3 h=normalize(l+v);
    float vh=max(dot(v,h),0.);
    float fresnel=.0301+.9699*pow(1.-min(vh,1.),5.);
    float shine=pow(max(dot(n,h),0.),mix(12.,47.,polish));
    float lobe=polish*min(.16,fresnel)*shine*front*2.65;
    return albedo*(front*(1.-pass)+through)+lobe;
  }
`;

const surface = /* glsl */ `
  uniform float uGroveCoverage;
  void main() {
    vec3 n=normalize(vPlantNormal)*(gl_FrontFacing?1.:-1.);
    vec3 v=normalize(cameraPosition-vPlantPosition);
    vec3 l=normalize(uTreeLampPosition-vPlantPosition);
    float tissue=vPigment.a;
    float pass=.23*tissue, polish=tissue;
    vec3 albedo=cuticle(pass,polish,n);
    float unresolved=smoothstep(.15,.94,length(fwidth(n)));
    polish*=1.-.78*unresolved;
    float ring=max(dot(n,v),0.)*uGroveRing;
    vec3 rgb=albedo*(vPlantFill+.27*ring);
    // The broad office window is visible as a cool moving line along
    // a rolled margin even when the sun is behind the crown.
    vec3 windowDir=normalize(vec3(0.,1.46,-1.83)-vPlantPosition);
    vec3 r=reflect(-v,n);
    float window=smoothstep(.46,.98,dot(r,windowDir));
    float pane=smoothstep(.79,.985,dot(r,windowDir));
    float grazing=pow(clamp(1.-dot(n,v),0.,1.),4.);
    rgb+=vPlantFill*polish*(.012+window*(.069+.17*grazing)+pane*(.31+.25*grazing));
    rgb+=vSun.rgb*leafLight(n,v,uGroveSun,albedo,pass,polish)*1.65;
    rgb+=vLamp*leafLight(n,v,l,albedo,pass,polish);
    rgb=(rgb+.016*polish*pow(ring,5.))*vSun.a;
    if (uGroveCoverage < 1.) {
      float t = fract(52.9829189*fract(dot(floor(gl_FragCoord.xy), vec2(.06711056,.00583715))));
      if(t >= uGroveCoverage) discard;
    }
    gl_FragColor = vec4(rgb,1.);
  }
`;

export function canopyMaterial(uniforms, ground = false) {
  return new THREE.ShaderMaterial({
    uniforms,
    defines: ground ? { MOSS: 1 } : {},
    vertexColors: true,
    vertexShader: (ground ? mossShape : needle) + lighting,
    fragmentShader: anatomy + surface,
    side: THREE.DoubleSide,
  });
}
