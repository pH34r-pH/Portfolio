/**
 * V4 Blender Cycles Path-Traced 12x12 ft Executive Sanctuary Loader.
 *
 * Loads `room_v4.glb` (built & cloth-simulated in Blender 4.2.9 LTS with Poly Haven CC0 models
 * and architectural hardware) and injects our 2048x2048 8-bounce Cycles RGBM HDR Dual Lightmaps
 * (Night + Day) directly into Three.js's PBR `reflectedLight.indirectDiffuse` channel!
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { GLTFLoader } from '../../../assets/vendor/three@0.186.1/GLTFLoader.js';

const V4_BASE = new URL('../../assets/v4/', import.meta.url).href;
const RGBM_MAX_RANGE = 6.0;

function loadRgbmlightmap(loader, filename) {
  const tex = loader.load(V4_BASE + filename);
  tex.colorSpace = THREE.NoColorSpace; // Linear RGBM data — NEVER sRGB decode!
  tex.flipY = false; // Matches glTF TEXCOORD_1 orientation directly!
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createFrostedHallwayTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 1024;
  const ctx = c.getContext('2d');

  // Bright cool-neutral corporate hallway backlight gradient (4800K architectural troffers)
  const bg = ctx.createLinearGradient(0, 0, 0, 1024);
  bg.addColorStop(0.0, '#f4f8ff');
  bg.addColorStop(0.16, '#e8f0fc');
  bg.addColorStop(0.45, '#d6e2f2');
  bg.addColorStop(0.78, '#bccad9');
  bg.addColorStop(1.0, '#8d9aab');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 1024);

  // Softly diffused overhead hallway linear LED troffer panels seen through acid-etched glass
  ctx.save();
  ctx.filter = 'blur(26px)';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.fillRect(65, 24, 382, 82);
  ctx.fillStyle = 'rgba(245, 250, 255, 0.55)';
  ctx.fillRect(110, 165, 292, 56);

  // Subtle blurred architectural corridor depth: distant dark wood/slate hallway wall & door silhouette
  ctx.fillStyle = 'rgba(72, 86, 106, 0.26)';
  ctx.fillRect(0, 290, 92, 734);
  ctx.fillRect(428, 310, 84, 714);
  ctx.fillStyle = 'rgba(54, 66, 82, 0.22)';
  ctx.fillRect(175, 420, 162, 604);
  // Subtle blurred corridor baseboard shadow
  ctx.fillStyle = 'rgba(32, 38, 48, 0.42)';
  ctx.fillRect(0, 935, 512, 89);
  ctx.restore();

  // Subtle crisp architectural horizontal frosted transom seam line (modern glass partition joint)
  ctx.fillStyle = 'rgba(92, 106, 124, 0.28)';
  ctx.fillRect(0, 248, 512, 3);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.fillRect(0, 251, 512, 2);

  // Fine acid-etched sandblasted glass micro-grain
  const img = ctx.getImageData(0, 0, 512, 1024);
  const d = img.data;
  let s = 13379;
  for (let i = 0; i < d.length; i += 4) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const n = ((s >>> 24) / 255 - 0.5) * 14;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Patches any MeshStandardMaterial / MeshPhysicalMaterial from room_v4.glb so its diffuse
 * indirect illumination is driven by our 8-bounce Cycles Dual RGBM HDR Lightmaps on UV1,
 * while refining key architectural textiles/stones/glass for maximum close-up realism!
 */
function patchCyclesLightmapMaterial(mat, lmNightTex, lmDayTex, sharedUniforms, textures, frostedHallTex) {
  if (!mat || mat.userData._v4Patched) return;
  mat.userData._v4Patched = true;

  const name = mat.name || '';

  // Frosted 1/3-width permanently illuminated corporate hallway glass: real blurred corridor depth!
  if (name.includes('FrostedHall')) {
    mat.color.set('#dce8f8');
    mat.map = frostedHallTex;
    mat.emissive.set('#eaf2ff');
    mat.emissiveMap = frostedHallTex;
    mat.emissiveIntensity = 1.48;
    mat.roughness = 0.30;
    mat.metalness = 0.02;
    if (textures?.frosted?.normalMap) {
      mat.normalMap = textures.frosted.normalMap;
      mat.normalScale = new THREE.Vector2(0.32, 0.32);
    }
    mat.needsUpdate = true;
    return;
  }

  // Keep other pure emissive elements crisp
  const isPureEmissive =
    name.includes('LanternWashi') ||
    name.includes('ShelfLED') ||
    name.includes('CanGlow');
  if (isPureEmissive) return;

  // Per-material tactile refinements over Cycles GI
  let lmFloor = 0.0;
  let lmMul = 1.0;

  if (name.includes('Carpet')) {
    // Rich charcoal-black subtle-texture medium-low-pile corporate carpet
    // Override Blender's white KHR_materials_sheen tint which otherwise washes dark carpet out to pale grey!
    mat.color.set('#383c44');
    mat.roughness = 0.94;
    mat.metalness = 0.0;
    mat.envMapIntensity = 0.22;
    if ('sheen' in mat) {
      mat.sheen = 0.12;
      mat.sheenRoughness = 0.88;
      if (mat.sheenColor) mat.sheenColor.set('#1e222b');
    }
    if (textures?.carpet) {
      mat.map = textures.carpet.map;
      mat.normalMap = textures.carpet.normalMap;
      mat.roughnessMap = textures.carpet.roughnessMap;
      mat.normalScale = new THREE.Vector2(1.1, 1.1);
    }
    lmMul = 0.92;
  } else if (name.includes('KotatsuQuilt')) {
    // Plush dark slate-indigo quilted kotatsu blanket with tactile weave (dark tinted sheen!)
    mat.color.set('#3c4558');
    mat.roughness = 0.93;
    mat.envMapIntensity = 0.26;
    if ('sheen' in mat) {
      mat.sheen = 0.26;
      mat.sheenRoughness = 0.80;
      if (mat.sheenColor) mat.sheenColor.set('#2b364d');
    }
    if (textures?.cushion) {
      mat.map = textures.cushion.map;
      mat.normalMap = textures.cushion.normalMap;
      mat.roughnessMap = textures.cushion.roughnessMap;
      mat.normalScale = new THREE.Vector2(0.95, 0.95);
    }
    lmFloor = 0.10;
    lmMul = 0.88;
  } else if (name.includes('Cushion')) {
    // Tufted charcoal-indigo woven zabuton cushions (dark tinted sheen!)
    mat.color.set('#444c5e');
    mat.roughness = 0.90;
    mat.envMapIntensity = 0.28;
    if ('sheen' in mat) {
      mat.sheen = 0.24;
      mat.sheenRoughness = 0.80;
      if (mat.sheenColor) mat.sheenColor.set('#313a4f');
    }
    if (textures?.cushion) {
      mat.map = textures.cushion.map;
      mat.normalMap = textures.cushion.normalMap;
      mat.roughnessMap = textures.cushion.roughnessMap;
      mat.normalScale = new THREE.Vector2(0.85, 0.85);
    }
    lmMul = 0.92;
  } else if (name.includes('ZenSand')) {
    // Crisp Shirakawa raked white-grey Kyoto sand — lift UV-margin floor so edges stay clean!
    mat.color.set('#d5d0c6');
    mat.roughness = 0.90;
    mat.envMapIntensity = 0.22;
    if (textures?.sand) {
      mat.map = textures.sand.map;
      mat.normalMap = textures.sand.normalMap;
      mat.roughnessMap = textures.sand.roughnessMap;
      mat.normalScale = new THREE.Vector2(1.4, 1.4);
    }
    lmFloor = 0.22;
    lmMul = 0.82;
  } else if (name.includes('VolcanicRock') || name.includes('LanternStone')) {
    // Weathered Kyoto dark basalt rock & carved stone lantern catching golden firebox glow
    mat.color.set(name.includes('LanternStone') ? '#4a4f59' : '#3e434c');
    mat.roughness = 0.78;
    mat.envMapIntensity = 0.42;
    if (textures?.granite) {
      mat.normalMap = textures.granite.normalMap;
      mat.roughnessMap = textures.granite.roughnessMap;
      mat.normalScale = new THREE.Vector2(1.0, 1.0);
    }
    lmFloor = 0.10;
  } else if (name === 'Mat_GraniteTop' || name === 'Mat_Granite') {
    // Deep honed dark basalt granite Resolute desktop with REAL-TIME PLANAR MIRROR REFLECTIONS!
    mat.color.set('#30353d');
    mat.roughness = name === 'Mat_GraniteTop' ? 0.30 : 0.42;
    mat.metalness = 0.04;
    mat.envMapIntensity = name === 'Mat_GraniteTop' ? 0.24 : 0.42;
    if ('clearcoat' in mat) {
      mat.clearcoat = name === 'Mat_GraniteTop' ? 0.06 : 0.04;
      mat.clearcoatRoughness = 0.26;
    }
    if (textures?.granite?.normalMap) {
      mat.normalMap = textures.granite.normalMap;
      mat.normalScale = new THREE.Vector2(0.30, 0.30);
    }
    lmMul = 0.86;
  } else if (name === 'Mat_Walnut' || name === 'Mat_WalnutDark') {
    // V6/V7 Hand-rubbed distressed satin-lacquer espresso walnut patina
    mat.roughness = name === 'Mat_WalnutDark' ? 0.44 : 0.48;
    mat.envMapIntensity = 0.46;
    if ('clearcoat' in mat) {
      mat.clearcoat = 0.12;
      mat.clearcoatRoughness = 0.38;
    }
    if (textures?.wood) {
      mat.normalMap = textures.wood.normalMap;
      mat.roughnessMap = textures.wood.roughnessMap;
      mat.normalScale = new THREE.Vector2(0.32, 0.32);
    }
  } else if (name.includes('BooksSpine')) {
    // V7 Matte cloth & paper bookbindings: prevent artificial plastic specular on overlapped bookcase faces!
    mat.roughness = 0.84;
    mat.metalness = 0.0;
    mat.envMapIntensity = 0.14;
    if ('clearcoat' in mat) mat.clearcoat = 0.0;
    lmMul = 0.96;
  } else if (name.includes('RedwoodBark')) {
    // V8 Coast Redwood (Sequoia sempervirens) deeply furrowed fibrous cinnamon-red bark (1K embedded PBR!)
    mat.roughness = 0.92;
    mat.metalness = 0.0;
    mat.envMapIntensity = 0.22;
    mat.normalScale = new THREE.Vector2(1.35, 1.35);
    lmFloor = 0.06;
  } else if (name.includes('GreySlate')) {
    // V8 Natural cleft dark grey slate slab with mineral cleavage planes (1K embedded PBR!)
    mat.roughness = 0.70;
    mat.metalness = 0.05;
    mat.envMapIntensity = 0.44;
    mat.normalScale = new THREE.Vector2(1.15, 1.15);
    lmFloor = 0.07;
  } else if (name.includes('Moss')) {
    // V8 Velvety Kyoto cushion moss (1K embedded PBR + soft dark olive velvet sheen!)
    mat.roughness = 0.96;
    mat.metalness = 0.0;
    mat.envMapIntensity = 0.16;
    mat.normalScale = new THREE.Vector2(1.25, 1.25);
    if ('sheen' in mat) {
      mat.sheen = 0.34;
      mat.sheenRoughness = 0.85;
      if (mat.sheenColor) mat.sheenColor.set('#2c441e');
    }
    lmFloor = 0.08;
  } else if (name.includes('BonsaiNeedles')) {
    // V8 Pacific Bonsai Museum flat two-ranked feathery Sequoia frond sprays
    mat.roughness = 0.72;
    mat.metalness = 0.0;
    mat.envMapIntensity = 0.28;
    mat.normalScale = new THREE.Vector2(1.05, 1.05);
    lmFloor = 0.10;
  } else if (name.includes('WallPlaster') || name.includes('Ceiling')) {
    mat.roughness = 0.91;
    mat.metalness = 0.0;
    mat.envMapIntensity = 0.34;
  } else {
    mat.envMapIntensity = mat.metalness > 0.5 ? 1.18 : 0.58;
  }

  const isPlanarReflectDesk = name === 'Mat_GraniteTop';
  const isWalnutPatina = name === 'Mat_Walnut' || name === 'Mat_WalnutDark';
  const isWallPlaster = name.includes('WallPlaster') || name.includes('Ceiling');
  const isCarpetNap = name.includes('Carpet');
  const isBrushedMetal = name.includes('Stainless') || name.includes('Aluminum') || name.includes('FrameMetal') || name.includes('Brass') || name.includes('Titanium');
  const isRedwoodFoliage = name.includes('BonsaiNeedles');
  const needsWorldPos = isPlanarReflectDesk || isWalnutPatina || isWallPlaster || isCarpetNap || isBrushedMetal || isRedwoodFoliage;
  const isCavityOccluded =
    name.includes('BooksSpine') ||
    isWalnutPatina ||
    name.includes('Cushion') ||
    name.includes('KotatsuQuilt') ||
    isCarpetNap ||
    name.includes('RedwoodBark') ||
    name.includes('GreySlate') ||
    name.includes('Moss') ||
    name.includes('VolcanicRock') ||
    name.includes('LanternStone');
  const isBookMat = name.includes('BooksSpine');

  if (isRedwoodFoliage) {
    mat.side = THREE.DoubleSide;
    mat.alphaTest = 0.34;
    mat.transparent = false;
  }

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uLmNight = { value: lmNightTex };
    shader.uniforms.uLmDay = { value: lmDayTex };
    shader.uniforms.uCyclesDay = sharedUniforms.uCyclesDay;
    shader.uniforms.uCyclesTwilight = sharedUniforms.uCyclesTwilight;
    shader.uniforms.uCyclesLightning = sharedUniforms.uCyclesLightning;
    shader.uniforms.uCyclesIntensity = sharedUniforms.uCyclesIntensity;
    shader.uniforms.uLmFloor = { value: lmFloor };
    shader.uniforms.uLmMul = { value: lmMul };
    if (isPlanarReflectDesk) {
      shader.uniforms.uDeskReflectTex = sharedUniforms.uDeskReflectTex;
      shader.uniforms.uReflectVP = sharedUniforms.uReflectVP;
      shader.uniforms.uReflectEnabled = sharedUniforms.uReflectEnabled;
      shader.uniforms.uHeroPos = sharedUniforms.uHeroPos;
      shader.uniforms.uHeroShadowStrength = sharedUniforms.uHeroShadowStrength;
      shader.uniforms.uHeroShadowRadius = sharedUniforms.uHeroShadowRadius;
    }

    // Pass TEXCOORD_1 (Three.js r186 names UV1 attribute `uv1`) from vertex to fragment
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec2 uv1;
        varying vec2 vCyclesLmUv;
        ${needsWorldPos ? 'varying vec3 vDeskWorldPos; varying vec3 vDeskWorldNorm;' : ''}`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vCyclesLmUv = uv1;
        ${needsWorldPos ? 'vDeskWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vDeskWorldNorm = normalize(mat3(modelMatrix) * objectNormal);' : ''}`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uLmNight;
        uniform sampler2D uLmDay;
        uniform float uCyclesDay;
        uniform float uCyclesTwilight;
        uniform float uCyclesLightning;
        uniform float uCyclesIntensity;
        uniform float uLmFloor;
        uniform float uLmMul;
        varying vec2 vCyclesLmUv;
        ${needsWorldPos ? `
        varying vec3 vDeskWorldPos;
        varying vec3 vDeskWorldNorm;

        float deskNoise(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float deskSmoothNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(deskNoise(i), deskNoise(i + vec2(1.0, 0.0)), f.x),
            mix(deskNoise(i + vec2(0.0, 1.0)), deskNoise(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }` : ''}
        ${isPlanarReflectDesk ? `
        uniform sampler2D uDeskReflectTex;
        uniform mat4 uReflectVP;
        uniform float uReflectEnabled;
        uniform vec3 uHeroPos;
        uniform float uHeroShadowStrength;
        uniform float uHeroShadowRadius;` : ''}

        vec3 decodeRGBM(vec4 c) {
          return (c.rgb * c.a) * ${RGBM_MAX_RANGE.toFixed(1)};
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        ${isWalnutPatina ? `
        // V8 Hand-rubbed satin lacquer & open-pore wood grain roughness breakup on espresso walnut!
        float woodWear = deskSmoothNoise(vDeskWorldPos.xy * 11.0 + vDeskWorldPos.zy * 9.0) * 0.58
                       + deskSmoothNoise(vDeskWorldPos.xy * 34.0 - vDeskWorldPos.zy * 28.0) * 0.28
                       + deskSmoothNoise(vDeskWorldPos.xz * 82.0 + vDeskWorldPos.yy * 18.0) * 0.14;
        roughnessFactor = clamp(roughnessFactor * mix(0.70, 1.32, woodWear), 0.16, 0.92);` : ''}
        ${isWallPlaster ? `
        // V8 Architectural hand-rolled matte gypsum paint sheen variation + roller stipple breakup!
        float wallMacro = deskSmoothNoise(vDeskWorldPos.xy * 2.4 + vDeskWorldPos.zy * 2.4) * 0.65
                        + deskSmoothNoise(vDeskWorldPos.xy * 14.0 - vDeskWorldPos.zy * 12.0) * 0.35;
        float wallMicro = deskSmoothNoise(vDeskWorldPos.xy * 95.0 + vDeskWorldPos.zy * 95.0);
        roughnessFactor = clamp(mix(0.80, 0.97, wallMacro * 0.72 + wallMicro * 0.28), 0.76, 0.98);` : ''}
        ${isCarpetNap ? `
        // V8 Directional corporate carpet vacuum-track pile nap sheen & micro-loop depth!
        float vacBand = 0.5 + 0.5 * sin(vDeskWorldPos.x * 7.8 + deskSmoothNoise(vDeskWorldPos.xz * 2.2) * 1.1);
        float pileMic = deskSmoothNoise(vDeskWorldPos.xz * 140.0);
        roughnessFactor = clamp(mix(0.84, 0.98, vacBand * 0.55 + pileMic * 0.45), 0.80, 0.99);
        diffuseColor.rgb *= mix(0.93, 1.07, vacBand);` : ''}
        ${isBrushedMetal ? `
        // V8 Fine anisotropic-style linear brushed metal grain + subtle hand-patina roughness variation!
        float brushGrain = deskSmoothNoise(vec2(vDeskWorldPos.x * 160.0 + vDeskWorldPos.z * 160.0, vDeskWorldPos.y * 14.0)) * 0.60
                         + deskSmoothNoise(vDeskWorldPos.xy * 9.0 + vDeskWorldPos.zy * 9.0) * 0.40;
        roughnessFactor = clamp(roughnessFactor * mix(0.72, 1.38, brushGrain), 0.12, 0.78);` : ''}`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        vec3 lmN = decodeRGBM(texture2D(uLmNight, vCyclesLmUv));
        vec3 lmD = decodeRGBM(texture2D(uLmDay, vCyclesLmUv));
        vec3 cyclesIrrad = mix(lmN, lmD, uCyclesDay);
        // Optional soft floor clamp eliminates dark UV-seam margin shadows on bright raked sand/cloth
        cyclesIrrad = max(cyclesIrrad, vec3(uLmFloor));
        // Subtle warm golden-hour tint during dawn/dusk + storm lightning flash lift
        vec3 twiTint = mix(vec3(1.0), vec3(1.16, 0.90, 0.72), uCyclesTwilight * 0.65);
        cyclesIrrad = cyclesIrrad * twiTint + vec3(0.32, 0.42, 0.62) * uCyclesLightning * 0.45;
        // True 8-bounce Cycles Path-Traced Global Illumination replaces flat ambient!
        reflectedLight.indirectDiffuse = cyclesIrrad * diffuseColor.rgb * uCyclesIntensity * uLmMul;
        ${isRedwoodFoliage ? `
        // V8 Translucent Botanical Leaf Subsurface Scattering (living Sequoia needles glowing in window/lamp backlight!)
        vec3 leafV = normalize(cameraPosition - vDeskWorldPos);
        vec3 winLDir = normalize(vec3(0.10, 0.42, -1.0));
        vec3 lampLDir = normalize(vec3(-1.02, 1.18, -0.22) - vDeskWorldPos);
        float winSSS = pow(clamp(dot(leafV, -winLDir), 0.0, 1.0), 2.2) * (0.28 + 0.95 * uCyclesDay);
        float lampSSS = pow(clamp(dot(leafV, -lampLDir), 0.0, 1.0), 2.4) * mix(0.55, 0.18, uCyclesDay);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.52, 0.92, 0.28) * (winSSS * 0.36 + lampSSS * 0.28);` : ''}
        ${isCavityOccluded ? `
        // V7 Cycles Cavity & Shadow Specular Occlusion:
        // Recessed bookcase faces, overlapped book sides, under-shelf cavities, and shaded wood
        // crevices where Cycles GI is dark must NOT catch unoccluded direct or IBL specular glare!
        float cyclesLum = dot(cyclesIrrad, vec3(0.2126, 0.7152, 0.0722));
        float cyclesVis = smoothstep(0.014, 0.24, cyclesLum);
        reflectedLight.directSpecular *= mix(${isBookMat ? '0.02' : '0.08'}, ${isBookMat ? '0.32' : '1.0'}, cyclesVis);
        reflectedLight.indirectSpecular *= mix(${isBookMat ? '0.04' : '0.12'}, ${isBookMat ? '0.45' : '1.0'}, cyclesVis);
        reflectedLight.directDiffuse *= mix(${isBookMat ? '0.12' : '0.26'}, 1.0, cyclesVis);` : ''}
        ${isPlanarReflectDesk ? `
        // V6 Dynamic Soft Area-Shadow GI Coupling directly beneath the active floating hero!
        float heroGiOcc = 1.0;
        if (uHeroShadowStrength > 0.01 && vDeskWorldNorm.y > 0.78) {
          // Shift soft ambient penumbra subtly away from dominant window (-Z) & lamp (-X) light!
          vec2 shadowShift = mix(vec2(0.055, 0.035), vec2(-0.025, 0.075), uCyclesDay);
          vec2 hd = (vDeskWorldPos.xz - (uHeroPos.xz + shadowShift)) / max(uHeroShadowRadius, 0.08);
          float r2 = dot(hd, hd);
          float softPenumbra = exp(-r2 * 1.45) * 0.72 + exp(-r2 * 4.8) * 0.28;
          heroGiOcc = 1.0 - clamp(softPenumbra * uHeroShadowStrength * 0.64, 0.0, 0.72);
          reflectedLight.indirectDiffuse *= heroGiOcc;
        }
        // V5 Real-Time Honed Basalt Planar Mirror Reflection (with stone-vein & subtle patina roughness breakup!)
        if (uReflectEnabled > 0.5 && vDeskWorldNorm.y > 0.78) {
          vec4 rClip = uReflectVP * vec4(vDeskWorldPos, 1.0);
          if (rClip.w > 0.01) {
            vec2 rUv = (rClip.xy / rClip.w) * 0.5 + 0.5;
            if (rUv.x > 0.005 && rUv.x < 0.995 && rUv.y > 0.005 && rUv.y < 0.995) {
              // Subtle natural honed-basalt mineral micro-veining & hand-patina roughness variation
              float patina = deskSmoothNoise(vDeskWorldPos.xz * 7.5) * 0.6 + deskSmoothNoise(vDeskWorldPos.xz * 23.0) * 0.4;
              vec2 microDistort = (vec2(deskSmoothNoise(vDeskWorldPos.xz * 38.0), deskSmoothNoise(vDeskWorldPos.xz * 38.0 + 13.7)) - 0.5) * 0.0045;
              float blurRad = mix(0.0042, 0.0115, patina);
              vec2 baseUv = clamp(rUv + microDistort, vec2(0.006), vec2(0.994));
              // 9-tap soft honed-stone reflection blur (crisp near objects, silky diffused for distant skyline!)
              vec3 reflCol = texture2D(uDeskReflectTex, baseUv).rgb * 0.24;
              reflCol += texture2D(uDeskReflectTex, clamp(baseUv + vec2( blurRad, 0.0), 0.004, 0.996)).rgb * 0.11;
              reflCol += texture2D(uDeskReflectTex, clamp(baseUv + vec2(-blurRad, 0.0), 0.004, 0.996)).rgb * 0.11;
              reflCol += texture2D(uDeskReflectTex, clamp(baseUv + vec2(0.0,  blurRad * 1.4), 0.004, 0.996)).rgb * 0.11;
              reflCol += texture2D(uDeskReflectTex, clamp(baseUv + vec2(0.0, -blurRad * 1.4), 0.004, 0.996)).rgb * 0.11;
              reflCol += texture2D(uDeskReflectTex, clamp(baseUv + vec2( blurRad * 0.75,  blurRad * 1.05), 0.004, 0.996)).rgb * 0.08;
              reflCol += texture2D(uDeskReflectTex, clamp(baseUv + vec2(-blurRad * 0.75,  blurRad * 1.05), 0.004, 0.996)).rgb * 0.08;
              reflCol += texture2D(uDeskReflectTex, clamp(baseUv + vec2( blurRad * 0.75, -blurRad * 1.05), 0.004, 0.996)).rgb * 0.08;
              reflCol += texture2D(uDeskReflectTex, clamp(baseUv + vec2(-blurRad * 0.75, -blurRad * 1.05), 0.004, 0.996)).rgb * 0.08;
              vec3 viewW = normalize(cameraPosition - vDeskWorldPos);
              float ndotv = clamp(dot(vDeskWorldNorm, viewW), 0.0, 1.0);
              float fres = 0.055 + 0.34 * pow(1.0 - ndotv, 3.6);
              // Natural honed-stone sheen modulation + fine mineral mica specular flecks + soft ambient shadow coupling!
              float stoneGloss = mix(0.68, 1.18, 1.0 - patina);
              float micaFleck = pow(deskNoise(floor(vDeskWorldPos.xz * 420.0 + viewW.xz * 6.0)), 18.0) * 0.45;
              reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, reflCol * fres * stoneGloss * 1.35 * mix(0.62, 1.0, heroGiOcc), 0.88) + vec3(micaFleck * (0.18 + 0.35 * uCyclesDay));
            }
          }
        }` : ''}`
      );
  };
  mat.customProgramCacheKey = () => `v8-cycles-lm-${name || 'mat'}-${lmFloor.toFixed(2)}-${lmMul.toFixed(2)}-${isPlanarReflectDesk ? 'refl' : (isWalnutPatina ? 'walnut' : (isWallPlaster ? 'wall' : (isCarpetNap ? 'carpet' : (isBrushedMetal ? 'metal' : (isRedwoodFoliage ? 'foliage' : (isBookMat ? 'book' : (isCavityOccluded ? 'cav' : 'std')))))))}`;
  mat.needsUpdate = true;
}

export function createV4CyclesRoom(textures = null, deskReflectTex = null) {
  const group = new THREE.Group();
  group.name = 'v4-cycles-room-12x12';

  const texLoader = new THREE.TextureLoader();
  const lmNightArch = loadRgbmlightmap(texLoader, 'lm_night_arch.webp');
  const lmNightFurn = loadRgbmlightmap(texLoader, 'lm_night_furn.webp');
  const lmNightFol = loadRgbmlightmap(texLoader, 'lm_night_fol.webp');
  const lmDayArch = loadRgbmlightmap(texLoader, 'lm_day_arch.webp');
  const lmDayFurn = loadRgbmlightmap(texLoader, 'lm_day_furn.webp');
  const lmDayFol = loadRgbmlightmap(texLoader, 'lm_day_fol.webp');
  const frostedHallTex = createFrostedHallwayTexture();

  const sharedUniforms = {
    uCyclesDay: { value: 0.0 },
    uCyclesTwilight: { value: 0.0 },
    uCyclesLightning: { value: 0.0 },
    uCyclesIntensity: { value: 1.05 },
    uDeskReflectTex: { value: deskReflectTex },
    uReflectVP: { value: new THREE.Matrix4() },
    uReflectEnabled: { value: deskReflectTex ? 1.0 : 0.0 },
    uHeroPos: { value: new THREE.Vector3(0, 0.67, -0.63) },
    uHeroShadowStrength: { value: 0.85 },
    uHeroShadowRadius: { value: 0.24 },
  };

  let ready = false;
  const loader = new GLTFLoader();
  const loadPromise = new Promise((resolve, reject) => {
    loader.load(
      V4_BASE + 'room_v4.glb',
      (gltf) => {
        const root = gltf.scene;
        root.traverse((node) => {
          if (!node.isMesh) return;
          node.receiveShadow = true;
          // V7: Enable true geometric shadow casting from bookcase shelves, books, desk, and walls!
          node.castShadow = true;
          const nStr = (node.name || '') + ' ' + (node.parent?.name || '');
          const isArch = nStr.includes('Arch');
          const isFol = nStr.includes('Foliage');
          const lmN = isArch ? lmNightArch : (isFol ? lmNightFol : lmNightFurn);
          const lmD = isArch ? lmDayArch : (isFol ? lmDayFol : lmDayFurn);

          if (Array.isArray(node.material)) {
            node.material.forEach((m) => patchCyclesLightmapMaterial(m, lmN, lmD, sharedUniforms, textures, frostedHallTex));
          } else {
            patchCyclesLightmapMaterial(node.material, lmN, lmD, sharedUniforms, textures, frostedHallTex);
          }
        });
        group.add(root);
        ready = true;
        resolve(root);
      },
      undefined,
      (err) => {
        console.warn('[V4 Room] Failed to load room_v4.glb:', err);
        reject(err);
      }
    );
  });

  function update(dayFactor, twilight, lightning, reflectVP = null, heroShadow = null) {
    sharedUniforms.uCyclesDay.value = dayFactor;
    sharedUniforms.uCyclesTwilight.value = twilight;
    sharedUniforms.uCyclesLightning.value = lightning;
    if (reflectVP) {
      sharedUniforms.uReflectVP.value.copy(reflectVP);
      sharedUniforms.uReflectEnabled.value = 1.0;
    }
    if (heroShadow) {
      sharedUniforms.uHeroPos.value.copy(heroShadow.pos);
      sharedUniforms.uHeroShadowStrength.value = heroShadow.strength;
      sharedUniforms.uHeroShadowRadius.value = heroShadow.radius;
    }
  }

  return {
    group,
    loadPromise,
    isReady: () => ready,
    update,
    sharedUniforms,
  };
}
