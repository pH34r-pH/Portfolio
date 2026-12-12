import * as THREE from 'three';

// Most foliage triangles project onto a fraction of a pixel. Evaluate
// the two local lights and cuticle highlight at each ridge and tip,
// leaving just the coverage test and interpolation to the fragment stage.
const needle = /* glsl */ `
  attribute float aSprigAO, aSprigHue, aSprigSeed;

  vec3 plant(inout vec3 p, out float ao, out float wax) {
    float z = clamp(p.z, 0., 1.2);
    vec2 arc = vec2(sin(aSprigSeed*62.8318), cos(aSprigSeed*43.173));
    float offset = sin(aSprigSeed*91.412 + p.z*7.5 + p.x*9.);
    p.xy += z*z*arc*vec2(.14,.12) + vec2(.018*z*offset, -.06*arc.x*abs(p.x));
    float twist = z*arc.y*.34, c=cos(twist), s=sin(twist);
    p.xy = mat2(c,s,-s,c)*p.xy;

    ao = clamp(aSprigAO, .11, 1.);
    float newGrowth = smoothstep(.14, 1., color.r);
    vec3 leaf = mix(vec3(.012,.039,.016), vec3(.080,.187,.054),newGrowth);
    leaf *= mix(vec3(.73,.77,1.),vec3(1.36,1.18,.81),aSprigHue);
    float dry = step(1.05,color.r);
    leaf = mix(leaf,vec3(.12,.061,.021),dry);
    wax = (1.-dry)*(1.-color.b)*(.45+.55*newGrowth);
    return mix(leaf,vec3(.096,.055,.024),color.b)*mix(.54,1.06,color.g);
  }
`;

const moss = /* glsl */ `
  attribute float aTuftAO, aTuftHue;
  vec3 plant(inout vec3 p, out float ao, out float wax) {
    ao = clamp(aTuftAO, .16, 1.) * mix(.36, 1., color.r);
    wax = .20*color.r;
    vec3 base = mix(vec3(.016,.021,.01),vec3(.040,.108,.016),smoothstep(0.,.62,color.r));
    vec3 tip = mix(vec3(.112,.214,.025),vec3(.229,.332,.058),aTuftHue);
    return mix(base,tip,smoothstep(.5,1.,color.r))*mix(.65,1.07,color.g);
  }
`;

const lighting = /* glsl */ `
  uniform float uCyclesDay, uCyclesTwilight, uCyclesLightning, uGroveRing;
  varying vec3 radiance;
  void main() {
    vec3 p = position;
    float ao, wax;
    vec3 pigment = plant(p,ao,wax);
    vec4 world = modelMatrix * instanceMatrix * vec4(p,1.);
    // Sprigs vary in length and girth. Compensate for nonuniform scale.
    mat3 basis = mat3(instanceMatrix);
    vec3 scale2 = vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2]));
    vec3 n = normalize(mat3(modelMatrix)*basis*(normal/scale2));
    vec3 V = normalize(cameraPosition-world.xyz);
    vec3 W = normalize(vec3(.28,.53,-1.));
    vec3 L = normalize(vec3(-1.24,1.18,-.18)-world.xyz);
    vec3 warm = vec3(1.,.72,.46)*(1.-.61*uCyclesDay);
    vec3 sky = vec3(.82,.91,1.) * (.06+uCyclesDay);
    sky += uCyclesLightning * vec3(.43,.57,.93);
    sky *= mix(vec3(1.),vec3(1.27,.84,.69),uCyclesTwilight);
    float sun = max(dot(n,W),0.), lamp = max(dot(n,L),0.);
    vec3 fill = sky*(.30+.12*n.y)+warm*.17;
    vec3 direct = sky*sun*1.35 + .78*warm*lamp;
    float rim = pow(max(dot(V,-W),0.),3.)*(1.-sun);
    vec3 transmission = sky*vec3(.61,.96,.23)*rim*wax*.56;
    float glint = pow(max(dot(n,normalize(W+V)),0.),26.);
    glint += .68*pow(max(dot(n,normalize(L+V)),0.),22.);
    float ring = max(dot(n,V),0.) * uGroveRing;
    radiance = pigment*ao*(fill + direct*ao + transmission + .18*ring);
    radiance += (sky+warm)*wax*ao*ao*(.028*glint + .008*pow(ring,5.));
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const surface = /* glsl */ `
  uniform float uGroveCoverage;
  varying vec3 radiance;
  void main() {
    if (uGroveCoverage < 1.) {
      float t = fract(52.9829189*fract(dot(floor(gl_FragCoord.xy), vec2(.06711056,.00583715))));
      if(t >= uGroveCoverage) discard;
    }
    gl_FragColor = vec4(radiance,1.);
  }
`;

export function canopyMaterial(uniforms, ground = false) {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexColors: true,
    vertexShader: (ground ? moss : needle) + lighting,
    fragmentShader: surface,
    side: ground ? THREE.DoubleSide : THREE.FrontSide,
  });
}
