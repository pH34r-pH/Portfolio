// Cork is abraded on the high faces and splits along the grain. Use the
// same distance field for optical depth, colour, slope and roughness.
// All fine detail is local to the inspection shader. The silhouette and
// broad pigment changes come from the physical bark mesh.
const plates = /* glsl */ `
  varying vec3 barkPoint;

  vec2 barkSite(vec2 id) {
    vec3 p = fract(id.xyx * vec3(.1031,.103,.0973));
    p += dot(p,p.yzx + 33.33);
    return .08 + .84 * fract((p.xx+p.yz)*p.zy);
  }

  // Distances to the two closest growth centres and the wear of the
  // nearest face. The warped UV chart follows each bough through its fork.
  vec2 skinCell(vec2 st) {
    vec2 ip = floor(st), fp = fract(st);
    float first=8., second=8., wear=0.;
    for (int j=-1; j<=1; ++j) {
      for (int i=-1; i<=1; ++i) {
        vec2 o=vec2(float(i),float(j));
        vec2 seed=barkSite(ip+o);
        vec2 q=o+seed-fp;
        float d=dot(q,q);
        if (d<first) {
          second=first;
          first=d;
          wear=seed.y;
        } else second=min(second,d);
      }
    }
    return vec2(sqrt(second)-sqrt(first),wear);
  }
`;

const pigment = /* glsl */ `
  vec2 st=vMapUv;
  vec3 root = (barkPoint - vec3(-1.32,.366,-.78))*vec3(36.,21.,36.);
  vec3 w = abs(inverseTransformDirection(normalize(vNormal),viewMatrix));
  w *= w;
  w /= max(.001,w.x+w.y+w.z);
  float foot = 1.-smoothstep(.397,.439,barkPoint.y);
  vec3 crust = w.x*texture2D(map,root.zy).rgb + w.y*texture2D(map,root.xz).rgb
    + w.z*texture2D(map,root.xy).rgb;
  vec3 bark = mix(diffuseColor.rgb,crust,foot);
  vec2 scale = st*vec2(48.,3.5);
  float pixel = max(fwidth(scale).x,fwidth(scale).y);
  float detail = (1.-smoothstep(.27,.84,pixel))*(1.-foot);
  vec2 fineUV = st*vec2(3.67,.72);
  vec3 fibres = texture2D(map,fineUV).rgb;
  vec2 drift = texture2D(normalMap,st*vec2(.71,.38)).rg-.5;
  // Break the long fissures into separate exposed sections, avoiding
  // a continuous dark line around every plate.
  vec2 cell = vec2(.33,.5);
  if (detail>.001) cell = skinCell(scale+.44*drift+fibres.rg*vec2(.55,.26));
  float exposure = smoothstep(.018,.117,.6*bark.r+.4*fibres.r);
  float gap = cell.x + .075*(exposure-.55);
  float crack = detail * (1.-smoothstep(.0,.105,gap)) * (.95-.38*exposure);
  float lip = detail * (1.-smoothstep(.013,.083,abs(gap-.143)));
  float old = mix(.44,cell.y,detail)*(.53+.47*exposure);
  float scar = smoothstep(.034,.16,bark.r-bark.g) * (1.-old);
  float wear = clamp(.23 + old + lip*.27 - scar*.36 - crack,0.,1.);
  vec3 hue = mix(vec3(1.22,.67,.39),vec3(1.,.97,.94),wear);
  float lightness = dot(bark,vec3(.36,.49,.15));
  vec3 surface = mix(bark,lightness*hue,.6);
  float fleck = clamp(.58+fibres.r*3.35,.64,1.49);
  // color_fragment applies vertex weathering once, including at the foot.
  diffuseColor.rgb = surface * (1.085+.44*wear) * mix(fleck,1.,foot)
    * (1.-.81*crack) * (1.+lip*.34);
  float chip = dot(bark,vec3(.42,.45,.13))*.69 + detail*(.27*fibres.r+.11*cell.y)
    +.14*lip-.45*crack;
`;

const relief = /* glsl */ `
  vec3 smoothN=normal;
  #include <normal_fragment_maps>
  vec2 fibril=texture2D(normalMap,fineUV).rg*2.-1.;
  vec3 fibreN=normalize(normal+tbn*vec3(fibril*vec2(.62,.16)*detail,0.));
  vec3 dx=dFdx(-vViewPosition), dy=dFdy(-vViewPosition);
  vec3 ax=cross(dy,smoothN), ay=cross(smoothN,dx);
  float area=dot(dx,ax);
  vec3 grad=ax*dFdx(chip)+ay*dFdy(chip);
  vec3 slope=mix(.00056,.0019,foot)*grad*sign(area)/max(1.e-11,abs(area));
  normal=normalize(mix(fibreN,smoothN,foot)-slope/max(1.,length(slope)*1.24));
  // Preserve the rough, dry outer rind even where the scan is shiny.
  roughnessFactor = clamp(.69+.21*roughnessFactor+.092*wear-.067*scar,.71,.99);
`;

export function weatherBark(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 barkPoint;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nbarkPoint=position;'
      );
    shader.fragmentShader =
      plates +
      shader.fragmentShader
        .replace('#include <map_fragment>', '#include <map_fragment>\n' + pigment)
        .replace('#include <normal_fragment_maps>', relief)
        .replace(
          '#include <lights_physical_fragment>',
          `#include <lights_physical_fragment>
        // Porous fibres break up the broad white sheen in the room probe.
        material.specularColor = vec3(mix(.019,.009,wear)*(1.-.62*crack));
        material.specularColorBlended = material.specularColor;
        material.specularF90 = .42;`
        );
  };
  mat.customProgramCacheKey = () => 'domoto-cork';
}
