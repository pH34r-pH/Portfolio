import * as THREE from 'three';
import { BOUNCE_BYTES, BOUNCE_FLOATS, BOUNCE_GRID, BOUNCE_SOURCES, BOUNCE_SUN, bouncePowers } from './bounceVolume.js';
import { HALL } from './roomGeometrySpec.js';

// Only the two solar directions straddling the current time can contribute.
// Pack source indices alongside active powers. Baked layers can grow without
// making every workgroup fetch unused layers or requiring a larger uniform.
const ACTIVE_SOURCES = BOUNCE_SOURCES.length - BOUNCE_SUN.length + 2;
export function compactPowers(powers, words = new Float32Array(4 * ACTIVE_SOURCES)) {
  let at = 0;
  for (let source = 0; source < powers.length; ++source) {
    const rgb = powers[source];
    if (rgb[0] === 0 && rgb[1] === 0 && rgb[2] === 0) continue;
    words.set(rgb, at);
    words[at + 3] = source;
    at += 4;
  }
  return words.fill(-1, at);
}

const blendWGSL = /* wgsl */ `
@group(0) @binding(0) var<storage,read> cells:array<vec2u>;
@group(0) @binding(1) var<uniform> power:array<vec4f,${ACTIVE_SOURCES}>;
@group(0) @binding(2) var red:texture_storage_3d<rgba16float,write>;
@group(0) @binding(3) var green:texture_storage_3d<rgba16float,write>;
@group(0) @binding(4) var blue:texture_storage_3d<rgba16float,write>;
fn moments(i:u32)->vec4f {return vec4f(unpack2x16float(cells[i].x),unpack2x16float(cells[i].y));}
@compute @workgroup_size(4,4,4) fn blend(@builtin(global_invocation_id) id:vec3u) {
  let size=textureDimensions(red);
  if(any(id>=size)){return;}
  let cell=id.x+size.x*(id.y+size.y*id.z);
  var r=vec4f(0.);
  var g=vec4f(0.);
  var b=vec4f(0.);
  for(var i=0u;i<${ACTIVE_SOURCES}u;i++) {
    if(power[i].w<0.){break;}
    let at=3u*(u32(power[i].w)*size.x*size.y*size.z+cell);
    r+=power[i].r*moments(at);
    g+=power[i].g*moments(at+1u);
    b+=power[i].b*moments(at+2u);
  }
  textureStore(red,id,r);
  textureStore(green,id,g);
  textureStore(blue,id,b);
}`;

// Even light at the average level of each traced source, as printed by the
// bake. Used on its own if the volume cannot be fetched.
export const LEVEL = Object.freeze({
  sky: .00658, skyLeft: .01886, skyRight: .01743, city: .01987,
  sun0: .00759, sun1: .00715, sun2: .00667, sun3: .00613, sun4: .00549, sun5: .00476,
  sun6: .00399, sun7: .00323, sun8: .00254, sun9: .00248, sun10: .00241, sun11: .00241,
  sun12: .00247, sun13: .00245, sun14: .00234, sun15: .00222, sun16: .00216, sun17: .00208,
  sun18: .00202, sun19: .00193, sun20: .00186, sun21: .00187, sun22: .00186, sun23: .00182,
  sun24: .00186, sun25: .00191, sun26: .00195, sun27: .00201, sun28: .00207, sun29: .00212,
  lamp: .00100, hall: .05250, trim: .00506,
});
function evenLight() {
  const halves = new Uint16Array(BOUNCE_SOURCES.length * BOUNCE_FLOATS);
  BOUNCE_SOURCES.forEach((id, i) => {
    for (let c = 0; c < BOUNCE_FLOATS; c += 4) halves[i * BOUNCE_FLOATS + c] = THREE.DataUtils.toHalfFloat(LEVEL[id]);
  });
  return { grid: [1, 1, 1], halves };
}
async function load() {
  try {
    const response = await fetch(new URL('../../assets/v4/room-bounce.bin', import.meta.url));
    const data = await response.arrayBuffer();
    if (!response.ok || data.byteLength !== BOUNCE_BYTES) throw new Error('Invalid bounce volume');
    return { grid: BOUNCE_GRID, halves: new Uint16Array(data) };
  } catch (error) {
    console.warn('Using even fill light', error);
    return evenLight();
  }
}

export async function bounceVolume(device, { sun, lamp, office }) {
  const module = device.createShaderModule({ code: blendWGSL, label: 'Bounce light' });
  const [{ grid, halves }, pipeline] = await Promise.all([
    load(), device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'blend' } }),
  ]);
  const cells = device.createBuffer({ size: halves.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(cells, 0, halves);
  const words = new Float32Array(4 * ACTIVE_SOURCES), shown = new Float32Array(words.length).fill(NaN);
  const power = device.createBuffer({ size: words.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const usage = GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING;
  const views = [0, 1, 2].map(() =>
    device.createTexture({ size: grid, dimension: '3d', format: 'rgba16float', usage }).createView());
  const resources = [{ buffer: cells }, { buffer: power }, ...views];
  const group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0),
    entries: resources.map((resource, binding) => ({ binding, resource })) });
  const toSun = new THREE.Vector3(), direction = [0, 0, 0];
  function update(encoder, info) {
    toSun.subVectors(sun.position, sun.target.position).normalize().toArray(direction);
    const powers = bouncePowers({ ...info, sun: { direction, color: sun.color.toArray(), intensity: sun.intensity },
      lamp: { color: lamp.color.toArray(), intensity: lamp.intensity },
      artificial: office.hallwaySpot.intensity / HALL.nightIntensity });
    compactPowers(powers, words);
    // A change of less than half a percent is invisible.
    if (words.every((value, i) => Math.abs(value - shown[i]) <= 0.005 * Math.abs(shown[i]))) return false;
    shown.set(words);
    device.queue.writeBuffer(power, 0, words);
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(...grid.map((n) => Math.ceil(n / 4)));
    pass.end();
    return true;
  }
  return { views, update, baked: grid === BOUNCE_GRID };
}
