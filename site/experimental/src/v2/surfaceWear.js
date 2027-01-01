import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';

function randomSource(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// Trace two broken menisci around the 26 mm foot and a displaced older
// ring. A little grit dragged by the cup leaves brighter hairline arcs.
function teaTraces(stamp, random) {
  for (const [x, z, phase] of [
    [-0.64, -0.12, 0.25],
    [-0.604, -0.085, 1.14],
  ]) {
    for (let i = 0; i < 252; i++) {
      const a = phase + i * 0.023;
      const c = Math.cos(a),
        t = Math.sin(a);
      const r = 0.0265 + 0.0009 * random();
      const contact = Math.sin(3 * a + phase) ** 2;
      stamp(x + r * c, z + r * t, -37 * contact);
      if (contact > 0.42) stamp(x + (r + 0.0013) * c, z + (r + 0.0013) * t, 19 * random());
    }
  }
}

// Finger pads leave discontinuous bands around a smoother central
// transfer. Vary the drag direction across the pencil and instruments.
function transfer(stamp, random, x, z, angle) {
  const c = Math.cos(angle),
    t = Math.sin(angle);
  for (let i = 1; i <= 9; i++) {
    const r = 0.0011 * i;
    const a0 = random() * 0.7;
    for (let j = 0; j < 9 * i; j++) {
      const a = a0 + (j * 0.61) / i;
      const dx = Math.cos(a) * r * 0.84 + 0.13 * r;
      const dz = Math.sin(a) * r * 1.2;
      const pressure = (0.65 + 0.35 * Math.cos(a + 0.8)) * (1 - (i / 10) ** 2);
      stamp(x + c * dx - t * dz, z + t * dx + c * dz, -38 * pressure * random());
    }
  }
}

// Sleeves burnish the stone where wrists rest outside the water channel.
// Follow a few overlapping sweeps rather than painting an even glossy strip.
function sleevePolish(stamp, random) {
  for (const [x, z, width, depth, skew] of [
    [0.61, 0.31, 0.076, 0.117, -0.19],
    [0.642, 0.233, 0.047, 0.071, -0.27],
    [-0.6, 0.345, 0.059, 0.094, 0.23],
    [-0.286, 0.407, 0.089, 0.019, 0.08],
    [0.243, 0.404, 0.069, 0.023, -0.05],
  ]) {
    for (let j = -1; j < 1; j += 0.00082 / depth) {
      const row = z + depth * j;
      if (row > 0.415) break;
      const centre = x + skew * depth * j + width * 0.13 * j * j;
      const drag = 0.82 + 0.18 * random();
      for (let i = -1; i < 1; i += 0.00082 / width) {
        const pressure = 1 - i * i - j * j;
        if (pressure > 0) stamp(centre + width * i, row, -drag * (26 + 29 * random()) * pressure * pressure);
      }
    }
  }
}

// Paint in scan coordinates. Sparse one-channel data and mip filtering keep
// fine scratches from turning into sparkling white lines as the camera moves.
export function makeSlabWear() {
  const w = 2048,
    h = 1024,
    scale = w / 1.68;
  const data = new Uint8Array(w * h).fill(128);
  function stamp(x, z, delta) {
    const u = Math.round(w / 2 + x * scale);
    const v = Math.round(h / 2 - z * scale);
    if (u < 0 || v < 0 || u >= w || v >= h) return;
    const i = v * w + u;
    data[i] = Math.min(255, Math.max(0, data[i] + delta));
  }
  const random = randomSource(271);
  for (let i = 0; i < 380; i++) {
    const x = random() * 1.56 - 0.78,
      z = random() * 0.82 - 0.41;
    const angle = random() * Math.PI;
    const count = 4 + Math.floor(52 * random() ** 3);
    const strength = 22 + 60 * random();
    for (let j = 0; j < count; j++) {
      const d = j / scale;
      stamp(x + d * Math.cos(angle), z + d * Math.sin(angle), strength * Math.sin((Math.PI * j) / count));
    }
  }
  teaTraces(stamp, random);
  for (const [x, z, angle] of [
    [0.55, 0.096, -0.7],
    [0.566, 0.102, -0.63],
    [-0.47, -0.206, 0.41],
    [0.45, -0.22, -0.35],
    [0.32, 0.39, -0.81],
    [-0.51, 0.385, 0.5],
  ])
    transfer(stamp, random, x, z, angle);
  sleevePolish(stamp, random);
  const texture = new THREE.DataTexture(data, w, h, THREE.RedFormat);
  texture.userData.mipmappedFinish = true;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// Machining wraps around the spindle in U. A few larger oxidized patches
// wrap across the seam too. Touch polishes down their edges and leaves
// interrupted print ridges, especially at the lips of the dial housings.
function bloomField(w, h, random) {
  const field = new Float32Array(w * h);
  function stain(x, y, change) {
    const i = ((y + h) % h) * w + ((x + w) % w);
    field[i] += change;
  }
  for (let i = 0; i < 720; ++i) {
    const x = Math.floor(w * random());
    const y = Math.floor(h * random());
    const r = Math.floor(3 + 23 * random() ** 3);
    const gain = random() * 0.83 - 0.31;
    for (let v = -r; v <= r; v++) {
      for (let u = -r; u <= r; u++) {
        const weight = Math.max(0, 1 - (u * u + v * v) / (r * r));
        stain(x + u, y + v, gain * weight * weight);
      }
    }
  }
  for (const y of [87, 111, 352, 405]) {
    const x = w * random();
    const rub = (u, v, delta) => stain(Math.round(x + u * 2700), Math.round(y + v * 2700), delta / 90);
    transfer(rub, random, 0, 0, random() * Math.PI);
  }
  return field;
}

// One mipmapped lookup. R is patchy oxidation, G is the ordinary Three
// roughness channel shared with the faucet, B is the cross-grain slope.
function turningMap() {
  const w = 256, h = 512;
  const random = randomSource(74);
  const field = bloomField(w, h, random);
  const pixels = new Uint8ClampedArray(4 * w * h);
  for (let y = 0; y < h; y++) {
    const tool = random() - 0.5;
    const tooth = random() - 0.5;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const pit = random() - 0.5;
      const wear = field[i];
      pixels[i * 4] = 255 * (0.16 + wear + pit * 0.34);
      pixels[i * 4 + 1] = 202 + 55 * tool + 40 * wear + 20 * pit;
      pixels[i * 4 + 2] = 128 + 194 * tooth + 48 * pit;
      pixels[i * 4 + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(new Uint8Array(pixels.buffer), w, h);
  texture.name = 'Turned fittings / oxide, roughness, slope';
  texture.userData.mipmappedFinish = true;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

let turning;
const alloys = {
  brass: { color: 0xe7b865, roughness: 0.39, anisotropy: 0.27, oxide: 1 },
  titanium: { color: 0xb2b3b5, roughness: 0.445, anisotropy: 0.42, oxide: 0.065 },
  aluminium: { color: 0xcfd2d6, roughness: 0.405, anisotropy: 0.33, oxide: 0.12 },
};

export function brushedFinish(alloy) {
  const { oxide, ...base } = alloys[alloy];
  turning ??= turningMap();
  const material = new THREE.MeshPhysicalMaterial({
    ...base,
    metalness: 0.98,
    roughnessMap: turning,
    anisotropyRotation: Math.PI / 2,
  });
  material.userData.turningOxide = oxide;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.oxideStrength = { value: material.userData.turningOxide };
    shader.fragmentShader = 'uniform float oxideStrength;\n' + shader.fragmentShader
      .replace('#include <metalnessmap_fragment>', `
        #include <metalnessmap_fragment>
        float bloom = texelRoughness.r * oxideStrength;
        diffuseColor.rgb *= mix(vec3(1.), vec3(.43,.24,.16), bloom);
        metalnessFactor -= .37 * bloom;
        roughnessFactor += .15 * bloom * smoothstep(.18,.31,roughnessFactor);
      `)
      .replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        #ifdef USE_ANISOTROPY
          // Three's derivative frame retains UV aspect ratio. The long
          // rails and the short bezel steps need unit axes for the BRDF.
          vec3 tool = tbn[1];
          if (dot(tool,tool)<1.e-8)
            tool = cross(normal,abs(normal.y)<.9 ? vec3(0.,1.,0.) : vec3(1.,0.,0.));
          tool = normalize(tool);
          normal = normalize(normal + tool * (texelRoughness.b-.5) * .035);
          tbn[0] = normalize(cross(tool, normal));
          tbn[1] = cross(normal, tbn[0]);
        #endif
      `);
  };
  return material;
}
