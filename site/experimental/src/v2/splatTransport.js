// The eight bytes per Gaussian are registered to the *packed* SPZ, not to
// the source PLY. See scripts/bake_splat_transport.py for the ray bake.
import * as THREE from 'three';
import { dyno } from '@sparkjsdev/spark';
import { WIDTH, sunBracket, transportData } from './splatData.js';
import { sunAperture } from './roomSources.js';

// Spark evaluates this in its generator, once per splat on updates. Keep
// the directional colour residual, partly undo the neutral capture's light
// with the original material's diffuse luminance, then integrate new lights.
const lighting = /* glsl */ `
${sunAperture}
vec3 domotoNormal(vec2 oct) {
  vec2 p=oct*2.-1.;
  vec3 n=vec3(p,1.-abs(p.x)-abs(p.y));
  float t=max(0.,-n.z);
  n.xy+=mix(vec2(t),vec2(-t),step(vec2(0.),n.xy));
  return normalize(n);
}

vec2 domotoVisibility(vec3 codes, float t) {
  ivec3 bytes=ivec3(round(codes*255.));
  int bits=bytes.x | (bytes.y << 8) | (bytes.z << 16);
  int k=min(3,int(t));
  int pair=bits >> (4*k);
  float beam=mix(float(pair & 15),float((pair >> 4)&15),t-float(k));
  return vec2(beam,float(bits>>20))/15.;
}

vec3 domotoShade(vec3 rgb, vec3 center, int id, sampler2D data, vec4 key, vec4 energy, vec4 eye) {
  ivec2 uv=ivec2((id & 255)*2,id >> 8);
  vec4 material=texelFetch(data,uv,0);
  vec4 transport=texelFetch(data,uv+ivec2(1,0),0);
  vec3 N=domotoNormal(material.xy);
  int code=int(round(material.z*255.));
  float rough=float(code&15)/15.;
  float thin=float(code>>4)/15.;
  vec2 visibility=domotoVisibility(transport.xyz,key.w);
  float skyAccess=material.a;
  vec3 toView=eye.xyz-center;
  vec3 V=normalize(toView), S=normalize(key.xyz);
  visibility.x *= windowSun(center,S);
  vec3 toLamp=vec3(-1.24,1.18,-.18)-center;
  vec3 L=normalize(toLamp);
  float cone=dot(-L,normalize(vec3(1.29,-.82,-.4)));
  float lampPower=.71*energy.z/pow(max(.52,length(toLamp)),1.6);
  // The shade cuts off the beam. Indirect warm spill from the desk and
  // lamp housing still reaches the canopy outside the spot cone.
  vec3 spill=vec3(1.,.56,.25)*lampPower;
  float leaf=smoothstep(.18,.56,thin);
  float nl=dot(N,L), ns=dot(N,S);
  vec3 lamp=spill*smoothstep(.482,.977,cone);
  vec3 sky=mix(vec3(.90,.96,1.04),vec3(1.08,.82,.69),energy.w) * energy.y;
  vec3 sun=mix(vec3(1.,.85,.66),vec3(1.,.48,.19),energy.w) * energy.x;
  vec3 indirect=sky*(.46+.52*skyAccess+.14*N.y) + vec3(.120,.111,.102);
  indirect+=spill*mix(.061,.235,leaf)*(.65+.68*skyAccess);
  // At night the unglazed crock and bole pick up the warm worktop.
  indirect+=vec3(.185,.151,.122)*(1.-leaf)*max(0.,1.-energy.y);
  // The high nibble spans 0..0.25 transmission. Keep a neutral surface
  // lobe and colour the light passing through leaf tissue independently.
  float back=max(0.,-dot(V,S));
  float pass=thin*.25;
  vec3 tint=vec3(.62,1.,.40)*pass;
  vec3 direct=sun*visibility.x*1.34*(max(0.,ns)*(1.-pass)+tint*(.86+1.52*back*back)*max(-ns,0.));
  direct+=lamp*visibility.y*(max(nl,0.)*(1.-pass)+tint*max(-nl,0.));
  direct+=eye.w*(.08+.48*max(dot(N,V),0.))/max(.9,dot(toView,toView));
  // Tame grazing highlights on the narrow needle keel, while retaining
  // the broader response of unglazed ceramic and rough bark.
  float exponent=mix(68.,7.,rough);
  vec3 lobe=sun*visibility.x*max(0.,ns)*pow(max(0.,dot(N,normalize(S+V))),exponent);
  lobe+=lamp*visibility.y*max(0.,nl)*pow(max(0.,dot(N,normalize(L+V))),exponent);
  float fitted=max(.045,dot(rgb,vec3(.213,.715,.072)));
  float correction=clamp(transport.w/fitted,.68,1.38);
  vec3 rho=rgb*mix(1.,correction,.28);
  // Bring the warm Cycles bark and earthenware capture into the same
  // white balance as the inspection materials, preserving needle colour.
  float grey=dot(rho,vec3(.213,.715,.072));
  rho=mix(mix(vec3(grey),rho,.64)*vec3(.97,1.,1.04),rho,leaf);
  // Fitted foliage includes a fraction of the softbox used in capture.
  // Match the inspection crown at the daylight and desk-lamp endpoints
  // before applying the visibility-dependent response above.
  vec3 balance=mix(vec3(1.126,1.055,1.04),vec3(.903,.892,.946),smoothstep(.038,.46,energy.y));
  rho*=mix(vec3(.91),balance,leaf);
  float slate=1.-smoothstep(.287,.302,center.y);
  rho*=1.-.16*slate*energy.y;
  return sqrt(max(vec3(0.),rho*rho*(indirect+direct)+.029*(1.-rough)*lobe));
}
`;

function modifier(data, key, energy, eye) {
  return new dyno.Dyno({
    inTypes: { gsplat: dyno.Gsplat, data: 'sampler2D', key: 'vec4', energy: 'vec4', eye: 'vec4' },
    outTypes: { gsplat: dyno.Gsplat },
    inputs: {
      data: dyno.dynoSampler2D(data),
      key: dyno.dynoVec4(key),
      energy: dyno.dynoVec4(energy),
      eye: dyno.dynoVec4(eye),
    },
    globals: () => [lighting],
    statements: ({ inputs: i, outputs: o }) => [
      `${o.gsplat} = ${i.gsplat};`,
      `${o.gsplat}.rgba.rgb = domotoShade(${i.gsplat}.rgba.rgb, ${i.gsplat}.center, ${i.gsplat}.index, ${i.data}, ${i.key}, ${i.energy}, ${i.eye});`,
    ],
  });
}

export async function attachSplatTransport(mesh, url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Missing Gaussian lighting data');
  const bytes = transportData(await response.arrayBuffer(), mesh.packedSplats);
  const texture = new THREE.DataTexture(bytes, WIDTH, bytes.length / (WIDTH * 4));
  texture.needsUpdate = true;
  const key = new THREE.Vector4(),
    energy = new THREE.Vector4(),
    eye = new THREE.Vector4();
  const sample = new THREE.Vector4();
  mesh.objectModifier = modifier(texture, key, energy, eye);
  mesh.updateGenerator();
  mesh.userData.relightable = true;
  // Keep fixed cameras and paused skies from regenerating the splat buffer.
  function update(vector, x, y, z, w) {
    sample
      .set(x, y, z, w)
      .multiplyScalar(512)
      .round()
      .multiplyScalar(1 / 512);
    if (vector.equals(sample)) return false;
    vector.copy(sample);
    return true;
  }
  return function relight(camera, weather, ring, twilight, lightning) {
    const { direction, sun, sky, hour, lamp } = weather;
    const changed = update(key, direction.x, direction.y, direction.z, sunBracket(hour));
    const power = update(energy, sun, sky + lightning * 0.63, lamp / 5.32, twilight);
    const p = camera.position;
    const view = update(eye, p.x, p.y, p.z, ring);
    if (changed || power || view) mesh.updateVersion();
  };
}
