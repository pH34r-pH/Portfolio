// The cushion uses normalised UVs and its actual cut size. The quilt is
// already parameterised in metres with a separate distance from the hem.
export const UPHOLSTERY = 1 << 20;

export const upholsteryWGSL = /* wgsl */ `
fn upholsterySurface(v:Varying,n:vec3f,dye:vec3f,rough:f32)->Linen {
  let size=materials[v.id].p[6].xy;
  let quilt=size.x==0.;
  let panel=v.uv-.5;
  let yarn=spunYarn(v,select(panel*size,v.uv,quilt));
  let width=materials[v.id].finish.x;
  let crown=clamp((.72-rough/max(.01,width))*2.6+yarn.sheen,-.65,.65);
  let footprint=fwidth(v.uv);
  let aa=max(footprint.x,footprint.y);
  var pigment=dye;
  var slope=yarn.slope;
  var nap=yarn.alignment*(1.+.34*crown);
  var gloss=rough;
  var specular=0.;
  if(quilt){
    // The quilt geometry follows these same diagonal stitch lines. Lean
    // the fibre normals into the channel on either side of the thread.
    let margin=v.extra.x;
    let axis=vec2f(v.uv.x+v.uv.y,v.uv.x-v.uv.y);
    let pitch=sin(axis*19.);
    let seam=1.-smoothstep(.015,.055+aa*19.,min(abs(pitch.x),abs(pitch.y)));
    let contrast=1.-smoothstep(.001,.005,aa);
    let border=1.-smoothstep(.016-aa,.017+aa,margin);
    let needle=1.-smoothstep(.00042,.00086+aa,abs(margin-.011));
    let thread=smoothstep(-.45,.28,sin(axis.x*1070.));
    let detail=1.-smoothstep(.001,.0029,fwidth(axis.x));
    let piping=mix(.53,thread,detail)*needle*contrast;
    let channel=exp2(-98.*pitch*pitch)*(1.-border)*contrast;
    let tilt=-1.85*channel*pitch*cos(axis*19.);
    let sink=max(channel.x,channel.y);
    slope+=vec2f(tilt.x+tilt.y,tilt.x-tilt.y);
    pigment*=mix(vec3f(1.),vec3f(.56,.62,.67),border);
    pigment*=1.-.155*seam*(1.-border)*contrast;
    pigment+=vec3f(.122,.111,.089)*piping;
    specular=(.41+.14*crown)*(1.-.51*sink)+.19*piping;
    nap*=(1.-.62*sink)*(1.-.16*border);
    gloss=mix(width,rough,.47)+.043*sink-.087*piping;
  }else{
    // A cross stitch pulls down the nap at the tuft. Vertex dye already
    // accounts for the occlusion around the folded perimeter.
    let cord=abs(vec2f(.8*panel.x-.6*panel.y,.6*panel.x+.8*panel.y));
    let span=1.-smoothstep(.010,.014+aa,max(cord.x,cord.y));
    let stitch=(1.-smoothstep(.001,.002+aa,min(cord.x,cord.y)))*span*(1.-smoothstep(.004,.012,aa));
    let compressed=exp2(-23.*dot(panel,panel));
    let exposure=smoothstep(.35,1.,v.color.r);
    let raised=clamp((.81-rough)*6.,-.5,.5);
    pigment=mix(pigment,vec3f(.36,.31,.224),stitch);
    specular=(.42+.19*raised+.12*compressed)*exposure+.21*stitch;
    nap*=exposure*(1.-.39*compressed)*(1.+.39*raised);
    gloss=mix(width,rough,.69)-.08*compressed-.09*stitch;
  }
  let sheen=materials[v.id].p[5];
  let fuzz=sheen.rgb*(sheen.w*nap);
  let normal=mappedNormal(n,v.world,v.uv,vec3f(slope,1.));
  return Linen(pigment*(1.+yarn.dye),normal,clamp(gloss,.12,1.),specular,1.,fuzz,0.);
}
`;
