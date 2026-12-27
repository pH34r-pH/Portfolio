// Smooth pigment variation and correlated surface height, with the same
// cell scale and light response in the fern and moss shaders.
export const foliageCells = /* glsl */ `
  float leafHash(vec2 p) {
    vec3 a=fract(p.xyx*vec3(.1031,.103,.0973));
    vec3 b=a+dot(a,a.yzx+33.33);
    return fract((b.x+b.y)*b.z);
  }
  float leafNoise(vec2 p) {
    vec2 i=floor(p), f=fract(p), t=f*f*(3.-2.*f);
    return mix(mix(leafHash(i),leafHash(i+vec2(1.,0.)),t.x),
               mix(leafHash(i+vec2(0.,1.)),leafHash(i+1.),t.x),t.y);
  }
  vec3 leafBump(vec3 n,vec3 p,float h) {
    vec3 x=dFdx(p), y=dFdy(p);
    vec3 a=cross(y,n), b=cross(n,x);
    float det=dot(a,x);
    vec3 grad=dFdx(h)*a+dFdy(h)*b;
    return normalize(n-grad*sign(det)/max(abs(det),1.e-11));
  }
`;
