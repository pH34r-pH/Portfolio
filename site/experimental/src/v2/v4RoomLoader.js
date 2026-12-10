/**
 * V4 Blender Cycles Path-Traced 12x12 ft Executive Sanctuary Loader.
 *
 * Loads `room_v4.glb` (built & cloth-simulated in Blender 4.2.9 LTS with Poly Haven CC0 models
 * and architectural hardware) and injects our 2048x2048 8-bounce Cycles RGBM HDR Dual Lightmaps
 * (Night + Day) directly into Three.js's PBR `reflectedLight.indirectDiffuse` channel!
 */

import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { GLTFLoader } from '../../../assets/vendor/three@0.186.1/GLTFLoader.js';
import { loadTrue3DRedwoodFoliage } from './redwoodFoliage3D.js';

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
    // V9 Dual-Lobe Hand-Rubbed Espresso Walnut: sharp satin lacquer coat over open-pore warm wood absorption!
    mat.roughness = name === 'Mat_WalnutDark' ? 0.44 : 0.48;
    mat.envMapIntensity = 0.54;
    if ('clearcoat' in mat) {
      mat.clearcoat = 0.24;
      mat.clearcoatRoughness = 0.28;
    }
    if (textures?.wood) {
      mat.normalMap = textures.wood.normalMap;
      mat.roughnessMap = textures.wood.roughnessMap;
      mat.normalScale = new THREE.Vector2(0.30, 0.30);
    }
  } else if (name.includes('BooksSpine')) {
    // V9 Matte linen-cloth & paper bookbindings: Oren-Nayar matte diffusion, zero artificial plastic glare!
    mat.roughness = 0.88;
    mat.metalness = 0.0;
    mat.envMapIntensity = 0.12;
    if ('clearcoat' in mat) mat.clearcoat = 0.0;
    lmMul = 0.96;
  } else if (name.includes('RedwoodBark')) {
    // V9 Pacific Bonsai Museum weathered dark-charcoal/grey-brown/cinnamon Coast Redwood bark!
    mat.roughness = 0.94;
    mat.metalness = 0.0;
    mat.envMapIntensity = 0.18;
    mat.normalScale = new THREE.Vector2(1.45, 1.45);
    lmFloor = 0.05;
  } else if (name.includes('MuseumPlaque')) {
    // V9 Pacific Bonsai Museum Exhibit #139 etched dark-bronze & brass nameplate
    mat.roughness = 0.42;
    mat.metalness = 0.35;
    mat.envMapIntensity = 0.72;
    mat.normalScale = new THREE.Vector2(0.55, 0.55);
    if ('clearcoat' in mat) {
      mat.clearcoat = 0.22;
      mat.clearcoatRoughness = 0.26;
    }
    lmFloor = 0.14;
    lmMul = 1.05;
  } else if (name.includes('GreySlate')) {
    // V9 Natural cleft dark grey slate slab with crystalline mineral cleavage facets!
    mat.roughness = 0.68;
    mat.metalness = 0.04;
    mat.envMapIntensity = 0.48;
    mat.normalScale = new THREE.Vector2(1.22, 1.22);
    lmFloor = 0.06;
  } else if (name.includes('Moss')) {
    // V9 Velvety Kyoto cushion moss (Oren-Nayar absorption + dark olive velvet grazing sheen!)
    mat.roughness = 0.97;
    mat.metalness = 0.0;
    mat.envMapIntensity = 0.14;
    mat.normalScale = new THREE.Vector2(1.30, 1.30);
    if ('sheen' in mat) {
      mat.sheen = 0.36;
      mat.sheenRoughness = 0.86;
      if (mat.sheenColor) mat.sheenColor.set('#2a421c');
    }
    lmFloor = 0.06;
  } else if (name.includes('WallPlaster') || name.includes('Ceiling')) {
    // V9 Refined matte dark charcoal Venetian gypsum plaster (soft Oren-Nayar diffusion, NO raw concrete glare!)
    mat.roughness = 0.95;
    mat.metalness = 0.0;
    mat.envMapIntensity = 0.22;
    mat.normalScale = new THREE.Vector2(0.18, 0.18);
  } else if (name.includes('FrameMetal')) {
    // V9 Dark anodized machined steel/aluminum (architect lamp, mullions, baseboards): true conductor zero-diffuse!
    mat.color.set('#22262e');
    mat.roughness = 0.28;
    mat.metalness = 0.88;
    mat.envMapIntensity = 1.15;
  } else {
    mat.envMapIntensity = mat.metalness > 0.5 ? 1.24 : 0.48;
  }

  const isPlanarReflectDesk = name === 'Mat_GraniteTop';
  const isWalnutPatina = name === 'Mat_Walnut' || name === 'Mat_WalnutDark';
  const isWallPlaster = name.includes('WallPlaster') || name.includes('Ceiling');
  const isCarpetNap = name.includes('Carpet');
  const isBrushedMetal = name.includes('Stainless') || name.includes('Aluminum') || name.includes('FrameMetal') || name.includes('Brass') || name.includes('Titanium');
  const isMatteFibrous = isWallPlaster || isCarpetNap || name.includes('Moss') || name.includes('Cushion') || name.includes('KotatsuQuilt') || name.includes('BooksSpine') || name.includes('RedwoodBark') || name.includes('ZenSand');
  const isMineralStone = name.includes('GreySlate') || name.includes('Granite') || name.includes('VolcanicRock') || name.includes('LanternStone');
  const isBookMat = name.includes('BooksSpine');
  const isCavityOccluded = !name.includes('FrostedHall') && !name.includes('MuseumPlaque');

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

    // Pass TEXCOORD_1 (Three.js r186 names UV1 attribute `uv1`) & world pos/normal for Lagarde Specular Occlusion!
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec2 uv1;
        varying vec2 vCyclesLmUv;
        varying vec3 vDeskWorldPos;
        varying vec3 vDeskWorldNorm;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vCyclesLmUv = uv1;
        vDeskWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vDeskWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`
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
        }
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
        // V9 Dual-Lobe Hand-Rubbed Satin Lacquer & Open-Pore Grain Roughness Breakup on Espresso Walnut!
        float woodWear = deskSmoothNoise(vDeskWorldPos.xy * 11.0 + vDeskWorldPos.zy * 9.0) * 0.56
                       + deskSmoothNoise(vDeskWorldPos.xy * 34.0 - vDeskWorldPos.zy * 28.0) * 0.28
                       + deskSmoothNoise(vDeskWorldPos.xz * 82.0 + vDeskWorldPos.yy * 18.0) * 0.16;
        roughnessFactor = clamp(roughnessFactor * mix(0.68, 1.36, woodWear), 0.16, 0.90);` : ''}
        ${isWallPlaster ? `
        // V9 Refined Architectural Matte Gypsum Plaster: soften harsh contrast & break specular into fine roller stipple!
        float wallMacro = deskSmoothNoise(vDeskWorldPos.xy * 2.2 + vDeskWorldPos.zy * 2.2) * 0.65
                        + deskSmoothNoise(vDeskWorldPos.xy * 14.0 - vDeskWorldPos.zy * 12.0) * 0.35;
        float wallMicro = deskSmoothNoise(vDeskWorldPos.xy * 110.0 + vDeskWorldPos.zy * 110.0);
        roughnessFactor = clamp(mix(0.86, 0.98, wallMacro * 0.70 + wallMicro * 0.30), 0.84, 0.99);
        // Compress excessive concrete mottling into clean architectural Venetian charcoal plaster
        vec3 plasterMean = vec3(0.068, 0.075, 0.090);
        diffuseColor.rgb = mix(plasterMean, diffuseColor.rgb, 0.42);` : ''}
        ${isCarpetNap ? `
        // V9 Directional Corporate Carpet Vacuum-Track Pile Nap & Micro-Loop Depth!
        float vacBand = 0.5 + 0.5 * sin(vDeskWorldPos.x * 7.8 + deskSmoothNoise(vDeskWorldPos.xz * 2.2) * 1.1);
        float pileMic = deskSmoothNoise(vDeskWorldPos.xz * 145.0);
        roughnessFactor = clamp(mix(0.86, 0.99, vacBand * 0.52 + pileMic * 0.48), 0.84, 0.99);
        diffuseColor.rgb *= mix(0.92, 1.08, vacBand);` : ''}
        ${isBrushedMetal ? `
        // V9 Anisotropic Linear Brushed Conductor Grain & Hand-Patina Micro-Roughness!
        float brushGrain = deskSmoothNoise(vec2(vDeskWorldPos.x * 185.0 + vDeskWorldPos.z * 185.0, vDeskWorldPos.y * 16.0)) * 0.64
                         + deskSmoothNoise(vDeskWorldPos.xy * 10.0 + vDeskWorldPos.zy * 10.0) * 0.36;
        roughnessFactor = clamp(roughnessFactor * mix(0.68, 1.42, brushGrain), 0.12, 0.76);` : ''}`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        vec3 lmN = decodeRGBM(texture2D(uLmNight, vCyclesLmUv));
        vec3 lmD = decodeRGBM(texture2D(uLmDay, vCyclesLmUv));
        vec3 cyclesIrrad = mix(lmN, lmD, uCyclesDay);
        cyclesIrrad = max(cyclesIrrad, vec3(uLmFloor));
        vec3 twiTint = mix(vec3(1.0), vec3(1.16, 0.90, 0.72), uCyclesTwilight * 0.65);
        cyclesIrrad = cyclesIrrad * twiTint + vec3(0.32, 0.42, 0.62) * uCyclesLightning * 0.45;

        // V9 CRITICAL PHYSICAL ENERGY CONSERVATION:
        // Conductors (metals) have ZERO diffuse albedo! Multiplying by (1.0 - metalnessFactor)
        // turns the architect lamp, mullions, brass pulls, stainless grate, and bronze plaque into
        // genuine reflective metals instead of chalky diffuse-lit CG plastic!
        vec3 viewW = normalize(cameraPosition - vDeskWorldPos);
        float ndotv = clamp(dot(normalize(vDeskWorldNorm), viewW), 0.0, 1.0);
        vec3 spectralTint = vec3(1.0);
        ${isWalnutPatina ? `
        // Warm amber-mahogany subsurface wood fiber absorption spectrum!
        spectralTint = mix(vec3(1.08, 0.91, 0.76), vec3(1.0), ndotv * 0.55);` : ''}
        ${isMatteFibrous ? `
        // Oren-Nayar rough diffuse retro-reflection response (velvety matte plaster/carpet/moss/linen!)
        float orenNayar = mix(0.84, 1.06, pow(1.0 - ndotv, 1.4) * 0.55 + 0.45);
        spectralTint *= orenNayar;` : ''}
        reflectedLight.indirectDiffuse = cyclesIrrad * diffuseColor.rgb * (1.0 - metalnessFactor) * spectralTint * uCyclesIntensity * uLmMul;

        // V9 Lagarde/Frostbite Physically Based Specular & Cavity Occlusion (ALL surfaces!)
        // Trapped crevices, under-desk shadows, bookcase recesses, and shaded lamp undersides lose fake IBL glare!
        float cyclesLum = dot(cyclesIrrad, vec3(0.2126, 0.7152, 0.0722));
        float cyclesAO = smoothstep(0.008, 0.30, cyclesLum);
        float specOcc = clamp(pow(ndotv + cyclesAO, exp2(-16.0 * roughnessFactor - 1.0)) - 1.0 + cyclesAO, 0.0, 1.0);
        ${isCavityOccluded ? `
        reflectedLight.indirectSpecular *= mix(${isBookMat ? '0.03' : (isBrushedMetal ? '0.26' : '0.10')}, ${isBookMat ? '0.36' : '1.0'}, specOcc);
        reflectedLight.directSpecular *= mix(${isBookMat ? '0.02' : '0.12'}, ${isBookMat ? '0.28' : '1.0'}, cyclesAO);
        reflectedLight.directDiffuse *= mix(${isBookMat ? '0.10' : '0.28'}, 1.0, cyclesAO);` : ''}
        ${isMineralStone && !isPlanarReflectDesk ? `
        // Subtle natural crystalline quartz/mica micro-facet sparkle on cleaved grey slate & granite!
        float slateMica = pow(deskNoise(floor(vDeskWorldPos.xz * 360.0 + vDeskWorldPos.yy * 180.0 + viewW.xz * 5.0)), 20.0);
        reflectedLight.indirectSpecular += vec3(slateMica * (0.14 + 0.28 * uCyclesDay) * cyclesAO);` : ''}
        ${isPlanarReflectDesk ? `
        // V6 Dynamic Soft Area-Shadow GI Coupling directly beneath the active floating hero!
        float heroGiOcc = 1.0;
        if (uHeroShadowStrength > 0.01 && vDeskWorldNorm.y > 0.78) {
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
              float patina = deskSmoothNoise(vDeskWorldPos.xz * 7.5) * 0.6 + deskSmoothNoise(vDeskWorldPos.xz * 23.0) * 0.4;
              vec2 microDistort = (vec2(deskSmoothNoise(vDeskWorldPos.xz * 38.0), deskSmoothNoise(vDeskWorldPos.xz * 38.0 + 13.7)) - 0.5) * 0.0045;
              float blurRad = mix(0.0042, 0.0115, patina);
              vec2 baseUv = clamp(rUv + microDistort, vec2(0.006), vec2(0.994));
              vec3 reflCol = texture2D(uDeskReflectTex, baseUv).rgb * 0.24;
              reflCol += texture2D(uDeskReflectTex, clamp(baseUv + vec2( blurRad, 0.0), 0.004, 0.996)).rgb * 0.11;
              reflCol += texture2D(uDeskReflectTex, clamp(baseUv + vec2(-blurRad, 0.0), 0.004, 0.996)).rgb * 0.11;
              reflCol += texture2D(uDeskReflectTex, clamp(baseUv + vec2(0.0,  blurRad * 1.4), 0.004, 0.996)).rgb * 0.11;
              reflCol += texture2D(uDeskReflectTex, clamp(baseUv + vec2(0.0, -blurRad * 1.4), 0.004, 0.996)).rgb * 0.11;
              reflCol += texture2D(uDeskReflectTex, clamp(baseUv + vec2( blurRad * 0.75,  blurRad * 1.05), 0.004, 0.996)).rgb * 0.08;
              reflCol += texture2D(uDeskReflectTex, clamp(baseUv + vec2(-blurRad * 0.75,  blurRad * 1.05), 0.004, 0.996)).rgb * 0.08;
              reflCol += texture2D(uDeskReflectTex, clamp(baseUv + vec2( blurRad * 0.75, -blurRad * 1.05), 0.004, 0.996)).rgb * 0.08;
              reflCol += texture2D(uDeskReflectTex, clamp(baseUv + vec2(-blurRad * 0.75, -blurRad * 1.05), 0.004, 0.996)).rgb * 0.08;
              float fres = 0.048 + 0.36 * pow(1.0 - ndotv, 4.2);
              float stoneGloss = mix(0.68, 1.18, 1.0 - patina);
              float micaFleck = pow(deskNoise(floor(vDeskWorldPos.xz * 420.0 + viewW.xz * 6.0)), 18.0) * 0.45;
              reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, reflCol * fres * stoneGloss * 1.35 * mix(0.62, 1.0, heroGiOcc), 0.88) + vec3(micaFleck * (0.18 + 0.35 * uCyclesDay));
            }
          }
        }` : ''}`
      );
  };
  mat.customProgramCacheKey = () => `v9-cycles-optics-${name || 'mat'}-${lmFloor.toFixed(2)}-${lmMul.toFixed(2)}-${isPlanarReflectDesk ? 'refl' : (isWalnutPatina ? 'walnut' : (isWallPlaster ? 'wall' : (isCarpetNap ? 'carpet' : (isBrushedMetal ? 'metal' : (isMineralStone ? 'stone' : (isBookMat ? 'book' : (isMatteFibrous ? 'matte' : 'std')))))))}`;
  mat.needsUpdate = true;
}

export function createV4CyclesRoom(textures = null, deskReflectTex = null) {
  const group = new THREE.Group();
  group.name = 'v4-cycles-room-12x12';

  const texLoader = new THREE.TextureLoader();
  const lmNightArch = loadRgbmlightmap(texLoader, 'lm_night_arch.webp');
  const lmNightFurn = loadRgbmlightmap(texLoader, 'lm_night_furn.webp');
  const lmDayArch = loadRgbmlightmap(texLoader, 'lm_day_arch.webp');
  const lmDayFurn = loadRgbmlightmap(texLoader, 'lm_day_furn.webp');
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
          node.castShadow = true;
          const nStr = (node.name || '') + ' ' + (node.parent?.name || '');
          const isArch = nStr.includes('Arch');
          const lmN = isArch ? lmNightArch : lmNightFurn;
          const lmD = isArch ? lmDayArch : lmDayFurn;

          if (Array.isArray(node.material)) {
            node.material.forEach((m) => patchCyclesLightmapMaterial(m, lmN, lmD, sharedUniforms, textures, frostedHallTex));
          } else {
            patchCyclesLightmapMaterial(node.material, lmN, lmD, sharedUniforms, textures, frostedHallTex);
          }
        });
        group.add(root);

        // V9 True 3D Solid-Needle Coast Redwood Canopy (ZERO 2D alpha cards! ~57,000+ real 3D keeled needles in 1 draw call!)
        loadTrue3DRedwoodFoliage(sharedUniforms)
          .then((inst) => {
            if (inst) group.add(inst);
          })
          .catch((err) => {
            console.warn('[V9 Redwood3D] Could not load redwood_sprigs.bin:', err);
          });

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
