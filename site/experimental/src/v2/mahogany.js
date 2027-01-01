export const CRADLE_OFFSET = .37;

// The two pieces of the 101B are milled from different boards. Sample
// the cut in millimetres in the instrument frame, with the fibres running
// along X. The same field crosses the cut ends, bevels and routed lip.
export const timberNoiseGLSL = /* glsl */ `
float timberSeed(vec2 cell) {
  vec3 a=fract(cell.xyx*vec3(.1031,.1030,.0973));
  vec3 b=a+dot(a,a.yzx+33.33);
  return fract((b.x+b.y)*b.z);
}
float timberNoise(vec2 p) {
  vec2 id=floor(p);
  vec2 f=fract(p);
  vec2 t=f*f*(3.-2.*f);
  float lo=mix(timberSeed(id),timberSeed(id+vec2(1.,0.)),t.x);
  float hi=mix(timberSeed(id+vec2(0.,1.)),timberSeed(id+1.),t.x);
  return mix(lo,hi,t.y);
}
float timberDetail(vec2 p) {
  float fade=1.-smoothstep(.40,1.42,length(fwidth(p)));
  return (timberNoise(p)-.5)*fade;
}
`;
const field = timberNoiseGLSL + /* glsl */ `
vec4 timberSection(vec3 localPoint,vec2 board) {
  vec3 p=localPoint*1000.;
  float s=board.y*23.;
  float along=p.x+37.*s;
  vec2 crossCut=p.yz+mix(vec2(178.,-13.),vec2(31.,86.),max(0.,board.x));
  vec2 lean=vec2(.045*sin(s),.052*cos(s*2.1));
  vec2 centre=crossCut+vec2(12.*sin(s*.7),9.*cos(s))+p.x*lean;
  float swell=timberNoise(vec2(.014*along,.023*centre.x))-.5;
  float wave=sin(.039*along+.061*centre.y)+.37*sin(.081*along-.12*centre.x);
  vec2 cut=centre+vec2(2.4*swell+.76*wave,.63*wave-2.*swell);
  return vec4(cut,along,swell);
}
// Return figure, pore absorption, polish width and relief in metres.
vec4 mahogany(vec3 localPoint,vec2 board) {
  vec4 section=timberSection(localPoint,board);
  vec2 cut=section.xy;
  float along=section.z;
  float swell=section.w;
  float radial=length(cut);
  float arc=atan(cut.y,cut.x)*78.;
  float curl=radial+.46*timberNoise(vec2(.071*along,arc*.12));
  float ring=curl*.39+.62*timberNoise(vec2(.136*radial,board.y*23.));
  float width=fwidth(ring);
  float stripe=1.-smoothstep(.05,.24,abs(fract(ring)-.5));
  float band=mix(.29,stripe,1.-smoothstep(.08,.48,width));
  float ribbon=timberDetail(vec2(along*.016,radial*.24+arc*.034));
  float fleck=timberDetail(vec2(along*.133,arc*1.71+.21*radial));
  float fibre=timberDetail(vec2(along*.056,curl*1.91+.37*arc));
  float strands=timberDetail(vec2(along*.26,curl*6.8-arc*1.43));
  // Long vessels appear as small dark pores on the end grain.
  float openings=timberDetail(cut*4.5+vec2(.092,.16)*along);
  float vessel=smoothstep(.14,.46,openings+.14*strands);
  float figure=clamp(.53+.56*ribbon-.19*band+.34*fibre+.19*strands+.12*fleck+.23*swell,0.,1.);
  float rough=.296+.037*band+.128*vessel-.073*ribbon-.064*fibre+.031*fleck;
  float relief=(4.3*fibre+3.3*strands-6.2*vessel-1.3*band)*.000001;
  return vec4(figure,vessel,rough,relief);
}
vec3 mahoganyColor(vec4 grain) {
  float f=grain.x;
  vec3 stain=mix(vec3(.060,.007,.004),vec3(.356,.075,.029),f*(.62+.38*f));
  return stain*(1.-.43*grain.y);
}
// The room probe cannot see nearby hardware. Intersect its reflected ray
// with the 59 mm barrel, the rolled bezel and the foot of the saddle.
// Widen each contour by the growing footprint of the varnish reflection.
float barrelAccess(vec3 p,vec3 ray,float radius,float back,float front) {
  float dz=mix(min(ray.z,-.00001),max(ray.z,.00001),step(0.,ray.z));
  vec2 interval=(vec2(back,front)-p.z)/dz;
  float entry=max(0.,min(interval.x,interval.y));
  float exitAt=max(0.,max(interval.x,interval.y));
  float closest=-dot(p.xy,ray.xy)/max(.0001,dot(ray.xy,ray.xy));
  float travel=clamp(closest,entry,exitAt);
  float distanceToCase=length(p.xy+ray.xy*travel)-radius;
  float feather=1.45+.13*travel;
  return smoothstep(-feather,feather,distanceToCase);
}
// The scan's lowest 18 mm span roughly 168 x 118 mm. Project the
// reflection through that foot and the seated torso in stand coordinates.
// The broader lobe loses definition with distance from the lacquer.
float carvingMiss(vec3 p,vec3 ray,vec3 size,float feather) {
  vec3 start=p/size;
  vec3 axis=normalize(ray/size);
  float miss=length(start-axis*max(0.,dot(start,axis)));
  return smoothstep(1.-feather,1.+feather,miss);
}
vec2 slabAccess(vec3 p,vec3 ray) {
  vec3 base=p-vec3(2.,15.,1.);
  float gap=max(0.,length(base.xz/vec2(83.,58.))-1.)*68.;
  float top=smoothstep(3.6,6.,p.y);
  float light=1.-top*(.48*exp2(-gap/3.)+.38*exp2(-gap/21.));
  float foot=carvingMiss(base,ray,vec3(84.,10.,59.),.12);
  float robe=carvingMiss(p-vec3(3.,79.,1.),ray,vec3(65.,81.,46.),.29);
  return vec2(light,mix(1.,.04+.96*min(foot,robe),top));
}
vec2 cradleAccess(vec3 localPoint,vec2 board,vec3 ray) {
  vec3 p=localPoint*1000.;
  if(board.x< -1.5){return slabAccess(p,ray);}
  if(board.x<0.){return vec2(1.);}
  float drum=barrelAccess(p,ray,59.,-36.5,21.);
  float rim=barrelAccess(p,ray,66.6,22.4,32.);
  float housing=min(drum,rim);
  if(board.x>.5){return vec2(1.,.12+.88*housing);}
  vec2 d=max(abs(p.xz+vec2(0.,8.5))-vec2(96.5,18.8),vec2(0.));
  float gap=length(vec3(d,p.y+92.8));
  float seat=1.-.54*exp2(-gap/1.7)-.39*exp2(-gap/23.);
  float shade=1.-.31*(1.-smoothstep(47.,110.,abs(p.x)))*exp2(-abs(p.y+92.8)/12.);
  // The rounded shoulder recedes with height. Test its average section
  // through the support in the direction of the reflected sky.
  vec3 origin=p+vec3(0.,70.8,8.5);
  // Measure separation perpendicular to the ray so even a nearly
  // parallel skim along a shoulder has a finite, soft transition.
  vec3 halfSize=vec3(93.,22.,19.4);
  vec3 axis=abs(ray);
  vec3 extent=halfSize.yzx*axis.zxy+halfSize.zxy*axis.yzx;
  vec3 edge=(abs(cross(origin,ray))-extent)/sqrt(max(vec3(.0001),1.-ray*ray));
  vec3 away=origin*sign(ray)-halfSize;
  vec3 miss=max(edge,away);
  float feather=1.2+.16*gap;
  float support=smoothstep(-feather,feather,max(miss.x,max(miss.y,miss.z)));
  return vec2(seat*shade,.065+.935*min(housing,support));
}
// Differentiate the finished surface, not the UV unwrap. Normalise by
// the screen footprint so the slope cannot grow when the camera retreats.
vec3 timberNormal(vec3 n,vec3 p,float h) {
  vec3 dx=dFdx(p);
  vec3 dy=dFdy(p);
  vec3 a=cross(dy,n);
  vec3 b=cross(n,dx);
  float det=dot(dx,a);
  vec3 slope=(a*dFdx(h)+b*dFdy(h))*sign(det)/max(1.e-14,abs(det));
  return normalize(n-slope*min(1.,.066/max(.0001,length(slope))));
}
`;

export const mahoganyWGSL = field
  .replace('float timberSeed(vec2 cell)', 'fn timberSeed(cell:vec2f)->f32')
  .replace('float timberNoise(vec2 p)', 'fn timberNoise(p:vec2f)->f32')
  .replace('float timberDetail(vec2 p)', 'fn timberDetail(p:vec2f)->f32')
  .replace('vec4 timberSection(vec3 localPoint,vec2 board)', 'fn timberSection(localPoint:vec3f,board:vec2f)->vec4f')
  .replace('vec4 mahogany(vec3 localPoint,vec2 board)', 'fn mahogany(localPoint:vec3f,board:vec2f)->vec4f')
  .replace('vec3 mahoganyColor(vec4 grain)', 'fn mahoganyColor(grain:vec4f)->vec3f')
  .replace('float barrelAccess(vec3 p,vec3 ray,float radius,float back,float front)',
    'fn barrelAccess(p:vec3f,ray:vec3f,radius:f32,back:f32,front:f32)->f32')
  .replace('float carvingMiss(vec3 p,vec3 ray,vec3 size,float feather)',
    'fn carvingMiss(p:vec3f,ray:vec3f,size:vec3f,feather:f32)->f32')
  .replace('vec2 slabAccess(vec3 p,vec3 ray)', 'fn slabAccess(p:vec3f,ray:vec3f)->vec2f')
  .replace('vec2 cradleAccess(vec3 localPoint,vec2 board,vec3 ray)',
    'fn cradleAccess(localPoint:vec3f,board:vec2f,ray:vec3f)->vec2f')
  .replace('vec3 timberNormal(vec3 n,vec3 p,float h)', 'fn timberNormal(n:vec3f,p:vec3f,h:f32)->vec3f')
  .replace(/\b(?:float|vec[234]) (\w+)=/g,'let $1=')
  .replace(/\b(vec[234])\(/g,'$1f(')
  .replaceAll('atan(', 'atan2(').replaceAll('dFdx(', 'dpdx(').replaceAll('dFdy(', 'dpdy(');

export function finishHardwood(shader) {
  const varyings='varying vec3 vBoard,vBoardNormal,vBoardView; varying vec2 vCut;\n';
  shader.vertexShader=varyings+shader.vertexShader.replace('#include <begin_vertex>',
    `#include <begin_vertex>
    vBoard=position; vCut=uv; vBoardNormal=normal;
    vBoardView=transpose(mat3(modelViewMatrix))*(modelViewMatrix*vec4(position,1.)).xyz;`);
  shader.fragmentShader=varyings+field+shader.fragmentShader
    .replace('#include <roughnessmap_fragment>',`
      vec4 hardwood=mahogany(vBoard,vCut);
      diffuseColor.rgb*=mahoganyColor(hardwood);
      float roughnessFactor=hardwood.z;
    `)
    .replace('#include <normal_fragment_maps>',
      '#include <normal_fragment_maps>\n normal=timberNormal(normal,-vViewPosition,hardwood.w);')
    .replace('#include <aomap_fragment>',`
      #include <aomap_fragment>
      vec3 ray=reflect(normalize(vBoardView),normalize(vBoardNormal));
      vec2 access=cradleAccess(vBoard,vCut,ray);
      reflectedLight.indirectDiffuse*=access.x;
      reflectedLight.indirectSpecular*=access.x*access.x*access.y;
      clearcoatSpecularIndirect*=access.x*access.x*access.y;
    `);
}
