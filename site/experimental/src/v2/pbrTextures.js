/**
 * High-Resolution Baked PBR Texture Loader + Dynamic PMREM Office/City IBL Generator.
 *
 * Loads 1K–2K seamlessly tileable WebP PBR texture sets relative to import.meta.url
 * (working identically on /experimental, /experimental/, and /Portfolio/experimental/).
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

const TEX_BASE = new URL('../../assets/textures/', import.meta.url).href;

export function createTextureLibrary(renderer) {
  const loader = new THREE.TextureLoader();
  const maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  const cache = new Map();

  function loadTex(filename, { srgb = false, repeat = [1, 1], clamp = false } = {}) {
    const key = `${filename}:${srgb}:${repeat[0]}x${repeat[1]}:${clamp}`;
    if (cache.has(key)) return cache.get(key);
    const tex = loader.load(TEX_BASE + filename);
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
    loadTex,
    carpet: {
      map: loadTex('carpet_albedo.webp', { srgb: true, repeat: [4.5, 4.5] }),
      normalMap: loadTex('carpet_normal.webp', { repeat: [4.5, 4.5] }),
      roughnessMap: loadTex('carpet_roughness.webp', { repeat: [4.5, 4.5] }),
    },
    granite: {
      map: loadTex('granite_albedo.webp', { srgb: true, repeat: [2, 2] }),
      normalMap: loadTex('granite_normal.webp', { repeat: [2, 2] }),
      roughnessMap: loadTex('granite_roughness.webp', { repeat: [2, 2] }),
    },
    wood: {
      map: loadTex('wood_albedo.webp', { srgb: true, repeat: [1.5, 1.5] }),
      normalMap: loadTex('wood_normal.webp', { repeat: [1.5, 1.5] }),
      roughnessMap: loadTex('wood_roughness.webp', { repeat: [1.5, 1.5] }),
    },
    resolutePanel: {
      map: loadTex('resolute_panel_albedo.webp', { srgb: true, clamp: true }),
      normalMap: loadTex('resolute_panel_normal.webp', { clamp: true }),
      roughnessMap: loadTex('resolute_panel_roughness.webp', { clamp: true }),
    },
    hemp: {
      map: loadTex('hemp_albedo.webp', { srgb: true, repeat: [1.4, 1.4] }),
      normalMap: loadTex('hemp_normal.webp', { repeat: [1.4, 1.4] }),
      roughnessMap: loadTex('hemp_roughness.webp', { repeat: [1.4, 1.4] }),
    },
    sand: {
      map: loadTex('sand_albedo.webp', { srgb: true, clamp: true }),
      normalMap: loadTex('sand_normal.webp', { clamp: true }),
      roughnessMap: loadTex('sand_roughness.webp', { clamp: true }),
    },
    books: {
      map: loadTex('books_albedo.webp', { srgb: true, clamp: true }),
      normalMap: loadTex('books_normal.webp', { clamp: true }),
      roughnessMap: loadTex('books_roughness.webp', { clamp: true }),
    },
    frosted: {
      normalMap: loadTex('frosted_normal.webp', { repeat: [3, 6] }),
      roughnessMap: loadTex('frosted_roughness.webp', { repeat: [3, 6] }),
    },
    bark: {
      map: loadTex('bark_albedo.webp', { srgb: true, repeat: [2, 4] }),
      normalMap: loadTex('bark_normal.webp', { repeat: [2, 4] }),
    },
    cushion: {
      map: loadTex('cushion_albedo.webp', { srgb: true, repeat: [2, 2] }),
      normalMap: loadTex('cushion_normal.webp', { repeat: [2, 2] }),
      roughnessMap: loadTex('cushion_roughness.webp', { repeat: [2, 2] }),
    },
    cityGlass: {
      map: loadTex('city_glass_albedo.webp', { srgb: true, repeat: [2.2, 4.5] }),
      normalMap: loadTex('city_glass_normal.webp', { repeat: [2.2, 4.5] }),
      roughnessMap: loadTex('city_glass_roughness.webp', { repeat: [2.2, 4.5] }),
      emissiveMap: loadTex('city_glass_emissive.webp', { srgb: true, repeat: [2.2, 4.5] }),
    },
    cityDeco: {
      map: loadTex('city_deco_albedo.webp', { srgb: true, repeat: [2.0, 4.0] }),
      normalMap: loadTex('city_deco_normal.webp', { repeat: [2.0, 4.0] }),
      emissiveMap: loadTex('city_deco_emissive.webp', { srgb: true, repeat: [2.0, 4.0] }),
    },
    cityBrutalist: {
      map: loadTex('city_brutalist_albedo.webp', { srgb: true, repeat: [2.0, 4.2] }),
      normalMap: loadTex('city_brutalist_normal.webp', { repeat: [2.0, 4.2] }),
      emissiveMap: loadTex('city_brutalist_emissive.webp', { srgb: true, repeat: [2.0, 4.2] }),
    },
    cityBrick: {
      map: loadTex('city_brick_albedo.webp', { srgb: true, repeat: [1.8, 2.2] }),
      normalMap: loadTex('city_brick_normal.webp', { repeat: [1.8, 2.2] }),
      emissiveMap: loadTex('city_brick_emissive.webp', { srgb: true, repeat: [1.8, 2.2] }),
    },
    streetAsphalt: {
      map: loadTex('street_asphalt_albedo.webp', { srgb: true, repeat: [10, 10] }),
      normalMap: loadTex('street_asphalt_normal.webp', { repeat: [10, 10] }),
      roughnessMap: loadTex('street_asphalt_roughness.webp', { repeat: [10, 10] }),
    },
  };
}

/**
 * Generates a physically accurate PMREM IBL environment cubemap matching our 10x10 ft office:
 *  - Front (-Z): panoramic city sky & weather luminance
 *  - Right (+X): permanently illuminated bright 4800K frosted hallway window panel
 *  - Upper-left: warm 2950K off-camera executive desk lamp
 *  - Rear-left: warm 2500K zen garden stone lantern glow
 *  - Floor/ceiling: dark matte corporate carpet & acoustic ceiling absorption
 */
export class DynamicOfficeIBL {
  constructor(renderer) {
    this.renderer = renderer;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileEquirectangularShader();

    this.envScene = new THREE.Scene();
    // Dark acoustic interior enclosure
    this.roomMat = new THREE.MeshBasicMaterial({ color: 0x0b0d12, side: THREE.BackSide });
    this.roomBox = new THREE.Mesh(new THREE.BoxGeometry(10, 8, 10), this.roomMat);
    this.envScene.add(this.roomBox);

    // Front panoramic window light panel (-Z)
    this.winMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.winPanel = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 6.2), this.winMat);
    this.winPanel.position.set(0, 0.5, -4.9);
    this.envScene.add(this.winPanel);

    // Permanently lit bright 4800K frosted hallway window panel (+X)
    this.hallMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.55, 2.75) });
    this.hallPanel = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 6.8), this.hallMat);
    this.hallPanel.position.set(4.9, 0.3, 1.2);
    this.hallPanel.rotation.y = -Math.PI / 2;
    this.envScene.add(this.hallPanel);

    // Off-camera warm tungsten desk lamp softbox (upper-left-front)
    this.lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 2.2, 1.05) });
    this.lampPanel = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.6), this.lampMat);
    this.lampPanel.position.set(-4.2, 2.6, 1.8);
    this.lampPanel.lookAt(0, 0, 0);
    this.envScene.add(this.lampPanel);

    // Subtle electric-blue dais strip reflection from below
    this.blueMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.18, 0.95, 2.0) });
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

    // Interpolate exterior window radiance across night / twilight / clear day / overcast
    const nightC = new THREE.Color(0.16, 0.22, 0.36);
    const dayClear = new THREE.Color(2.6, 2.85, 3.35);
    const dayOvercast = new THREE.Color(1.45, 1.58, 1.78);
    const dayC = dayClear.clone().lerp(dayOvercast, cloudCover);
    const twiC = new THREE.Color(2.2, 1.15, 0.58);

    const winC = nightC.clone().lerp(dayC, dayFactor).lerp(twiC, twilight * 0.72);
    if (lightning > 0.05) {
      winC.add(new THREE.Color(3.2 * lightning, 3.6 * lightning, 4.4 * lightning));
    }
    this.winMat.color.copy(winC);

    // Subtle interior ambient bounce lift during daytime
    this.roomMat.color.setRGB(
      0.03 + 0.065 * dayFactor,
      0.033 + 0.072 * dayFactor,
      0.042 + 0.085 * dayFactor
    );

    // Warm desk lamp is prominent at night/dusk, softer during bright afternoon
    const lampScale = 1.0 - 0.55 * dayFactor;
    this.lampMat.color.setRGB(3.6 * lampScale, 2.2 * lampScale, 1.05 * lampScale);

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
