// Contact-hardening shadows. Find how far the blocker is, then widen the
// filter by the physical size of the source: sharp where objects touch, soft
// further away. The solar disk subtends 0.0093 rad. Most of the lamp's light
// leaves the lit middle of its shade, 9 cm across. The ring light keeps a
// fixed filter.
import { LAMP, WINDOW } from './roomGeometrySpec.js';

// The sun's orthographic shadow camera in main.js, in metres.
export const SUN_SHADOW = Object.freeze({ depth: 11.6, width: 3.9 });
const LAMP_RADIUS = 0.045;
// Width of the lamp's map per metre of distance.
const LAMP_SPREAD = 2 * Math.tan(LAMP.angle);

// Sample counts. A phone takes half as many and spends them on the penumbra.
export const shadowTaps = (mobile) => (mobile ? { search: 5, filter: 7 } : { search: 10, filter: 14 });

export const shadowWGSL = ({ search, filter }) => /* wgsl */ `
// Dust, smoke and drops are too small to show a penumbra.
var<private> crispShadow:bool=false;
fn shadowDistance(z:f32,sun:bool)->f32 {
  if(sun){return z*${SUN_SHADOW.depth.toFixed(2)};}
  return ${(LAMP.near * LAMP.reach).toFixed(4)}/(${LAMP.reach.toFixed(2)}-z*${(LAMP.reach - LAMP.near).toFixed(2)});
}
fn shadowSpiral(i:i32,count:f32,turn:f32)->vec2f {
  let a=f32(i)*2.399963+turn;
  return sqrt((f32(i)+.5)/count)*vec2f(cos(a),sin(a));
}
fn softShadow(uv:vec2f,z:f32,i:i32)->f32 {
  let size=vec2f(textureDimensions(shadows));
  let sun=i==0;
  let own=shadowDistance(z,sun);
  // Widest penumbra to expect: the bonsai's on the desk, a mullion's indoors.
  let reach=select(.009,.0042,sun);
  // Noise fixed to the shadow map, so the pattern stays on the surface.
  let turn=6.2831853*fract(52.9829189*fract(dot(floor(uv*size*1.7),vec2f(.06711056,.00583715))));
  // The spiral starts several millimetres away. Count the actual receiver
  // texel before declaring the entire neighbourhood lit or blocked.
  let centre=textureLoad(shadows,vec2i(min(uv*size,size-1.)),i,0);
  var blocked=select(0.,1.,centre<z);
  var sum=blocked*shadowDistance(centre,sun);
  for(var k=0;k<${search};k++) {
    let at=clamp((uv+reach*shadowSpiral(k,${search}.,turn))*size,vec2f(0.),size-1.);
    let depth=textureLoad(shadows,vec2i(at),i,0);
    if(depth<z){
      sum+=shadowDistance(depth,sun);
      blocked+=1.;
    }
  }
  if(blocked<.5){return 1.;}
  // A fully occupied search disk can include both the receiver's own
  // slope and a distant blocker. The comparison filter still has to
  // determine coverage, especially on the vertical lamp stand slats.
  let blocker=sum/blocked;
  let gap=max(0.,own-blocker);
  let width=select(${(LAMP_RADIUS / LAMP_SPREAD).toFixed(5)}*gap/max(.05,blocker)/own,${(WINDOW.solarHalfAngle / SUN_SHADOW.width).toFixed(6)}*gap,sun);
  // Never narrower than the steps of the map itself.
  let radius=max(width,1.4/size.x);
  // Narrow filters blend within a texel. Turning those would only add grain.
  let spin=select(0.,turn*1.7,radius*size.x>2.);
  var lit=0.;
  for(var k=0;k<${filter};k++) {
    lit+=textureSampleCompareLevel(shadows,compare,uv+radius*shadowSpiral(k,${filter}.,spin),i,z);
  }
  return lit/${filter}.;
}
fn fixedShadow(uv:vec2f,z:f32,i:i32)->f32 {
  let d=vec2f(.64,-.64)/vec2f(textureDimensions(shadows));
  return .25*(textureSampleCompareLevel(shadows,compare,uv+d.xx,i,z)+
    textureSampleCompareLevel(shadows,compare,uv+d.xy,i,z)+
    textureSampleCompareLevel(shadows,compare,uv+d.yx,i,z)+
    textureSampleCompareLevel(shadows,compare,uv+d.yy,i,z));
}
fn tapShadow(p:vec3f,i:i32)->f32 {
  let clip=frame.lightVP[i]*vec4f(p,1.);
  let c=clip.xyz/clip.w;
  if(clip.w<=0. || max(abs(c.x),max(abs(c.y),abs(c.z)))>1.){return 1.;}
  let uv=c.xy*vec2f(.5,-.5)+.5;
  let z=c.z*.5+.5;
  // Rasterization already applies a slope bias. A further .00012 here
  // separated a contact from its solar shadow by 1.39 mm.
  let biased=z-select(.000064,.000032,i==0);
  if(i==2 || crispShadow){return fixedShadow(uv,biased,i);}
  return softShadow(uv,biased,i);
}
`;
