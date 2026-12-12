import * as THREE from 'three';

// Resolve the principal lights, wax and transmitted colour at vertex
// frequency. Only resolved close-ups need fragment-level midrib detail.
const needle = /* glsl */ `
  attribute float aSprigAO, aSprigHue, aSprigSeed;
  attribute vec2 aBlade;
  varying vec3 vBlade;
  vec3 plant(inout vec3 p, inout vec3 n, out float ao, out float wax) {
    // Flex individual blades from the socket. Preserve the stem and
    // vary the fan on each instance, including the folded geometry.
    float curl = sin(aSprigSeed * 131.7 + p.z * 17. + p.x * 5.);
    p.xyz += vec3(.029, .061, -.027) * curl * aBlade.y;
    float z = clamp(p.z, 0., 1.2);
    vec2 arc = vec2(sin(aSprigSeed*62.8318), cos(aSprigSeed*43.173));
    float offset = sin(aSprigSeed*91.412 + p.z*7.5 + p.x*9.);
    vec2 bend = arc*vec2(.14,.12);
    p.xy += z*z*bend + vec2(.018*z*offset, -.06*arc.x*abs(p.x));
    // Inverse transpose of the local bend, then the sprig roll.
    n.z -= dot(n.xy,2.*z*bend);
    float twist = z*arc.y*.34, c=cos(twist), s=sin(twist);
    mat2 turn = mat2(c,s,-s,c);
    p.xy = turn*p.xy;
    n.xy = turn*n.xy;
    ao = clamp(aSprigAO, .11, 1.);
    float newGrowth = smoothstep(.14, 1., color.r);
    vec3 leaf = mix(vec3(.010,.028,.006), vec3(.132,.235,.031),newGrowth);
    leaf *= mix(vec3(.73,.77,1.),vec3(1.36,1.18,.81),aSprigHue);
    float dry = step(1.05,color.r);
    leaf = mix(leaf,vec3(.14,.055,.015),dry);
    wax = (1.-dry)*(1.-color.b)*(.45+.55*newGrowth);
    vBlade = vec3(aBlade, color.g);
    return mix(leaf,vec3(.096,.055,.024),color.b)*mix(.54,1.06,color.g);
  }
`;

const moss = /* glsl */ `
  attribute float aTuftAO, aTuftHue;
  vec3 plant(inout vec3 p, inout vec3 n, out float ao, out float wax) {
    p.xz *= mix(.84,1.13,aTuftHue);
    p.x += .12*p.y*p.y*(aTuftHue-.5);
    ao = clamp(aTuftAO, .16, 1.) * mix(.32, 1., color.r);
    wax = .26*color.r;
    vec3 base = mix(vec3(.017,.032,.012),vec3(.041,.105,.027),smoothstep(0.,.62,color.r));
    vec3 tip = mix(vec3(.075,.200,.046),vec3(.300,.365,.080),aTuftHue);
    tip = mix(tip,vec3(.276,.158,.044),smoothstep(.82,1.,aTuftHue));
    return mix(base,tip,smoothstep(.40,1.,color.r))*mix(.55,1.14,color.g);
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
    // These vertices never move relative to the tree. Fold the ambient
    // visibility into their existing attributes once, before the upload.
    for (const mesh of group.children) {
      if (!mesh.isMesh || mesh.isInstancedMesh) continue;
      const { color } = mesh.geometry.attributes;
      for (let i = 0; i < color.count; ++i) {
        const ao = 0.16 + 0.84 * bytes[offset++] / 255;
        color.setXYZ(i, color.getX(i) * ao, color.getY(i) * ao, color.getZ(i) * ao);
      }
    }
    if (offset !== bytes.length) throw new Error('Mismatched grove visibility');
  };
}

const lighting = /* glsl */ `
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
  varying vec3 radiance;
  void main() {
    vec3 p = position, localN = normal;
    float ao, wax;
    vec3 pigment = plant(p,localN,ao,wax);
    vec4 world = modelMatrix * instanceMatrix * vec4(p,1.);
    mat3 basis = mat3(instanceMatrix);
    vec3 scale2 = vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2]));
    vec3 n = normalize(mat3(modelMatrix)*basis*(localN/scale2));
    vec3 V = normalize(cameraPosition-world.xyz);
    vec3 W = uGroveSun;
    vec3 toLamp = vec3(-1.24,1.18,-.18)-world.xyz;
    vec3 L = normalize(toLamp);
    vec3 warm = vec3(1.,.65,.34)*uGroveEnergy.y*.71 / max(.51,dot(toLamp,toLamp));
    vec3 sky = vec3(.82,.91,1.) * (.06+uCyclesDay);
    sky += uCyclesLightning * vec3(.43,.57,.93);
    sky *= mix(vec3(1.),vec3(1.27,.84,.69),uCyclesTwilight);
    vec3 beam = mix(vec3(1.,.91,.79),vec3(1.,.53,.29),uCyclesTwilight)*uGroveEnergy.x;
    float t = clamp(2.+3.04*(W.x-.027),0.,4.);
    vec2 visibility = exposureAt(aLightBase,t);
    #ifndef MOSS
      visibility = mix(visibility,exposureAt(aLightTip,t),smoothstep(.07,1.,p.z));
    #endif
    // The broad ambient terms survive under the canopy. Only directional
    // highlights and transmission track the silhouette of the occluders.
    float sun = max(dot(n,W),0.), lamp = max(dot(n,L),0.);
    vec3 fill = sky*(.35+.18*n.y)+warm*.21;
    beam *= .13 + .96*visibility.x;
    warm *= .22 + .86*visibility.y;
    vec3 direct = beam*sun*1.67 + warm*lamp;
    float rim = pow(max(dot(V,-W),0.),3.)*(1.-sun);
    vec3 transmission = (beam*(rim+.16) + .31*warm*max(-dot(n,L),0.))*vec3(.61,.96,.23)*wax;
    float gloss = pow(max(dot(n,normalize(W+V)),0.),31.);
    float amber = pow(max(dot(n,normalize(L+V)),0.),20.);
    float ring = max(dot(n,V),0.) * uGroveRing;
    radiance = pigment*ao*(fill + direct*ao + transmission + .27*ring);
    radiance += wax*ao*ao*(.044*beam*gloss + .031*warm*amber + .019*pow(ring,5.));
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const anatomy = /* glsl */ `
  varying vec3 vBlade;
  uniform float uGroveDetail;
  vec3 cuticle(vec3 lit) {
    float across = abs(vBlade.x);
    float pixel = fwidth(vBlade.x);
    float mask = (1.-smoothstep(.14,.58,pixel))*smoothstep(.0,.14,vBlade.y);
    // Pale paired wax bands underneath and a thin raised midrib on top.
    float underside = 1.-smoothstep(.57,.83,vBlade.z);
    float band = 1.-smoothstep(.065,.21,abs(across-.42));
    float vein = 1.-smoothstep(.025,.135,across);
    vec3 glaze = vec3(.24,.31,.27)*band*underside + vec3(.14,.12,.046)*vein;
    return lit*(1.+glaze*mask*uGroveDetail);
  }
`;

const surface = /* glsl */ `
  uniform float uGroveCoverage;
  varying vec3 radiance;
  void main() {
    vec3 rgb = cuticle(radiance);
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
    vertexShader: (ground ? moss : needle) + lighting,
    fragmentShader: (ground ? 'vec3 cuticle(vec3 lit){ return lit; }' : anatomy) + surface,
    side: THREE.DoubleSide,
  });
}
