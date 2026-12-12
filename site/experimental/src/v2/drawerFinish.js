import * as THREE from 'three';
import { dyno } from '@sparkjsdev/spark';

// The fitted panel includes broad softbox shading and second-order angular
// colour. Retain both. Recover a conservative facing direction from the
// short axis of each flat Gaussian, falling back to the panel normal for
// round samples where the covariance gives no reliable surface direction.
const veneer = /* glsl */ `
  vec3 panelFinish(vec3 rgb, vec3 p, vec3 s, vec4 q, sampler2D walnut,
                   sampler2D polish, vec4 origin, vec4 eye) {
    float shortAxis = min(s.x,min(s.y,s.z));
    float middle = min(max(s.x,s.y),max(s.z,min(s.x,s.y)));
    float reliable = smoothstep(.13,.67,1.-shortAxis/max(.00001,middle));
    vec3 axis = shortAxis==s.x ? vec3(1,0,0) : shortAxis==s.y ? vec3(0,1,0) : vec3(0,0,1);
    vec3 n = axis + 2.*cross(q.xyz,cross(q.xyz,axis)+q.w*axis);
    n = normalize(mix(vec3(0,0,1),n*sign(n.z),.63*reliable));
    // The four boards sample different cuts of the same scan. Sample
    // at the footprint of the Gaussian, with no screen-space shimmer.
    vec2 uv = .51 + p.xy*1.9 + origin.xy*.85;
    float lod = max(.0,log2(max(.001,middle)*1.9*float(textureSize(walnut,0).x)));
    float fibre = textureLod(walnut,uv,lod).r;
    float broad = textureLod(walnut,uv,lod+2.8).r;
    float ratio = fibre/max(.045,broad);
    float gloss = textureLod(polish,uv,lod).g;
    float oil = clamp(.58+(.57-gloss)*3.2+.92*(ratio-1.),.05,1.);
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
    return rgb*clamp(.65+.35*ratio,.79,1.19) + vec3(.91,.95,1.)*lobe*oil;
  }
`;

export function finishDrawer(panel, wood) {
  const origin = new THREE.Vector4(),
    eye = new THREE.Vector4(),
    sample = new THREE.Vector4();
  panel.objectModifier = new dyno.Dyno({
    inTypes: { gsplat: dyno.Gsplat, walnut: 'sampler2D', polish: 'sampler2D', origin: 'vec4', eye: 'vec4' },
    outTypes: { gsplat: dyno.Gsplat },
    inputs: {
      walnut: dyno.dynoSampler2D(wood.map),
      polish: dyno.dynoSampler2D(wood.roughnessMap),
      origin: dyno.dynoVec4(origin),
      eye: dyno.dynoVec4(eye),
    },
    globals: () => [veneer],
    statements: ({ inputs: i, outputs: o }) => [
      `${o.gsplat} = ${i.gsplat};`,
      `${o.gsplat}.rgba.rgb = panelFinish(${i.gsplat}.rgba.rgb, ${i.gsplat}.center,
        ${i.gsplat}.scales, ${i.gsplat}.quaternion, ${i.walnut}, ${i.polish}, ${i.origin}, ${i.eye});`,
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
