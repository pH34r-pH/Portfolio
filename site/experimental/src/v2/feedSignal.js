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

const receiver = signal + `
uniform sampler2D chromaPlane;
uniform float motion;
uniform vec2 pitch;
void main() {
  float y = luma(p);
  vec2 cbcr = texture2D(chromaPlane,p).rg - 128./255.;
  // An edge-preserving loop filter takes contrast out of fine moving
  // detail. Keep residual quantisation small on still frames and signs.
  vec2 x = vec2(pitch.x,0.), v = vec2(0.,pitch.y);
  float avg = .25*(luma(p+x)+luma(p-x)+luma(p+v)+luma(p-v));
  float residual = y-avg;
  float protect = smoothstep(.016,.112,abs(residual));
  float block = luma((floor(p/(pitch*8.))*8.+4.)*pitch);
  float stepY = (1.35+2.65*motion)/255.;
  float encoded = block+floor((y-block)/stepY+.5)*stepY;
  float soft = mix(encoded,avg,.075+.28*motion);
  y = mix(soft,y+.085*residual,protect);
  float b = y+cbcr.x*1.8556;
  float r = y+cbcr.y*1.5748;
  gl_FragColor = vec4(r,(y-Y.x*r-Y.z*b)/Y.y,b,1.);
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
