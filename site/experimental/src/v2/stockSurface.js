import * as THREE from 'three';

// The shelf uses binding codes 0–5. Keep desk surfaces in the same vertex
// stream, without an extra draw or an extra map per volume.
export const DESK_STOCK = Object.freeze({ page: 6, leaves: 7, cloth: 8, hide: 9 });

export function stockGeometry(geometry, kind, seed = 0) {
  const { position, uv } = geometry.attributes;
  const binding = new THREE.BufferAttribute(new Float32Array(position.count * 4), 4);
  for (let i = 0; i < position.count; ++i) {
    // Ink and paper share a flat sheet. Preserve both as the sheet curls.
    if (kind === DESK_STOCK.page) {
      binding.setXYZW(i, uv.getX(i)*150, uv.getY(i)*196, seed, kind);
    } else {
      const x=position.getX(i)*1000, y=position.getY(i)*1000, z=position.getZ(i)*1000;
      binding.setXYZW(i, x+.37*y+seed, z-.61*y, y, kind);
    }
  }
  return geometry.setAttribute('binding', binding);
}

// Millimetres. The two axes of the rag fibres have different scales.
// Dissolve the fibre and larger clumps independently, keeping the mean
// reflectance fixed as the paper recedes. Derivatives refer to the sheet.
const stockGLSL = /* glsl */ `
float stockWave(float phase) {
  float span=fwidth(phase);
  if(span>=3.){ return 0.; }
  return sin(phase)*(1.-smoothstep(1.25,3.,span));
}
float stockHash(vec2 cell) {
  vec3 a=fract(cell.xyx*vec3(.1031,.103,.0973));
  vec3 b=a+dot(a,a.yzx+33.33);
  return fract((b.x+b.y)*b.z)-.5;
}
float stockTooth(vec2 p) {
  vec2 span=fwidth(p);
  if(max(span.x,span.y)>=1.){ return 0.; }
  float visible=1.-smoothstep(.27,1.,max(span.x,span.y));
  vec2 i=floor(p);
  vec2 t=fract(p);
  vec2 u=t*t*(3.-2.*t);
  float a=mix(stockHash(i),stockHash(i+vec2(1.,0.)),u.x);
  float b=mix(stockHash(i+vec2(0.,1.)),stockHash(i+vec2(1.)),u.x);
  return visible*mix(a,b,u.y);
}
float stockLeaves(float thickness, float run) {
  float layer=thickness*3.2+run*.008;
  return .062*stockWave(4.2*layer)+.055*stockWave(layer)+.034*stockWave(.345*layer);
}
float stockWeave(vec2 p) {
  return stockWave(p.x*14.3+.32*sin(.7*p.y))*stockWave(p.y*12.2+.22*sin(.55*p.x));
}
// Return pigment multiplier, roughness multiplier and height for the
// same fibres, so grazing light reveals them in the right places.
vec3 deskFinish(vec4 bindingPoint) {
  vec2 p=bindingPoint.xy;
  float kind=bindingPoint.w;
  float tooth=stockTooth(p*vec2(1.18,1.69));
  if(kind<6.5){
    vec2 sheet=p+bindingPoint.z;
    float pulp=stockTooth(vec2(sheet.x+.36*sheet.y,sheet.y)*vec2(2.4,6.));
    float grain=tooth+.84*pulp;
    return vec3(1.+.108*grain,1.-.074*grain,.016*grain);
  }
  if(kind<7.5){
    float band=stockLeaves(bindingPoint.z,p.x+.72*p.y);
    return vec3(.93+band+.052*tooth,1.-.19*band,.09*band+.012*tooth);
  }
  if(kind<8.5){
    float thread=stockWeave(p);
    return vec3(1.+.16*thread+.13*tooth,1.-.063*thread,.023*thread+.011*tooth);
  }
  float hide=stockTooth(p*3.)+.72*tooth;
  return vec3(1.+.145*hide,1.-.18*hide,.035*hide);
}
vec3 stockNormal(vec3 n, vec3 metres, float heightMM) {
  vec3 dx=dFdx(metres)*1000.;
  vec3 dy=dFdy(metres)*1000.;
  vec3 a=cross(dy,n);
  vec3 b=cross(n,dx);
  float area=dot(dx,a);
  vec3 gradient=a*dFdx(heightMM)+b*dFdy(heightMM);
  return normalize(n-sign(area)*gradient/max(.0001,abs(area)));
}
`;

// All local declarations are immutable. The WebGL and WebGPU variants use
// identical material coordinates, filter widths and lighting responses.
export const stockSharedWGSL = stockGLSL
  .replace(/^(float|vec3) (\w+)\(([^)]*)\) \{/gm, (_, result, name, args) =>
    'fn '+name+'('+args.replace(/(float|vec[234]) (\w+)/g, '$2:$1')+')->'+result+' {')
  .replace(/\b(?:float|vec[234]) (\w+)=/g, 'let $1=')
  .replace(/\bvec([234])\b/g, 'vec$1f')
  .replace(/\bfloat\b/g, 'f32')
  .replace(/dFdx/g, 'dpdx').replace(/dFdy/g, 'dpdy');

export function stockMaterial(material) {
  const prior=material.onBeforeCompile;
  const key=material.customProgramCacheKey();
  material.onBeforeCompile = function (shader,renderer) {
    prior.call(this,shader,renderer);
    shader.vertexShader='attribute vec4 binding; varying vec4 vDeskStock;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\n vDeskStock=binding;');
    shader.fragmentShader='varying vec4 vDeskStock;\n'+stockGLSL+shader.fragmentShader
      .replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        vec3 sheet=deskFinish(vDeskStock);
        diffuseColor.rgb*=sheet.x;
        roughnessFactor=clamp(roughnessFactor*sheet.y,.09,1.);
        normal=stockNormal(normal,-vViewPosition,sheet.z);
      `);
  };
  material.customProgramCacheKey=()=>key+'-desk-stock';
  return material;
}
