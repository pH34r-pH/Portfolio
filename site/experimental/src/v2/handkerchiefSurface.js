import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { createBinding, createFoldOcclusion } from './handkerchiefRelief.js';
import { PRINTS, paintPrint, printedDye } from './handkerchiefPrint.js';
import { withFibres } from './textileFinish.js';
import { COUNT, N, SIDE, settledGap, FREE_GAP } from './handkerchiefDynamics.js';

const R = 2 * N - 1;
const contactInset = 0.0027;
const finishes = [
  // Base dye, grazing filament colour, roughness, sheen and metallic fraction.
  [0xf4dfc3, 0xe1ceb4, 0.9, 0.65, 0],
  [0x3c4050, 0x6a86a1, 0.42, 0.78, 0],
  [0x36609d, 0x628acd, 0.85, 0.54, 0],
  [0xb6c1d2, 0xbfcbd3, 0.36, 0.18, 0.78],
];

function linenVertex(source) {
  return source
    .replace(
      '#include <common>',
      `
      #include <common>
      attribute vec4 moistureFold;
      varying vec4 vWeave;
      varying vec2 vShelter;
      uniform float uLinenDetail;
    `
    )
    .replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      vWeave = vec4(uv, moistureFold.xy);
      vShelter = moistureFold.zw;
    `
    );
}

const seamNormals = /* glsl */ `#include <normal_fragment_maps>
      #ifdef USE_NORMALMAP_TANGENTSPACE
        // Screen-filtered puckering and the ridge of each turned seam.
        vec2 inward = (hem.x < hem.y ? vec2(1.,0.) : vec2(0.,1.)) * sign(.5 - vWeave.xy);
        float hemFade = 1. - smoothstep(.002, .009, aa);
        float slope = clamp(stitchLine * 510., -1., 1.) * stripe(stitchLine, .0028, aa);
        float turn = stripe(edge, .004, aa) + .45 * stripe(edge-.019, .002, aa);
        float buckle = sin(285. * ticks + 2. * sin(ticks*33.)) * stripe(edge-.021, .015, aa);
        float relief = -.15 * turn + .27 * slope + .072 * buckle;
        normal = normalize(normal + tbn * vec3(inward * relief * hemFade * (.45+.55*uLinenDetail), 0.));
      #endif`;

const linenCommon = /* glsl */ `
  #include <common>
  varying vec4 vWeave;
  varying vec2 vShelter;
  uniform float uLinenDetail;
  ${printedDye}
  float stripe(float d, float width, float aa) {
    return 1.0 - smoothstep(width - aa, width + aa, abs(d));
  }
`;

// Water first enters the yarn, then fills the gaps between fibres. A dull
// wick front surrounds the much narrower highlight on saturated strands.
const threadFinish = /* glsl */ `
  float hemThread = visibility * seam * stitches;
  float exposed = 1. - .71 * occluded;
  float fineThread = 1. - smoothstep(.45,.82,roughness);
  float film = smoothstep(.55,.98, damp - .115*crownReturn);
  float fibreReturn = exposed * mix(.46 + .32*fineThread + .19*crownReturn, .55, film);
  float napReturn = yarnSheen * exposed * (1. + .31*hemThread + fineThread*(alongWarp*alongWarp-.3));
  // Polished silk keeps a narrower lobe than the plain and indigo flax.
  float clothWidth = mix(roughness,roughnessFactor,.58) - .075*hemThread;
  roughnessFactor = mix(clothWidth * (1.-.19*damp), .245 - .047*crownReturn, film);
`;

function linenFragment(source) {
  return source
    .replace('#include <common>', linenCommon)
    .replace('#include <map_fragment>', `
      diffuseColor.rgb = printedDye(diffuseColor.rgb, vWeave.xy);
      #include <map_fragment>
    `)
    .replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      vec2 hem = min(vWeave.xy, 1.0 - vWeave.xy);
      float edge = min(hem.x, hem.y);
      float aa = max(0.0002, fwidth(edge) * 0.55);
      float ticks = hem.x < hem.y ? vWeave.y : vWeave.x;
      float stitches = smoothstep(0.12, 0.35, abs(fract(ticks * 126.0) - 0.5))
        * (1.0 - smoothstep(0.003, 0.007, fwidth(ticks)));
      float stitchLine = edge - .015 + .00048 * sin(ticks * 76.);
      float seam = stripe(stitchLine, .00155, aa);
      float border = max(stripe(edge - 0.043, 0.0045, aa), stripe(edge - 0.058, 0.0017, aa));
      // Indigo woven border, turned edge and a narrow line of raised thread.
      float visibility = 1.0 - smoothstep(0.007, 0.026, aa);
      if (!uPrinted) diffuseColor.rgb *= mix(vec3(1.0), vec3(0.15, 0.26, 0.43), border * visibility);
      diffuseColor.rgb *= 1.0 - visibility * (0.29 * seam + 0.19 * stripe(edge, 0.009, aa));
      diffuseColor.rgb += vec3(0.18, 0.15, 0.095) * stitches * seam;
      // Dyed yarn carries moisture farther along the warp. Vary the wet
      // front in the material coordinates so it sticks during a lift.
      float slub = sin(212. * vWeave.x + 8. * vWeave.y) * sin(183. * vWeave.y);
      float damp = smoothstep(.014, .63, vWeave.z * (1. + .24 * slub * visibility));
      float cavity = gl_FrontFacing ? vShelter.x : vShelter.y;
      float occluded = 1. - exp2(-1.72 * cavity);
      diffuseColor.rgb *= 1. - .71 * occluded;
      // A metal filament retains its colour as water beads on the surface.
      diffuseColor.rgb *= 1.0 - (0.48 - .38 * metalness) * damp;
      float fold = vWeave.w * (gl_FrontFacing ? 1.0 : -1.0);
      diffuseColor.rgb *= clamp(1.0 - .68 * fold, 0.53, 1.08);
    `
    )
    .replace('#include <normal_fragment_maps>', seamNormals)
    .replace(
      '#include <opaque_fragment>',
      `
      // Transmitted light is tinted by the dye and follows the actual room lights.
      vec3 scattered = vec3(0.0);
      #if NUM_DIR_LIGHTS > 0
        scattered += directionalLights[0].color * max(0.0, -dot(normal, directionalLights[0].direction));
      #endif
      #if NUM_SPOT_LIGHTS > 0
        IncidentLight back;
        for (int l = 0; l < NUM_SPOT_LIGHTS; l++) {
          getSpotLightInfo(spotLights[l], -vViewPosition, back);
          scattered += back.color * max(0.0, -dot(normal, back.direction));
        }
      #endif
      outgoingLight += scattered * diffuseColor.rgb * 0.094 * (1.0 - metalnessFactor)
         * smoothstep(0.002, 0.025, edge) * (1. - .65 * occluded);
      #include <opaque_fragment>
    `
    );
}

function linenMaterial(hemp, detail) {
  const material = new THREE.MeshPhysicalMaterial({
    map: hemp.map,
    roughnessMap: hemp.roughnessMap,
    normalMap: hemp.normalMap,
    normalScale: new THREE.Vector2(0.86, 0.86),
    side: THREE.DoubleSide,
    sheenRoughness: 0.64,
    sheen: 0.58,
  });
  material.ink = { uHandPrint: { value: null }, uPrinted: { value: false } };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, material.ink);
    shader.uniforms.uLinenDetail = detail;
    shader.vertexShader = linenVertex(shader.vertexShader);
    shader.fragmentShader = withFibres(
      linenFragment(shader.fragmentShader),
      `vWeave.xy * ${SIDE}`,
      threadFinish,
      true
    );
  };
  material.customProgramCacheKey = () => 'bound-linen-fibres';
  return material;
}

function createFinish(material, binding, aux) {
  const { uHandPrint, uPrinted } = material.ink;
  let dye = -1;
  let pattern = 0;
  function finish(idx, nextPattern = pattern) {
    if (idx === dye && nextPattern === pattern) return;
    dye = idx;
    pattern = nextPattern;
    const [color, sheen, roughness, luster, metalness] = finishes[idx] || finishes[0];
    material.color.setHex(color).multiplyScalar(2.6);
    binding.material.color.copy(material.color);
    material.sheenColor.setHex(sheen);
    material.roughness = roughness;
    material.sheen = luster;
    material.metalness = metalness;
    uPrinted.value = pattern !== 0;
    if (uPrinted.value) {
      if (!uHandPrint.value) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1024;
        const map = new THREE.CanvasTexture(canvas);
        map.colorSpace = THREE.SRGBColorSpace;
        map.anisotropy = 4;
        uHandPrint.value = map;
      }
      const ground = paintPrint(uHandPrint.value.image, pattern, idx);
      binding.material.color.set(ground).multiplyScalar(2.6);
      uHandPrint.value.needsUpdate = true;
    }
    // Invalidate the projected transmission and desk reflection at rest too.
    aux.needsUpdate = true;
  }
  function setPattern(id) {
    if (Number.isInteger(id) && PRINTS[id]) finish(dye, id);
  }
  return { finish, setPattern, getPattern: () => pattern };
}

// The same smooth mesh is used for display, CPU raycasts and the shadow pass.
// Two passes of quadratic subdivision leave the boundary in place and prevent
// spline overshoot through the table. Wetness stays attached to material space.
function smoothGrid(source, scratch, dest, components) {
  subdivide(source, scratch, components, false);
  subdivide(scratch, dest, components, true);
}

function subdivide(source, dest, components, vertical) {
  const rows = vertical ? R : N;
  const step = vertical ? R * components : components;
  const stride = vertical ? components : N * components;
  const outStep = step;
  const outStride = vertical ? components : R * components;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < N; i++) {
      const a = i * step + j * stride,
        b = i * 2 * outStep + j * outStride;
      for (let c = 0; c < components; c++) {
        const k = a + c,
          m = b + c;
        dest[m] =
          i === 0 || i === N - 1
            ? source[k]
            : 0.75 * source[k] + 0.125 * (source[k - step] + source[k + step]);
        if (i < N - 1) dest[m + outStep] = 0.5 * (source[k] + source[k + step]);
      }
    }
  }
}

// Reproject the moving sheet onto the honed stone for contact occlusion, even
// on phones where secondary light shadow maps are disabled. A higher patch
// casts a softer, broader, fainter footprint. The trough is outside this plane.
function contactShadow(floor) {
  const w = 256,
    h = 144;
  const pixels = new Uint8Array(w * h);
  const tex = new THREE.DataTexture(pixels, w, h, THREE.RedFormat);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.1, 0.615),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { mask: { value: tex } },
      vertexShader: `varying vec2 st; void main() {
      st = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
      fragmentShader: `uniform sampler2D mask; varying vec2 st; void main() {
      gl_FragColor = vec4(0.008, 0.006, 0.004, texture2D(mask, st).r);
    }`,
    })
  );
  shadow.renderOrder = 4;
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, floor - 0.0032, -0.6825);
  function refresh(p) {
    pixels.fill(0);
    for (let i = 0; i < p.length; i += 3) {
      // Use the displayed hem, including its clearance, and centre each
      // footprint on its texel. A broad offset halo makes the edge float.
      const height = Math.max(0, p[i + 1] - (floor - contactInset));
      if (height >= 0.14 || p[i + 1] < floor - 0.004) continue;
      const u = (0.5 + p[i] / 1.1) * w - 0.5;
      const v = (0.5 - (p[i + 2] - shadow.position.z) / 0.615) * h - 0.5;
      const r = 2.5 + height * 32;
      // Preserve integrated occlusion as the kernel widens. Directional
      // shadows take over once the cloth lifts away from the counter.
      const strength = (110 * 2.5 ** 2 / (r * r)) * (1 - height / 0.14) / (1 + height * 70);
      const y1 = Math.min(h - 1, Math.floor(v + r)),
        x1 = Math.min(w - 1, Math.floor(u + r));
      for (let y = Math.max(0, Math.ceil(v - r)); y <= y1; y++) {
        for (let x = Math.max(0, Math.ceil(u - r)); x <= x1; x++) {
          const d = 1 - ((x - u) ** 2 + (y - v) ** 2) / (r * r);
          if (d > 0) {
            const idx = y * w + x;
            pixels[idx] = Math.min(128, pixels[idx] + strength * d * d + 0.5);
          }
        }
      }
    }
    tex.needsUpdate = true;
  }
  return { shadow, refresh };
}

export function createLinenSurface(hemp, floor, support = () => floor) {
  const geometry = new THREE.PlaneGeometry(1, 1, R - 1, R - 1);
  const detail = { value: 1 };
  const material = linenMaterial(hemp, detail);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Stitched handkerchief';
  mesh.userData.kind = 'handkerchief';
  mesh.castShadow = mesh.receiveShadow = true;
  const { shadow, refresh } = contactShadow(floor);
  const pos = geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
  geometry.attributes.normal.setUsage(THREE.DynamicDrawUsage);
  const aux = new THREE.BufferAttribute(new Float32Array(R * R * 4), 4).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('moistureFold', aux);
  const binding = createBinding(mesh);
  const occlusion = createFoldOcclusion();
  const tmp = new Float32Array(N * R * 4);
  const info = new Float32Array(COUNT * 4);
  const center = new THREE.Vector3();
  const finish = createFinish(material, binding, aux);
  const p = new Float32Array(COUNT * 3);
  function lowerCage(cage, compression) {
    // Preserve solver positions/velocities for a mid-drop catch. The
    // display, raycast, binding and contact shadows share one lower cage.
    p.set(cage);
    if (!compression) return;
    for (let i = 0; i < p.length; i += 3) {
      const gap = p[i + 1] - support(p[i], p[i + 2]);
      if (gap > 0 && gap < FREE_GAP) p[i + 1] += compression * (settledGap(gap) - gap);
    }
  }
  function update(cage, water, shapeChanged, compression = 1) {
    if (shapeChanged) {
      lowerCage(cage, compression);
      smoothGrid(p, tmp, pos.array, 3);
      // Close the solver clearance to the actual binding thickness on
      // the stone. Keep the clearance intact while travelling in the tray.
      for (let i = 1; i < pos.array.length; i += 3) {
        const gap = pos.array[i] - floor;
        if (gap >= -1e-6 && gap < 0.025 && pos.array[i + 1] < -0.38)
          pos.array[i] -= contactInset * (1 - THREE.MathUtils.smoothstep(gap, 0, 0.025));
      }
      pos.needsUpdate = true;
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      center.copy(geometry.boundingSphere.center);
      const n = geometry.attributes.normal.array;
      for (let i = N + 1; i < COUNT - N - 1; i++) {
        if (i % N === 0 || i % N === N - 1) continue;
        const k = i * 3,
          v = 6 * ((i % N) + R * Math.floor(i / N));
        let crease = 0;
        for (let j = 0; j < 3; j++) {
          const m = k + j;
          crease += (p[m + 3] + p[m - 3] + p[m + 3 * N] + p[m - 3 * N] - 4 * p[m]) * n[v + j];
        }
        info[i * 4 + 1] = THREE.MathUtils.clamp(crease * 16, -0.62, 0.62);
      }
      occlusion(p, n, info);
      refresh(pos.array);
    }
    for (let i = 0; i < COUNT; i++) info[4 * i] = water[i];
    smoothGrid(info, tmp, aux.array, 4);
    binding.sew();
    aux.needsUpdate = true;
  }
  function setDetail(level) {
    detail.value = THREE.MathUtils.clamp(level, 0, 1);
  }
  return { mesh, shadow, center, update, ...finish, setDetail };
}
