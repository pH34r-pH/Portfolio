import * as THREE from 'three';
import { dyno } from '@sparkjsdev/spark';

// Individual cuts of walnut. Position of a grain deviation in the board,
// runout and accumulated wear at the pull. All dimensions are tray-local.
export const cuts = [
  [-.072, -.042,  .062, .91],
  [ .118,  .033, -.035, .43],
  [-.034,  .046, -.072, .78],
  [ .051, -.023,  .016, .58],
];

// The fitted panel includes broad softbox shading and second-order angular
// colour. Retain both. Recover a conservative facing direction from the
// short axis of each flat Gaussian, falling back to the panel normal for
// round samples where the covariance gives no reliable surface direction.
const veneer = /* glsl */ `
  vec3 panelFinish(vec3 rgb, vec3 p, vec3 s, vec4 q, sampler2D walnut,
                   sampler2D polish, vec4 origin, vec4 eye, vec4 cut) {
    float shortAxis = min(s.x,min(s.y,s.z));
    float middle = min(max(s.x,s.y),max(s.z,min(s.x,s.y)));
    float reliable = smoothstep(.13,.67,1.-shortAxis/max(.00001,middle));
    vec3 axis = shortAxis==s.x ? vec3(1,0,0) : shortAxis==s.y ? vec3(0,1,0) : vec3(0,0,1);
    vec3 n = axis + 2.*cross(q.xyz,cross(q.xyz,axis)+q.w*axis);
    n = normalize(mix(vec3(0,0,1),n*sign(n.z),.63*reliable));
    // Fibres bend around a branch trace. Widen the annual bands relative
    // to the fine straight grain in the scan and sample at the splat scale.
    vec2 trace = (p.xy - cut.xy) * vec2(15.,36.);
    float burl = exp2(-dot(trace,trace));
    float run = p.y + p.x*cut.z - .018*trace.y*burl;
    vec2 uv = .51 + vec2(p.x*1.46, run*.62) + cut.xy*6.3;
    float lod = max(.0,log2(max(.001,middle)*.86*float(textureSize(walnut,0).x)));
    float fibre = textureLod(walnut,uv,lod).r;
    float broad = textureLod(walnut,uv,lod+2.8).r;
    float ratio = clamp(fibre/max(.045,broad),.68,1.33);
    float gloss = textureLod(polish,uv,lod).g;
    // Fingers burnish the face between the two posts. A small worn
    // patch at the top lip exposes lighter wood in the most handled areas.
    vec2 grip = (p.xy - vec2(.25*cut.x,.008)) * vec2(22.,46.);
    float touch = exp2(-dot(grip,grip))*cut.w;
    vec2 edge = (p.xy - vec2(cut.x,.058)) * vec2(26.,215.);
    float nick = exp2(-dot(edge,edge)) * cut.w * clamp(1.2-ratio,.03,.58);
    float oil = clamp(.49+(.57-gloss)*3.2+.92*(ratio-1.)+.48*touch-.63*nick,.05,1.);
    vec3 world = origin.xyz+p;
    vec3 v = normalize(eye.xyz-world);
    vec3 ray = reflect(-v,n);
    float exponent = mix(7.,24.,oil);
    // The drawers face away from the window, toward the cool hall and
    // the camera LED. The open tray exposes the bevel to more sky.
    float hall = pow(max(0.,dot(ray,normalize(vec3(1.83,.98,.19)-world))),exponent);
    float ring = pow(max(0.,dot(ray,v)),1.8*exponent);
    float rim = smoothstep(.006,.019,p.z);
    float lobe = (.045*hall + .11*ring*eye.w) * (.33+.67*rim);
    // A shallow cut through the rings leaves long tapered arcs. Fade
    // latewood bands as the splat footprint approaches their spacing.
    // The existing scan supplies the fine pores.
    float radius = length(vec2(.22*(p.x-cut.x),run-cut.y));
    float phase = radius*558. + sin(radius*136.) + .56*sin(p.x*49. + cut.z*40.);
    float band = .5+.5*sin(phase + .3*ratio);
    float growth = (.08-.24*band*band*band)*(1.-smoothstep(.004,.012,middle));
    float figure = (ratio-1.)*.92 + clamp(broad-.266,-.08,.08)*1.8 - .24*burl*burl + growth;
    // The stud bases and the underside of the pull occlude the cabinet.
    vec2 stud = vec2(abs(p.x)-.046,p.y)*110.;
    float visibility = 1.-.57*exp2(-dot(stud,stud));
    visibility *= 1.-.21*exp2(-dot(grip,grip));
    vec3 stain = vec3(1.) + vec3(.53,.75,.96)*cut.z - vec3(.12,.16,.2)*touch;
    stain += nick*vec3(.69,.89,1.18);
    return visibility*(rgb*stain*(1.+figure) + vec3(.91,.95,1.)*lobe*oil);
  }
`;

export function finishDrawer(panel, wood, index) {
  const origin = new THREE.Vector4(),
    eye = new THREE.Vector4(),
    sample = new THREE.Vector4();
  panel.objectModifier = new dyno.Dyno({
    inTypes: { gsplat: dyno.Gsplat, walnut: 'sampler2D', polish: 'sampler2D', origin: 'vec4', eye: 'vec4', cut: 'vec4' },
    outTypes: { gsplat: dyno.Gsplat },
    inputs: {
      walnut: dyno.dynoSampler2D(wood.map),
      polish: dyno.dynoSampler2D(wood.roughnessMap),
      origin: dyno.dynoVec4(origin),
      eye: dyno.dynoVec4(eye),
      cut: dyno.dynoVec4(new THREE.Vector4(...cuts[index])),
    },
    globals: () => [veneer],
    statements: ({ inputs: i, outputs: o }) => [
      `${o.gsplat} = ${i.gsplat};`,
      `${o.gsplat}.rgba.rgb = panelFinish(${i.gsplat}.rgba.rgb, ${i.gsplat}.center,
        ${i.gsplat}.scales, ${i.gsplat}.quaternion, ${i.walnut}, ${i.polish}, ${i.origin}, ${i.eye}, ${i.cut});`,
    ],
  });
  panel.updateGenerator();
  return (camera, ring) => {
    const p = panel.parent.position;
    const v = camera.position;
    sample
      .set(v.x, v.y, v.z, ring)
      .multiplyScalar(512)
      .round()
      .multiplyScalar(1 / 512);
    const ready = wood.map.version + wood.roughnessMap.version;
    if (sample.equals(eye) && origin.z === p.z && origin.w === ready) return;
    eye.copy(sample);
    origin.set(p.x, p.y, p.z, ready);
    panel.updateVersion();
  };
}
