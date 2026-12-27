import { TILE_SIDE, TILE_SAMPLES, GRID_SAMPLES } from './fieldTiles.js';

// The pot has a solid backer. It only needs the upper zero crossing of
// the signed field in each column, so solve it analytically and cache
// just that surface. Disconnected geometry (leaves, roots) stays live.
export const soilKernel = /* wgsl */ `
struct Splat {
  place: vec4f, // local X, world Y, local Z (metres), normal X
  look: vec4f,  // normal Z, linear RGB
}
@group(0) @binding(0) var<storage, read> bed: array<vec4f>;
@group(0) @binding(1) var<storage, read> tiles: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> splats: array<Splat>;

// Bilinear reads from the same height and moss functions used for the
// roots and tufts. No float32 texture filtering capability required.
fn substrate(p: vec2f) -> vec4f {
  let uv = clamp(p / .0008 + 255.5, vec2f(0.), vec2f(510.999));
  let k = u32(uv.y) * 512u + u32(uv.x);
  let f = fract(uv);
  return mix(mix(bed[k], bed[k+1u], f.x),
             mix(bed[k+512u], bed[k+513u], f.x), f.y);
}

fn grade(p: vec2f, step: f32) -> vec2f {
  let h = max(.0004, .5 * step);
  let dx = vec2f(h, 0.);
  let dz = dx.yx;
  return vec2f(substrate(p+dx).x - substrate(p-dx).x,
               substrate(p+dz).x - substrate(p-dz).x) / (2. * h);
}

// Integer cell coordinates keep the same stone across page and LOD edges.
fn seeds(cell: vec2i, salt: u32) -> vec4f {
  let bits = bitcast<vec2u>(cell);
  var h = ((bits.x * 0x9e3779b9u) ^ (bits.y * 0x85ebca6bu) ^ salt)
        + vec4u(0u, 0x68bc21ebu, 0x02e5be93u, 0x967a889bu);
  h = (h ^ (h >> vec4u(16u))) * 0x7feb352du;
  h = (h ^ (h >> vec4u(15u))) * 0x846ca68bu;
  return vec4f(h >> vec4u(8u)) / 16777216.;
}

struct Grain { lift: f32, slope: vec2f, pigment: f32 }

// Take the union of the signed soil plane with partially buried oblate
// grains. For each, solve length(vec3(q, h)) - 1 = 0 on the upper half.
// A second half-space clips a chipped face into some domes. Keep the
// highest crossing and its derivative, without a ray loop per pixel.
fn relief(p: vec2f, pitch: f32, step: f32, axis: vec2f, salt: u32) -> Grain {
  let resolved = 1. - smoothstep(.24, .86, step / pitch);
  let mean = .26;
  if (resolved <= 0.) { return Grain(mean, vec2f(0.), .5); }
  let turn = mat2x2f(axis, vec2f(-axis.y, axis.x));
  let st = turn * p / pitch;
  var top = Grain(0., vec2f(0.), .5);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let cell = vec2i(i,j);
      let s = seeds(vec2i(floor(st)) + cell, salt);
      let off = fract(st) - vec2f(cell) - (.10 + .80 * s.xy);
      let radii = (.31 + .35 * s.z) * vec2f(1., .61 + .40 * fract(s.w * 23.));
      let q = off / radii;
      let d = 1. - dot(q,q);
      if (d <= .0144) { continue; }
      let roundTop = sqrt(d);
      let cut = vec2f(.19,-.15);
      let flatTop = .69 + .62 * fract(s.z * 37.) + dot(cut, q);
      let rise = (.44 + .56 * s.z) / .88;
      let h = (min(roundTop, flatTop) - .12) * rise;
      if (h > top.lift) {
        let slope = select(-q / max(.30, roundTop), cut, flatTop < roundTop);
        top = Grain(h, slope * rise / radii, s.w);
      }
    }
  }
  let grad = transpose(turn) * top.slope * smoothstep(.0,.10,top.lift);
  return Grain(mix(mean, top.lift, resolved), grad * (resolved / pitch),
               mix(.5, top.pigment, resolved));
}

fn surface(p: vec2f, step: f32, r: f32) -> Splat {
  let soil = substrate(p);
  // Separate, rotated scales for crumbs, granular humus and mineral fines.
  let a = relief(p, .00155, step, vec2f(.96,.28), 7u);
  let b = relief(p, .00064, step, vec2f(.6,-.8), 31u);
  let c = relief(p, .00024, step, vec2f(.8,.6), 53u);
  let y = soil.x + .00016 + .00064*a.lift + .00021*b.lift + .00008*c.lift;
  let slope = grade(p,step) + .00064*a.slope + .00021*b.slope + .00008*c.slope;


  // Dark wet seams sit between lighter clay crumbs. At a distance the
  // grains contribute their mean colour and height, even when unresolved.
  let organic = mix(vec3f(.043,.024,.012), vec3f(.038,.064,.014), soil.y);
  let mineral = soil.w * vec3f(.89,.61,.39);
  let mat = mix(organic, mineral, .84*smoothstep(.0,.035,soil.w));
  let cavities = .59 + .87*a.lift + .46*b.lift + .24*c.lift;
  let oxides = mix(vec3f(.73,.66,.65), vec3f(1.27,1.34,1.35), a.pigment);
  let fleck = smoothstep(.81,.90,c.pigment) * smoothstep(.12,.62,c.lift);
  let shade = (.52 + .85*soil.z) * (.55 + .45*smoothstep(.18,.57,r))
            * (1. - .54*smoothstep(.94,1.,r));
  var color = (mat * oxides * cavities + vec3f(.142,.089,.040)*fleck) * shade;
  var micro = Grain(0., vec2f(0.), .5);
  if (step < .00009) {
    micro = relief(p, .000102, step, vec2f(.28,-.96), 67u);
    color *= .92 + .26*micro.lift + .18*(micro.pigment-.5);
  }
  let s = slope + .000026*micro.slope;
  let faced = normalize(vec3f(-s.x,1.,-s.y));
  return Splat(vec4f(p.x, y+.000026*micro.lift, p.y, faced.x), vec4f(faced.z, color));
}

// Native pages share a ring of border vertices. Address them by integer
// lattice coordinates to avoid cracks from tile-local rounding.
@compute @workgroup_size(64)
fn grid(@builtin(global_invocation_id) id:vec3u) {
  if(id.x>=${GRID_SAMPLES}u) {return;}
  let job=tiles[id.z];
  let cell=vec2u(id.x%${TILE_SIDE+1}u,id.x/${TILE_SIDE+1}u);
  let index=vec2i(round(job.xy/job.z))+vec2i(cell);
  let jitter=(seeds(index,101u).xy-.5)*.39;
  let edge=any(cell==vec2u(0u)) || any(cell==vec2u(${TILE_SIDE}u));
  let p=(vec2f(index)+select(jitter,vec2f(0.),edge))*job.z;
  let r=length(p/vec2f(.165,.115));
  let out=u32(job.w)*${GRID_SAMPLES}u+id.x;
  splats[out]=surface(p,job.z,r);
}

@compute @workgroup_size(8,8)
fn generate(@builtin(global_invocation_id) id: vec3u) {
  let job = tiles[id.z];
  // Stratified, world-locked jitter breaks up rows of equal-size grains.
  let index = vec2i(round(job.xy / job.z)) + vec2i(id.xy);
  let offset = (seeds(index, 101u).xy - .5) * .56;
  let p = job.xy + (vec2f(id.xy) + .5 + offset) * job.z;
  let out = u32(job.w) * ${TILE_SAMPLES}u + id.y * ${TILE_SIDE}u + id.x;
  let r = length(p / vec2f(.165,.115));
  if (r > 1.) {
    splats[out] = Splat(vec4f(0.), vec4f(0.));
    return;
  }
  splats[out] = surface(p,job.z,r);
}
`;

// One MiB in each direction. Larger batches amortize mapAsync when
// the room is already saturating the GPU with high-resolution frames.
export const MAX_TILES = 128;
const TILE_BYTES = TILE_SAMPLES * 8 * Float32Array.BYTES_PER_ELEMENT;

function tileData(jobs) {
  if (jobs.length > MAX_TILES) throw new RangeError('Too many soil tiles');
  const data = new Float32Array(jobs.length * 4);
  jobs.forEach(({ x, z, step }, i) => {
    if (!Number.isFinite(x + z + step) || step <= 0) throw new RangeError('Invalid soil tile');
    data.set([x, z, step, i], 4 * i);
  });
  return data;
}

function storage(device, pipeline, base) {
  const { STORAGE, MAP_READ, COPY_DST, COPY_SRC } = GPUBufferUsage;
  const buffer = (size, usage) => device.createBuffer({ size, usage });
  const bed = buffer(base.byteLength, STORAGE | COPY_DST);
  const tiles = buffer(MAX_TILES * 16, STORAGE | COPY_DST);
  const splats = buffer(MAX_TILES * TILE_BYTES, STORAGE | COPY_SRC);
  const readback = buffer(MAX_TILES * TILE_BYTES, MAP_READ | COPY_DST);
  const bindings = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [bed, tiles, splats].map((buffer, binding) => ({ binding, resource: { buffer } })),
  });
  device.queue.writeBuffer(bed, 0, base);
  return { tiles, splats, readback, bindings };
}

// Copy only newly generated pages across the WebGPU/WebGL boundary.
// The caller retains them on the rendering device until eviction.
async function generateTiles(device, pipeline, buffers, data) {
  const count = data.length / 4;
  if (!count) return new Float32Array();
  const { tiles, splats, readback, bindings } = buffers;
  device.queue.writeBuffer(tiles, 0, data);
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bindings);
  pass.dispatchWorkgroups(TILE_SIDE / 8, TILE_SIDE / 8, count);
  pass.end();
  const size = count * TILE_BYTES;
  encoder.copyBufferToBuffer(splats, 0, readback, 0, size);
  device.queue.submit([encoder.finish()]);
  await readback.mapAsync(GPUMapMode.READ, 0, size);
  try {
    return new Float32Array(readback.getMappedRange(0, size).slice(0));
  } finally {
    readback.unmap();
  }
}

function generator(device, pipeline, buffers, onLost) {
  let closed = false;
  let tail = Promise.resolve();
  device.lost.then(info => {
    if (closed) return;
    closed = true;
    onLost?.(info);
  });
  return {
    async generate(jobs) {
      const data = tileData(jobs);
      // A single staging buffer bounds memory during rapid camera motion.
      const work = tail.then(() => {
        if (closed) throw new Error('Soil generator closed');
        return generateTiles(device, pipeline, buffers, data);
      });
      tail = work.catch(() => {});
      return work;
    },
    dispose() {
      if (closed) return;
      closed = true;
      device.destroy();
    },
  };
}

export async function createSoilGenerator(base, onLost) {
  if (!globalThis.navigator?.gpu) return null;
  if (!(base instanceof Float32Array) || base.length !== 512 * 512 * 4)
    throw new RangeError('Expected 512 by 512 RGBA soil samples');
  let device;
  try {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter || adapter.info?.isFallbackAdapter) return null;
    device = await adapter.requestDevice();
    device.pushErrorScope('validation');
    const module = device.createShaderModule({ code: soilKernel });
    const pipeline = await device.createComputePipelineAsync({
      layout: 'auto',
      compute: { module, entryPoint: 'generate' },
    });
    const buffers = storage(device, pipeline, base);
    const invalid = await device.popErrorScope();
    if (invalid) throw invalid;
    return generator(device, pipeline, buffers, onLost);
  } catch (error) {
    device?.destroy();
    console.warn('Keeping the original soil surface', error);
    return null;
  }
}
