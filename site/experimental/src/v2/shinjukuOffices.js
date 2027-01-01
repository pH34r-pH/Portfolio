// The district already uses all seven native texture slots, including the
// weather volume. Share the roof map's allocation, keeping heights in R.
import { DataTexture, RGBAFormat, LinearFilter, LinearMipmapLinearFilter } from '../../../assets/vendor/three@0.186.1/three.module.js';
import { roofHeights } from './shinjukuGround.js';

export const OFFICE_SIZE = 512;
export const OFFICE_BYTES = OFFICE_SIZE * OFFICE_SIZE * 3;

// Linear data. Keep diffuse daylight, indirect lamp light and self-luminous
// surfaces independent. An entirely zero GBA selects the analytic fallback.
export function installInteriors(map, light) {
  if (light.length !== OFFICE_BYTES) throw new RangeError('Invalid office transfer atlas');
  const dst = map.image.data;
  for (let i = 0, j = 1; i < light.length; i += 3, j += 4) {
    dst[j] = light[i];
    dst[j+1] = light[i+1];
    dst[j+2] = light[i+2];
  }
  map.needsUpdate = true;
}

async function fetchInteriors(map, source) {
  const response = await fetch(source);
  if (!response.ok) throw new Error('Missing office transfer atlas');
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  installInteriors(map, new Uint8Array(await new Response(stream).arrayBuffer()));
}

export function districtAtlas(source) {
  const {data, width, height} = roofHeights().image;
  if (width !== OFFICE_SIZE || height !== OFFICE_SIZE) throw new RangeError('Roof atlas size changed');
  const packed = new Uint8Array(data.length*4);
  for (let i = 0; i < data.length; i++) packed[i*4] = data[i];
  const map = new DataTexture(packed, width, height, RGBAFormat);
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = map.userData.mipmappedFinish = true;
  map.needsUpdate = true;
  if (source && typeof DecompressionStream === 'function') {
    // The roof shadows and analytic office lamps work even if the optional
    // asset fails to load. Keep the same texture and update its bytes in place.
    fetchInteriors(map, source).catch(() => {});
  }
  return map;
}
