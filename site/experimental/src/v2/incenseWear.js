import * as THREE from '../../../assets/vendor/three@0.186.1/three.module.js';
import { dielectric } from './surfaceOptics.js';
import { brushedFinish } from './surfaceWear.js';
import { trayStockGLSL } from './incenseStock.js';

// One 320 x 80 mm projection for this particular carving. R is oxidised
// wood, G is powder, B is burnish and A is the depth of small scored lines.
const width = 1024,
  height = 256,
  scale = width / 320;
function brush(pixels) {
  return function dab(channel, x, z, rx, rz, opacity, slope = 0) {
    const u = width / 2 + x * scale;
    const v = height / 2 + z * scale;
    const r = rx * scale,
      h = rz * scale;
    const end = Math.min(width, u + r);
    for (let i = Math.max(0, Math.ceil(u - r)); i < end; i++) {
      const cross = v + (i - u) * slope;
      const extent = 1 - ((i - u) / r) ** 2;
      const last = Math.min(height, cross + h);
      for (let j = Math.max(0, Math.ceil(cross - h)); j < last; j++) {
        const weight = Math.max(0, extent - ((j - cross) / h) ** 2);
        pixels[4 * (i + j * width) + channel] += opacity * weight * weight;
      }
    }
  };
}

function seating(dab, random, x) {
  // The flared foot sits deeper on the uphill side of the trough.
  for (let i = 0; i < 175; i++) {
    const a = (i * 2 * Math.PI) / 175;
    const c = Math.cos(a),
      s = Math.sin(a);
    const radius = 14.75 + 0.4 * c - 1.1 * s * s + 0.4 * random();
    dab(0, x + radius * c, radius * s, 3.4, 3.4, 12 + 9 * random());
    const lip = radius + 1.1 * random();
    if (random() < 0.4) dab(1, x + lip * c, lip * s, 0.77, 0.83, 75 * random());
  }
}

function residue(dab, random) {
  // The inclined ember travels back from x = +60 mm towards the socket.
  // Leave the fine residue after emptying. The live sim owns whole flakes.
  dab(0, -7, 0.7, 106, 9.5, 85);
  for (const [x, z] of [
    [-70, 1],
    [-32, -0.7],
    [-14, -1],
    [22, 1.6],
    [46, -2.1],
    [64, 0.2],
  ]) {
    dab(0, x, z, 3 + 9 * random(), 1.8 + 2 * random(), 90 + 105 * random(), random() * 0.3 - 0.15);
  }
  for (let i = 0; i < 40; i++) {
    const x = -87 + 159 * random();
    const z = (random() - random()) * 7.5;
    dab(1, x, z, 4 + 7 * random(), 1 + 3 * random(), 17 * random());
    for (let j = 0; j < 28; j++) {
      const r = 0.23 + 0.9 * random() ** 4;
      dab(1, x + 9 * (random() - random()), z + 5 * (random() - random()), r * 1.5, r, 167 * random());
    }
  }
}

function abrasion(dab, random) {
  // Wiping the channel leaves long streaks. A few grains caught under
  // the cloth cut across them. Fingers polish the rim in opposing pairs.
  for (let i = 0; i < 17; i++) {
    dab(
      2,
      112 * random() - 49,
      random() * 17 - 8.5,
      28 + 77 * random(),
      0.8 + 2 * random(),
      73 * random(),
      (random() - 0.5) * 0.13
    );
  }
  for (const [x, z, slope] of [
    [-78, 29, 0.13],
    [-62, -31, -0.16],
    [98, -25, 0.28],
    [112, 21, -0.2],
  ]) {
    dab(2, x, z, 26, 12, 218, slope);
    dab(2, x - 6, z, 15, 8, 101, slope * 0.57);
  }
  for (let i = 0; i < 54; i++) {
    const x = 246 * random() - 123;
    const z = (random() - random()) * 32;
    dab(
      3,
      x,
      z,
      1 + 24 * random() ** 3,
      0.22 + 0.24 * random(),
      62 + 179 * random(),
      0.42 * (random() - 0.5)
    );
  }
}

function trayMap(socketX) {
  let seed = 0x7c13;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const pixels = new Uint8ClampedArray(width * height * 4);
  const dab = brush(pixels);
  seating(dab, random, socketX * 1000);
  residue(dab, random);
  abrasion(dab, random);
  const texture = new THREE.DataTexture(new Uint8Array(pixels.buffer), width, height);
  texture.name = 'Incense tray / heat, ash, polish, scores';
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.userData.mipmappedFinish = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

const wood = /* glsl */ `
  #include <roughnessmap_fragment>
  vec3 trayFace = normalize(vTrayFace);
  vec4 cut = trayCut(vTray,abs(trayFace.x));
  // The scan captures long fibres. As the tool turns across them,
  // replace the streaks with the cross-section of the same log.
  vec3 stock = diffuse*vColor.rgb*vec3(.274,.183,.107);
  diffuseColor.rgb = mix(diffuseColor.rgb,stock,.17+.83*cut.w)*cut.x;
  roughnessFactor = mix(roughnessFactor,.46,cut.w)+cut.y;
  vec4 wear = texture2D(incenseWear,.5+vTray.xz/vec2(.32,.08));
  float upperFace = smoothstep(.05,.52,trayFace.y);
  float heat = upperFace*wear.r;
  float powder = upperFace*wear.g;
  float handling = smoothstep(-.32,.16,trayFace.y)*wear.b;
  float score = upperFace*wear.a;
  diffuseColor.rgb *= mix(vec3(1.),vec3(.22,.115,.08),heat);
  diffuseColor.rgb *= 1. + .48*score - .09*handling;
  diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.29,.268,.236),powder);
  float matte = max(heat*.75,max(score*.6,powder));
  roughnessFactor = mix(roughnessFactor,max(.21,.55*roughnessFactor),handling);
  roughnessFactor = mix(roughnessFactor,.92,matte);
`;

const relief = /* glsl */ `
  #include <normal_fragment_maps>
  normal = normalize(mix(normal,nonPerturbedNormal,cut.w));
  vec3 trayDx = dFdx(-vViewPosition)*1000., trayDy = dFdy(-vViewPosition)*1000.;
  vec3 trayU = cross(trayDy,normal), trayV = cross(normal,trayDx);
  float trayArea = dot(trayDx,trayU);
  float raised = cut.z+.09*powder-.12*score-.055*heat;
  vec3 scrape = trayU*dFdx(raised)+trayV*dFdy(raised);
  normal = normalize(mix(normal,nonPerturbedNormal,.47*handling) -
    sign(trayArea)*scrape/max(.001,abs(trayArea)));
`;

export function wearTray(material, socketX) {
  let map;
  material.userData.walnutWear = 2;
  material.trayWear = () => (map ??= trayMap(socketX));
  material.onBeforeCompile = (shader) => {
    shader.uniforms.incenseWear = { value: material.trayWear() };
    const vertex = 'vTray = position; vTrayFace = normal;';
    const varying = 'varying vec3 vTray, vTrayFace;\n';
    shader.vertexShader = varying + shader.vertexShader.replace('#include <begin_vertex>', '$&\n' + vertex);
    const source =
      varying +
      trayStockGLSL +
      'uniform sampler2D incenseWear;\n' +
      shader.fragmentShader
        .replace('#include <roughnessmap_fragment>', wood)
        .replace('#include <normal_fragment_maps>', relief);
    shader.fragmentShader = dielectric(source, 'mix(mix(material.specularColor.r,.043,handling),.014,matte)');
  };
  material.customProgramCacheKey = () => 'carved-incense-tray';
}

export function wornSocket(tilt, boreStart) {
  const brass = brushedFinish('brass');
  brass.color.setHex(0xb89052);
  const prior = brass.onBeforeCompile;
  brass.onBeforeCompile = (shader, renderer) => {
    prior.call(brass, shader, renderer);
    // Measure distance in the oblique bore's cross section. The stick
    // rubs a narrow bright lip while carbon collects below that lip.
    const varying = 'varying vec4 vSeat;\n';
    shader.vertexShader =
      varying +
      shader.vertexShader.replace('#include <begin_vertex>', '$&\n vSeat = vec4(position*1000.,uv.y);');
    shader.fragmentShader =
      varying +
      shader.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        `
      float depth = 17.-vSeat.y;
      float radius = length(vec2((vSeat.x-depth*(${Math.tan(tilt)}))*${Math.cos(tilt)},vSeat.z));
      float contact = 1.-smoothstep(.04,.34+fwidth(radius),abs(radius-2.84));
      float rim = contact*(1.-smoothstep(.0,.34,depth));
      float coal = step(${boreStart},vSeat.w)*smoothstep(.04,.64,depth);
      diffuseColor.rgb *= (1.+.43*rim)*(1.-.91*coal);
      metalnessFactor *= 1.-.84*coal;
      roughnessFactor = mix(mix(roughnessFactor,.19,rim),.86,coal);
      #include <normal_fragment_begin>
    `
      );
  };
  brass.customProgramCacheKey = () => 'incense-socket-' + tilt + '-' + boreStart;
  return brass;
}
