// The sleeve of burnt powder travels down the stick. The darker carbon
// directly below it and the brighter exposed core respond at different rates.
const shaft = /* glsl */ `
  float tip = (1.-vMapUv.y)*uBurn.x;
  vec2 at = vec2(vMapUv.x, vMapUv.y*uBurn.x / .195);
  float meal = texture2D(map, at).r;
  float scorch = 1.-smoothstep(.001, .007, tip + .0018*(meal-.6));
  diffuseColor.rgb *= mix(vec3(.38 + .87*meal), vec3(.078, .09, .135), scorch);
`;

const coal = /* glsl */ `
  float angle = 6.2831853*vMapUv.x;
  float y = vMapUv.y;
  vec2 at = vec2(vMapUv.x, y*.04 + uBurn.x/.195);
  float meal = texture2D(map, at).r;
  float seam = sin(5.*angle + 7.*y + sin(angle*3.));
  float fire = sin(angle*2. + uBurn.y*3.7) * .083 + sin(3.*angle - uBurn.y*4.9)*.058;
  float grain = .5 + .40*meal + .22*seam + fire;
  float shell = abs(y - .53 + seam*.065 + (meal-.67)*.19);
  float core = 1.-smoothstep(.16+uBurn.z*.13, .53, shell);
  float glow = core * (.37 + .78*smoothstep(.32, .98, grain));
  vec3 cinder = mix(vec3(.012, .007, .006),vec3(.11, .087, .071),y*y);
  diffuseColor.rgb = cinder + diffuseColor.rgb * glow * vec3(1.35, 1.30*grain, .95*grain*grain);
`;

const ash = /* glsl */ `
  vec2 area = vMapUv * vec2(1., .082);
  float granules = texture2D(map, area).r;
  float ring = sin(44.*vMapUv.y + sin(vMapUv.x*18.84956) + 2.*granules);
  float fault = smoothstep(.62,.99,ring);
  diffuseColor.rgb *= (.27 + .83*granules)*(1. - .51*fault);
`;

function finish(mat, kind, fragment, state) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBurn = { value: state };
    shader.fragmentShader =
      'uniform vec3 uBurn;\n' + shader.fragmentShader.replace('#include <map_fragment>', fragment);
  };
  mat.customProgramCacheKey = () => 'incense-' + kind;
}

export function finishIncense(parts, tip, state) {
  finish(parts.shaft.material, 'meal', shaft, state);
  finish(parts.coal.material, 'coal', coal, state);
  finish(tip.material, 'ash', ash, state);
}
