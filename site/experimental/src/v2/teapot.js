import * as THREE from 'three';
import { teaSetting } from './teaSetting.js';

// NVIDIA SimReady dishware_teaPot_taiwaneseCeramic_a01, CC BY 4.0.
// The original USD transforms, UV splits, normals and three map channels
// are retained by scripts/bake-sanctuary-teapot.py.
const base = new URL('../../assets/teapot/', import.meta.url);

export function teapotGeometry(buffer) {
  const header = new DataView(buffer);
  const count = header.getUint32(4, true);
  const length = header.getUint32(8, true);
  if (header.getUint32(0, true) !== 0x31414554 || !count || count > 65535 || !length ||
      length % 3 || 12 + 16 * count + 2 * length !== buffer.byteLength) {
    throw Error('Invalid teapot geometry');
  }
  const words = new Uint16Array(buffer, 12);
  for (let i = 1; i < words.length; i++) words[i] += words[i - 1];
  const signed = new Int16Array(buffer, 12);
  const xyz = new Float32Array(3 * count);
  const normal = new Int16Array(3 * count);
  const uv = new Uint16Array(2 * count);
  for (let i = 0; i < count; i++) {
    for (let axis = 0; axis < 3; axis++) {
      xyz[i * 3 + axis] = signed[axis * count + i] * .00001;
      normal[i * 3 + axis] = signed[(axis + 3) * count + i];
    }
    uv[i * 2] = words[6 * count + i];
    uv[i * 2 + 1] = words[7 * count + i];
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(xyz, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3, true));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
  geometry.setIndex(new THREE.BufferAttribute(words.subarray(8 * count), 1));
  geometry.computeBoundingSphere();
  return geometry;
}

async function geometry() {
  const response = await fetch(new URL('pot.bin', base));
  if (!response.ok) throw Error('Teapot download failed');
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  return teapotGeometry(await new Response(stream).arrayBuffer());
}

async function load(top, pot, textures) {
  function atlas(name) {
    return new Promise((resolve, reject) => {
      const tex = textures.enqueue(new URL(name, base).href, name, ready => {
        if (ready) resolve(ready);
        else reject(Error('Missing teapot map ' + name));
      });
      tex.anisotropy = 4;
      if (name === 'paint.webp') tex.colorSpace = THREE.SRGBColorSpace;
    });
  }
  const [mesh, map, normalMap, orm] = await Promise.all([
    geometry(), atlas('paint.webp'), atlas('normal.webp'), atlas('orm.webp'),
  ]);
  pot.geometry = mesh;
  pot.material.setValues({ map, normalMap, aoMap: orm, roughnessMap: orm, metalnessMap: orm });
  pot.material.needsUpdate = true;
  pot.visible = true;
  top.material.userData.teaLoaded = true;
  return pot;
}

export function prepareTeapot(room, top, textures) {
  // Register the material for room lighting now. Request the atlases only
  // on the first trip away from the desk and reveal the complete set at once.
  const material = new THREE.MeshStandardMaterial({ metalness: 1, roughness: 1, aoMapIntensity: .67 });
  const pot = new THREE.Mesh(new THREE.BufferGeometry(), material);
  pot.name = 'Kotatsu / painted teapot';
  pot.position.set(teaSetting.x, teaSetting.y, teaSetting.z);
  pot.rotation.y = teaSetting.yaw;
  pot.visible = false;
  pot.castShadow = pot.receiveShadow = true;
  top.add(pot);
  return () => {
    delete room.userData.prepareTea;
    return load(top, pot, textures).catch(error => console.warn('Keeping the kotatsu clear', error));
  };
}
