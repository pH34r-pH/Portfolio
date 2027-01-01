// Runs inside the page, served by bake-room-bounce.mjs. Flattens the
// furnished room into world-space triangles, each with the diffuse colour the
// native renderer gives it and the light it emits at night.
import { plantAttributes, plantVertices } from './room-foliage.mjs';
const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const times = (a, b) => a.map((v, k) => v * b[k]);

function rawTexels({ image: { data, width, height }, colorSpace, flipY }) {
  const channels = data.length / (width * height), scale = data instanceof Float32Array ? 1 : 1 / 255;
  const pick = channels >= 3 ? [0, 1, 2] : [0, 0, 0];
  const decode = colorSpace === 'srgb' ? linear : (v) => v;
  return { width, height, flip: flipY, at: (x, y) => pick.map((c) => decode(data[(y * width + x) * channels + c] * scale)) };
}
function imageTexels(texture, size = 512) {
  const width = Math.min(size, texture.image.width), height = Math.min(size, texture.image.height);
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const context = canvas.getContext('2d', { willReadFrequently: true });
  // Point samples. Smoothing would average the dark scans in gamma space.
  context.imageSmoothingEnabled = false;
  context.drawImage(texture.image, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  const decode = texture.colorSpace === 'srgb' ? (v) => linear(v / 255) : (v) => v / 255;
  const at = (x, y) => [0, 1, 2].map((c) => decode(data[4 * (y * width + x) + c]));
  return { width, height, flip: texture.flipY, at };
}
const maps = new Map();
function texels(texture) {
  if (!texture?.image) return null;
  if (!maps.has(texture)) {
    const map = texture.image.data ? rawTexels(texture) : imageTexels(texture);
    const step = Math.max(1, Math.floor(Math.min(map.width, map.height) / 128)), mean = [0, 0, 0];
    let count = 0;
    for (let y = 0; y < map.height; y += step) {
      for (let x = 0; x < map.width; x += step, count++) map.at(x, y).forEach((v, c) => { mean[c] += v; });
    }
    maps.set(texture, { ...map, mean: mean.map((v) => v / count) });
  }
  return maps.get(texture);
}

// Integrate the diffuse part of the two procedural stains in linear light.
// On the instrument bases the mean growth band is .29, the remaining
// filtered noise is centred, and the vessels absorb about 1.3% on average.
// E[f²] includes the variance so dark pores don't skew the bright fibres.
const figure = .53 - .19 * .29;
const stain = .62 * figure + .38 * (figure ** 2 + .023);
const stainedHardwood = [.060, .007, .004].map((v, i) => .987 * (v + stain * ([.356, .075, .029][i] - v)));
// The carving uses heart² in rosewood.js, with broader exposed latewood.
const carvedRosewood = [.061, .008, .004].map((v, i) => v + .385 * ([.388, .082, .022][i] - v));

// Match the pigments of nativeArchitecture.js.
function dye(material, mean) {
  const { color, map, userData, metalness = 0 } = material;
  const gain = userData.runoff ? 1 : userData.gain ?? map?.userData.gain ?? 1;
  // Polished metal returns most of its light in a lobe, not to the room.
  const tint = color.toArray().map((v) => v * gain * (metalness > 0.5 ? 0.55 : 1));
  if (userData.mahogany) return times(tint, stainedHardwood);
  if (userData.rosewood) return times(tint, carvedRosewood);
  if (userData.slabWear) return times(tint, [.020, .023, .027].map((v, k) => .72 + .28 * v / Math.max(mean[k], 1e-5)));
  if (userData.loopPile) return [0.97, 1, 1.09].map((v, k) => (v * luminance(times(tint, mean))) / mean[k]);
  return map?.userData.reflectiveFinish ? times(tint, [1.04, 0.91, 0.77]) : tint;
}
function glow({ isMeshBasicMaterial, color, emissive, emissiveIntensity, emissiveMap }) {
  if (isMeshBasicMaterial) return color.toArray();
  if (!emissive) return [0, 0, 0];
  return times(emissive.toArray(), texels(emissiveMap)?.mean ?? [1, 1, 1]).map((v) => v * emissiveIntensity);
}

const PANE = 'Frosted hallway pane';
function solid(mesh, material) {
  if (!material?.color || !material.visible || material.colorWrite === false || material.isShaderMaterial) return false;
  if (material.transmission > 0) return false;
  return mesh.name === PANE || !material.transparent || material.opacity >= 0.95;
}
function* parts(mesh) {
  const { geometry, material } = mesh;
  const total = (geometry.index ?? geometry.attributes.position).count;
  const {start, count} = geometry.drawRange, end = Math.min(total, start + count);
  if (!Array.isArray(material)) yield [material, start, end - start];
  else for (const g of geometry.groups) {
    const from = Math.max(start, g.start);
    if (from < end) yield [material[g.materialIndex], from, Math.min(end, g.start + g.count) - from];
  }
}
function* placements(mesh) {
  if (!mesh.isInstancedMesh) return void (yield {matrix: mesh.matrixWorld, tint: WHITE});
  for (let i = 0; i < mesh.count; i++) {
    const local = mesh.matrixWorld.clone();
    mesh.getMatrixAt(i, local);
    const tint = mesh.instanceColor ? [0,1,2].map(c => mesh.instanceColor.getComponent(i,c)) : WHITE;
    yield {matrix: mesh.matrixWorld.clone().multiply(local), tint, instance: i};
  }
}

// Large panels take the mean of their scan. Small ones, such as the spines
// of the books, sample their own patch.
function patch(map, material, uv, ids, area) {
  if (!map) return [1, 1, 1];
  if (!uv || area >= 0.002) return map.mean;
  const { repeat, offset, wrapS, wrapT } = material.map;
  const centre = [ids.reduce((s, i) => s + uv.getX(i), 0) / 3, ids.reduce((s, i) => s + uv.getY(i), 0) / 3];
  const wrap = (v, mode) => mode === 1001 ? Math.max(0, Math.min(1, v)) : v - Math.floor(v);
  const u = wrap(centre[0] * repeat.x + offset.x, wrapS), v = wrap(centre[1] * repeat.y + offset.y, wrapT);
  const cell = (t, size) => Math.min(size - 1, Math.floor(t * size));
  return map.at(cell(u, map.width), cell(map.flip ? 1 - v : v, map.height));
}
function areaOf([a, b, c]) {
  const e = b.clone().sub(a);
  return e.cross(c.clone().sub(a)).length() / 2;
}

const WHITE = [1, 1, 1];
function vertexTint({ vertexColors }, { color }, ids) {
  if (!vertexColors || !color) return WHITE;
  return [0, 1, 2].map((c) => ids.reduce((sum, k) => sum + color.getComponent(k, c), 0) / 3);
}
// What one material contributes to every triangle drawn with it.
function describe(mesh, material) {
  if (plantAttributes(mesh)) return { light: [0,0,0], kind: 0, tint: WHITE };
  const map = texels(material.map), light = glow(material), basic = material.isMeshBasicMaterial;
  const lit = basic || luminance(light) > 0.02;
  const kind = mesh.name === PANE ? 1 : Number(lit) * 2;
  return { map, light, basic, lit, kind, tint: dye(material, map?.mean ?? WHITE) };
}

export function flatten(roots) {
  const out = { points: [], albedo: [], emission: [], kind: [] }, surfaces = new Map(), seen = new Set();
  function add(corners, { basic, kind, tint, light }, pigment) {
    const colour = times(tint, pigment);
    for (const corner of corners) out.points.push(corner.x, corner.y, corner.z);
    out.albedo.push(...(basic ? [0, 0, 0] : colour.map((v) => Math.min(0.8, Math.max(0, v)))));
    out.emission.push(...(basic ? times(light, pigment) : light));
    out.kind.push(kind);
    return luminance(colour);
  }
  function part(mesh, [material, start, count], {matrix, tint, instance}) {
    const { index, attributes } = mesh.geometry, finish = describe(mesh, material), Vertex = mesh.position.constructor;
    const a = plantAttributes(mesh);
    const plant = a && plantVertices(a, instance, matrix, Vertex);
    finish.tint = times(finish.tint, tint);
    const name = material.name || mesh.name || mesh.parent?.name;
    const record = surfaces.get(material) ?? { name, area: 0, sum: 0, lit: finish.lit };
    surfaces.set(material, record);
    for (let i = start; i + 2 < start + count; i += 3) {
      const ids = [i, i + 1, i + 2].map((k) => (index ? index.getX(k) : k));
      const corners = ids.map((k) => plant ? plant.points[k] : new Vertex().fromBufferAttribute(attributes.position, k).applyMatrix4(matrix));
      const area = areaOf(corners);
      if (!(area > 1e-10)) continue;
      const pigment = plant ? [0,1,2].map(c => ids.reduce((s, k) => s + plant.rgb[k][c], 0) / 3)
        : times(patch(finish.map, material, attributes.uv, ids, area), vertexTint(material, attributes, ids));
      record.area += area;
      record.sum += area * add(corners, finish, pigment);
    }
  }
  function visit(mesh) {
    if (seen.has(mesh) || !mesh.isMesh || !mesh.geometry.attributes.position) return;
    seen.add(mesh);
    for (const piece of parts(mesh)) {
      if (!plantAttributes(mesh) && !solid(mesh, piece[0])) continue;
      for (const placement of placements(mesh)) part(mesh, piece, placement);
    }
  }
  for (const root of roots) {
    root.updateWorldMatrix(true, true);
    root.traverseVisible(visit);
  }
  return { out, surfaces: [...surfaces.values()].filter((s) => s.area && !s.lit)
    .map(({ name, area, sum }) => ({ name, area, reflectance: sum / area })).sort((a, b) => b.area - a.area) };
}

let held;
// Keep the arrays in the page and hand them over in base64 slices.
export async function collect(qa) {
  // The garden camera culls the stand. Recreate its original full-resolution
  // meshes before any camera-dependent cropping or LOD batching occurs.
  const { buildGroveGeometry } = await import('/experimental/src/v2/botanicalDetail.js');
  const { group } = await buildGroveGeometry(qa.textures, {});
  const other = [qa.city, qa.hero, qa.cloth, qa.weirSplash, qa.splatRoom].map(({ group }) => group);
  const roots = [qa.office.room, qa.desk.group, group, ...qa.scene.children.filter((node) =>
    node.isGroup && !other.includes(node) && node.name !== group.name && node.name !== 'physical-camera-tripod')];
  const { out, surfaces } = flatten([...new Set(roots)]);
  held = Object.fromEntries(Object.entries(out).map(([key, list]) => [key, new Float32Array(list)]));
  return { triangles: out.kind.length, surfaces, sizes: Object.fromEntries(Object.entries(held).map(([k, v]) => [k, v.byteLength])) };
}
export function slice(key, offset, length) {
  const bytes = new Uint8Array(held[key].buffer, offset, Math.min(length, held[key].byteLength - offset));
  let text = '';
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(text);
}
