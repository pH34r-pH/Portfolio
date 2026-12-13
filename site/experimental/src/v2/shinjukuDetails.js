// Material channels 8–15 are reserved for local street and roof details.
// Their lighting uses the same sun projection and optical depth as the towers.
export const details = /* glsl */ `
vec3 fitting(vec3 world, vec3 n, float sun) {
  float finish = vSurface.x;
  float tint = vSurface.y;
  float roof = vSurface.z;
  float height = world.y - EYE.y + 102.;
  float dusk = 1.-uDay*(1.-.7*uTwilight);
  if (finish==12.) {
    float glow = .07+pow(.5+.5*sin(4.11*uTime),8.);
    return tint>0. ? vec3(1.7,.021,.009)*(.21+dusk*glow)
                   : vec3(1.,.57,.25)*(.15+2.34*dusk+.23*sun);
  }
  float grit = airNoise(world.xz*.9+world.y*.18);
  float tinting = mix(.75,1.12,grit)*tint;
  vec3 albedo = vec3(.39,.38,.355);
  vec3 lamp = vec3(0.);
  float along = dot(world.xz,vec2(n.z,-n.x));
  if (finish==9.) albedo=vec3(.053,.058,.063);
  if (finish==10. || finish==13.) {
    // Roll off the louvres as their projected spacing reaches a pixel.
    float bands = .5+.5*cos(world.y*18.);
    float aa = 1.-smoothstep(.065,.25,fwidth(world.y));
    float edge = step(.11,fract(along*.32));
    float intake = mix(.71,.27+.73*bands,aa);
    albedo = mix(vec3(.31,.33,.34),vec3(.09,.11,.117),edge*intake);
    if (finish==13.) albedo *= 1.3;
  }
  if ((finish==11. || finish==2.) && roof<.5) {
    vec2 grid=vec2(along*.67,world.y*.27);
    vec2 aa = min(fwidth(grid)*.54,vec2(.28));
    vec2 panes=1.-smoothstep(vec2(.39,.31)-aa,vec2(.44,.36)+aa,abs(fract(grid)-.5));
    float glass=panes.x*panes.y;
    float blind=airNoise(floor(grid)*.63);
    vec3 pane=mix(vec3(.036,.052,.065),vec3(.108,.135,.168),blind);
    albedo=mix(vec3(.412,.397,.359),pane,glass);
    lamp=vec3(.52,.34,.19)*glass*(.24+.83*blind);
  }
  if (finish==14.) {
    albedo=vec3(.072,.041,.022)*(.52+grit);
    lamp=vec3(.014,.008,.004)*smoothstep(1.,5.,height);
  }
  float elevation = smoothstep(.0,105.,height);
  float direct = max(.0,dot(uSunDir,n))*sun;
  vec3 sky=mix(vec3(.38,.45,.54),vec3(.69,.82,1.),elevation)*(.97-.43*uCover);
  vec3 ambient=albedo*tinting;
  vec3 diffuse=ambient*(sky+direct*vec3(1.38,1.18,.86));
  vec3 wet = vec3(.04,.055,.08)*uWet+vec3(.45,.51,.57)*uSnow;
  vec3 night=ambient*vec3(.031,.047,.074)+lamp;
  return mix(diffuse+wet*roof,night,dusk);
}
`;
