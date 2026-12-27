import * as THREE from 'three';
import { treeProjectors } from './treeShadow.js';
import { sunAperture } from './roomSources.js';
import { TILE_SAMPLES } from './fieldTiles.js';

// Opaque surface splats share the room depth buffer. Use the camera lens and
// actual render height so that screen coverage follows adaptive resolution.
// The pot, litter, roots and larger aggregate are ordinary depth occluders.
const vertexShader = /* glsl */ `
  ${treeProjectors}
  ${sunAperture}
  uniform float uGroveRing, uTreeSky, uCyclesTwilight, uCyclesLightning, fieldHeight;
  uniform vec3 uGroveSun, uTreeLampAxis, uTreeLampProfile;
  uniform vec2 uGroveEnergy;
  attribute vec2 slope;
  attribute vec3 earth;
  attribute float spacing;
  varying vec3 pigment;
  varying float coverage;

  float visibility(highp sampler2DShadow shadowTex, mat4 projection, vec3 origin, float weight) {
    if (weight <= 0.) return 1.;
    vec4 clip = projection * vec4(origin,1.);
    return mix(1., texture(shadowTex,.5+.5*clip.xyz/clip.w),weight);
  }

  void main() {
    if (position.y <= .0) {
      gl_Position = vec4(2.,2.,2.,1.);
      gl_PointSize = 1.;
      return;
    }
    vec3 world = (modelMatrix * vec4(position,1.)).xyz;
    vec3 N = mat3(modelMatrix)*vec3(slope.x, sqrt(max(0.,1.-dot(slope,slope))), slope.y);
    vec3 V = normalize(cameraPosition-world);
    vec3 L = uTreeLampPosition-world;
    float distance2 = max(.27,dot(L,L));
    L = normalize(L);
    float spot = smoothstep(uTreeLampProfile.x,uTreeLampProfile.y,dot(uTreeLampAxis,L));
    float sun = clamp(dot(N,uGroveSun),0.,1.)*uGroveEnergy.x;
    if (sun>0.) {
      sun *= windowSun(world,uGroveSun);
      sun *= visibility(uTreeSunDepth,uTreeSunMatrix,world+uGroveSun*.00070,uTreeMapWeight.x);
    }
    float lamp = max(dot(N,L),0.)*uGroveEnergy.y*spot/distance2;
    if (lamp>0.) lamp *= visibility(uTreeLampDepth,uTreeLampMatrix,world+L*.00095,uTreeMapWeight.y);
    vec3 sky = vec3(.82,.91,1.)*(.05+uTreeSky)*(.26+.28*N.y);
    sky += vec3(.43,.57,.93)*uCyclesLightning;
    vec3 beam = mix(vec3(1.,.91,.79),vec3(1.,.53,.29),uCyclesTwilight);
    float ring = uGroveRing*max(0.,dot(N,V));
    pigment = earth*(sky+beam*1.65*sun+vec3(1.,.57,.26)*(.66*lamp+.08*uGroveEnergy.y)+.30*ring);
    pigment += .004*beam*sun*pow(max(dot(N,normalize(V+uGroveSun)),0.),24.);
    gl_Position = projectionMatrix * viewMatrix * vec4(world,1.);
    float pixelPitch = .5 * fieldHeight * projectionMatrix[1][1] * spacing / max(.01,gl_Position.w);
    // A coarse page should never read as a field of giant circles. Ease
    // back into the continuous material outside the lens's sharp region.
    float scale = clamp(fieldHeight/1250.,1.,2.);
    vec2 uv = gl_Position.xy/gl_Position.w;
    float falloff = 1.-smoothstep(.24,1.16,length(uv));
    coverage = smoothstep(.36,1.25,pixelPitch) * falloff
             * (1.-smoothstep(2.65,5.0,pixelPitch/scale));
    gl_PointSize = clamp(1.84*pixelPitch+.45, 1., 15.);
    if (coverage<.002) gl_Position = vec4(2.,2.,2.,1.);
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 pigment;
  varying float coverage;
  void main() {
    vec2 d = gl_PointCoord * 2.-1.;
    float r2 = dot(d,d);
    // Stochastic coverage of the Gaussian fringe, anchored to the pixel.
    // The opaque soil below fills the gaps while a finer tile is built.
    float weight = coverage * min(1., 2.25*exp2(-2.75*r2));
    float threshold = fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));
    if (r2>1. || threshold>=weight) discard;
    gl_FragColor = vec4(pigment*(1.08-.24*r2),1.);
  }
`;

export function fieldSurface(capacity, uniforms) {
  const count = capacity*TILE_SAMPLES;
  const data = new THREE.InterleavedBuffer(new Float32Array(count*8),8);
  const spacing = new THREE.BufferAttribute(new Float32Array(count),1);
  const indices = new THREE.BufferAttribute(new Uint32Array(count),1);
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position',new THREE.InterleavedBufferAttribute(data,3,0));
  geometry.setAttribute('slope',new THREE.InterleavedBufferAttribute(data,2,3));
  geometry.setAttribute('earth',new THREE.InterleavedBufferAttribute(data,3,5));
  geometry.setAttribute('spacing',spacing);
  geometry.setDrawRange(0,0);
  const fieldHeight = {value:1};
  const material = new THREE.ShaderMaterial({
    uniforms:{...uniforms,fieldHeight}, vertexShader, fragmentShader,
  });
  const points = new THREE.Points(geometry,material);
  points.name = 'Domoto | field grains';
  points.visible = false;
  points.frustumCulled = false;
  points.raycast = () => {};
  const size = new THREE.Vector2();
  points.onBeforeRender = renderer => {
    fieldHeight.value = renderer.getRenderTarget()?.height ?? renderer.getDrawingBufferSize(size).y;
  };

  function upload(slot,t,records,offset) {
    const first = slot*TILE_SAMPLES;
    data.array.set(records.subarray(offset*TILE_SAMPLES*8,(offset+1)*TILE_SAMPLES*8),first*8);
    data.addUpdateRange(first*8,TILE_SAMPLES*8);
    spacing.array.fill(t.step,first,first+TILE_SAMPLES);
    spacing.addUpdateRange(first,TILE_SAMPLES);
    data.needsUpdate = spacing.needsUpdate = true;
  }
  function draw(tiles, slots) {
    let end=0;
    for (const tile of tiles) {
      const start = slots.get(tile.id)*TILE_SAMPLES;
      for (let i=0; i<TILE_SAMPLES; i++) indices.array[end++] = start+i;
    }
    geometry.setDrawRange(0,end);
    if (!end) return;
    indices.clearUpdateRanges();
    indices.addUpdateRange(0,end);
    indices.needsUpdate = true;
  }
  return {points,upload,draw,dispose(){geometry.dispose();material.dispose();}};
}
