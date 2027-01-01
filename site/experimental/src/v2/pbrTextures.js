/**
 * V3 Real CC0 Photogrammetry PBR Texture Library + Dynamic PMREM Office/City IBL Generator.
 *
 * Loads 1K–4K CC0 scanned photographic PBR sets (Poly Haven, Public Domain) from textures_v3/
 * alongside custom-baked real-title book spines, Resolute carved medallion, and city facades.
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { SCAN_GAIN } from './roomGeometrySpec.js';
import { filterGLFinish } from './glFinishMips.js';

const TEX_V2 = new URL('../../assets/textures/', import.meta.url).href;
const TEX_V3 = new URL('../../assets/textures_v3/', import.meta.url).href;

export function mipBytes(width, height) {
  let bytes = 0;
  while (true) {
    bytes += width * height * 4;
    if (width === 1 && height === 1) return bytes;
    width = Math.max(1, width >> 1);
    height = Math.max(1, height >> 1);
  }
}

export function materialBytes(mobile) {
  const edge = mobile ? 1024 : 2048;
  return 12 * mipBytes(edge, edge);
}

const standardSet = /^(carpet|grey_slate|walnut|hemp)_/;
const regions = { books: 'library', bark: 'botany', frosted: 'library', sand: 'garden' };

function placeholder(filename) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 1;
  const ctx = tile.getContext('2d');
  ctx.fillStyle = filename.includes('normal') ? '#8080ff' : '#a59a91';
  ctx.fillRect(0, 0, 1, 1);
  return new THREE.CanvasTexture(tile);
}

// Keep the exact original UVs, channel packing, orientation and colour space.
// Never assign the large source to the mobile texture, even for one frame.
export function fitMap(image, mobile) {
  const scale = 1024 / Math.max(image.width, image.height);
  if (!mobile || scale >= 1) return image;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function memoryStats(entries, mobile) {
  let bytes = 0, standardBytes = 0, uploaded = 0;
  for (const { tex, state, filename } of entries) {
    if (state !== 'uploaded') continue;
    const size = mipBytes(tex.image.width, tex.image.height);
    bytes += size;
    if (standardSet.test(filename)) standardBytes += size;
    uploaded++;
  }
  return { uploaded, total: entries.length, bytes, standardBytes,
    plannedStandardBytes: materialBytes(mobile), failed: entries.filter(e => e.state === 'failed').length };
}

// Decode order is not guaranteed, including after a context restore.
function uploadGL(renderer, pending, { tex, filename }) {
  renderer.initTexture(tex);
  const key = tex.userData.slopeProfile;
  if (!key) return;
  const other = pending.get(key);
  if (!other) return pending.set(key, tex);
  pending.delete(key);
  if (filename.endsWith('_normal.webp')) filterGLFinish(renderer, tex, other);
  else filterGLFinish(renderer, other, tex);
}

function textureQueue(renderer, mobile) {
  const loader = new THREE.ImageLoader();
  const entries = [];
  const pending = new Map();
  let active = 0, priority = '', lost = false;
  function enqueue(url, filename, complete) {
    const tex = placeholder(filename);
    const region = regions[filename.split('_')[0]] || 'desk';
    entries.push({ tex, filename, url, region, complete, state: 'waiting' });
    return tex;
  }
  function fail(item) {
    item.state = 'failed';
    item.complete?.(null);
    item.complete = null;
    console.warn('Using neutral texture for', item.filename);
  }
  function decode(item) {
    active++;
    item.state = 'loading';
    loader.load(item.url, image => {
      const ready = () => {
        active--;
        item.image = image;
        item.state = 'ready';
      };
      if (image.decode) image.decode().then(ready, () => { active--; fail(item); });
      else ready();
    }, undefined, () => { active--; fail(item); });
  }
  function upload(item,native) {
    const { tex } = item;
    if (item.image) {
      const image = fitMap(item.image, mobile);
      // Release immutable one-texel storage before changing dimensions.
      tex.dispose();
      tex.image = image;
      item.image = null;
    }
    tex.needsUpdate = true;
    if(!native) uploadGL(renderer, pending, item);
    item.state = 'uploaded';
    item.complete?.(tex);
    item.complete = null;
  }
  function warmBatch({ maxDecode = 2, maxUpload = 1, native=false, instrumentation } = {}) {
    if (lost) return;
    const remaining = entries.filter(e => e.state === 'ready' || e.state === 'waiting');
    // Bound both in-flight decodes and decoded images waiting for upload.
    let slots = Math.min(maxDecode, 4 - active - remaining.filter(e => e.state === 'ready').length);
    remaining.sort((a, b) => Number(b.region === priority) - Number(a.region === priority));
    for (const item of remaining) {
      if (item.state === 'waiting' && slots-- > 0) decode(item);
      if (item.state !== 'ready' || maxUpload-- <= 0) continue;
      try {
        if (instrumentation) instrumentation.measure('textureUploads', () => upload(item,native), true);
        else upload(item,native);
      } catch (error) {
        item.image = null;
        fail(item);
        console.warn(error);
      }
    }
  }
  function invalidate() {
    lost = false;
    pending.clear();
    for (const e of entries) if (e.state === 'uploaded') e.state = 'ready';
  }
  return { enqueue, warmBatch, getMemoryStats: () => memoryStats(entries, mobile), invalidate, onContextLost() { lost = true; },
    prioritize(region) { priority = region; } };
}

export function createTextureLibrary(renderer, isMobile = false) {
  const maxAniso = Math.min(isMobile ? 4 : 8, renderer.capabilities.getMaxAnisotropy());
  const cache = new Map();
  const queue = textureQueue(renderer, isMobile);

  function loadTex(base, filename, { srgb = false, repeat = [1, 1], clamp = false } = {}) {
    const key = `${base}${filename}:${srgb}:${repeat[0]}x${repeat[1]}:${clamp}`;
    if (cache.has(key)) return cache.get(key);
    // Select before decoding. The four mobile sets already integrate
    // linear reflectance, normal slopes and GGX width at phone resolution.
    const folder = isMobile && standardSet.test(filename) ? 'mobile/' : '';
    const tex = queue.enqueue(base + folder + filename, filename);
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
    tex.anisotropy = maxAniso;
    if (filename === 'walnut_albedo.webp') tex.userData.reflectiveFinish = true;
    if (SCAN_GAIN[filename]) tex.userData.gain = SCAN_GAIN[filename];
    cache.set(key, tex);
    return tex;
  }

  const sets = materialSets(loadTex);
  for (const name of ['slate', 'bark']) {
    sets[name].normalMap.userData.slopeProfile = name;
    sets[name].roughnessMap.userData.slopeProfile = name;
  }
  return { ...queue, ...sets };
}

function materialSets(loadTex) {
  return {
    // --- REAL CC0 SCANNED PHOTOGRAMMETRY PBR MATERIALS (textures_v3/) ---
    carpet: {
      map: loadTex(TEX_V3, 'carpet_albedo.webp', { srgb: true, repeat: [5.5, 5.5] }),
      normalMap: loadTex(TEX_V3, 'carpet_normal.webp', { repeat: [5.5, 5.5] }),
      roughnessMap: loadTex(TEX_V3, 'carpet_roughness.webp', { repeat: [5.5, 5.5] }),
    },
    slate: {
      map: loadTex(V4_IBL_BASE, 'grey_slate_albedo.webp', { srgb: true }),
      normalMap: loadTex(V4_IBL_BASE, 'grey_slate_normal.webp'),
      roughnessMap: loadTex(V4_IBL_BASE, 'grey_slate_roughness.webp'),
    },
    granite: {
      map: loadTex(TEX_V3, 'granite_albedo.webp', { srgb: true, repeat: [2.2, 2.2] }),
      normalMap: loadTex(TEX_V3, 'granite_normal.webp', { repeat: [2.2, 2.2] }),
      roughnessMap: loadTex(TEX_V3, 'granite_roughness.webp', { repeat: [2.2, 2.2] }),
    },
    wood: {
      map: loadTex(TEX_V3, 'walnut_albedo.webp', { srgb: true, repeat: [1.2, 1.2] }),
      normalMap: loadTex(TEX_V3, 'walnut_normal.webp', { repeat: [1.2, 1.2] }),
      roughnessMap: loadTex(TEX_V3, 'walnut_roughness.webp', { repeat: [1.2, 1.2] }),
    },
    // The concrete shader looks up local patches in a clamped source.
    // Only the material uses uv1. The lighting atlas stays on uv.
    wall: {
      map: loadTex(TEX_V3, 'wall_albedo.webp', { srgb: true, clamp: true }),
      normalMap: loadTex(TEX_V3, 'wall_normal.webp', { clamp: true }),
      roughnessMap: loadTex(TEX_V3, 'wall_roughness.webp', { clamp: true }),
    },
    hemp: {
      map: loadTex(TEX_V3, 'hemp_albedo.webp', { srgb: true, repeat: [2.0, 2.0] }),
      normalMap: loadTex(TEX_V3, 'hemp_normal.webp', { repeat: [2.0, 2.0] }),
      roughnessMap: loadTex(TEX_V3, 'hemp_roughness.webp', { repeat: [2.0, 2.0] }),
    },
    sand: {
      map: loadTex(TEX_V3, 'sand_albedo.webp', { srgb: true, clamp: true }),
      normalMap: loadTex(TEX_V3, 'sand_normal.webp', { clamp: true }),
    },
    bark: {
      map: loadTex(TEX_V3, 'bark_albedo.webp', { srgb: true, repeat: [2, 4] }),
      normalMap: loadTex(TEX_V3, 'bark_normal.webp', { repeat: [2, 4] }),
      roughnessMap: loadTex(TEX_V3, 'bark_roughness.webp', { repeat: [2, 4] }),
    },
    cushion: {
      map: loadTex(TEX_V3, 'cushion_albedo.webp', { srgb: true, repeat: [2.4, 2.4] }),
      normalMap: loadTex(TEX_V3, 'cushion_normal.webp', { repeat: [2.4, 2.4] }),
      roughnessMap: loadTex(TEX_V3, 'cushion_roughness.webp', { repeat: [2.4, 2.4] }),
    },

    // --- CUSTOM-BAKED ARCHITECTURAL ASSETS (textures/) ---
    resolutePanel: {
      map: loadTex(TEX_V2, 'resolute_panel_albedo.webp', { srgb: true, clamp: true }),
      normalMap: loadTex(TEX_V2, 'resolute_panel_normal.webp', { clamp: true }),
      roughnessMap: loadTex(TEX_V2, 'resolute_panel_roughness.webp', { clamp: true }),
    },
    books: {
      map: loadTex(TEX_V2, 'books_albedo.webp', { srgb: true, clamp: true }),
      normalMap: loadTex(TEX_V2, 'books_normal.webp', { clamp: true }),
      roughnessMap: loadTex(TEX_V2, 'books_roughness.webp', { clamp: true }),
    },
    frosted: {
      normalMap: loadTex(TEX_V2, 'frosted_normal.webp', { repeat: [3, 6] }),
      roughnessMap: loadTex(TEX_V2, 'frosted_roughness.webp', { repeat: [3, 6] }),
    },
  };
}

/**
 * V8 TRUE Blender Cycles Path-Traced 360° HDR Office Environment IBL!
 *
 * Loads two 1024x512 RGBM HDR equirectangular probes path-traced directly inside our exact
 * 12x12 ft office (with the real Shinjuku skyline outside the panoramic window!), smoothly
 * crossfading Night <-> Day + twilight/storm shifts on the GPU and compiling into Three.js PMREM!
 * Falls back transparently to the procedural office box during the initial ~150ms load.
 */
const V4_IBL_BASE = new URL('../../assets/v4/', import.meta.url).href;

const IBL_BLEND_VS = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const IBL_BLEND_FS = /* glsl */ `
precision highp float;
in vec2 vUv;
uniform sampler2D uIblNight;
uniform sampler2D uIblGolden;
uniform sampler2D uIblDay;
uniform float uHasGolden;
uniform float uDayFactor;
uniform float uTwilight;
uniform float uCloudCover;
uniform float uLightning;
out vec4 fragColor;

vec3 decodeRGBM(vec4 c) {
  return (c.rgb * c.a) * 10.0;
}

void main() {
  vec3 nCol = decodeRGBM(texture(uIblNight, vUv));
  vec3 dCol = decodeRGBM(texture(uIblDay, vUv));
  // Modulate daylight exterior brightness during heavy overcast
  dCol *= mix(vec3(1.0), vec3(0.72, 0.78, 0.88), uCloudCover * 0.55);
  vec3 col = mix(nCol, dCol, uDayFactor);
  // V11 True Golden-Hour 360° Path-Traced HDR Probe!
  vec3 gCol = uHasGolden > 0.5
    ? decodeRGBM(texture(uIblGolden, vUv))
    : mix(nCol * 1.15, dCol * vec3(1.25, 0.74, 0.42), 0.52);
  col = mix(col, gCol, clamp(uTwilight * 0.88, 0.0, 1.0));
  // Storm lightning flash across upper hemisphere
  if (uLightning > 0.02) {
    col += vec3(0.9, 1.05, 1.45) * uLightning * smoothstep(0.35, 0.85, vUv.y) * 1.4;
  }
  fragColor = vec4(col, 1.0);
}
`;

// RGBM encodes the intensity multiplier in alpha. Both renderers decode
// these environment probes separately from the material mip filters.
function probeLoader(onLoad) {
  const loader = new THREE.TextureLoader();
  return (name) => {
    const t = loader.load(V4_IBL_BASE + name, onLoad);
    t.colorSpace = THREE.NoColorSpace;
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  };
}

export class DynamicOfficeIBL {
  constructor(renderer, prefix = 'ibl_office', hasGolden = true, rtW = 1024, rtH = 512) {
    this.renderer = renderer;
    this.hasGolden = hasGolden;
    // WebGPU filters the RGBM probes directly. Only allocate the GL filter on demand.
    this.pmrem = null;

    this.iblReadyCount = 0;
    this.neededCount = hasGolden ? 3 : 2;
    const loadIbl = probeLoader(() => {
      this.iblReadyCount++;
      if (this.iblReadyCount >= this.neededCount) this.lastKey = '';
    });
    this.iblNightTex = loadIbl(`${prefix}_night.webp`);
    this.iblDayTex = loadIbl(`${prefix}_day.webp`);
    this.iblGoldenTex = hasGolden ? loadIbl(`${prefix}_golden.webp`) : this.iblDayTex;

    // V11 High-Res Offscreen Linear HDR equirectangular blend target (1024x512!) -> PMREMGenerator!
    this.iblRT = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
    this.iblRT.texture.mapping = THREE.EquirectangularReflectionMapping;
    this.iblScene = new THREE.Scene();
    this.iblCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.iblUniforms = {
      uIblNight: { value: this.iblNightTex },
      uIblGolden: { value: this.iblGoldenTex },
      uIblDay: { value: this.iblDayTex },
      uHasGolden: { value: hasGolden ? 1.0 : 0.0 },
      uDayFactor: { value: 0.0 },
      uTwilight: { value: 0.0 },
      uCloudCover: { value: 0.2 },
      uLightning: { value: 0.0 },
    };
    this.iblScene.add(
      new THREE.Mesh(
        new THREE.PlaneGeometry(2, 2),
        new THREE.ShaderMaterial({
          vertexShader: IBL_BLEND_VS,
          fragmentShader: IBL_BLEND_FS,
          uniforms: this.iblUniforms,
          depthTest: false,
          depthWrite: false,
          glslVersion: THREE.GLSL3,
        })
      )
    );

    // Lightweight instant fallback box used only during first ~150ms before HDR probes finish decoding
    this.envScene = new THREE.Scene();
    this.roomMat = new THREE.MeshBasicMaterial({ color: 0x0b0d12, side: THREE.BackSide });
    this.envScene.add(new THREE.Mesh(new THREE.BoxGeometry(10, 8, 10), this.roomMat));
    this.winMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const winPanel = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 6.4), this.winMat);
    winPanel.position.set(0, 0.5, -4.9);
    this.envScene.add(winPanel);
    const hallPanel = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 6.8), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 2.05, 2.25) }));
    hallPanel.position.set(4.9, 0.3, 1.2);
    hallPanel.rotation.y = -Math.PI / 2;
    this.envScene.add(hallPanel);
    this.lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.95, 0.95) });
    const lampPanel = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.6), this.lampMat);
    lampPanel.position.set(-4.2, 2.6, 1.8);
    lampPanel.lookAt(0, 0, 0);
    this.envScene.add(lampPanel);

    this.currentRT = null;
    this.lastKey = '';
  }

  update(dayFactor, twilight, cloudCover, lightning = 0) {
    const useCyclesIbl = this.iblReadyCount >= this.neededCount;
    const key = `${useCyclesIbl ? 'C' : 'F'}_${Math.round(dayFactor * 16)}_${Math.round(twilight * 10)}_${Math.round(cloudCover * 8)}_${lightning > 0.1 ? 1 : 0}`;
    if (key === this.lastKey && this.currentRT) return this.currentRT.texture;
    this.lastKey = key;

    const generate = () => this.generate(useCyclesIbl, dayFactor, twilight, cloudCover, lightning);
    return this.instrumentation ? this.instrumentation.measure('pmremUpdates', generate, true) : generate();
  }

  generate(useCyclesIbl, dayFactor, twilight, cloudCover, lightning) {
    this.pmrem ??= new THREE.PMREMGenerator(this.renderer);
    let nextRT;
    if (useCyclesIbl) {
      this.iblUniforms.uDayFactor.value = dayFactor;
      this.iblUniforms.uTwilight.value = twilight;
      this.iblUniforms.uCloudCover.value = cloudCover;
      this.iblUniforms.uLightning.value = lightning;
      const prevTarget = this.renderer.getRenderTarget();
      this.renderer.setRenderTarget(this.iblRT);
      this.renderer.render(this.iblScene, this.iblCam);
      this.renderer.setRenderTarget(prevTarget);
      // The procedural cube and the panorama can have different dimensions.
      // Reuse the panorama target while turning the clock or changing weather.
      nextRT = this.pmrem.fromEquirectangular(this.iblRT.texture, this.panoramaTarget || null);
      this.panoramaTarget = nextRT;
    } else {
      const nightC = new THREE.Color(0.22, 0.28, 0.42);
      const dayC = new THREE.Color(2.5, 2.75, 3.25).lerp(new THREE.Color(1.4, 1.52, 1.72), cloudCover);
      const winC = nightC.clone().lerp(dayC, dayFactor).lerp(new THREE.Color(2.2, 1.12, 0.55), twilight * 0.72);
      this.winMat.color.copy(winC);
      this.roomMat.color.setRGB(0.032 + 0.068 * dayFactor, 0.035 + 0.074 * dayFactor, 0.044 + 0.088 * dayFactor);
      const lampScale = 1.0 - 0.55 * dayFactor;
      this.lampMat.color.setRGB(3.2 * lampScale, 1.95 * lampScale, 0.95 * lampScale);
      nextRT = this.pmrem.fromScene(this.envScene, 0.045);
    }

    if (this.currentRT && this.currentRT !== nextRT) this.currentRT.dispose();
    this.currentRT = nextRT;
    return this.currentRT.texture;
  }

  dispose() {
    if (this.currentRT) this.currentRT.dispose();
    this.iblRT.dispose();
    this.pmrem?.dispose();
  }
}
