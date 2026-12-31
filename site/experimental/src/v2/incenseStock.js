// A slightly off-axis piece of walnut, cut lengthwise along X. Locate
// each sample in the log, in mm. A growth layer that runs up the wall of
// the hollow must come back out on the cheek and wrap around both ends.
export const trayStockGLSL = /* glsl */ `
vec4 trayCut(vec3 point,float across) {
  vec3 p=point*1000.;
  vec2 core=p.yz+vec2(46.+.037*p.x,24.-.029*p.x);
  float drift=sin(.039*p.x+.053*p.z)+.42*sin(.086*p.x-.15*p.y);
  float radial=length(core)+.47*drift+.12*sin(.17*p.x+.29*p.z);
  float phase=2.62*radial+1.91*sin(.38*radial)+.44*sin(1.19*radial);
  float pixel=fwidth(phase);
  float ring=sin(phase);
  float line=mix(.246,pow(.5+.5*ring,5.),1.-smoothstep(.42,2.43,pixel));
  float layer=.5+.31*sin(.73*radial+.23*drift)+.19*sin(.27*radial);
  float fine=sin(phase*3.2+.8*sin(.31*p.z))*(1.-smoothstep(.19,.95,pixel));

  // Oil sinks into the exposed ends of vessels. Sections across a
  // bundle show tiny, clustered pits concentrated in the earlywood.
  vec2 cell=core*vec2(2.13,2.48);
  vec3 seed=fract(floor(cell).xyx*vec3(.1031,.1030,.0973));
  vec3 hash=seed+dot(seed,seed.yzx+33.33);
  vec2 jitter=fract((hash.xx+hash.yz)*hash.zy);
  vec2 d=fract(cell)-.5-.53*(jitter-.5);
  vec2 footprint=fwidth(cell);
  float resolved=1.-smoothstep(.16,.84,max(footprint.x,footprint.y));
  float endgrain=smoothstep(.27,.94,across);
  float pores=endgrain*resolved*(1.-smoothstep(.002,.033,dot(d,d)))*(.23+.77*line);
  float tone=(.975+.23*layer-.30*line+.033*fine)*(1.-.21*endgrain-.47*pores);
  float rough=.043*line+.085*endgrain+.16*pores;
  float height=.002*fine-.010*line-.028*pores;
  return vec4(tone,rough,height,endgrain);
}
`;

export const trayStockWGSL = trayStockGLSL
  .replace('vec4 trayCut(vec3 point,float across)', 'fn trayCut(point:vec3f,across:f32)->vec4f')
  .replace(/\b(?:float|vec[23]) (\w+)=/g, 'let $1=')
  .replace(/\b(vec[234])\(/g, '$1f(');
