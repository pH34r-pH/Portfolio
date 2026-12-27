import * as THREE from 'three';
import { createBeveledBox } from './geoUtils.js';
import { dielectric } from './surfaceOptics.js';
import { sandLighting } from './zenLight.js';

// Follow arc length up the shaft and across the eaves. Undercuts and
// the short fillets get the same mineral grain size as the broad faces.
export function carveGranite(profile) {
  const rows = [profile[0]],
    distances = [0];
  let distance = 0;
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1],
      b = profile[i],
      gap = a.distanceTo(b);
    const n = Math.ceil(gap / 0.005);
    for (let j = 1; j <= n; j++) {
      rows.push(a.clone().lerp(b, j / n));
      distances.push(distance + (gap * j) / n);
    }
    distance += gap;
  }
  const g = new THREE.LatheGeometry(rows, 96);
  const { position, uv } = g.attributes;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    const wear =
      Math.sin(148 * x + 32 * y) * Math.cos(84 * z - 31 * x) +
      0.52 * Math.sin(353 * x + 331 * z + 147 * y) * Math.sin(56 * y + 195 * z);
    const scale = 1 + (0.00072 * wear) / Math.max(0.035, Math.hypot(x, z));
    position.setXYZ(i, x * scale, y + 0.00043 * wear, z * scale);
    uv.setXY(i, (0.228 + uv.getX(i) * 0.109) / 2.2, (0.638 + distances[i % rows.length] * 0.24) / 2.2);
  }
  g.computeVertexNormals();
  return g;
}

// The coarse granite boulders and the finer plinth retain separate base
// finishes. Mineral facets live in the scan, independent of vertex stains.
export function mineralFinish(shader) {
  const source = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
    #include <roughnessmap_fragment>
    float quartz = smoothstep(.014,.043,sampledDiffuseColor.g);
    roughnessFactor = clamp(roughnessFactor + .047 - .19*quartz,.34,.94);
  `);
  shader.fragmentShader = dielectric(source, 'mix(.019,.041,quartz)');
}

export function sandFinish(shader) {
  // The alpha byte stores exposed facet area in the raked aggregate.
  // Filtering it along with the diffuse texel prevents distant glitter.
  const source = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
    #include <roughnessmap_fragment>
    float facetArea = sampledDiffuseColor.a;
    diffuseColor.a = opacity;
    roughnessFactor -= .44*facetArea;
  `);
  shader.uniforms.rakePower = this.userData.rakeLight;
  const lit = dielectric(source, 'mix(.018,.041,facetArea)');
  shader.fragmentShader = 'uniform float rakePower;\n' + sandLighting(false) + lit.replace(
    '#include <opaque_fragment>',
    `vec3 rakePoint = cameraPosition - vViewPosition * mat3(viewMatrix);
    outgoingLight += diffuseColor.rgb * rakePower * rakeLight(rakePoint,normal*mat3(viewMatrix));
    #include <opaque_fragment>`
  );
}

export function stoneFinish(shader) {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <map_fragment>',
    `
    #include <map_fragment>
    vec3 localStone = cameraPosition - vViewPosition*mat3(viewMatrix) - vec3(-1.38,.008,1.30);
    // A second cut across the scan breaks the lathe seam. A little quartz
    // survives on the shoulders, while the firebox ceiling collects soot.
    vec2 face = localStone.xz + vec2(.413, .85)*localStone.y;
    vec3 mica = texture2D(map,vec2(.316,.71)+face*.39).rgb;
    float soot = (1.-smoothstep(.424,.428,localStone.y))*smoothstep(.419,.424,localStone.y)
      * (1.-smoothstep(.008,.087,length(localStone.xz)));
    float salt = smoothstep(.021,.038,mica.r);
    diffuseColor.rgb *= .56 + 21.*mica + .49*salt;
    diffuseColor.rgb *= mix(vec3(1.), vec3(.22,.19,.15), soot);
    float damp = 1.-smoothstep(.026,.077,localStone.y+mica.r);
    diffuseColor.rgb *= mix(vec3(1.),vec3(.54,.65,.49),damp);
  `
  ).replace('#include <roughnessmap_fragment>', `
    #include <roughnessmap_fragment>
    roughnessFactor = clamp(roughnessFactor + .09 + .15*soot - .21*salt - .12*damp,.4,.98);
  `);
  shader.fragmentShader = dielectric(shader.fragmentShader, 'mix(.019,.044,salt)*(1.-.68*soot)');
}

// Two instanced batches instead of a draw for each drain slot. Trim all
// ends inside the rails so the four corners have no coincident top faces.
export function drainGrille(group, width, depth, border, finish) {
  const rails = [],
    bars = [];
  for (const cross of [false, true]) {
    const span = cross ? depth : width,
      across = cross ? width : depth;
    const count = Math.floor((span - (cross ? 2 * border : 0)) / 0.021);
    const pitch = (span - (cross ? 2 * border : 0)) / count;
    for (const sign of [-1, 1]) {
      for (const inset of [0, border]) {
        const length = span - 2 * inset + (cross ? -0.012 : 0.012);
        rails.push([cross, 0, sign * (across / 2 - inset), length]);
      }
      for (let j = 0; j < count; j++) {
        bars.push([!cross, (sign * (across - border)) / 2, (j + 0.5 - count / 2) * pitch, border - 0.012]);
      }
    }
  }
  function make(data, w, h, y) {
    const geometry = createBeveledBox(1, h, w, 0.001, 2);
    const mesh = new THREE.InstancedMesh(geometry, finish, data.length);
    const matrix = new THREE.Matrix4();
    data.forEach(([cross, a, b, length], i) => {
      matrix.makeRotationY(cross ? Math.PI / 2 : 0).scale(new THREE.Vector3(length, 1, 1));
      mesh.setMatrixAt(i, matrix.setPosition(cross ? b : a, y, cross ? a : b));
      mesh.setColorAt(i, new THREE.Color().setScalar(0.78 + 0.16 * Math.sin(i * 39.37)));
    });
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  make(rails, 0.012, 0.01, 0.013);
  make(bars, 0.004, 0.009, 0.012);
}
