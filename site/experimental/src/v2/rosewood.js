// A single piece of timber. Millimetre coordinates stay continuous across
// the face, the handles and the carved folds, even where the cut changes
// from long grain to end grain. Attenuate veins smaller than the pixel.
const growth = /* glsl */ `
vec4 rosewood(vec3 point) {
  vec3 p=point*1000.;
  float y=p.y+.15*p.z-.09*p.x;
  vec2 cut=p.xz+vec2(39.-.13*y,57.+.11*y);
  float curl=sin(.042*y-.09*p.z+.036*p.x)+.4*sin(.075*y+.14*p.x);
  float radial=length(cut)+1.68*curl+.59*sin(p.z*.47+.026*y);
  float phase=radial*2.22+2.6*sin(.3*radial+.04*y)+.48*sin(radial*1.35);
  float width=fwidth(phase);
  float veil=1.-smoothstep(.7,3.85,width);
  float stripe=sin(phase)*.5+.5;
  float latewood=pow(stripe,5.)*veil+.24*(1.-veil);
  float band=.5+.3*sin(radial*.57+.24*curl)+.2*sin(.92*radial+.15*curl);
  float streak=sin(phase*3.7+.17*y+sin(.32*p.z))*sin(9.2*radial-.53*y);
  float vessels=smoothstep(.34,.87,streak)*(1.-smoothstep(.14,1.,width));
  float heart=clamp(.38+.61*band-.4*latewood-.38*vessels,0.,1.);
  vec3 grain=mix(vec3(.061,.008,.004),vec3(.388,.082,.022),heart*heart);
  float rough=.213+.062*latewood+.16*vessels+.046*(1.-band);
  return vec4(grain,rough);
}
`;

// The scalar expressions have identical types in the two shader languages.
export const rosewoodWGSL = growth
  .replace('vec4 rosewood(vec3 point)', 'fn rosewood(point:vec3f)->vec4f')
  .replace(/\b(?:float|vec[23]) (\w+)=/g,'let $1=')
  .replace(/\b(vec[234])\(/g,'$1f(');

export function cutTimber(shader) {
  const local='varying vec3 vTimber;\n';
  shader.vertexShader=local+shader.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\n vTimber=position;');
  shader.fragmentShader=local+growth+shader.fragmentShader.replace('#include <roughnessmap_fragment>',`
    vec4 polish=rosewood(vTimber);
    diffuseColor.rgb*=polish.rgb;
    float roughnessFactor=polish.w;
  `);
}
