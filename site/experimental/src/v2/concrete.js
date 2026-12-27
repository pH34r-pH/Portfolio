import { pigmentResponse } from './microRelief.js';
import { mineralGLSL } from './mineralDetail.js';
import { dielectric } from './surfaceOptics.js';
// The finish has its own continuous coordinates in metres. The original UVs
// remain available to the contact shadows and the baked visibility masks.
// Walk +Z along the right wall, then -X across the rear, then -Z on the left.
function unwrap(panel, start, elevation) {
  const { position, uv } = panel.geometry.attributes;
  const metres = uv.clone();
  for (let i = 0; i < position.count; i++) {
    metres.setXY(i, start + position.getX(i), elevation + position.getY(i));
  }
  panel.geometry.setAttribute('uv1', metres);
}

export function finishConcrete({ leftWall, rearWall, right, ceiling }) {
  const { width, height } = rearWall.geometry.parameters;
  const depth = leftWall.geometry.parameters.width;
  for (const panel of right) unwrap(panel, depth / 2 + panel.position.z, panel.position.y);
  unwrap(rearWall, depth + width / 2, height / 2);
  unwrap(leftWall, depth * 1.5 + width, height / 2);
  unwrap(ceiling, width / 2, height + depth / 2 + 1);
  const panels = [leftWall, rearWall, ...right, ceiling];
  for (const mat of new Set(panels.map((p) => p.material))) {
    for (const map of [mat.map, mat.normalMap, mat.roughnessMap]) {
      if (map) map.channel = 1;
    }
    mat.userData.concrete = true;
    const previous = mat.onBeforeCompile;
    const key = mat.customProgramCacheKey();
    mat.onBeforeCompile = function (shader, renderer) {
      previous.call(this, shader, renderer);
      shadeConcrete(shader);
    };
    mat.customProgramCacheKey = () => key + '-cast-concrete';
  }
}

// Random access by lattice point, never by screen pixel. Each vertex of
// the triangle contributes a different rotated region of the optical scan.
// The longest edge is 32 cm. All lookups lie strictly inside the source,
// including the sample footprint at grazing angles with clamped wrapping.
const material = /* glsl */ `
  vec3 cementSeed(vec2 id) {
    vec3 p = fract(id.xyx * vec3(.1031, .1030, .0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yzz) * p.zyx);
  }
  float wash(vec2 p) {
    vec2 id = floor(p), f = fract(p);
    f = f*f*(3.-2.*f);
    return mix(mix(cementSeed(id).x,cementSeed(id+vec2(1,0)).x,f.x),
               mix(cementSeed(id+vec2(0,1)).x,cementSeed(id+1.).x,f.x),f.y);
  }
  // Trapped air leaves occasional larger voids amongst the fine pinholes.
  // Keep the lip, cavity and its normal together and fade subpixel pits.
  vec3 airVoid(vec2 p, float stepSize, float footprint, float density, vec2 grain) {
    vec2 cell = p / stepSize;
    vec3 seed = cementSeed(floor(cell));
    vec2 delta = fract(cell) - (.19 + seed.xy*.62);
    float radius = .026 + .092 * pow(fract(seed.z*47.),3.);
    // Irregular rims follow the local aggregate and the shape of the void.
    delta += radius * clamp(grain*2.35,vec2(-.22),vec2(.22));
    delta.x += delta.y*(seed.x-.5)*.72;
    delta.y *= .92 + .41*seed.y;
    float px = footprint / stepSize;
    float r = length(delta);
    float edge = max(px*.65, radius*.24);
    float weight = (.53+.47*seed.y) * step(seed.z,density) * (1.-smoothstep(.42,1.95,px/radius));
    float pit = 1.-smoothstep(radius-edge,radius+edge,r);
    float lip = max(0.,1.-abs(r-radius)/edge);
    return weight * vec3(-delta * pit / radius, pit-.18*lip);
  }
`;

const finish = /* glsl */ `
  vec2 metres = vMapUv;
  vec2 dx = dFdx(metres), dy = dFdy(metres);
  float footprint = max(length(dx),length(dy));
  // Equilateral lattice in the unrolled wall. Both triangles of a cell
  // use the same samples on their common edge, including the normal field.
  vec2 grid = vec2(metres.x-.57735027*metres.y,1.15470054*metres.y) / .32;
  vec2 base = floor(grid);
  vec2 f = fract(grid);
  float side = step(1.,f.x+f.y);
  vec2 b = mix(f,1.-f,side);
  vec3 weights = vec3(1.-b.x-b.y,b);
  weights *= weights;
  weights /= dot(weights,vec3(1.));
  float contrast = inversesqrt(dot(weights,weights));
  vec3 pigment = vec3(0.), broad = vec3(0.);
  vec2 slope = vec2(0.);
  float matte = 0.;
  for (int i=0;i<3;i++) {
    vec2 corner = i==0 ? vec2(0.) : (i==1 ? vec2(1.,0.) : vec2(0.,1.));
    vec2 id = base + mix(corner,1.-corner,side);
    vec3 seed = cementSeed(id);
    vec2 origin = .32 * vec2(id.x + id.y*.5,id.y*.8660254);
    float a = seed.z * 6.2831853;
    mat2 rot = mat2(cos(a),sin(a),-sin(a),cos(a));
    vec2 uv = .28 + seed.xy*.44 + rot*(metres-origin)*.82;
    vec2 du = rot*dx*.82, dv = rot*dy*.82;
    float weight = i==0 ? weights.x : (i==1 ? weights.y : weights.z);
    pigment += weight*textureGrad(map,uv,du,dv).rgb;
    broad += weight*textureGrad(map,uv,du*7.,dv*7.).rgb;
    // The scan's neutral normal is encoded at 138 in both channels.
    vec2 n = textureGrad(normalMap,uv,du,dv).rg - 138./255.;
    slope += weight*2.*(n*rot);
    #ifdef USE_ROUGHNESSMAP
      matte += weight*textureGrad(roughnessMap,uv,du,dv).g;
    #endif
  }
  // Continuous curing clouds and narrow vertical mineral streaks span
  // multiple patches. Restore the variance lost in the blend.
  float cure = wash(metres*1.24+13.);
  float run = wash(metres*vec2(11.7,1.34)+7.);
  float tone = 1. + .36*(cure-.5) + .12*(run-.5);
  vec3 pits = airVoid(metres,.023,footprint,.038+.19*cure,slope)
            + airVoid(metres+3.27,.082,footprint,.063,slope);
  vec3 meanColor = vec3(.0142,.0159,.0176);
  pigment = max(meanColor+(pigment-meanColor)*contrast,.001);
  pigment *= tone*(1.-.62*pits.z);
  vec3 broadPigment = diffuseColor.rgb*max(meanColor+(broad-meanColor)*contrast,.001)*tone*(1.-.22*pits.z);
  diffuseColor.rgb *= pigment;
  vec2 surfaceSlope = normalScale * (slope*contrast + pits.xy*1.58);
  // Finer paste takes a broad satin reflection. The same trowel pass
  // crosses light and dark curing patches, stopping at the bugholes.
  float paste = .22;
  #ifdef USE_ROUGHNESSMAP
    paste += .78*(1.-smoothstep(.53,.91,.80+(matte-.80)*contrast));
  #endif
  paste *= 1.-saturate(pits.z);
  vec4 sand = mineralFacet(metres,.0023,footprint,cure,0.)*(1.-.65*paste)*(1.-saturate(pits.z));
  surfaceSlope += sand.xy;
  diffuseColor.rgb *= 1.+sand.z;
`;

function shadeConcrete(shader) {
  const base = dielectric(shader.fragmentShader, 'mix(.019,.031,paste)*(1.-.51*saturate(pits.z))*(1.+sand.w)');
  shader.fragmentShader = mineralGLSL + material + pigmentResponse(base)
    .replace('#include <map_fragment>', finish)
    .replace('#include <roughnessmap_fragment>', `
      float roughnessFactor = roughness;
      #ifdef USE_ROUGHNESSMAP
        roughnessFactor *= clamp(1.02-.43*paste+.11*pits.z-sand.w, .56, 1.);
      #endif
    `)
    .replace('#include <normal_fragment_maps>', `
      normal = normalize(tbn * vec3(surfaceSlope,1.));
      // Supply the directional horizon and cavity depth for microRelief.
      vec4 ridges = max(vec4(0.),vec4(surfaceSlope,-surfaceSlope))*1.45;
      float pores = max(0.,pits.z)*.58 + length(surfaceSlope)*.39;
    `);
}
