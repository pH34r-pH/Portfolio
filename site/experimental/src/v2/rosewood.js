import { timberNoiseGLSL } from './mahogany.js';

// A single piece of timber. Millimetre coordinates stay continuous across
// the face, the handles and the carved folds, even where the cut changes
// from long grain to end grain. Attenuate veins smaller than the pixel.
const growth = /* glsl */ `
vec4 rosewood(vec3 point,vec2 slopes) {
  vec3 p=point*1000.;
  float y=p.y+.15*p.z-.09*p.x;
  vec2 cut=p.xz+vec2(39.-.13*y,57.+.11*y);
  float curl=sin(.042*y-.09*p.z+.036*p.x)+.4*sin(.075*y+.14*p.x);
  float radial=length(cut)+1.68*curl+.59*sin(p.z*.47+.026*y);
  // Let the rate of growth vary between successive rings. Sample along
  // the fibre and around the cut without a cylindrical seam on the back.
  float growth=timberNoise(vec2(.28*radial,.026*y));
  float slip=timberDetail(.15*cut+vec2(.009*y,-.005*y));
  float phase=2.22*radial+1.45*sin(.3*radial+.04*y)+2.7*growth+.63*slip;
  float width=fwidth(phase);
  float veil=1.-smoothstep(.7,3.85,width);
  float stripe=sin(phase)*.5+.5;
  float latewood=mix(.246,pow(stripe,5.),veil)*(.54+.68*growth);
  float band=.5+.27*sin(radial*.57+.24*curl)+.23*slip;
  float fibre=timberDetail(vec2(.085*y,.72*phase+.21*p.z));
  float pin=timberDetail(vec2(.19*y,1.78*radial-.68*p.x));
  float vessels=smoothstep(.18,.46,pin);
  float heart=clamp(.36+.57*band-.31*latewood+.31*fibre-.23*vessels,0.,1.);
  vec3 grain=mix(vec3(.061,.008,.004),vec3(.388,.082,.022),heart*heart);
  // Integrate the polish over the projected footprint of the carving.
  // A sharp fold accumulates width faster than a broad polished cheek.
  vec3 pixel=fwidth(p);
  float ratio=dot(pixel,pixel)/max(.01,slopes.y);
  float spread=min(.054,slopes.x*(.028+.19*ratio/(1.+ratio)));
  float finish=.259+.05*latewood+.12*vessels+.036*(1.-band);
  float rough=sqrt(sqrt(finish*finish*finish*finish+spread));
  return vec4(grain,rough);
}
`;

// The scalar expressions have identical types in the two shader languages.
export const rosewoodWGSL = growth
  .replace('vec4 rosewood(vec3 point,vec2 slopes)', 'fn rosewood(point:vec3f,slopes:vec2f)->vec4f')
  .replace(/\b(?:float|vec[23]) (\w+)=/g,'let $1=')
  .replace(/\b(vec[234])\(/g,'$1f(');

export function cutTimber(shader) {
  const local='varying vec3 vTimber; varying vec2 vCarvingSlopes;\n';
  shader.vertexShader=local+shader.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\n vTimber=position; vCarvingSlopes=uv;');
  shader.fragmentShader=local+timberNoiseGLSL+growth+shader.fragmentShader.replace('#include <roughnessmap_fragment>',`
    vec4 polish=rosewood(vTimber,vCarvingSlopes);
    diffuseColor.rgb*=polish.rgb;
    float roughnessFactor=polish.w;
  `).replace('#include <lights_physical_fragment>',`
    #include <lights_physical_fragment>
    #ifdef USE_CLEARCOAT
      material.clearcoatRoughness=max(material.clearcoatRoughness,.9*polish.w);
    #endif
  `);
}
