import * as THREE from 'three';
import { vessels } from './pottery.js';

const base = new URL('../../assets/ceramics/',import.meta.url);
const atlases = new WeakMap();

// Acquire once per scene. Use the normal desk upload queue for both pieces,
// so the two renderers see the same textures and context restoration works.
function kilnMaps(queue) {
  if (atlases.has(queue)) return atlases.get(queue);
  function load(name, fallback) {
    const tex = queue.enqueue(new URL(name,base).href,name);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = 4;
    const ctx = tex.image?.getContext?.('2d');
    if (ctx) {
      ctx.fillStyle = fallback;
      ctx.fillRect(0,0,1,1);
    }
    return tex;
  }
  const map = load('glaze.webp','#40605d');
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = load('glaze_normal.webp','#8080ff');
  const finish = load('glaze_finish.webp','#ff6000');
  const maps = { map,normalMap,aoMap: finish,roughnessMap: finish };
  atlases.set(queue,maps);
  return maps;
}

export function firedGlaze(spec, textures) {
  const isCup = spec === vessels.cup;
  const fallback = { color: isCup ? 0x394e50 : 0x436760, roughness: .39 };
  return new THREE.MeshPhysicalMaterial({
    name: isCup ? 'Iron-rimmed yunomi' : 'Celadon bottle',
    clearcoat: isCup ? .37 : .49,
    clearcoatRoughness: isCup ? .20 : .17,
    aoMapIntensity: .73,
    ...(textures?.enqueue ? kilnMaps(textures) : fallback),
  });
}
