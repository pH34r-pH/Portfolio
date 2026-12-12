import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { withFibres } from './textileFinish.js';
import { COUNT, N, SIDE } from './handkerchiefDynamics.js';

const R = 2 * N - 1;
const finishes = [
  // Base dye, grazing filament colour, roughness, sheen and metallic fraction.
  [0xedc89c, 0xd2b994, 0.94, 0.58, 0],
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
      attribute vec2 moistureFold;
      varying vec4 vWeave;
    `
    )
    .replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      vWeave = vec4(uv, moistureFold);
    `
    );
}

function linenFragment(source) {
  return source
    .replace(
      '#include <common>',
      `
      #include <common>
      varying vec4 vWeave;
      float stripe(float d, float width, float aa) {
        return 1.0 - smoothstep(width - aa, width + aa, abs(d));
      }
    `
    )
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
      float seam = stripe(edge - 0.015, 0.0016, aa);
      float border = max(stripe(edge - 0.043, 0.0045, aa), stripe(edge - 0.058, 0.0017, aa));
      // Indigo woven border, turned edge and a narrow line of raised thread.
      float visibility = 1.0 - smoothstep(0.007, 0.026, aa);
      diffuseColor.rgb *= mix(vec3(1.0), vec3(0.15, 0.26, 0.43), border * visibility);
      diffuseColor.rgb *= 1.0 - visibility * (0.29 * seam + 0.19 * stripe(edge, 0.009, aa));
      diffuseColor.rgb += vec3(0.18, 0.15, 0.095) * stitches * seam;
      float damp = smoothstep(0.014, 0.72, vWeave.z);
      diffuseColor.rgb *= 1.0 - 0.48 * damp;
      float fold = vWeave.w * (gl_FrontFacing ? 1.0 : -1.0);
      diffuseColor.rgb *= clamp(1.0 - fold, 0.42, 1.1);
    `
    )
    .replace(
      '#include <roughnessmap_fragment>',
      `
      #include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, min(.24, roughnessFactor * .63), damp);
    `
    )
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
         * smoothstep(0.002, 0.025, edge);
      #include <opaque_fragment>
    `
    );
}

function linenMaterial(hemp) {
  const material = new THREE.MeshPhysicalMaterial({
    map: hemp.map,
    roughnessMap: hemp.roughnessMap,
    normalMap: hemp.normalMap,
    normalScale: new THREE.Vector2(0.86, 0.86),
    side: THREE.DoubleSide,
    sheenRoughness: 0.64,
    sheen: 0.58,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = linenVertex(shader.vertexShader);
    shader.fragmentShader = withFibres(linenFragment(shader.fragmentShader), `vWeave.xy * ${SIDE}`, 'damp');
  };
  material.customProgramCacheKey = () => 'v18-stitched-linen';
  return material;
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
  const w = 144,
    h = 84;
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
  shadow.position.set(0, floor - 0.001, -0.6825);
  function refresh(p) {
    pixels.fill(0);
    for (let i = 0; i < p.length; i += 3) {
      const height = p[i + 1] - floor;
      if (height > 0.34 || height < -0.001) continue;
      const u = (0.5 + p[i] / 1.1) * w;
      const v = (0.5 - (p[i + 2] - shadow.position.z) / 0.615) * h;
      const r = 3.8 + height * 28;
      const strength = (83 / (1 + height * 44)) * (1 - height / 0.34);
      const y1 = Math.min(h - 1, Math.floor(v + r)),
        x1 = Math.min(w - 1, Math.floor(u + r));
      for (let y = Math.max(0, Math.ceil(v - r)); y <= y1; y++) {
        for (let x = Math.max(0, Math.ceil(u - r)); x <= x1; x++) {
          const d = 1 - ((x - u) ** 2 + (y - v) ** 2) / (r * r);
          if (d > 0) {
            const idx = y * w + x;
            pixels[idx] = Math.min(145, pixels[idx] + strength * d * d + 0.5);
          }
        }
      }
    }
    tex.needsUpdate = true;
  }
  return { shadow, refresh };
}

export function createLinenSurface(hemp, floor) {
  const geometry = new THREE.PlaneGeometry(1, 1, R - 1, R - 1);
  const material = linenMaterial(hemp);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Stitched handkerchief';
  mesh.userData.kind = 'handkerchief';
  mesh.castShadow = mesh.receiveShadow = true;
  const { shadow, refresh } = contactShadow(floor);
  const pos = geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
  geometry.attributes.normal.setUsage(THREE.DynamicDrawUsage);
  const aux = new THREE.BufferAttribute(new Float32Array(R * R * 2), 2).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('moistureFold', aux);
  const tmp = new Float32Array(N * R * 3);
  const info = new Float32Array(COUNT * 2);
  const center = new THREE.Vector3();
  let dye = -1;
  function finish(idx) {
    if (idx === dye) return;
    dye = idx;
    const [color, sheen, roughness, luster, metalness] = finishes[idx] || finishes[0];
    material.color.setHex(color).multiplyScalar(2.6);
    material.sheenColor.setHex(sheen);
    material.roughness = roughness;
    material.sheen = luster;
    material.metalness = metalness;
  }
  function update(p, water, shapeChanged) {
    if (shapeChanged) {
      smoothGrid(p, tmp, pos.array, 3);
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
        info[i * 2 + 1] = THREE.MathUtils.clamp(crease * 16, -0.62, 0.62);
      }
      refresh(p);
    }
    for (let i = 0; i < COUNT; i++) info[2 * i] = water[i];
    smoothGrid(info, tmp, aux.array, 2);
    aux.needsUpdate = true;
  }
  return { mesh, shadow, center, update, finish };
}
