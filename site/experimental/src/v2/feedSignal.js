import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

// A local display approximation, without an encoder queue or a readback.
// A linear read at each 2x2 centre integrates the four display-referred
// pixels before Cb and Cr are stored at half width and half height.
const vertexShader = `
varying vec2 p;
void main() {
  p = uv;
  gl_Position = vec4(position.xy,0.,1.);
}
`;

// Receiver constants, in 8-bit luma levels. They stay small on purpose: the
// decoder should flatten low-contrast texture a little, never posterise it.
export const RECEIVER = {
  step: 1.15,
  motionStep: 2.35,
  deadZone: 0.22,
  soften: 0.06,
  motionSoften: 0.26,
  protectLow: 0.016,
  protectHigh: 0.112,
  detail: 0.085,
};

const signal = `
varying vec2 p;
uniform sampler2D frame;
const vec3 Y = vec3(.2126,.7152,.0722);
float luma(vec2 uv) { return dot(texture2D(frame,uv).rgb,Y); }
`;

const chroma = signal + `
void main() {
  vec3 rgb = texture2D(frame,p).rgb;
  vec2 cbcr = (rgb.br - dot(Y,rgb))/vec2(1.8556,1.5748);
  gl_FragColor = vec4(cbcr + 128./255.,0.,1.);
}
`;

// The decoder predicts each luma sample from a smooth local ring, then
// quantises only the residual with a dead zone: low-contrast texture flattens
// a little while edges and small lettering keep their contrast. The loop
// filter softens fine moving detail. There is no block grid, so no repeating
// 8x8 pattern appears.
const receiver = signal + `
uniform sampler2D chromaPlane;
uniform float motion;
uniform vec2 pitch;
void main() {
  float y = luma(p);
  vec2 cbcr = texture2D(chromaPlane,p).rg - 128./255.;
  vec2 x = vec2(pitch.x,0.), v = vec2(0.,pitch.y);
  float avg = .25*(luma(p+x)+luma(p-x)+luma(p+v)+luma(p-v));
  // Local prediction: eight taps on a ring about two pixels out.
  vec2 a = 2.*x, b = 2.*v, d = 1.5*pitch;
  float predicted = .125*(luma(p+a)+luma(p-a)+luma(p+b)+luma(p-b) +
                          luma(p+d)+luma(p-d)+luma(p+vec2(d.x,-d.y))+luma(p+vec2(-d.x,d.y)));
  float residual = y-avg;
  float protect = smoothstep(${RECEIVER.protectLow},${RECEIVER.protectHigh},abs(residual));
  float stepY = (${RECEIVER.step}+${RECEIVER.motionStep}*motion)/255.;
  float delta = y-predicted;
  // Dead-zone quantiser: residuals under about one step collapse to the prediction.
  float level = floor(abs(delta)/stepY+.5-${RECEIVER.deadZone});
  float encoded = predicted+sign(delta)*max(level,0.)*stepY;
  float soft = mix(encoded,avg,${RECEIVER.soften}+${RECEIVER.motionSoften}*motion);
  y = mix(soft,y+${RECEIVER.detail}*residual,protect);
  float b2 = y+cbcr.x*1.8556;
  float r = y+cbcr.y*1.5748;
  gl_FragColor = vec4(r,(y-Y.x*r-Y.z*b2)/Y.y,b2,1.);
}
`;

function screen(shader, uniforms) {
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader:shader, depthTest:false, depthWrite:false,
  }));
  plane.frustumCulled = false;
  return plane;
}

export function createSignal() {
  const sensor = new THREE.WebGLRenderTarget(1,1,{depthBuffer:false});
  const color = new THREE.WebGLRenderTarget(1,1,{depthBuffer:false,format:THREE.RGFormat});
  const picture = new THREE.WebGLRenderTarget(1,1,{depthBuffer:false});
  const uniforms = {
    frame:{value:sensor.texture}, chromaPlane:{value:color.texture},
    pitch:{value:new THREE.Vector2()}, motion:{value:0},
  };
  const encode = screen(chroma,uniforms);
  const decode = screen(receiver,uniforms);
  const display = screen(signal+'void main(){gl_FragColor=texture2D(frame,p);}',{
    frame:{value:picture.texture},
  });
  function size(w,h,live) {
    sensor.setSize(live?w:1,live?h:1);
    color.setSize(live?w/2:1,live?h/2:1);
    picture.setSize(w,h);
    uniforms.pitch.value.set(1/w,1/h);
  }
  function expose(renderer,post,live,motion) {
    renderer.setRenderTarget(live?sensor:picture);
    renderer.render(post.postScene,post.postCam);
    if (!live) return;
    uniforms.motion.value = motion;
    renderer.setRenderTarget(color);
    renderer.render(encode,post.postCam);
    renderer.setRenderTarget(picture);
    renderer.render(decode,post.postCam);
  }
  function present(renderer,post) {
    renderer.setRenderTarget(null);
    renderer.render(display,post.postCam);
  }
  return {size,expose,present};
}
