/**
 * V3 Real CC0 Photogrammetry PBR Texture Library + Dynamic PMREM Office/City IBL Generator.
 *
 * Loads 1K–4K CC0 scanned photographic PBR sets (Poly Haven, Public Domain) from textures_v3/
 * alongside custom-baked real-title book spines, Resolute carved medallion, and city facades.
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

const TEX_V2 = new URL('../../assets/textures/', import.meta.url).href;
const TEX_V3 = new URL('../../assets/textures_v3/', import.meta.url).href;

export function createTextureLibrary(renderer, isMobile = false) {
  const loader = new THREE.TextureLoader();
  const maxAniso = Math.min(isMobile ? 4 : 8, renderer.capabilities.getMaxAnisotropy());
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

export class DynamicOfficeIBL {
  constructor(renderer, prefix = 'ibl_office', hasGolden = true, rtW = 1024, rtH = 512) {
    this.renderer = renderer;
    this.hasGolden = hasGolden;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileEquirectangularShader();

    // Load TRUE 360° Blender Cycles Path-Traced HDR IBL probes (2K Night + Golden Hour + Day!)
    const loader = new THREE.TextureLoader();
    this.iblReadyCount = 0;
    this.neededCount = hasGolden ? 3 : 2;
    const onIblLoad = () => {
      this.iblReadyCount++;
      if (this.iblReadyCount >= this.neededCount) this.lastKey = ''; // Force immediate PMREM upgrade!
    };
    const loadIbl = (name) => {
      const t = loader.load(V4_IBL_BASE + name, onIblLoad);
      t.colorSpace = THREE.NoColorSpace;
      t.minFilter = THREE.LinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.ClampToEdgeWrapping;
      return t;
    };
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
    this.pmrem.dispose();
  }
}
