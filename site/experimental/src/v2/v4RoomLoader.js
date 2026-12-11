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
import { loadTrue3DKyotoMoss } from './kyotoMoss3D.js';
import { DynamicOfficeIBL } from './pbrTextures.js';

const V4_BASE = new URL('../../assets/v4/', import.meta.url).href;
const RGBM_MAX_RANGE = 6.0;

function loadRgbmlightmap(loader, filename) {
  const tex = loader.load(V4_BASE + filename);
  tex.colorSpace = THREE.NoColorSpace; // Linear RGBM data — NEVER sRGB decode!
  tex.flipY = false; // Matches glTF TEXCOORD_1 orientation directly!
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false; // Smooth diffuse irradiance needs no mipmaps — saves 33% GPU VRAM!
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
function patchCyclesLightmapMaterial(mat, atlasSet, sharedUniforms, textures, frostedHallTex) {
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
    // V14 Understated Satin-Matte Honed Dark Basalt Granite (only glossy where wet water splashes land!)
    mat.color.set('#2c3139');
    mat.roughness = name === 'Mat_GraniteTop' ? 0.56 : 0.62;
    mat.metalness = 0.02;
    mat.envMapIntensity = name === 'Mat_GraniteTop' ? 0.14 : 0.22;
    if ('clearcoat' in mat) {
      mat.clearcoat = 0.0;
      mat.clearcoatRoughness = 0.45;
    }
    if (textures?.granite?.normalMap) {
      mat.normalMap = textures.granite.normalMap;
      mat.normalScale = new THREE.Vector2(0.42, 0.42);
    }
    lmMul = 0.88;
  } else if (name === 'Mat_Walnut' || name === 'Mat_WalnutDark') {
    // V14 Hand-Rubbed Matte-Satin Oil Espresso Walnut (natural wood pore diffusion, zero plastic gloss!)
    mat.roughness = name === 'Mat_WalnutDark' ? 0.56 : 0.60;
    mat.envMapIntensity = 0.30;
    if ('clearcoat' in mat) {
      mat.clearcoat = 0.06;
      mat.clearcoatRoughness = 0.48;
    }
    if (textures?.wood) {
      mat.normalMap = textures.wood.normalMap;
      mat.roughnessMap = textures.wood.roughnessMap;
      mat.normalScale = new THREE.Vector2(0.36, 0.36);
    }
  } else if (name.includes('BooksSpine')) {
    // V9 Matte linen-cloth & paper bookbindings: Oren-Nayar matte diffusion, zero artificial plastic glare!
    mat.roughness = 0.88;
    mat.metalness = 0.0;
    mat.envMapIntensity = 0.12;
    if ('clearcoat' in mat) mat.clearcoat = 0.0;
    lmMul = 0.96;
  } else if (name.includes('RedwoodBark')) {
    // V10 2K ultra-deep fissured Pacific Bonsai Museum weathered Coast Redwood bark!
    mat.roughness = 0.96;
    mat.metalness = 0.0;
    mat.envMapIntensity = 0.15;
    mat.normalScale = new THREE.Vector2(1.95, 1.95);
    lmFloor = 0.04;
  } else if (name.includes('MuseumPlaque')) {
    // V10 Pacific Bonsai Museum Exhibit #139 etched dark-bronze & brass nameplate (+ subtle visitor thumb smudges!)
    mat.roughness = 0.42;
    mat.metalness = 0.35;
    mat.envMapIntensity = 0.72;
    mat.normalScale = new THREE.Vector2(0.55, 0.55);
    if ('clearcoat' in mat) {
      mat.clearcoat = 0.24;
      mat.clearcoatRoughness = 0.24;
    }
    lmFloor = 0.14;
    lmMul = 1.05;
  } else if (name.includes('GreySlate')) {
    // V10 2K ULTRA-ROUGH jagged fractured natural grey slate (matte craggy mineral rock!)
    mat.roughness = 0.94;
    mat.metalness = 0.02;
    mat.envMapIntensity = 0.24;
    mat.normalScale = new THREE.Vector2(2.25, 2.25);
    lmFloor = 0.05;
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
  const isCushionWear = name.includes('Cushion') || name.includes('KotatsuQuilt');
  const isPlaqueSmudge = name.includes('MuseumPlaque');
  const isBrassWear = name.includes('Brass');
  const isBrushedMetal = name.includes('Stainless') || name.includes('Aluminum') || name.includes('FrameMetal') || isBrassWear || name.includes('Titanium');
  const isMatteFibrous = isWallPlaster || isCarpetNap || name.includes('Moss') || isCushionWear || name.includes('BooksSpine') || name.includes('RedwoodBark') || name.includes('ZenSand');
  const isMineralStone = name.includes('GreySlate') || name.includes('Granite') || name.includes('VolcanicRock') || name.includes('LanternStone');
  const isBookMat = name.includes('BooksSpine');
  const isCavityOccluded = !name.includes('FrostedHall') && !isPlaqueSmudge;
  const receivesWaterWetness = isPlanarReflectDesk || isWalnutPatina || isCarpetNap || isCushionWear || name.includes('Titanium');

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uLmNight = { value: atlasSet.night };
    shader.uniforms.uLmGolden = { value: atlasSet.golden };
    shader.uniforms.uLmDay = { value: atlasSet.day };
    shader.uniforms.uDirNight = { value: atlasSet.dirNight };
    shader.uniforms.uDirGolden = { value: atlasSet.dirGolden };
    shader.uniforms.uDirDay = { value: atlasSet.dirDay };
    shader.uniforms.uCyclesDay = sharedUniforms.uCyclesDay;
    shader.uniforms.uCyclesTwilight = sharedUniforms.uCyclesTwilight;
    shader.uniforms.uCyclesLightning = sharedUniforms.uCyclesLightning;
    shader.uniforms.uCyclesIntensity = sharedUniforms.uCyclesIntensity;
    shader.uniforms.uLmFloor = { value: lmFloor };
    shader.uniforms.uLmMul = { value: lmMul };
    if (receivesWaterWetness) {
      shader.uniforms.uDeskWetTex = sharedUniforms.uDeskWetTex;
    }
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
        uniform sampler2D uLmGolden;
        uniform sampler2D uLmDay;
        uniform sampler2D uDirNight;
        uniform sampler2D uDirGolden;
        uniform sampler2D uDirDay;
        uniform float uCyclesDay;
        uniform float uCyclesTwilight;
        uniform float uCyclesLightning;
        uniform float uCyclesIntensity;
        uniform float uLmFloor;
        uniform float uLmMul;
        varying vec2 vCyclesLmUv;
        varying vec3 vDeskWorldPos;
        varying vec3 vDeskWorldNorm;
        ${receivesWaterWetness ? 'uniform sampler2D uDeskWetTex;' : ''}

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
        float v10WetAmt = 0.0;
        ${receivesWaterWetness ? `
        // V10 Live Water-Spill Wetness Map covering Resolute desk + surrounding carpet & front zabuton!
        // World XZ bounds: X in [-1.15, 1.15], Z in [-1.15, 0.45]
        vec2 wetUv = vec2((vDeskWorldPos.x + 1.15) / 2.30, (vDeskWorldPos.z + 1.15) / 1.60);
        if (wetUv.x > 0.01 && wetUv.x < 0.99 && wetUv.y > 0.01 && wetUv.y < 0.99 && vDeskWorldPos.y < 0.48) {
          float rawWet = texture2D(uDeskWetTex, wetUv).r;
          // Break puddle edge slightly with fine surface capillary grain so drying looks organic!
          float capNoise = deskSmoothNoise(vDeskWorldPos.xz * 48.0) * 0.14;
          v10WetAmt = smoothstep(0.04, 0.42, rawWet - capNoise * (1.0 - rawWet));
          // Physics of Wet Porous Surfaces: internal total reflection darkens albedo & turns roughness mirror-glossy!
          diffuseColor.rgb *= mix(1.0, ${isCarpetNap || isCushionWear ? '0.46' : (isWalnutPatina ? '0.54' : '0.58')}, v10WetAmt);
          roughnessFactor = mix(roughnessFactor, ${isCarpetNap || isCushionWear ? '0.32' : '0.065'}, v10WetAmt);
        }` : ''}
        ${isPlanarReflectDesk ? `
        // V10 Lived-In Desk Signs of Life: forearm oil patina, subtle finger smudges near stones/weir, micro-scratches,
        // and a faint dried ceramic tea-ring watermark near the Yunomi coaster (-0.64, -0.44)!
        float palmL = exp(-dot((vDeskWorldPos.xz - vec2(-0.34, -0.22)) * vec2(7.5, 12.0), (vDeskWorldPos.xz - vec2(-0.34, -0.22)) * vec2(7.5, 12.0)));
        float palmR = exp(-dot((vDeskWorldPos.xz - vec2( 0.36, -0.24)) * vec2(8.0, 12.5), (vDeskWorldPos.xz - vec2( 0.36, -0.24)) * vec2(8.0, 12.5)));
        float smStone = exp(-dot((vDeskWorldPos.xz - vec2(-0.18, -0.42)) * vec2(15.0, 15.0), (vDeskWorldPos.xz - vec2(-0.18, -0.42)) * vec2(15.0, 15.0)));
        float smClock = exp(-dot((vDeskWorldPos.xz - vec2( 0.44, -0.46)) * vec2(14.0, 14.0), (vDeskWorldPos.xz - vec2( 0.44, -0.46)) * vec2(14.0, 14.0)));
        float smNoise = 0.6 + 0.4 * deskSmoothNoise(vDeskWorldPos.xz * 42.0);
        float deskSmudge = clamp((palmL * 0.65 + palmR * 0.55 + smStone * 0.72 + smClock * 0.55) * smNoise, 0.0, 1.0);
        // Hairline micro-scuffs from sliding tea cup / fountain pen / notebook
        float microScuff = pow(deskSmoothNoise(vec2(vDeskWorldPos.x * 92.0 + vDeskWorldPos.z * 28.0, vDeskWorldPos.z * 115.0)), 6.0) * 0.22;
        // Faint dried ceramic tea-ring next to left Yunomi coaster (-0.64, -0.44)
        float dTea = length(vDeskWorldPos.xz - vec2(-0.565, -0.465));
        float teaRing = smoothstep(0.005, 0.001, abs(dTea - 0.036)) * (0.4 + 0.6 * deskSmoothNoise(vDeskWorldPos.xz * 75.0));
        roughnessFactor = clamp(roughnessFactor + deskSmudge * 0.14 * (1.0 - v10WetAmt) + microScuff * 0.16 + teaRing * 0.18, 0.055, 0.86);
        diffuseColor.rgb *= (1.0 - teaRing * 0.12);` : ''}
        ${isWalnutPatina ? `
        // V10 Hand-Rubbed Satin Lacquer + Worn Front-Edge Patina & Open-Pore Grain Breakup on Espresso Walnut!
        float woodWear = deskSmoothNoise(vDeskWorldPos.xy * 11.0 + vDeskWorldPos.zy * 9.0) * 0.54
                       + deskSmoothNoise(vDeskWorldPos.xy * 34.0 - vDeskWorldPos.zy * 28.0) * 0.28
                       + deskSmoothNoise(vDeskWorldPos.xz * 82.0 + vDeskWorldPos.yy * 18.0) * 0.18;
        // Subtle hand-rubbed edge polish along front desk molding & drawer corners
        float edgeRub = smoothstep(0.08, 0.0, abs(vDeskWorldPos.z + 0.20)) * smoothstep(0.05, 0.38, vDeskWorldPos.y) * 0.16;
        roughnessFactor = clamp(roughnessFactor * mix(0.68, 1.38, woodWear) - edgeRub, 0.06, 0.90);
        diffuseColor.rgb *= mix(1.0, 1.09, edgeRub * 3.0);` : ''}
        ${isWallPlaster ? `
        // V9/V10 Refined Architectural Matte Gypsum Plaster: subtle roller stipple & soft Venetian tone!
        float wallMacro = deskSmoothNoise(vDeskWorldPos.xy * 2.2 + vDeskWorldPos.zy * 2.2) * 0.65
                        + deskSmoothNoise(vDeskWorldPos.xy * 14.0 - vDeskWorldPos.zy * 12.0) * 0.35;
        float wallMicro = deskSmoothNoise(vDeskWorldPos.xy * 110.0 + vDeskWorldPos.zy * 110.0);
        roughnessFactor = clamp(mix(0.86, 0.98, wallMacro * 0.70 + wallMicro * 0.30), 0.84, 0.99);
        vec3 plasterMean = vec3(0.068, 0.075, 0.090);
        diffuseColor.rgb = mix(plasterMean, diffuseColor.rgb, 0.42);` : ''}
        ${isCarpetNap ? `
        // V10 Lived-In Corporate Carpet: vacuum tracks + subtle worn walking-lane traffic patina
        // leading from walnut door (+1.6,+1.3) -> front desk zabuton (0.0,+0.14) -> bonsai (-0.85,-0.35)!
        float vacBand = 0.5 + 0.5 * sin(vDeskWorldPos.x * 7.8 + deskSmoothNoise(vDeskWorldPos.xz * 2.2) * 1.1);
        float pileMic = deskSmoothNoise(vDeskWorldPos.xz * 145.0);
        float laneDoor = exp(-pow((vDeskWorldPos.z - (0.14 + vDeskWorldPos.x * 0.68)) * 2.4, 2.0)) * smoothstep(-0.35, 0.4, vDeskWorldPos.x);
        float seatZone = exp(-dot((vDeskWorldPos.xz - vec2(0.0, 0.18)) * vec2(1.45, 1.65), (vDeskWorldPos.xz - vec2(0.0, 0.18)) * vec2(1.45, 1.65)));
        float bonsaiStep = exp(-dot((vDeskWorldPos.xz - vec2(-0.78, -0.32)) * vec2(2.0, 2.0), (vDeskWorldPos.xz - vec2(-0.78, -0.32)) * vec2(2.0, 2.0)));
        float trafficWear = clamp((laneDoor * 0.48 + seatZone * 0.72 + bonsaiStep * 0.45) * (0.7 + 0.3 * deskSmoothNoise(vDeskWorldPos.xz * 6.5)), 0.0, 1.0);
        // Traffic gently flattens vacuum lines, adds subtle crushed-pile sheen & tiny warm dust lift!
        float effVac = mix(vacBand, 0.5, trafficWear * 0.68);
        roughnessFactor = clamp(mix(mix(0.86, 0.99, effVac * 0.52 + pileMic * 0.48), 0.78, trafficWear * 0.35), 0.30, 0.99);
        diffuseColor.rgb *= mix(0.92, 1.08, effVac) * mix(vec3(1.0), vec3(1.06, 1.04, 1.01), trafficWear * 0.32);` : ''}
        ${isCushionWear ? `
        // V10 Lived-In Zabuton Pillow & Kotatsu Quilt Wear: subtle center seat fade, woven slub & seam patina!
        float fabSlub = deskSmoothNoise(vDeskWorldPos.xz * 32.0 + vDeskWorldPos.yy * 18.0) * 0.6 + deskSmoothNoise(vDeskWorldPos.xz * 96.0) * 0.4;
        float seatCenter = exp(-dot((vDeskWorldPos.xz - vec2(0.0, 0.14)) * vec2(3.8, 3.8), (vDeskWorldPos.xz - vec2(0.0, 0.14)) * vec2(3.8, 3.8)));
        float creaseVar = 0.5 + 0.5 * sin(vDeskWorldPos.x * 38.0 + vDeskWorldPos.z * 26.0 + fabSlub * 3.0);
        roughnessFactor = clamp(roughnessFactor * mix(0.92, 1.06, fabSlub) - seatCenter * 0.08, 0.30, 0.99);
        diffuseColor.rgb *= mix(0.94, 1.06, fabSlub * 0.7 + creaseVar * 0.3) * mix(vec3(1.0), vec3(1.10, 1.06, 1.02), seatCenter * 0.42);` : ''}
        ${isPlaqueSmudge ? `
        // V10 Subtle Museum-Visitor Thumb/Finger-Oil Smudges near bottom corners & lower rim of Domoto #139 plaque!
        float thL = exp(-dot((vDeskWorldPos.xz - vec2(-1.195, -0.575)) * vec2(32.0, 32.0), (vDeskWorldPos.xz - vec2(-1.195, -0.575)) * vec2(32.0, 32.0)));
        float thR = exp(-dot((vDeskWorldPos.xz - vec2(-1.095, -0.615)) * vec2(36.0, 36.0), (vDeskWorldPos.xz - vec2(-1.095, -0.615)) * vec2(36.0, 36.0)));
        float plOil = clamp((thL * 0.85 + thR * 0.72) * (0.65 + 0.35 * deskSmoothNoise(vDeskWorldPos.xy * 120.0)), 0.0, 1.0);
        roughnessFactor = clamp(roughnessFactor + plOil * 0.24, 0.18, 0.82);` : ''}
        ${isBrushedMetal ? `
        // V10 Anisotropic Linear Brushed Conductor Grain + Finger-Grab Polish Wear on Antique Brass Pulls!
        float brushGrain = deskSmoothNoise(vec2(vDeskWorldPos.x * 185.0 + vDeskWorldPos.z * 185.0, vDeskWorldPos.y * 16.0)) * 0.64
                         + deskSmoothNoise(vDeskWorldPos.xy * 10.0 + vDeskWorldPos.zy * 10.0) * 0.36;
        ${isBrassWear ? `
        // Centers of Resolute drawer pulls are slightly smoother & brighter from daily hand contact!
        float grabPolish = smoothstep(0.06, 0.0, abs(abs(vDeskWorldPos.x) - 0.53)) * 0.22;
        roughnessFactor = clamp(roughnessFactor * mix(0.68, 1.42, brushGrain) - grabPolish, 0.12, 0.76);
        diffuseColor.rgb *= (1.0 + grabPolish * 0.65);` : `
        roughnessFactor = clamp(roughnessFactor * mix(0.68, 1.42, brushGrain), 0.12, 0.76);`}` : ''}`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        vec3 lmN = decodeRGBM(texture2D(uLmNight, vCyclesLmUv));
        vec3 lmG = decodeRGBM(texture2D(uLmGolden, vCyclesLmUv));
        vec3 lmD = decodeRGBM(texture2D(uLmDay, vCyclesLmUv));
        // V11 True 3-State Physical Cycles Irradiance (Night <-> Golden-Hour Amber Sunbeams <-> Day!)
        vec3 cyclesIrrad = mix(mix(lmN, lmD, uCyclesDay), lmG, clamp(uCyclesTwilight * 0.92, 0.0, 1.0));
        cyclesIrrad = max(cyclesIrrad, vec3(uLmFloor));
        cyclesIrrad += vec3(0.32, 0.42, 0.62) * uCyclesLightning * 0.45;

        // V11 TRUE DIRECTIONAL LIGHTMAP RECONSTRUCTION (L1 SH Radiosity Normal Mapping / RNM!):
        // Makes EVERY 4K normal map (bark canyons, fractured rough slate, plaster pores, walnut grain,
        // carpet loops, carved Resolute shield, zabuton weave) respond directionally to 8-bounce Cycles GI!
        vec4 dN = texture2D(uDirNight, vCyclesLmUv);
        vec4 dG = texture2D(uDirGolden, vCyclesLmUv);
        vec4 dD = texture2D(uDirDay, vCyclesLmUv);
        vec4 dMix = mix(mix(dN, dD, uCyclesDay), dG, clamp(uCyclesTwilight * 0.92, 0.0, 1.0));
        vec3 domDirW = normalize(dMix.rgb * 2.0 - 1.0 + vec3(0.0, 1e-4, 0.0));
        vec3 domDirV = normalize((viewMatrix * vec4(domDirW, 0.0)).xyz + vec3(0.0, 0.0, 1e-4));
        float ndlMap = clamp(dot(normal, domDirV) * 0.5 + 0.5, 0.06, 1.0);
        float ndlGeo = max(clamp(dot(normalize(vNormal), domDirV) * 0.5 + 0.5, 0.06, 1.0), 0.14);
        float rnmFactor = mix(1.0, clamp(ndlMap / ndlGeo, 0.42, 1.85), clamp(dMix.a * 0.88, 0.0, 0.92));

        // V9/V10/V11 CRITICAL PHYSICAL ENERGY CONSERVATION:
        // Conductors (metals) have ZERO diffuse albedo!
        vec3 viewW = normalize(cameraPosition - vDeskWorldPos);
        float ndotv = clamp(dot(normalize(vDeskWorldNorm), viewW), 0.0, 1.0);
        vec3 spectralTint = vec3(1.0);
        ${isWalnutPatina ? `
        spectralTint = mix(vec3(1.08, 0.91, 0.76), vec3(1.0), ndotv * 0.55);` : ''}
        ${isMatteFibrous ? `
        float orenNayar = mix(0.84, 1.06, pow(1.0 - ndotv, 1.4) * 0.55 + 0.45);
        spectralTint *= orenNayar;` : ''}
        reflectedLight.indirectDiffuse = cyclesIrrad * rnmFactor * diffuseColor.rgb * (1.0 - metalnessFactor) * spectralTint * uCyclesIntensity * uLmMul;

        // Lagarde/Frostbite Physically Based Specular & Cavity Occlusion (ALL surfaces!)
        float cyclesLum = dot(cyclesIrrad, vec3(0.2126, 0.7152, 0.0722));
        float cyclesAO = smoothstep(0.008, 0.30, cyclesLum);
        float specOcc = clamp(pow(ndotv + cyclesAO, exp2(-16.0 * roughnessFactor - 1.0)) - 1.0 + cyclesAO, 0.0, 1.0);
        ${isCavityOccluded ? `
        reflectedLight.indirectSpecular *= mix(${isBookMat ? '0.03' : (isBrushedMetal ? '0.26' : '0.10')}, ${isBookMat ? '0.36' : '1.0'}, specOcc);
        reflectedLight.directSpecular *= mix(${isBookMat ? '0.02' : '0.12'}, ${isBookMat ? '0.28' : '1.0'}, cyclesAO);
        reflectedLight.directDiffuse *= mix(${isBookMat ? '0.10' : '0.28'}, 1.0, cyclesAO);` : ''}
        ${receivesWaterWetness && !isPlanarReflectDesk ? `
        // Glossy wet-puddle grazing sheen on splashed walnut, carpet, or zabuton!
        if (v10WetAmt > 0.02) {
          float wetF = 0.03 + 0.48 * pow(1.0 - ndotv, 4.0);
          vec3 wetSky = mix(vec3(0.18, 0.24, 0.36), vec3(0.82, 0.90, 1.0), uCyclesDay);
          reflectedLight.indirectSpecular += wetSky * wetF * v10WetAmt * (0.55 + 0.65 * cyclesAO);
        }` : ''}
        ${isPlaqueSmudge ? `
        // Faint grazing oil-smudge specular haze on lower plaque edges (barely visible straight-on!)
        float smHaze = pow(1.0 - ndotv, 2.2) * plOil * (0.04 + 0.08 * uCyclesDay);
        reflectedLight.indirectSpecular += vec3(0.82, 0.80, 0.76) * smHaze;` : ''}
        ${isMineralStone && !isPlanarReflectDesk ? `
        float slateMica = pow(deskNoise(floor(vDeskWorldPos.xz * 360.0 + vDeskWorldPos.yy * 180.0 + viewW.xz * 5.0)), 20.0);
        reflectedLight.indirectSpecular += vec3(slateMica * (0.12 + 0.24 * uCyclesDay) * cyclesAO);` : ''}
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
        // V10 Real-Time Honed Basalt Planar Mirror Reflection (sharpened dramatically on WET splashed puddles & softly diffused over skin-oil smudges!)
        if (uReflectEnabled > 0.5 && vDeskWorldNorm.y > 0.78) {
          vec4 rClip = uReflectVP * vec4(vDeskWorldPos, 1.0);
          if (rClip.w > 0.01) {
            vec2 rUv = (rClip.xy / rClip.w) * 0.5 + 0.5;
            if (rUv.x > 0.005 && rUv.x < 0.995 && rUv.y > 0.005 && rUv.y < 0.995) {
              float patina = deskSmoothNoise(vDeskWorldPos.xz * 7.5) * 0.6 + deskSmoothNoise(vDeskWorldPos.xz * 23.0) * 0.4;
              vec2 microDistort = (vec2(deskSmoothNoise(vDeskWorldPos.xz * 38.0), deskSmoothNoise(vDeskWorldPos.xz * 38.0 + 13.7)) - 0.5) * mix(0.0045, 0.0008, v10WetAmt);
              // V14 Satin-matte honed basalt when dry; crisp glassy liquid reflection ONLY where splashed water wets the stone!
              float blurRad = mix(mix(0.014, 0.026, patina) + deskSmudge * 0.008, 0.0014, v10WetAmt);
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
              float fres = mix(0.010, 0.060, v10WetAmt) + mix(0.11, 0.64, v10WetAmt) * pow(1.0 - ndotv, mix(4.8, 2.8, v10WetAmt));
              float stoneGloss = mix(mix(0.32, 0.54, 1.0 - patina) * (1.0 - deskSmudge * 0.20), 1.55, v10WetAmt);
              float micaFleck = pow(deskNoise(floor(vDeskWorldPos.xz * 420.0 + viewW.xz * 6.0)), 20.0) * 0.16 * (1.0 - v10WetAmt * 0.85);
              // Subtle oily grazing haze over desk smudges
              vec3 smudgeGlint = vec3(0.76, 0.80, 0.86) * deskSmudge * pow(1.0 - ndotv, 2.6) * (1.0 - v10WetAmt) * (0.025 + 0.05 * uCyclesDay);
              reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, reflCol * fres * stoneGloss * mix(0.68, 1.35, v10WetAmt) * mix(0.62, 1.0, heroGiOcc), mix(0.72, 0.96, v10WetAmt)) + vec3(micaFleck * (0.14 + 0.25 * uCyclesDay)) + smudgeGlint;
            }
          }
        }` : ''}`
      );
  };
  mat.customProgramCacheKey = () => `v10-cycles-wear-wet-${name || 'mat'}-${lmFloor.toFixed(2)}-${lmMul.toFixed(2)}-${isPlanarReflectDesk ? 'refl' : (isWalnutPatina ? 'walnut' : (isWallPlaster ? 'wall' : (isCarpetNap ? 'carpet' : (isCushionWear ? 'cush' : (isPlaqueSmudge ? 'plaque' : (isBrassWear ? 'brass' : (isBrushedMetal ? 'metal' : (isMineralStone ? 'stone' : (isBookMat ? 'book' : (isMatteFibrous ? 'matte' : 'std'))))))))))}`;
  mat.needsUpdate = true;
}

export function createV4CyclesRoom(textures = null, deskReflectTex = null, deskWetTex = null, renderer = null, isMobile = false) {
  const group = new THREE.Group();
  group.name = 'v4-cycles-room-12x12';
  let redwoodFoliageObj = null;
  let kyotoMossObj = null;

  const texLoader = new THREE.TextureLoader();
  function loadAtlasSet(key) {
    return {
      night:     loadRgbmlightmap(texLoader, `lm_night_${key}.webp`),
      golden:    loadRgbmlightmap(texLoader, `lm_golden_${key}.webp`),
      day:       loadRgbmlightmap(texLoader, `lm_day_${key}.webp`),
      dirNight:  loadRgbmlightmap(texLoader, `lm_dir_night_${key}.webp`),
      dirGolden: loadRgbmlightmap(texLoader, `lm_dir_golden_${key}.webp`),
      dirDay:    loadRgbmlightmap(texLoader, `lm_dir_day_${key}.webp`),
    };
  }
  const atlases = {
    arch:   loadAtlasSet('arch'),
    desk:   loadAtlasSet('desk'),
    bonsai: loadAtlasSet('bonsai'),
    lounge: loadAtlasSet('lounge'),
  };
  const frostedHallTex = createFrostedHallwayTexture();

  // V11 Local Bonsai Table Cycles HDR IBL Probe (so Exhibit #139 plaque reflects the real redwood trunks!)
  const bonsaiIBL = renderer ? new DynamicOfficeIBL(renderer, 'ibl_bonsai', false, 512, 256) : null;
  const bonsaiEnvMats = [];

  const fallbackWet = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  fallbackWet.needsUpdate = true;

  const sharedUniforms = {
    uCyclesDay: { value: 0.0 },
    uCyclesTwilight: { value: 0.0 },
    uCyclesLightning: { value: 0.0 },
    uCyclesIntensity: { value: 1.05 },
    uDeskReflectTex: { value: deskReflectTex },
    uDeskWetTex: { value: deskWetTex || fallbackWet },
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
          // On mobile GPUs, Cycles 8-bounce lightmaps already baked static room shadows — skip shadow casting on static meshes!
          node.castShadow = !isMobile;
          const nStr = (node.name || '') + ' ' + (node.parent?.name || '');
          const atlasSet = nStr.includes('Arch')
            ? atlases.arch
            : nStr.includes('Desk')
              ? atlases.desk
              : nStr.includes('Bonsai')
                ? atlases.bonsai
                : atlases.lounge;

          const matsArr = Array.isArray(node.material) ? node.material : [node.material];
          matsArr.forEach((m) => {
            patchCyclesLightmapMaterial(m, atlasSet, sharedUniforms, textures, frostedHallTex);
            if (bonsaiIBL && m?.name && (m.name.includes('MuseumPlaque') || m.name.includes('GraniteTable'))) {
              bonsaiEnvMats.push(m);
            }
          });
        });
        group.add(root);

        // V10/V11 True 3D Solid-Needle Coast Redwood Canopy (4 irregular archetypes, ~68,458 3D needles!)
        loadTrue3DRedwoodFoliage(sharedUniforms)
          .then((inst) => {
            if (inst) {
              redwoodFoliageObj = inst;
              if (isMobile) {
                inst.traverse((c) => { if (c.isMesh) c.castShadow = false; });
              }
              group.add(inst);
            }
          })
          .catch((err) => {
            console.warn('[V11 Redwood3D] Could not load redwood_sprigs.bin:', err);
          });

        // V11 True 3D Velvet Kyoto Cushion-Moss Tufts (~12,000 3D moss tufts in 1 draw call!)
        loadTrue3DKyotoMoss(sharedUniforms)
          .then((inst) => {
            if (inst) {
              kyotoMossObj = inst;
              if (isMobile) {
                inst.traverse((c) => { if (c.isMesh) c.castShadow = false; });
              }
              group.add(inst);
            }
          })
          .catch((err) => {
            console.warn('[V11 KyotoMoss3D] Could not load moss_tufts.bin:', err);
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

  function update(dayFactor, twilight, lightning, reflectVP = null, heroShadow = null, cloudCover = 0.2) {
    sharedUniforms.uCyclesDay.value = dayFactor;
    sharedUniforms.uCyclesTwilight.value = twilight;
    sharedUniforms.uCyclesLightning.value = lightning;
    if (bonsaiIBL && bonsaiEnvMats.length > 0) {
      const localEnv = bonsaiIBL.update(dayFactor, twilight, cloudCover, lightning);
      for (const m of bonsaiEnvMats) {
        if (m.envMap !== localEnv) {
          m.envMap = localEnv;
          m.needsUpdate = true;
        }
      }
    }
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

  function setDetailFoliageVisible(vis) {
    if (redwoodFoliageObj) redwoodFoliageObj.visible = vis;
    if (kyotoMossObj) kyotoMossObj.visible = vis;
  }

  return {
    group,
    loadPromise,
    isReady: () => ready,
    update,
    setDetailFoliageVisible,
    sharedUniforms,
  };
}
