import { stockSharedWGSL } from './stockSurface.js';
import { coverWGSL } from './bookCover.js';

// Match bookshelf.js. The atlas alpha records foil coverage only on a
// printed spine or jacket. Bare boards and paper reuse the coordinates
// but must never reflect the neighbouring title.
export const stockWGSL = stockSharedWGSL + coverWGSL + /* wgsl */ `
struct Stock {
  color:vec3f, normal:vec3f, rough:f32, metal:f32,
}
fn printStock(v:Varying,atlas:vec4f,n:vec3f)->Stock {
  let pt=v.extra.xyz;
  let kind=v.extra.w;
  if(kind>5.5){
    let sheet=deskFinish(v.extra);
    let r=materials[v.id].finish.x*sheet.y;
    return Stock(atlas.rgb*sheet.x,stockNormal(n,v.world,sheet.z),clamp(r,.09,1.),0.);
  }
  let side=.5*v.trim.x-abs(pt.x);
  let margin=min(pt.y,v.trim.y-pt.y);
  let age=bindingAge(v.trim.w);
  let cloth=step(2.,v.trim.z);
  let soft=1.-step(1.,v.trim.z);
  let panel=select(pt.xy+pt.z*vec2f(.41,-.63),pt.zy,kind>4.5);
  let p=select(panel,pt.xy,kind<.5)+floor(v.trim.w);
  let fibre=stockTooth(p*3.7);
  let fleck=stockTooth(p*.81);
  var pigment=vec3f(1.);
  var varnish=fract(v.trim.z);
  var foil=0.;
  var relief=0.;
  if(kind<.5 || kind>4.5){
    foil=saturate(2.*(1.-atlas.a));
    pigment=atlas.rgb;
  }
  if(kind<.5){
    // Rolled spine shoulders lose printed dye before the central panel.
    let groove=1.-smoothstep(.12,.63,abs(side-1.18-.02*v.trim.x));
    let wear=1.-smoothstep(.13,2.9+fibre,min(side,margin));
    let scuff=wear*smoothstep(.09,.45,fleck+.44*fibre)*(.34+age);
    pigment*=(1.-.31*groove)*(.59+.41*smoothstep(.06,2.2,side));
    pigment=mix(pigment,vec3f(.58,.46,.29),scuff*(.09+.38*soft));
    foil*=1.-.72*scuff;
    varnish-=.08*wear;
    relief=-.046*groove;
  }else if(kind<1.5 || kind>4.5){
    let hinge=1.-smoothstep(0.,1.65,abs(10.+pt.z));
    pigment*=(.91-.24*hinge)*(.52+.48*exp2(.034*pt.z));
    let corner=min(margin,fract(v.trim.w)*512.+pt.z);
    let rub=(1.-smoothstep(.2,1.7,corner))*age*smoothstep(-.1,.38,fleck+.2*fibre);
    pigment*=1.+rub*.44;
    varnish+=.14*rub-.09*hinge;
    relief=-.13*hinge;
  }else if(kind<2.5){
    let leaf=stockLeaves(pt.x*(.91+.18*age),pt.z+.42*pt.y);
    let edge=cutEdge(pt,v.trim);
    let fox=smoothstep(.12,.41,fleck+.29*fibre);
    pigment=mix(vec3f(.99,.98,.95),vec3f(.78,.61,.37),age*(.35*fox+.53*edge));
    pigment*=(1.+leaf)*(.63+.37*smoothstep(.4,4.2,side));
    varnish=.91;
    relief=.12*leaf+.008*fibre;
  }else if(kind<3.5){
    let thread=stockWave(pt.x*(5.2+2.*age));
    pigment*=.78+.31*thread;
    varnish=.74;
    relief=.024*thread;
  }
  var boardNormal=n;
  if(kind<1.5 || kind>4.5){
    // Cloth compresses under a die. A raised seal on laminate catches
    // highlights on the opposite edge. Both use the registered foil mask.
    let weave=stockWeave(p)*cloth;
    foil*=1.-.34*smoothstep(.52,.97,-weave);
    var scanWeight=0.;
    if(soft<.5 && textureDimensions(tex5).x>1u){
      let uv=editionUV(pt,v.trim,kind);
      let board=textureSample(tex5,clampSampler,uv);
      scanWeight=mix(.82,1.,cloth)*(1.-foil);
      pigment*=1.+scanWeight*(board.b*(255./128.)-1.);
      varnish+=scanWeight*(board.a-150./255.);
      let slope=(board.rg*(255./128.)-1.)*scanWeight;
      boardNormal=mappedNormal(n,v.world,uv,vec3f(slope,1.));
    }
    pigment*=1.+(.12*fibre*(1.-.65*scanWeight)+.11*weave)*(1.-.72*foil);
    relief+=(.014*weave+(.003+.008*cloth)*fibre)*(1.-.74*foil)+mix(.094,-.062,cloth)*foil;
    varnish=mix(varnish,.215+.064*cloth+.028*weave,foil);
  }
  return Stock(pigment,stockNormal(boardNormal,v.world,relief),varnish,.94*foil);
}
`;
