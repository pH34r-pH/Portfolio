import { elevationRows, floorRows } from './bookContacts.js';

const stride = floorRows + elevationRows;
// DataTexture rows are uploaded in storage order by both backends. Keep
// bilinear filtering inside each projection at the lip, toe and shelf top.
export const libraryContactGLSL = /* glsl */ `
  vec2 libraryUV(vec3 p, float bay) {
    float row = clamp((.15-p.z)*500.,.5,${floorRows - .5});
    return vec2(.5+p.x/1.12,(bay+row/${stride}.)/6.);
  }
  vec4 libraryProfile(vec4 p) {
    float row = ${floorRows}.+clamp(p.y*250.,.5,${elevationRows - .5});
    vec2 uv = vec2(.5+p.x/1.12,(p.w+row/${stride}.)/6.);
    return textureLod(bookFeet,uv,0.);
  }
  float bookContact(vec4 p) {
    return libraryProfile(p).g;
  }
  float libraryAccess(vec4 p, bool wood, float head) {
    float left = max(.0001,p.x+.524);
    float depth = .15-p.z;
    float room = max(.0001,head);
    float widthFactor = left*inversesqrt(left*left+depth*depth);
    float topFactor = room*inversesqrt(room*room+depth*depth);
    float sky = widthFactor*(.46+.54*topFactor)*exp2(-5.*depth);
    if (!wood) {return mix(.14,1.,sky);}
    vec4 cell = textureLod(bookFeet,libraryUV(p.xyz,p.w),0.);
    float board = 1.-smoothstep(.001,.004,abs(p.y));
    float clearance = max(cell.r*63.75,cell.g*425.);
    float contact = board/(1.+clearance*clearance*.015);
    float ambient = sky*mix(1.,cell.a,board);
    float panel = 1.-smoothstep(-.128,-.121,p.z);
    float shade = panel*libraryProfile(p).a;
    return mix(.14,1.,ambient)*(1.-.89*contact)*(1.-.88*shade);
  }
`;

export const libraryContactWGSL = libraryContactGLSL
  .replace('vec2 libraryUV(vec3 p, float bay)', 'fn libraryUV(p:vec3f,bay:f32)->vec2f')
  .replace('vec4 libraryProfile(vec4 p)', 'fn libraryProfile(p:vec4f)->vec4f')
  .replace('float bookContact(vec4 p)', 'fn bookContact(p:vec4f)->f32')
  .replace('float libraryAccess(vec4 p, bool wood, float head)', 'fn libraryAccess(p:vec4f,wood:bool,head:f32)->f32')
  .replace(/\b(?:float|vec[24]) (\w+) = /g,'let $1=')
  .replaceAll('vec2(', 'vec2f(')
  .replaceAll('textureLod(bookFeet,','textureSampleLevel(tex6,clampSampler,')
  .replaceAll('inversesqrt(', 'inverseSqrt(');
