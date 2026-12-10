/**
 * V3 Real CC0 Photogrammetry PBR Texture Library + Dynamic PMREM Office/City IBL Generator.
 *
 * Loads 1K–4K CC0 scanned photographic PBR sets (Poly Haven, Public Domain) from textures_v3/
 * alongside custom-baked real-title book spines, Resolute carved medallion, and city facades.
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

const TEX_V2 = new URL('../../assets/textures/', import.meta.url).href;
const TEX_V3 = new URL('../../assets/textures_v3/', import.meta.url).href;

export function createTextureLibrary(renderer) {
  const loader = new THREE.TextureLoader();
  const maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  const cache = new Map();

  function loadTex(base, filename, { srgb = false, repeat = [1, 1], clamp = false } = {}) {
    const key = `${base}${filename}:${srgb}:${repeat[0]}x${repeat[1]}:${clamp}`;
    if (cache.has(key)) return cache.get(key);
    const tex = loader.load(base + filename);
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
    tex.anisotropy = maxAniso;
    tex.needsUpdate = true;
    cache.set(key, tex);
    return tex;
  }

  return {
    // --- REAL CC0 SCANNED PHOTOGRAMMETRY PBR MATERIALS (textures_v3/) ---
    carpet: {
      map: loadTex(TEX_V3, 'carpet_albedo.webp', { srgb: true, repeat: [5.5, 5.5] }),
      normalMap: loadTex(TEX_V3, 'carpet_normal.webp', { repeat: [5.5, 5.5] }),
      roughnessMap: loadTex(TEX_V3, 'carpet_roughness.webp', { repeat: [5.5, 5.5] }),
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
    wall: {
      map: loadTex(TEX_V3, 'wall_albedo.webp', { srgb: true, repeat: [3.0, 2.5] }),
      normalMap: loadTex(TEX_V3, 'wall_normal.webp', { repeat: [3.0, 2.5] }),
      roughnessMap: loadTex(TEX_V3, 'wall_roughness.webp', { repeat: [3.0, 2.5] }),
    },
    hemp: {
      map: loadTex(TEX_V3, 'hemp_albedo.webp', { srgb: true, repeat: [2.0, 2.0] }),
      normalMap: loadTex(TEX_V3, 'hemp_normal.webp', { repeat: [2.0, 2.0] }),
      roughnessMap: loadTex(TEX_V3, 'hemp_roughness.webp', { repeat: [2.0, 2.0] }),
    },
    sand: {
      map: loadTex(TEX_V3, 'sand_albedo.webp', { srgb: true, clamp: true }),
      normalMap: loadTex(TEX_V3, 'sand_normal.webp', { clamp: true }),
      roughnessMap: loadTex(TEX_V2, 'sand_roughness.webp', { clamp: true }),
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
    streetAsphalt: {
      map: loadTex(TEX_V3, 'asphalt_albedo.webp', { srgb: true, repeat: [14, 14] }),
      normalMap: loadTex(TEX_V3, 'asphalt_normal.webp', { repeat: [14, 14] }),
      roughnessMap: loadTex(TEX_V3, 'asphalt_roughness.webp', { repeat: [14, 14] }),
    },
    bonsaiNeedles: loadTex(TEX_V3, 'bonsai_needles.webp', { srgb: true, clamp: true }),

    // --- REAL 4K/2K CC0 PHOTOGRAPHED CITY & SKY PANORAMAS ---
    panos: {
      cityNight: loadTex(TEX_V3, 'pano_city_night.webp', { srgb: true, clamp: false }),
      dusk: loadTex(TEX_V3, 'pano_dusk.webp', { srgb: true, clamp: false }),
      dayClear: loadTex(TEX_V3, 'pano_day_clear.webp', { srgb: true, clamp: false }),
      dayOvercast: loadTex(TEX_V3, 'pano_day_overcast.webp', { srgb: true, clamp: false }),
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
    cityGlass: {
      map: loadTex(TEX_V2, 'city_glass_albedo.webp', { srgb: true, repeat: [2.2, 4.5] }),
      normalMap: loadTex(TEX_V2, 'city_glass_normal.webp', { repeat: [2.2, 4.5] }),
      roughnessMap: loadTex(TEX_V2, 'city_glass_roughness.webp', { repeat: [2.2, 4.5] }),
      emissiveMap: loadTex(TEX_V2, 'city_glass_emissive.webp', { srgb: true, repeat: [2.2, 4.5] }),
    },
    cityDeco: {
      map: loadTex(TEX_V2, 'city_deco_albedo.webp', { srgb: true, repeat: [2.0, 4.0] }),
      normalMap: loadTex(TEX_V2, 'city_deco_normal.webp', { repeat: [2.0, 4.0] }),
      emissiveMap: loadTex(TEX_V2, 'city_deco_emissive.webp', { srgb: true, repeat: [2.0, 4.0] }),
    },
    cityBrutalist: {
      map: loadTex(TEX_V2, 'city_brutalist_albedo.webp', { srgb: true, repeat: [2.0, 4.2] }),
      normalMap: loadTex(TEX_V2, 'city_brutalist_normal.webp', { repeat: [2.0, 4.2] }),
      emissiveMap: loadTex(TEX_V2, 'city_brutalist_emissive.webp', { srgb: true, repeat: [2.0, 4.2] }),
    },
    cityBrick: {
      map: loadTex(TEX_V2, 'city_brick_albedo.webp', { srgb: true, repeat: [1.8, 2.2] }),
      normalMap: loadTex(TEX_V2, 'city_brick_normal.webp', { repeat: [1.8, 2.2] }),
      emissiveMap: loadTex(TEX_V2, 'city_brick_emissive.webp', { srgb: true, repeat: [1.8, 2.2] }),
    },
  };
}

/**
 * Generates a physically grounded PMREM IBL environment cubemap combining the enclosed 10x10
 * office light sources (4800K frosted hallway glass, warm 2950K desk lamp, dark carpet bounce,
 * warm stone lantern) with the panoramic high-rise city/sky luminance.
 */
export class DynamicOfficeIBL {
  constructor(renderer) {
    this.renderer = renderer;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileEquirectangularShader();

    this.envScene = new THREE.Scene();
    this.roomMat = new THREE.MeshBasicMaterial({ color: 0x0b0d12, side: THREE.BackSide });
    this.roomBox = new THREE.Mesh(new THREE.BoxGeometry(10, 8, 10), this.roomMat);
    this.envScene.add(this.roomBox);

    // Front panoramic window light panel (-Z)
    this.winMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.winPanel = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 6.4), this.winMat);
    this.winPanel.position.set(0, 0.5, -4.9);
    this.envScene.add(this.winPanel);

    // Permanently illuminated creamy 4800K frosted hallway window panel (+X)
    this.hallMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 2.05, 2.25) });
    this.hallPanel = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 6.8), this.hallMat);
    this.hallPanel.position.set(4.9, 0.3, 1.2);
    this.hallPanel.rotation.y = -Math.PI / 2;
    this.envScene.add(this.hallPanel);

    // Off-camera warm 2950K executive desk lamp softbox (upper-left-front)
    this.lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.95, 0.95) });
    this.lampPanel = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.6), this.lampMat);
    this.lampPanel.position.set(-4.2, 2.6, 1.8);
    this.lampPanel.lookAt(0, 0, 0);
    this.envScene.add(this.lampPanel);

    // Subtle warm ceiling bounce & electric-blue dais strip reflection
    this.blueMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.14, 0.80, 1.75) });
    this.bluePanel = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.15, 32), this.blueMat);
    this.bluePanel.position.set(0, -3.2, -0.5);
    this.bluePanel.rotation.x = -Math.PI / 2;
    this.envScene.add(this.bluePanel);

    this.currentRT = null;
    this.lastKey = '';
  }

  update(dayFactor, twilight, cloudCover, lightning = 0) {
    const key = `${Math.round(dayFactor * 14)}_${Math.round(twilight * 10)}_${Math.round(cloudCover * 8)}_${lightning > 0.1 ? 1 : 0}`;
    if (key === this.lastKey && this.currentRT) return this.currentRT.texture;
    this.lastKey = key;

    const nightC = new THREE.Color(0.22, 0.28, 0.42);
    const dayClear = new THREE.Color(2.5, 2.75, 3.25);
    const dayOvercast = new THREE.Color(1.4, 1.52, 1.72);
    const dayC = dayClear.clone().lerp(dayOvercast, cloudCover);
    const twiC = new THREE.Color(2.2, 1.12, 0.55);

    const winC = nightC.clone().lerp(dayC, dayFactor).lerp(twiC, twilight * 0.72);
    if (lightning > 0.05) {
      winC.add(new THREE.Color(3.0 * lightning, 3.4 * lightning, 4.2 * lightning));
    }
    this.winMat.color.copy(winC);

    this.roomMat.color.setRGB(
      0.032 + 0.068 * dayFactor,
      0.035 + 0.074 * dayFactor,
      0.044 + 0.088 * dayFactor
    );

    const lampScale = 1.0 - 0.55 * dayFactor;
    this.lampMat.color.setRGB(3.2 * lampScale, 1.95 * lampScale, 0.95 * lampScale);

    const nextRT = this.pmrem.fromScene(this.envScene, 0.045);
    if (this.currentRT) this.currentRT.dispose();
    this.currentRT = nextRT;
    return this.currentRT.texture;
  }

  dispose() {
    if (this.currentRT) this.currentRT.dispose();
    this.pmrem.dispose();
  }
}
