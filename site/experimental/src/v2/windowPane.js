import { WINDOW_WEATHER } from './windowWeather.js';

export const WINDOW_GLASS_VS = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec4 mirrorPos;
uniform mat4 uMirrorVP;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.);
  vWorldPos = wp.xyz;
  mirrorPos = uMirrorVP * wp;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const WINDOW_GLASS_FS = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec4 mirrorPos;
uniform mat4 uMirrorVP;
uniform float uTime, uNightVis, uRainAmt, uWind, uFilm, uSnowAmt, uFogAmt;
uniform sampler2D uRefractTex, uRoomMirror;
uniform vec2 uResolution, uMirrorSize;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

${WINDOW_WEATHER}

// World-space residue. Resolve the ridges on the tips of fingers only where
// they span several pixels, fading them to their mean coverage at a distance.
float printMark(vec2 p, float px) {
  p.x += .26*p.y;
  p.y *= .62;
  float pad = 1.-smoothstep(.003,.010+px,length(p));
  float phase = length(p + vec2(.001,.0012*sin(p.x*290.)));
  float ridges = 1.-smoothstep(.00011,.00032,px);
  return pad*(.069+.042*cos(12400.*phase)*ridges);
}

float residue(vec2 p,float px) {
  vec2 q = vec2(abs(p.x),p.y - step(0.,p.x)*.27) - vec2(1.08,1.07);
  float mark = 0.;
  if (dot(q,q)<.007) {
    mark += printMark(q,px) + printMark(q+vec2(.022,.009),px);
    mark += printMark(q+vec2(.041,.024),px)*.56;
    q.y *= .52;
    mark += .041*exp(-dot(q,q)*1050.);
  }
  // Incomplete arc left by a wiping stroke and mineral spots by the sill.
  vec2 sweep = p - vec2(.27,.63);
  float arc = length(sweep)-.72;
  mark += .014*exp(-abs(arc)*52.-sweep.x*sweep.x*6.)*(1.+.36*sin(240.*arc));
  if (p.y < .48) {
    vec2 cell = p*33.;
    float seed = hash21(floor(cell));
    vec2 c = fract(cell) - vec2(.32+.30*seed,.28+.41*hash21(floor(cell)-8.));
    float ring = abs(length(c)-.12*seed)/33.;
    float aa = max(.00042,px);
    mark += (1.-smoothstep(.0,aa,ring))*(1.-smoothstep(.14,.48,p.y))
          * step(.81,seed)*.040*.00042/aa;
  }
  return mark;
}

void main() {
  vec3 ray = normalize(vWorldPos-cameraPosition);
  float cosA = clamp(-ray.z,.04,1.);
  float edge = pow(1.-cosA,5.);
  float front = .036+.83*edge;
  float rear = .44*front*(1.-front);
  float alpha = 1.-(1.-front-rear)*.986;
  vec2 uv = mirrorPos.xy / mirrorPos.w*.5+.5;
  vec4 room = texture2D(uRoomMirror,uv);

  // Double pass through 6 mm of glass and a 10 mm cavity. Project the
  // offset back to this pane at the depth of the reflected object. Nearby
  // highlights separate more than distant ones, even as the eye moves.
  float depth = cameraPosition.z - vWorldPos.z;
  float path = .006 / sqrt(1.52*1.52-dot(ray.xy,ray.xy)) + .010/cosA;
  vec2 offset = 2.*path*ray.xy*depth / max(.001,depth+room.a);
  vec4 probe = mirrorPos + uMirrorVP*vec4(offset,0.,0.);
  vec2 ghostUV = probe.xy/probe.w*.5+.5;
  vec2 margin = min(ghostUV,1.-ghostUV)*uMirrorSize;
  float mask = smoothstep(0.,2.,min(margin.x,margin.y));
  vec3 ghost = textureLod(uRoomMirror,ghostUV,.52).rgb;
  vec3 scatter = textureLod(uRoomMirror,uv,2.45).rgb;
  vec3 col = front*mix(room.rgb,scatter,.046);
  col += rear*vec3(.91,.992,.968)*mix(room.rgb,ghost,mask);
  float px = max(length(dFdx(vWorldPos)),length(dFdy(vWorldPos)));
  float glare = smoothstep(.03,.46,dot(scatter,vec3(.213,.715,.072)));
  // Water sticks to the outside surface. This shift is large enough to
  // see when walking close to a mullion, especially at oblique angles.
  if (uFilm > .02) wetGlass(vWorldPos.xy+ray.xy*path,px,ray,col,alpha);
  if (uSnowAmt > .02 || uFogAmt > .36) condensation(vUv,col,alpha);

  float veil = residue(vWorldPos.xy,px)*(.10+.90*max(glare,edge))*(1.-.57*uFilm);
  vec3 haze = vec3(.68,.76,.86)*mix(.61,.086,clamp(uNightVis,.0,1.)) + scatter*.34;
  col = mix(col,haze,veil);
  alpha += (1.-alpha)*veil;
  gl_FragColor = vec4(col,alpha);
}
`;
