// Root UVs measure the distance around each section and along its centreline
// in metres. Compound sampling of the soil's mipmapped noise keeps small
// bark fibres tangent to the run while grains on damp patches stay round.
// Use one definition of the relief and pigment for both GPU paths.
function rootLayer(wgsl) {
  const scalar = wgsl ? 'let' : 'float';
  const pair = wgsl ? 'let' : 'vec2';
  const four = wgsl ? 'let' : 'vec4';
  const v2 = wgsl ? 'vec2f' : 'vec2';
  const v3 = wgsl ? 'vec3f' : 'vec3';
  const tex = wgsl ? 'textureSample(fines,linearSampler,' : 'texture2D(soilFines,';
  return `
    ${pair} dx = ${wgsl ? 'dpdx' : 'dFdx'}(uv);
    ${pair} dy = ${wgsl ? 'dpdy' : 'dFdy'}(uv);
    ${scalar} mm = 1000.0 * max(length(dx),length(dy));
    ${scalar} visible = 1.0 - smoothstep(.24,.92,mm);
    ${scalar} fine = 1.0 - smoothstep(.035,.22,mm);

    ${four} wet = ${tex}uv*${v2}(4.2,2.6));
    ${pair} sweep = uv + ${v2}(.00043,.00092)*(wet.ra-${v2}(.5));
    ${four} scales = ${tex}sweep*${v2}(23.0,5.8));
    ${four} grain = ${tex}(sweep + ${v2}(.000061,.00012)*scales.rg)*${v2}(119.0,16.5));
    ${four} dust = ${tex}uv*46.0);
    ${scalar} split = 1.0-smoothstep(.01,.24,scales.r);
    ${scalar} coarse = .62*scales.r + .24*scales.g + .14*wet.r;
    ${scalar} strands = (grain.r-.31)*.8 + (grain.a-.5)*.32;
    ${scalar} age = smoothstep(.08,.82,wet.r+.22*wet.g+.18*scales.r);
    ${scalar} silt = smoothstep(.62,.92,dust.r)*(.35+split*.65);
    ${scalar} tone = .58+.95*coarse-.22*split+.84*strands*fine+.5*silt;
    ${wgsl ? 'let' : 'vec3'} wood = mix(${v3}(.72,.54,.43),${v3}(1.31,1.38,1.47),age);
    ${wgsl ? 'let' : 'vec3'} pigment = mix(${v3}(.91,.85,.79),wood*max(.16,tone),visible);
    ${scalar} relief = visible*(.00018*coarse-.000035*split+.000043*strands*fine+.000046*silt);
    ${scalar} rough = mix(.87,.68+.18*age+.08*silt+.04*grain.r,visible);
  `;
}

export const rootWGSL = /* wgsl */ `
  fn rootSkin(world:vec3f,n:vec3f,uv:vec2f,albedo:vec3f)->Skin {
    ${rootLayer(true)}
    return Skin(albedo*pigment, bump(n,world,relief), rough, 0.0);
  }
`;

export const rootGLSL = /* glsl */ `
  void rootSkin(vec2 uv, inout vec3 albedo, out float height, out float finish) {
    ${rootLayer(false)}
    albedo *= pigment;
    height = relief;
    finish = rough;
  }
`;
